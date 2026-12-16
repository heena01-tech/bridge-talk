/**
 * sign.js — Feature 4: Sign to Text & Sound
 *
 * Uses MediaPipe Tasks Vision GestureRecognizer from jsDelivr CDN and the official
 * Google Storage model.
 * - Draws live hand landmarks onto an overlay canvas.
 * - Recognises user-taught signs FIRST (normalized by wrist position & hand size,
 *   matched by nearest-neighbour Euclidean distance).
 * - Falls back to built-in MediaPipe gestures mapped in BUILTIN_GESTURE_WORDS.
 * - Accepts a sign only after it is held steady for ~0.6 seconds (600 ms).
 */

import { api } from './api.js';
import { speakText } from './speak.js';
import {
  getFriendlyMediaError,
  getMediaStreamSafe,
  isMediaHardwareError,
  stopStreamTracks
} from './devices.js';

// Built-in MediaPipe gesture names mapped to plain spoken words
export const BUILTIN_GESTURE_WORDS = {
  Thumb_Up: 'Yes',
  Thumb_Down: 'No',
  Open_Palm: 'Hello',
  Victory: 'Peace',
  Pointing_Up: 'Wait',
  Closed_Fist: 'Stop',
  ILoveYou: 'I love you'
};

// Standard 21-keypoint MediaPipe hand skeleton connections for drawing
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index finger
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle finger
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring finger
  [13, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [0, 17]                               // Palm base
];

/**
 * Normalize 21 hand landmarks by translating the wrist (point 0) to (0,0,0)
 * and dividing by the furthest point distance (hand size). This makes taught
 * signs work regardless of where your hand is on screen or how close it is.
 */
export function normalizeLandmarks(landmarks) {
  const wrist = landmarks[0];
  const translated = landmarks.map((pt) => ({
    x: pt.x - wrist.x,
    y: pt.y - wrist.y,
    z: (pt.z || 0) - (wrist.z || 0)
  }));

  let maxDist = 0;
  for (const pt of translated) {
    const d = Math.hypot(pt.x, pt.y, pt.z);
    if (d > maxDist) maxDist = d;
  }
  const scale = maxDist > 0.0001 ? maxDist : 1;

  return translated.map((pt) => ({
    x: pt.x / scale,
    y: pt.y / scale,
    z: pt.z / scale
  }));
}

function landmarkDistance(sampleA, sampleB) {
  let sum = 0;
  for (let i = 0; i < 21; i++) {
    const dx = sampleA[i].x - sampleB[i].x;
    const dy = sampleA[i].y - sampleB[i].y;
    const dz = sampleA[i].z - sampleB[i].z;
    sum += dx * dx + dy * dy + dz * dz;
  }
  return Math.sqrt(sum / 21);
}

