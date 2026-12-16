/**
 * BridgeTalk (C2B - Cross-Modal Communication Bridge) Server
 * ---------------------------------------------------------
 * A simple Express server that:
 * 1. Serves the frontend files inside /public on http://localhost:3000
 * 2. Provides a clean JSON API for quick phrases, taught signs,
 *    saved conversations/transcripts, and the user's Medical ID.
 * 3. Stores all data in plain JSON files inside /data (no database needed).
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, 'data');
const PUBLIC_DIR = path.join(__dirname, 'public');

const FILES = {
  phrases: path.join(DATA_DIR, 'phrases.json'),
  signs: path.join(DATA_DIR, 'signs.json'),
  conversations: path.join(DATA_DIR, 'conversations.json'),
  medical: path.join(DATA_DIR, 'medical.json')
};

// Default data created on first run so the app works right out of the box.
const DEFAULT_DATA = {
  phrases: [
    {
      id: 'phrase-1',
      text: 'Hello, nice to meet you.',
      category: 'Greeting',
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'phrase-2',
      text: 'Could you speak a little slower, please?',
      category: 'Request',
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'phrase-3',
      text: 'Yes, I understand.',
      category: 'Reply',
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'phrase-4',
      text: 'Please wait a moment while I reply.',
      category: 'Reply',
      createdAt: '2026-01-01T00:00:00.000Z'
    },
    {
      id: 'phrase-5',
      text: 'Thank you for your patience.',
      category: 'Courtesy',
      createdAt: '2026-01-01T00:00:00.000Z'
    }
  ],
  signs: [],
  conversations: [],
  medical: {
    fullName: '',
    dateOfBirth: '',
    preferredLanguage: '',
    accessibilityNeeds: '',
    homeAddress: '',
    bloodType: '',
    allergies: '',
    medications: '',
    conditions: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    secondaryContactName: '',
    secondaryContactPhone: '',
    notes: '',
    includePersonalInQr: false,
    updatedAt: null
  }
};

// Simple write queue per file so two fast requests never overwrite each other.
const writeQueues = new Map();

function enqueueWrite(filePath, task) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.then(task, task);
  writeQueues.set(filePath, next);
  return next;
}

async function ensureDataFiles() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  for (const [key, filePath] of Object.entries(FILES)) {
    try {
      await fs.access(filePath);
    } catch {
      await fs.writeFile(filePath, JSON.stringify(DEFAULT_DATA[key], null, 2), 'utf8');
    }
  }
}

async function readJsonFile(key) {
  const filePath = FILES[key];
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    if (!raw.trim()) {
      return structuredClone(DEFAULT_DATA[key]);
    }
    return JSON.parse(raw);
  } catch (err) {
    // If a file was accidentally corrupted or deleted, restore clean defaults.
    if (err.code === 'ENOENT') {
      const fallback = structuredClone(DEFAULT_DATA[key]);
      await writeJsonFile(key, fallback);
      return fallback;
    }
    throw err;
  }
}

async function writeJsonFile(key, data) {
  const filePath = FILES[key];
  return enqueueWrite(filePath, async () => {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
  });
}

// ---------------------------------------------------------------------------
// Middleware: CORS, JSON body parsing, and a simple rate limiter
// ---------------------------------------------------------------------------
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Simple in-memory rate limit: up to 180 API requests per minute per IP.
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 180;
const requestHits = new Map();

function rateLimit(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'local';
  const now = Date.now();
  const entry = requestHits.get(ip);

  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    requestHits.set(ip, { count: 1, windowStart: now });
    return next();
  }

  entry.count += 1;
  if (entry.count > RATE_MAX_REQUESTS) {
    return res.status(429).json({
      error: 'Too many requests. Please wait a few seconds and try again.'
    });
  }
  return next();
}

app.use('/api', rateLimit);

// Serve the static frontend files from /public
app.use(express.static(PUBLIC_DIR));

// Helper for async route error handling
function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function cleanText(value, maxLen = 500) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

// ---------------------------------------------------------------------------
// Health check
// ---------------------------------------------------------------------------
app.get('/api/health', asyncRoute(async (req, res) => {
  const [phrases, signs, conversations, medical] = await Promise.all([
    readJsonFile('phrases'),
    readJsonFile('signs'),
    readJsonFile('conversations'),
    readJsonFile('medical')
  ]);

  res.json({
    ok: true,
    app: 'BridgeTalk',
    timestamp: new Date().toISOString(),
    counts: {
      phrases: Array.isArray(phrases) ? phrases.length : 0,
      signs: Array.isArray(signs) ? signs.length : 0,
      conversations: Array.isArray(conversations) ? conversations.length : 0,
      hasMedicalId: Boolean(medical && (medical.fullName || medical.bloodType || medical.emergencyContactPhone))
    }
  });
}));

// ---------------------------------------------------------------------------
// Quick Phrases: GET / POST (create or update) / DELETE
// ---------------------------------------------------------------------------
app.get('/api/phrases', asyncRoute(async (req, res) => {
  const phrases = await readJsonFile('phrases');
  res.json({ phrases });
}));

app.post('/api/phrases', asyncRoute(async (req, res) => {
  const id = cleanText(req.body?.id, 80);
  const text = cleanText(req.body?.text, 300);
  const category = cleanText(req.body?.category, 40) || 'Custom';

  if (!text) {
    return res.status(400).json({ error: 'Phrase text is required.' });
  }

  const phrases = await readJsonFile('phrases');
  const now = new Date().toISOString();

  // If an ID is provided and exists, update that phrase in place.
  if (id) {
    const existing = phrases.find((p) => p.id === id);
    if (!existing) {
      return res.status(404).json({ error: 'Phrase not found.' });
    }
    existing.text = text;
    existing.category = category;
    existing.updatedAt = now;
    await writeJsonFile('phrases', phrases);
    return res.json({ phrase: existing, phrases });
  }

  const newPhrase = {
    id: `phrase-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    category,
    createdAt: now
  };
  phrases.push(newPhrase);
  await writeJsonFile('phrases', phrases);
  res.status(201).json({ phrase: newPhrase, phrases });
}));

app.delete('/api/phrases/:id', asyncRoute(async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const phrases = await readJsonFile('phrases');
  const next = phrases.filter((p) => p.id !== id);
  if (next.length === phrases.length) {
    return res.status(404).json({ error: 'Phrase not found.' });
  }
  await writeJsonFile('phrases', next);
  res.json({ deleted: id, phrases: next });
}));

// Also allow DELETE /api/phrases?id=... or { id } for convenience
app.delete('/api/phrases', asyncRoute(async (req, res) => {
  const id = cleanText(req.query?.id || req.body?.id, 80);
  if (!id) {
    return res.status(400).json({ error: 'Phrase id is required.' });
  }
  const phrases = await readJsonFile('phrases');
  const next = phrases.filter((p) => p.id !== id);
  if (next.length === phrases.length) {
    return res.status(404).json({ error: 'Phrase not found.' });
  }
  await writeJsonFile('phrases', next);
  res.json({ deleted: id, phrases: next });
}));

// ---------------------------------------------------------------------------
// Taught Signs: GET / POST / DELETE /api/signs/:word
// ---------------------------------------------------------------------------
function isValidLandmarkSample(sample) {
  if (!Array.isArray(sample) || sample.length !== 21) return false;
  return sample.every(
    (pt) =>
      pt &&
      typeof pt.x === 'number' && Number.isFinite(pt.x) &&
      typeof pt.y === 'number' && Number.isFinite(pt.y) &&
      typeof pt.z === 'number' && Number.isFinite(pt.z)
  );
}

app.get('/api/signs', asyncRoute(async (req, res) => {
  const signs = await readJsonFile('signs');
  res.json({ signs });
}));

app.post('/api/signs', asyncRoute(async (req, res) => {
  const word = cleanText(req.body?.word, 60);
  const samples = req.body?.samples;

  if (!word) {
    return res.status(400).json({ error: 'A sign word or label is required.' });
  }
  if (!Array.isArray(samples) || samples.length < 3 || samples.length > 60) {
    return res.status(400).json({
      error: 'Please record between 3 and 60 landmark samples for this sign.'
    });
  }
  if (!samples.every(isValidLandmarkSample)) {
    return res.status(400).json({
      error: 'Each landmark sample must contain 21 valid {x, y, z} points.'
    });
  }

  const signs = await readJsonFile('signs');
  const normalizedKey = word.toLowerCase();
  const now = new Date().toISOString();

  // Keep numbers compact in JSON while preserving recognition accuracy.
  const compactSamples = samples.map((sample) =>
    sample.map((pt) => ({
      x: Number(pt.x.toFixed(5)),
      y: Number(pt.y.toFixed(5)),
      z: Number(pt.z.toFixed(5))
    }))
  );

  const existingIndex = signs.findIndex((s) => s.word.toLowerCase() === normalizedKey);
  const record = {
    word,
    samples: compactSamples,
    updatedAt: now
  };

  if (existingIndex >= 0) {
    signs[existingIndex] = record;
  } else {
    signs.push(record);
  }

  await writeJsonFile('signs', signs);
  res.status(existingIndex >= 0 ? 200 : 201).json({ sign: record, signs });
}));

app.delete('/api/signs/:word', asyncRoute(async (req, res) => {
  const word = cleanText(decodeURIComponent(req.params.word || ''), 60).toLowerCase();
  if (!word) {
    return res.status(400).json({ error: 'Sign word is required.' });
  }
  const signs = await readJsonFile('signs');
  const next = signs.filter((s) => s.word.toLowerCase() !== word);
  if (next.length === signs.length) {
    return res.status(404).json({ error: 'Sign not found.' });
  }
  await writeJsonFile('signs', next);
  res.json({ deleted: word, signs: next });
}));

// ---------------------------------------------------------------------------
// Saved Conversations & Listen Transcripts: GET / POST / DELETE
// ---------------------------------------------------------------------------
app.get('/api/conversations', asyncRoute(async (req, res) => {
  const conversations = await readJsonFile('conversations');
  res.json({ conversations });
}));

app.post('/api/conversations', asyncRoute(async (req, res) => {
  const type = req.body?.type === 'listen' ? 'listen' : 'conversation';
  const title = cleanText(req.body?.title, 100) || (type === 'listen' ? 'Listen Session' : 'Conversation');
  const language = cleanText(req.body?.language, 20) || 'en-US';
  const rawEntries = req.body?.entries;

  if (!Array.isArray(rawEntries) || rawEntries.length === 0) {
    return res.status(400).json({ error: 'Cannot save an empty session.' });
  }

  const entries = rawEntries
    .slice(0, 500)
    .map((item) => ({
      speaker: cleanText(item?.speaker || 'Speaker', 40),
      text: cleanText(item?.text, 2000),
      time: cleanText(item?.time, 40) || new Date().toLocaleTimeString()
    }))
    .filter((item) => item.text.length > 0);

  if (entries.length === 0) {
    return res.status(400).json({ error: 'Entries must contain non-empty text.' });
  }

  const conversations = await readJsonFile('conversations');
  const record = {
    id: `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    title,
    language,
    entries,
    createdAt: new Date().toISOString()
  };

  conversations.unshift(record);
  await writeJsonFile('conversations', conversations.slice(0, 100));
  res.status(201).json({ conversation: record, conversations });
}));

app.delete('/api/conversations/:id', asyncRoute(async (req, res) => {
  const id = cleanText(req.params.id, 80);
  const conversations = await readJsonFile('conversations');
  const next = conversations.filter((c) => c.id !== id);
  if (next.length === conversations.length) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  await writeJsonFile('conversations', next);
  res.json({ deleted: id, conversations: next });
}));

app.delete('/api/conversations', asyncRoute(async (req, res) => {
  const id = cleanText(req.query?.id || req.body?.id, 80);
  const conversations = await readJsonFile('conversations');
  if (id) {
    const next = conversations.filter((c) => c.id !== id);
    if (next.length === conversations.length) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
    await writeJsonFile('conversations', next);
    return res.json({ deleted: id, conversations: next });
  }
  await writeJsonFile('conversations', []);
  res.json({ deletedAll: true, conversations: [] });
}));

// ---------------------------------------------------------------------------
// Medical ID: GET / POST
// ---------------------------------------------------------------------------
app.get('/api/medical', asyncRoute(async (req, res) => {
  const saved = await readJsonFile('medical');
  const medical = {
    ...DEFAULT_DATA.medical,
    ...(saved && typeof saved === 'object' ? saved : {}),
    includePersonalInQr: Boolean(saved?.includePersonalInQr)
  };
  res.json({ medical });
}));

app.post('/api/medical', asyncRoute(async (req, res) => {
  const body = req.body || {};
  const medical = {
    fullName: cleanText(body.fullName, 100),
    dateOfBirth: cleanText(body.dateOfBirth, 40),
    preferredLanguage: cleanText(body.preferredLanguage, 80),
    accessibilityNeeds: cleanText(body.accessibilityNeeds, 160),
    homeAddress: cleanText(body.homeAddress, 240),
    bloodType: cleanText(body.bloodType, 20),
    allergies: cleanText(body.allergies, 300),
    medications: cleanText(body.medications, 300),
    conditions: cleanText(body.conditions, 300),
    emergencyContactName: cleanText(body.emergencyContactName, 100),
    emergencyContactPhone: cleanText(body.emergencyContactPhone, 40),
    secondaryContactName: cleanText(body.secondaryContactName, 100),
    secondaryContactPhone: cleanText(body.secondaryContactPhone, 40),
    notes: cleanText(body.notes, 400),
    includePersonalInQr: Boolean(body.includePersonalInQr),
    updatedAt: new Date().toISOString()
  };

  await writeJsonFile('medical', medical);
  res.json({ medical });
}));

// Unknown API route -> clean JSON 404
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Malformed JSON or unexpected server error -> clean JSON response
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON in request body.' });
  }
  console.error('Server error:', err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

// Start server after ensuring /data files exist
ensureDataFiles()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`BridgeTalk (C2B) running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize /data directory:', err);
    process.exit(1);
  });
