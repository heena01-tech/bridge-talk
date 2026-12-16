/**
 * textToSign.js — Feature 5: Text to Sign
 *
 * Looks up each word in the user's taught signs library and replays the saved
 * normalized hand landmarks as an animated hand skeleton on a canvas.
 * For words not yet taught, displays a friendly "Teach this sign" button.
 */

import { api } from './api.js';
import { HAND_CONNECTIONS } from './sign.js';

export function initTextToSign({ showToast, registerStopper, onJumpToTeach }) {
  const input = document.getElementById('t2s-input');
  const playBtn = document.getElementById('t2s-play-btn');
  const stopBtn = document.getElementById('t2s-stop-btn');
  const canvas = document.getElementById('t2s-canvas');
  const nowPlayingEl = document.getElementById('t2s-now-playing');
  const tokensListEl = document.getElementById('t2s-word-tokens');
  const statusEl = document.getElementById('t2s-status');

  const ctx = canvas.getContext('2d');
  let taughtMap = new Map();
  let animRaf = null;
  let isPlaying = false;

  function drawEmptyCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink-muted') || '#585046';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Taught hand skeleton replays here', canvas.width / 2, canvas.height / 2);
  }

  function drawNormalizedHand(sample, progressLabel = '') {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!sample || sample.length !== 21) return;

    // Fit normalized landmarks nicely inside the canvas
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of sample) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }

    const span = Math.max(maxX - minX, maxY - minY, 0.5);
    const drawSize = Math.min(canvas.width, canvas.height) * 0.62;
    const cx = canvas.width / 2;
    const cy = canvas.height / 2 + 12;
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;

    const toCanvas = (pt) => ({
      x: cx + ((pt.x - midX) / span) * drawSize,
      y: cy + ((pt.y - midY) / span) * drawSize
    });

    const primaryColor = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#2F4A3C';
    const accentColor = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#C4572F';

    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
      const a = toCanvas(sample[aIdx]);
      const b = toCanvas(sample[bIdx]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    ctx.fillStyle = accentColor;
    sample.forEach((pt, idx) => {
      const p = toCanvas(pt);
      ctx.beginPath();
      ctx.arc(p.x, p.y, idx === 0 ? 7 : 5, 0, Math.PI * 2);
      ctx.fill();
    });

    if (progressLabel) {
      ctx.fillStyle = primaryColor;
      ctx.font = 'bold 14px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(progressLabel, 14, 24);
    }
  }

  function stopPlayback() {
    isPlaying = false;
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = null;
    }
    statusEl.textContent = 'Ready to replay taught signs';
  }

  function tokenizeSentence(text) {
    return text
      .trim()
      .split(/\s+/)
      .map((raw) => raw.replace(/^[^\w]+|[^\w]+$/g, ''))
      .filter(Boolean);
  }

  function renderTokens(words) {
    tokensListEl.innerHTML = '';
    if (words.length === 0) {
      tokensListEl.innerHTML = '<p class="helper-text">Type words to check which signs are in your library.</p>';
      return;
    }

    words.forEach((word) => {
      const sign = taughtMap.get(word.toLowerCase());
      const row = document.createElement('div');
      row.className = 'word-token-row';

      const label = document.createElement('strong');
      label.textContent = word;

      if (sign) {
        const ok = document.createElement('span');
        ok.className = 'badge badge-green';
        ok.textContent = 'Ready';
        row.append(label, ok);
      } else {
        const teachBtn = document.createElement('button');
        teachBtn.type = 'button';
        teachBtn.className = 'btn btn-secondary btn-xs';
        teachBtn.textContent = 'Teach this sign';
        teachBtn.addEventListener('click', () => {
          stopPlayback();
          onJumpToTeach(word);
        });
        row.append(label, teachBtn);
      }

      tokensListEl.appendChild(row);
    });
  }

  function playSentence() {
    stopPlayback();
    const words = tokenizeSentence(input.value);
    renderTokens(words);

    if (words.length === 0) {
      showToast('Enter a word or sentence first.');
      input.focus();
      return;
    }

    const playable = words
      .map((w) => ({ word: w, sign: taughtMap.get(w.toLowerCase()) || null }))
      .filter((item) => item.sign && item.sign.samples?.length > 0);

    if (playable.length === 0) {
      nowPlayingEl.textContent = 'None of these words are taught yet — click "Teach this sign".';
      statusEl.textContent = 'No matching signs';
      return;
    }

    isPlaying = true;
    statusEl.textContent = 'Playing taught signs…';

    let wordIdx = 0;
    let sampleIdx = 0;
    let lastStepTime = performance.now();
    const frameIntervalMs = 70; // ~14 fps smooth playback across recorded samples

    const step = (now) => {
      if (!isPlaying) return;
      const current = playable[wordIdx];
      const samples = current.sign.samples;

      if (now - lastStepTime >= frameIntervalMs) {
        lastStepTime = now;
        nowPlayingEl.textContent = `Signing: "${current.word}"`;
        drawNormalizedHand(samples[sampleIdx], `${current.word} (${sampleIdx + 1}/${samples.length})`);
        sampleIdx += 1;

        if (sampleIdx >= samples.length) {
          sampleIdx = 0;
          wordIdx += 1;
          if (wordIdx >= playable.length) {
            isPlaying = false;
            statusEl.textContent = 'Finished playback';
            nowPlayingEl.textContent = 'Playback complete.';
            return;
          }
          // Brief pause between words
          lastStepTime = now + 350;
        }
      }

      animRaf = requestAnimationFrame(step);
    };

    animRaf = requestAnimationFrame(step);
  }

  function updateLibrary(signs) {
    taughtMap = new Map();
    (signs || []).forEach((s) => {
      taughtMap.set(s.word.toLowerCase(), s);
    });
    renderTokens(tokenizeSentence(input.value));
  }

  async function refreshLibrary() {
    try {
      const data = await api.getSigns();
      updateLibrary(data.signs || []);
    } catch {
      // Ignore silent background refresh errors
    }
  }

  input.addEventListener('input', () => {
    renderTokens(tokenizeSentence(input.value));
  });
  playBtn.addEventListener('click', playSentence);
  stopBtn.addEventListener('click', stopPlayback);

  registerStopper('text-to-sign', stopPlayback);
  drawEmptyCanvas();
  refreshLibrary();

  return { updateLibrary };
}
