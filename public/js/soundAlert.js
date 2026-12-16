/**
 * soundAlert.js — Feature 8: Sound Alert
 *
 * Uses the laptop microphone via Web Audio AnalyserNode to detect loud sounds
 * (knocks, doorbells, alarms). Triggers the global visual alert banner,
 * vibration (when supported), and a timestamped log entry.
 */

import { getFriendlyMediaError, getSelectedAudioConstraints, stopStreamTracks } from './devices.js';

export function initSoundAlert({ setGlobalStatus, showToast, registerStopper }) {
  const toggleBtn = document.getElementById('sound-alert-toggle-btn');
  const toggleLabel = document.getElementById('sound-alert-toggle-label');
  const statusEl = document.getElementById('sound-alert-status');
  const sensitivitySlider = document.getElementById('sound-sensitivity');
  const sensitivityOut = document.getElementById('sound-sensitivity-out');
  const levelFill = document.getElementById('sound-level-fill');
  const levelPct = document.getElementById('sound-level-pct');
  const thresholdMarker = document.getElementById('sound-threshold-marker');
  const alertLog = document.getElementById('sound-alert-log');

  const banner = document.getElementById('global-sound-banner');
  const bannerDetail = document.getElementById('global-sound-banner-detail');
  const dismissBannerBtn = document.getElementById('dismiss-sound-banner');

  let stream = null;
  let audioCtx = null;
  let rafId = null;
  let lastTriggerTime = 0;

  function getTriggerThresholdPct() {
    // Higher sensitivity slider => lower threshold percentage needed to trigger
    const sens = Number(sensitivitySlider.value);
    return Math.max(8, 100 - sens);
  }

  function updateThresholdMarker() {
    const sens = Number(sensitivitySlider.value);
    sensitivityOut.textContent = String(sens);
    thresholdMarker.style.left = `${getTriggerThresholdPct()}%`;
  }

  function triggerAlert(level) {
    const now = Date.now();
    if (now - lastTriggerTime < 2500) return;
    lastTriggerTime = now;

    const time = new Date().toLocaleTimeString();
    bannerDetail.textContent = `Peak reached ${level}% at ${time}.`;
    banner.hidden = false;

    if (navigator.vibrate) {
      navigator.vibrate([250, 100, 250]);
    }

    const emptyNote = alertLog.querySelector('.empty-note');
    if (emptyNote) emptyNote.remove();

    const li = document.createElement('li');
    li.className = 'saved-item';
    li.innerHTML = `<strong>Loud sound (${level}%)</strong><span class="helper-text">${time}</span>`;
    alertLog.prepend(li);
    while (alertLog.children.length > 15) {
      alertLog.lastElementChild.remove();
    }
  }

  function stopWatch() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    stopStreamTracks(stream);
    stream = null;
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    levelFill.style.width = '0%';
    levelPct.textContent = '0%';
    toggleBtn.classList.remove('is-active-listening');
    toggleLabel.textContent = 'Start Sound Watch';
    statusEl.textContent = 'Sound watch off';
    setGlobalStatus('Mic ready', false);
  }

  async function startWatch() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: getSelectedAudioConstraints()
      });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      toggleBtn.classList.add('is-active-listening');
      toggleLabel.textContent = 'Stop Sound Watch';
      statusEl.textContent = 'Watching room sound…';
      setGlobalStatus('Sound watch active', true);

      const monitor = () => {
        if (!stream) return;
        analyser.getByteTimeDomainData(buffer);
        let peak = 0;
        for (let i = 0; i < buffer.length; i++) {
          const dev = Math.abs(buffer[i] - 128) / 128;
          if (dev > peak) peak = dev;
        }
        const pct = Math.min(100, Math.round(peak * 145));
        levelFill.style.width = `${pct}%`;
        levelPct.textContent = `${pct}%`;

        if (pct >= getTriggerThresholdPct()) {
          triggerAlert(pct);
        }

        rafId = requestAnimationFrame(monitor);
      };
      monitor();
    } catch (err) {
      stopWatch();
      const friendly = getFriendlyMediaError(err, 'Microphone');
      statusEl.textContent = 'Microphone blocked';
      showToast(friendly);
    }
  }

  toggleBtn.addEventListener('click', () => {
    if (stream) stopWatch();
    else startWatch();
  });

  sensitivitySlider.addEventListener('input', updateThresholdMarker);
  dismissBannerBtn.addEventListener('click', () => {
    banner.hidden = true;
  });

  alertLog.innerHTML = '<li class="helper-text empty-note">No loud sounds detected yet.</li>';
  updateThresholdMarker();
  registerStopper('sound-alert', stopWatch);
}
