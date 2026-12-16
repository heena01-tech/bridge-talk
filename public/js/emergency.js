/**
 * emergency.js — Feature 7: Emergency Cards, 2-Second Hold SOS Alarm & Medical ID QR
 *
 * Includes:
 * - Six emergency cards opening a flashing spoken modal (repeats every 7 seconds;
 *   respects prefers-reduced-motion via CSS).
 * - 2-second hold SOS button triggering a Web Audio API siren + shareable GPS message.
 * - Medical ID form saved in /data/medical.json and rendered as a scannable QR code.
 */

import { api } from './api.js';
import { speakText } from './speak.js';

export function initEmergency({ showToast, registerStopper }) {
  const emergencyCards = document.querySelectorAll('.emergency-card');
  const modal = document.getElementById('emergency-modal');
  const modalTitle = document.getElementById('emergency-modal-title');
  const modalSpeech = document.getElementById('emergency-modal-speech');
  const modalSpeakNow = document.getElementById('emergency-modal-speak-now');
  const modalClose = document.getElementById('emergency-modal-close');

  const sosBtn = document.getElementById('sos-hold-btn');
  const sosProgress = document.getElementById('sos-progress-bar');
  const sosStopBtn = document.getElementById('sos-stop-btn');
  const sosGpsBox = document.getElementById('sos-gps-box');
  const sosGpsMessage = document.getElementById('sos-gps-message');
  const sosCopyBtn = document.getElementById('sos-copy-gps-btn');
  const statusEl = document.getElementById('emergency-status');

  const medForm = document.getElementById('medical-form');
  const medFields = {
    fullName: document.getElementById('med-name'),
    bloodType: document.getElementById('med-blood'),
    allergies: document.getElementById('med-allergies'),
    medications: document.getElementById('med-meds'),
    conditions: document.getElementById('med-conditions'),
    emergencyContactName: document.getElementById('med-contact-name'),
    emergencyContactPhone: document.getElementById('med-contact-phone'),
    notes: document.getElementById('med-notes')
  };
  const qrCanvas = document.getElementById('medical-qr-canvas');
  const qrCaption = document.getElementById('medical-qr-caption');

  let repeatTimer = null;
  let activeSpeechMessage = '';
  let holdTimer = null;
  let holdAnimFrame = null;
  let holdStart = 0;

  // Web Audio siren state
  let sirenCtx = null;
  let sirenInterval = null;
  let sirenOsc = null;

  function speakEmergencyMessage() {
    if (!activeSpeechMessage) return;
    try {
      speakText(activeSpeechMessage, { rate: 0.95, pitch: 1.0 });
    } catch {
      // Ignore if speechSynthesis is unsupported
    }
  }

  function closeEmergencyModal() {
    modal.hidden = true;
    activeSpeechMessage = '';
    if (repeatTimer) {
      clearInterval(repeatTimer);
      repeatTimer = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  function openEmergencyModal(title, speech) {
    closeEmergencyModal();
    activeSpeechMessage = speech;
    modalTitle.textContent = title;
    modalSpeech.textContent = speech;
    modal.hidden = false;
    modalClose.focus();

    speakEmergencyMessage();
    repeatTimer = setInterval(speakEmergencyMessage, 7000);
  }

  emergencyCards.forEach((card) => {
    card.addEventListener('click', () => {
      const title = card.getAttribute('data-emergency-title') || 'Emergency';
      const speech = card.getAttribute('data-emergency-speech') || title;
      openEmergencyModal(title, speech);
    });
  });

  modalSpeakNow.addEventListener('click', speakEmergencyMessage);
  modalClose.addEventListener('click', closeEmergencyModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeEmergencyModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) {
      closeEmergencyModal();
    }
  });

  // -------------------------------------------------------------------------
  // SOS Alarm (Hold 2 seconds) + GPS shareable link
  // -------------------------------------------------------------------------
  function stopSiren() {
    if (sirenInterval) {
      clearInterval(sirenInterval);
      sirenInterval = null;
    }
    if (sirenOsc) {
      try {
        sirenOsc.stop();
      } catch {
        // Ignore stop errors
      }
      sirenOsc = null;
    }
    if (sirenCtx) {
      sirenCtx.close().catch(() => {});
      sirenCtx = null;
    }
    sosStopBtn.hidden = true;
    statusEl.textContent = 'Emergency tools ready';
  }

  function startSiren() {
    stopSiren();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      sirenCtx = new AudioCtx();
      sirenOsc = sirenCtx.createOscillator();
      const gain = sirenCtx.createGain();
      sirenOsc.type = 'sawtooth';
      sirenOsc.frequency.value = 780;
      gain.gain.value = 0.28;
      sirenOsc.connect(gain);
      gain.connect(sirenCtx.destination);
      sirenOsc.start();

      let high = true;
      sirenInterval = setInterval(() => {
        if (!sirenOsc || !sirenCtx) return;
        high = !high;
        sirenOsc.frequency.setValueAtTime(high ? 960 : 620, sirenCtx.currentTime);
      }, 360);

      sosStopBtn.hidden = false;
      statusEl.textContent = 'SOS ALARM ACTIVE';
    } catch {
      showToast('Could not play siren audio.');
    }
  }

  function triggerSOS() {
    startSiren();
    if (navigator.vibrate) {
      navigator.vibrate([400, 150, 400, 150, 400]);
    }
    sosGpsBox.hidden = false;
    sosGpsMessage.textContent = 'EMERGENCY! I need help. Finding GPS coordinates…';

    if (!navigator.geolocation) {
      sosGpsMessage.textContent =
        'EMERGENCY! I need immediate help. (GPS location is not available in this browser.)';
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        sosGpsMessage.textContent =
          `EMERGENCY! I need help. My location: https://maps.google.com/?q=${lat},${lng}`;
      },
      () => {
        sosGpsMessage.textContent =
          'EMERGENCY! I need immediate help. (Location permission was denied or unavailable.)';
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }

  function cancelHold() {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    if (holdAnimFrame) {
      cancelAnimationFrame(holdAnimFrame);
      holdAnimFrame = null;
    }
    sosProgress.style.width = '0%';
  }

  function beginHold(event) {
    // Allow left mouse button, touch, or Space/Enter keydown
    if (event.type === 'keydown' && event.key !== ' ' && event.key !== 'Enter') return;
    if (event.type === 'keydown') event.preventDefault();
    if (holdTimer) return;

    holdStart = performance.now();
    const duration = 2000;

    const animate = (now) => {
      const pct = Math.min(100, ((now - holdStart) / duration) * 100);
      sosProgress.style.width = `${pct}%`;
      if (pct < 100 && holdTimer) {
        holdAnimFrame = requestAnimationFrame(animate);
      }
    };

    holdTimer = setTimeout(() => {
      cancelHold();
      triggerSOS();
    }, duration);

    holdAnimFrame = requestAnimationFrame(animate);
  }

  sosBtn.addEventListener('pointerdown', beginHold);
  sosBtn.addEventListener('pointerup', cancelHold);
  sosBtn.addEventListener('pointerleave', cancelHold);
  sosBtn.addEventListener('pointercancel', cancelHold);
  sosBtn.addEventListener('keydown', beginHold);
  sosBtn.addEventListener('keyup', cancelHold);
  sosStopBtn.addEventListener('click', stopSiren);

  sosCopyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(sosGpsMessage.textContent);
      showToast('SOS message copied');
    } catch {
      showToast('Copy failed — select the message text directly.');
    }
  });

  // -------------------------------------------------------------------------
  // Medical ID & QR Code
  // -------------------------------------------------------------------------
  function buildMedicalQrPayload(data) {
    const lines = [
      'BRIDGETALK MEDICAL ID',
      data.fullName ? `Name: ${data.fullName}` : '',
      data.bloodType ? `Blood: ${data.bloodType}` : '',
      data.allergies ? `Allergies: ${data.allergies}` : '',
      data.medications ? `Meds: ${data.medications}` : '',
      data.conditions ? `Conditions: ${data.conditions}` : '',
      data.emergencyContactName || data.emergencyContactPhone
        ? `Emergency Contact: ${data.emergencyContactName} ${data.emergencyContactPhone}`.trim()
        : '',
      data.notes ? `Notes: ${data.notes}` : ''
    ].filter(Boolean);

    return lines.length > 1 ? lines.join('\n') : 'BridgeTalk Medical ID (Not filled in yet)';
  }

  async function renderMedicalQr(data) {
    const payload = buildMedicalQrPayload(data);
    if (window.QRCode?.toCanvas) {
      try {
        await window.QRCode.toCanvas(qrCanvas, payload, {
          width: 220,
          margin: 2,
          color: { dark: '#231F1B', light: '#FFFFFF' }
        });
        qrCaption.textContent = data.fullName
          ? `QR ready for ${data.fullName}`
          : 'Medical ID QR updated';
        return;
      } catch {
        // Fall through to offline canvas message
      }
    }

    const ctx = qrCanvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, qrCanvas.width, qrCanvas.height);
    ctx.fillStyle = '#231F1B';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('QR library unavailable', qrCanvas.width / 2, 100);
    ctx.fillText('(Check internet for CDN)', qrCanvas.width / 2, 124);
    qrCaption.textContent = 'Medical ID saved locally; QR library needs CDN access.';
  }

  async function loadMedicalId() {
    try {
      const res = await api.getMedical();
      const medical = res.medical || {};
      Object.entries(medFields).forEach(([key, input]) => {
        if (input) input.value = medical[key] || '';
      });
      await renderMedicalQr(medical);
    } catch {
      qrCaption.textContent = 'Could not load Medical ID.';
    }
  }

  medForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = {};
    Object.entries(medFields).forEach(([key, input]) => {
      payload[key] = input.value.trim();
    });

    try {
      const res = await api.saveMedical(payload);
      await renderMedicalQr(res.medical || payload);
      showToast('Medical ID saved & QR updated');
    } catch (err) {
      showToast(err.message);
    }
  });

  registerStopper('emergency', () => {
    cancelHold();
    stopSiren();
    closeEmergencyModal();
  });

  // Load Medical ID once DOM + deferred qrcode script are ready
  window.addEventListener('load', loadMedicalId, { once: true });
  loadMedicalId();
}
