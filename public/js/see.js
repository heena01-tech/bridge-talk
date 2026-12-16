/**
 * see.js — Feature 6: See (OCR Text Reader for Blind Users)
 *
 * Uses laptop camera capture OR image file upload + Tesseract.js (CDN)
 * to extract printed text and read it aloud with voice-first feedback
 * and full aria-live screen-reader support.
 */

import { speakText } from './speak.js';
import { getFriendlyMediaError, getSelectedVideoConstraints, stopStreamTracks } from './devices.js';

let tesseractLoadPromise = null;

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;

  tesseractLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.async = true;
    script.onload = () => {
      if (window.Tesseract) resolve(window.Tesseract);
      else reject(new Error('Tesseract loaded but global object is missing.'));
    };
    script.onerror = () => reject(new Error('Could not load Tesseract OCR from CDN.'));
    document.head.appendChild(script);
  });

  return tesseractLoadPromise;
}

export function initSee({ setGlobalStatus, showToast, registerStopper }) {
  const captureReadBtn = document.getElementById('see-capture-read-btn');
  const camToggleBtn = document.getElementById('see-camera-toggle-btn');
  const uploadInput = document.getElementById('see-upload-input');
  const voiceGuideBtn = document.getElementById('see-voice-guide-btn');
  const statusEl = document.getElementById('see-status');

  const video = document.getElementById('see-video');
  const previewImg = document.getElementById('see-preview-img');
  const captureCanvas = document.getElementById('see-capture-canvas');
  const placeholder = document.getElementById('see-placeholder');

  const resultBox = document.getElementById('see-result-text');
  const readAgainBtn = document.getElementById('see-read-again-btn');
  const stopSpeechBtn = document.getElementById('see-stop-speech-btn');
  const copyBtn = document.getElementById('see-copy-btn');

  let stream = null;
  let lastExtractedText = '';

  function announce(msg) {
    statusEl.textContent = msg;
    try {
      speakText(msg, { rate: 1.0 });
    } catch {
      // Ignore if speech synthesis is unavailable
    }
  }

  function stopSeeCamera() {
    stopStreamTracks(stream);
    stream = null;
    video.srcObject = null;
    camToggleBtn.textContent = 'Start Camera';
    if (previewImg.hidden) {
      placeholder.hidden = false;
    }
    statusEl.textContent = 'Camera off';
    setGlobalStatus('Camera off', false);
  }

  async function toggleSeeCamera() {
    if (stream) {
      stopSeeCamera();
      return;
    }

    try {
      previewImg.hidden = true;
      stream = await navigator.mediaDevices.getUserMedia({
        video: getSelectedVideoConstraints()
      });
      video.srcObject = stream;
      await video.play();
      placeholder.hidden = true;
      camToggleBtn.textContent = 'Stop Camera';
      announce('Camera ready. Point at text and press Capture and Read Aloud.');
      setGlobalStatus('Reader camera active', false);
    } catch (err) {
      stopSeeCamera();
      const friendly = getFriendlyMediaError(err, 'Camera');
      statusEl.textContent = 'Camera unavailable';
      showToast(friendly);
      announce(friendly);
    }
  }

  async function runOcrOnSource(imageSource) {
    statusEl.textContent = 'Loading text reader…';
    resultBox.textContent = 'Reading image… please wait.';
    try {
      speakText('Reading text from image, please wait.');
    } catch {
      // Ignore
    }

    try {
      const Tesseract = await loadTesseract();
      const result = await Tesseract.recognize(imageSource, 'eng', {
        logger: (info) => {
          if (info?.status === 'recognizing text') {
            const pct = Math.round((info.progress || 0) * 100);
            statusEl.textContent = `Reading text… ${pct}%`;
          }
        }
      });

      const cleaned = (result?.data?.text || '').trim();
      if (!cleaned) {
        lastExtractedText = '';
        resultBox.textContent = 'No readable text was found. Try brighter lighting or a closer photo.';
        announce('No readable text found. Try brighter lighting or hold the page closer.');
        return;
      }

      lastExtractedText = cleaned;
      resultBox.textContent = cleaned;
      statusEl.textContent = 'Text read aloud';
      resultBox.focus();
      speakText(cleaned, { rate: 0.98 });
    } catch (err) {
      statusEl.textContent = 'Text reader error';
      resultBox.textContent = err.message || 'Failed to read text.';
      announce('Could not read the image. Check internet connection for Tesseract.');
    }
  }

  async function captureAndRead() {
    // If an uploaded image is shown and camera is off, read the uploaded image.
    if (!stream && !previewImg.hidden && previewImg.src) {
      await runOcrOnSource(previewImg.src);
      return;
    }

    // If camera is not started yet, start it first for a smooth one-button flow.
    if (!stream) {
      await toggleSeeCamera();
      return;
    }

    if (video.readyState < 2) {
      announce('Camera is still warming up. Try again in one second.');
      return;
    }

    captureCanvas.width = video.videoWidth || 640;
    captureCanvas.height = video.videoHeight || 480;
    const ctx = captureCanvas.getContext('2d');
    ctx.drawImage(video, 0, 0, captureCanvas.width, captureCanvas.height);

    const dataUrl = captureCanvas.toDataURL('image/png');
    await runOcrOnSource(dataUrl);
  }

  uploadInput.addEventListener('change', async () => {
    const file = uploadInput.files?.[0];
    if (!file) return;
    stopSeeCamera();

    const reader = new FileReader();
    reader.onload = async () => {
      previewImg.src = reader.result;
      previewImg.hidden = false;
      placeholder.hidden = true;
      await runOcrOnSource(reader.result);
    };
    reader.readAsDataURL(file);
  });

  camToggleBtn.addEventListener('click', toggleSeeCamera);
  captureReadBtn.addEventListener('click', captureAndRead);

  voiceGuideBtn.addEventListener('click', () => {
    announce(
      'See Text Reader. Press Start Camera, hold printed text in front of your laptop, then press Capture and Read Aloud. Or choose Upload Image.'
    );
  });

  readAgainBtn.addEventListener('click', () => {
    if (!lastExtractedText) {
      announce('No text has been read yet.');
      return;
    }
    speakText(lastExtractedText, { rate: 0.98 });
  });

  stopSpeechBtn.addEventListener('click', () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    statusEl.textContent = 'Reading stopped';
  });

  copyBtn.addEventListener('click', async () => {
    if (!lastExtractedText) {
      showToast('No extracted text to copy.');
      return;
    }
    try {
      await navigator.clipboard.writeText(lastExtractedText);
      showToast('Extracted text copied');
    } catch {
      showToast('Copy failed.');
    }
  });

  registerStopper('see', () => {
    stopSeeCamera();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  });
}