export function initSign({ setGlobalStatus, showToast, registerStopper, onSignsChanged }) {
  const cameraBtn = document.getElementById('sign-camera-btn');
  const cameraLabel = document.getElementById('sign-camera-label');
  const statusEl = document.getElementById('sign-status');
  const video = document.getElementById('sign-video');
  const overlay = document.getElementById('sign-overlay');
  const placeholder = document.getElementById('sign-video-placeholder');

  const currentWordEl = document.getElementById('sign-current-word');
  const holdFillEl = document.getElementById('sign-hold-fill');
  const sentenceEl = document.getElementById('sign-sentence-output');
  const speakBtn = document.getElementById('sign-speak-btn');
  const undoBtn = document.getElementById('sign-undo-btn');
  const clearBtn = document.getElementById('sign-clear-btn');

  const teachWordInput = document.getElementById('teach-word-input');
  const teachRecordBtn = document.getElementById('teach-record-btn');
  const teachStatusEl = document.getElementById('teach-record-status');
  const taughtListEl = document.getElementById('taught-signs-list');

  const HOLD_DURATION_MS = 600;
  const TARGET_SAMPLES = 20;
  const CUSTOM_MATCH_THRESHOLD = 0.24; // Normalized Euclidean distance threshold

  let gestureRecognizer = null;
  let stream = null;
  let rafId = null;
  let lastVideoTime = -1;

  let taughtSigns = [];
  let sentenceWords = [];

  // Steady-hold tracking
  let candidateWord = null;
  let candidateSince = 0;
  let lastAcceptedWord = null;
  let lastAcceptedTime = 0;

  // Teach-a-sign recording state
  let isRecordingTeach = false;
  let recordedSamples = [];
  let latestNormalizedLandmarks = null;

  function renderSentence() {
    sentenceEl.textContent = sentenceWords.length > 0 ? sentenceWords.join(' ') : 'No signs added yet.';
  }

  function matchCustomSign(normalized) {
    if (!normalized || taughtSigns.length === 0) return null;
    let bestWord = null;
    let bestDist = Infinity;

    for (const sign of taughtSigns) {
      for (const sample of sign.samples || []) {
        const dist = landmarkDistance(normalized, sample);
        if (dist < bestDist) {
          bestDist = dist;
          bestWord = sign.word;
        }
      }
    }

    return bestDist <= CUSTOM_MATCH_THRESHOLD ? bestWord : null;
  }

  function drawHandOverlay(landmarksList) {
    const ctx = overlay.getContext('2d');
    if (overlay.width !== video.videoWidth || overlay.height !== video.videoHeight) {
      overlay.width = video.videoWidth || 640;
      overlay.height = video.videoHeight || 480;
    }
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (!landmarksList || landmarksList.length === 0) return;

    const hand = landmarksList[0];
    ctx.strokeStyle = '#D9A441';
    ctx.lineWidth = 3;
    for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
      const a = hand[startIdx];
      const b = hand[endIdx];
      ctx.beginPath();
      ctx.moveTo(a.x * overlay.width, a.y * overlay.height);
      ctx.lineTo(b.x * overlay.width, b.y * overlay.height);
      ctx.stroke();
    }

    ctx.fillStyle = '#C4572F';
    for (const pt of hand) {
      ctx.beginPath();
      ctx.arc(pt.x * overlay.width, pt.y * overlay.height, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  async function ensureModelLoaded() {
    if (gestureRecognizer) return gestureRecognizer;

    statusEl.textContent = 'Loading hand model…';
    setGlobalStatus('Loading hand model…', false);

    const vision = await import(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs'
    );
    const { FilesetResolver, GestureRecognizer } = vision;
    const fileset = await FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
    );

    const modelUrl =
      'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

    try {
      gestureRecognizer = await GestureRecognizer.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1
      });
    } catch {
      // Fallback to CPU if WebGL/GPU delegate is unavailable on this laptop
      gestureRecognizer = await GestureRecognizer.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1
      });
    }

    return gestureRecognizer;
  }

  function processDetection(word, now) {
    if (!word) {
      candidateWord = null;
      candidateSince = 0;
      currentWordEl.textContent = '—';
      holdFillEl.style.width = '0%';
      return;
    }

    currentWordEl.textContent = word;

    if (word !== candidateWord) {
      candidateWord = word;
      candidateSince = now;
      holdFillEl.style.width = '0%';
      return;
    }

    const elapsed = now - candidateSince;
    const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
    holdFillEl.style.width = `${pct}%`;

    // Accept the sign once held steady for 0.6s (with a brief cooldown before repeating the same word)
    if (elapsed >= HOLD_DURATION_MS) {
      const sameAsLast = word === lastAcceptedWord && now - lastAcceptedTime < 1400;
      if (!sameAsLast) {
        sentenceWords.push(word);
        renderSentence();
        lastAcceptedWord = word;
        lastAcceptedTime = now;
      }
      // Reset hold bar so the user clearly sees when the sign registered
      candidateSince = now + 400;
      holdFillEl.style.width = '100%';
    }
  }

  function detectionLoop() {
    if (!stream || !gestureRecognizer) return;

    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
      lastVideoTime = video.currentTime;
      const now = performance.now();
      const result = gestureRecognizer.recognizeForVideo(video, now);
      const hands = result?.landmarks || [];

      drawHandOverlay(hands);

      if (hands.length > 0) {
        latestNormalizedLandmarks = normalizeLandmarks(hands[0]);

        // Record sample if user is holding "Hold to Record Samples"
        if (isRecordingTeach && recordedSamples.length < TARGET_SAMPLES) {
          recordedSamples.push(latestNormalizedLandmarks);
          teachStatusEl.textContent = `Recorded ${recordedSamples.length} / ${TARGET_SAMPLES} samples`;
          if (recordedSamples.length >= TARGET_SAMPLES) {
            finishTeachingRecording();
          }
        }

        // Check taught signs first, then built-in gestures
        let detected = matchCustomSign(latestNormalizedLandmarks);
        if (!detected) {
          const gestureName = result?.gestures?.[0]?.[0]?.categoryName;
          if (gestureName && BUILTIN_GESTURE_WORDS[gestureName]) {
            detected = BUILTIN_GESTURE_WORDS[gestureName];
          }
        }
        processDetection(detected, now);
      } else {
        latestNormalizedLandmarks = null;
        processDetection(null, now);
      }
    }

    rafId = requestAnimationFrame(detectionLoop);
  }

  function stopSignCamera() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    stopStreamTracks(stream);
    stream = null;
    video.srcObject = null;
    placeholder.hidden = false;
    const ctx = overlay.getContext('2d');
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    cameraLabel.textContent = 'Start Sign Camera';
    statusEl.textContent = 'Camera off';
    currentWordEl.textContent = '—';
    holdFillEl.style.width = '0%';
    setGlobalStatus('Camera off', false);
  }

  async function toggleSignCamera() {
    if (stream) {
      stopSignCamera();
      return;
    }

    try {
      await ensureModelLoaded();
      statusEl.textContent = 'Starting camera…';
      stream = await getMediaStreamSafe({ video: true });
      video.srcObject = stream;
      await video.play();
      placeholder.hidden = true;
      cameraLabel.textContent = 'Stop Sign Camera';
      statusEl.textContent = 'Sign camera active';
      setGlobalStatus('Sign camera active', false);
      lastVideoTime = -1;
      detectionLoop();
    } catch (err) {
      stopSignCamera();
      if (isMediaHardwareError(err)) {
        showToast(getFriendlyMediaError(err, 'Camera'));
        statusEl.textContent = 'Camera blocked or unavailable';
      } else {
        showToast(`Could not load MediaPipe hand model: ${err?.message || 'Check internet for CDN.'}`);
        statusEl.textContent = 'Hand model failed to load';
      }
    }
  }

  async function refreshTaughtSigns() {
    try {
      const data = await api.getSigns();
      taughtSigns = data.signs || [];
      renderTaughtSigns();
      if (typeof onSignsChanged === 'function') {
        onSignsChanged(taughtSigns);
      }
    } catch {
      taughtListEl.innerHTML = '<li class="helper-text">Could not load taught signs.</li>';
    }
  }

  function renderTaughtSigns() {
    taughtListEl.innerHTML = '';
    if (taughtSigns.length === 0) {
      const li = document.createElement('li');
      li.className = 'helper-text';
      li.textContent = 'No taught signs saved yet.';
      taughtListEl.appendChild(li);
      return;
    }

    taughtSigns.forEach((sign) => {
      const li = document.createElement('li');
      li.className = 'saved-item';
      const top = document.createElement('div');
      top.className = 'phrase-item-top';

      const name = document.createElement('strong');
      name.textContent = sign.word;

      const count = document.createElement('span');
      count.className = 'helper-text';
      count.textContent = `${sign.samples?.length || 0} samples`;

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-quiet btn-xs';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        try {
          await api.deleteSign(sign.word);
          await refreshTaughtSigns();
          showToast(`Deleted sign "${sign.word}"`);
        } catch (err) {
          showToast(err.message);
        }
      });

      top.append(name, count);
      li.append(top, delBtn);
      taughtListEl.appendChild(li);
    });
  }

  async function finishTeachingRecording() {
    if (!isRecordingTeach) return;
    isRecordingTeach = false;
    const word = teachWordInput.value.trim();
    const captured = [...recordedSamples];

    if (!word) {
      teachStatusEl.textContent = 'Type a word first, then hold to record.';
      return;
    }
    if (captured.length < 3) {
      teachStatusEl.textContent = `Only ${captured.length} sample(s) captured. Hold slightly longer with hand visible.`;
      return;
    }

    try {
      await api.saveSign(word, captured);
      teachStatusEl.textContent = `Saved "${word}" (${captured.length} samples)`;
      teachWordInput.value = '';
      await refreshTaughtSigns();
      showToast(`Saved sign "${word}"`);
    } catch (err) {
      teachStatusEl.textContent = err.message;
      showToast(err.message);
    }
  }

  function startTeachingRecording(event) {
    if (event.type === 'keydown' && event.key !== ' ' && event.key !== 'Enter') return;
    if (event.type === 'keydown') event.preventDefault();

    if (!stream) {
      showToast('Start the Sign Camera first so I can see your hand.');
      return;
    }
    if (!teachWordInput.value.trim()) {
      showToast('Type a word for the sign first.');
      teachWordInput.focus();
      return;
    }

    recordedSamples = [];
    isRecordingTeach = true;
    teachStatusEl.textContent = 'Recording… keep holding your hand steady';
  }

  cameraBtn.addEventListener('click', toggleSignCamera);
  teachRecordBtn.addEventListener('pointerdown', startTeachingRecording);
  teachRecordBtn.addEventListener('pointerup', finishTeachingRecording);
  teachRecordBtn.addEventListener('pointerleave', finishTeachingRecording);
  teachRecordBtn.addEventListener('pointercancel', finishTeachingRecording);
  teachRecordBtn.addEventListener('keydown', startTeachingRecording);
  teachRecordBtn.addEventListener('keyup', finishTeachingRecording);

  speakBtn.addEventListener('click', () => {
    if (sentenceWords.length === 0) {
      showToast('Sign a word first to build a sentence.');
      return;
    }
    try {
      speakText(sentenceWords.join(' '));
    } catch (err) {
      showToast(err.message);
    }
  });

  undoBtn.addEventListener('click', () => {
    sentenceWords.pop();
    renderSentence();
  });

  clearBtn.addEventListener('click', () => {
    sentenceWords = [];
    renderSentence();
  });

  registerStopper('sign', stopSignCamera);
  renderSentence();
  refreshTaughtSigns();

  return {
    prefillTeachWord(word) {
      teachWordInput.value = word;
      teachWordInput.focus();
    },
    refreshTaughtSigns
  };
}
