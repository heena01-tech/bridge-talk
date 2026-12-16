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

  const sosShareLocationBtn = document.getElementById('sos-share-location-btn');
  const sosBtn = document.getElementById('sos-hold-btn');
  const sosProgress = document.getElementById('sos-progress-bar');
  const sosStopBtn = document.getElementById('sos-stop-btn');
  const sosGpsBox = document.getElementById('sos-gps-box');
  const sosGpsMessage = document.getElementById('sos-gps-message');
  const sosCopyBtn = document.getElementById('sos-copy-gps-btn');
  const sosDeviceShareBtn = document.getElementById('sos-device-share-btn');
  const sosContactsList = document.getElementById('sos-contacts-share-list');
  const sosConfirmBox = document.getElementById('sos-send-confirm');
  const sosConfirmText = document.getElementById('sos-confirm-text');
  const sosConfirmLink = document.getElementById('sos-confirm-link');
  const sosConfirmCancel = document.getElementById('sos-confirm-cancel');
  const statusEl = document.getElementById('emergency-status');

  const medForm = document.getElementById('medical-form');
  const medFields = {
    fullName: document.getElementById('med-name'),
    dateOfBirth: document.getElementById('med-dob'),
    preferredLanguage: document.getElementById('med-language'),
    accessibilityNeeds: document.getElementById('med-accessibility'),
    homeAddress: document.getElementById('med-address'),
    bloodType: document.getElementById('med-blood'),
    allergies: document.getElementById('med-allergies'),
    medications: document.getElementById('med-meds'),
    conditions: document.getElementById('med-conditions'),
    emergencyContactName: document.getElementById('med-contact-name'),
    emergencyContactPhone: document.getElementById('med-contact-phone'),
    secondaryContactName: document.getElementById('med-contact2-name'),
    secondaryContactPhone: document.getElementById('med-contact2-phone'),
    notes: document.getElementById('med-notes')
  };
  const includePersonalQrBox = document.getElementById('med-include-personal-qr');
  const qrCanvas = document.getElementById('medical-qr-canvas');
  const qrCaption = document.getElementById('medical-qr-caption');

  let repeatTimer = null;
  let activeSpeechMessage = '';
  let holdTimer = null;
  let holdAnimFrame = null;
  let holdStart = 0;
  let currentLocationMessage = '';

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

  function collectMedicalFormData() {
    const payload = {};
    Object.entries(medFields).forEach(([key, input]) => {
      payload[key] = input ? input.value.trim() : '';
    });
    payload.includePersonalInQr = Boolean(includePersonalQrBox?.checked);
    return payload;
  }

  function getRegisteredContacts(data = collectMedicalFormData()) {
    const list = [];
    if (data.emergencyContactPhone) {
      list.push({
        label: 'Primary Contact',
        name: data.emergencyContactName || 'Primary Emergency Contact',
        phone: data.emergencyContactPhone
      });
    }
    if (data.secondaryContactPhone) {
      list.push({
        label: 'Secondary Contact',
        name: data.secondaryContactName || 'Secondary Emergency Contact',
        phone: data.secondaryContactPhone
      });
    }
    return list;
  }

  function sanitizePhoneForSms(phone) {
    return String(phone || '').replace(/[^\d+]/g, '');
  }

  function sanitizePhoneForWhatsApp(phone) {
    return String(phone || '').replace(/\D/g, '');
  }

  function hideSendConfirm() {
    sosConfirmBox.hidden = true;
    sosConfirmText.textContent = '';
    sosConfirmLink.setAttribute('href', '#');
  }

  function openSendConfirm(channel, contact, href) {
    sosConfirmText.textContent =
      `Confirm opening ${channel} to send your current location message to ${contact.name} (${contact.phone})?`;
    sosConfirmLink.setAttribute('href', href);
    sosConfirmBox.hidden = false;
    sosConfirmLink.focus();
  }

  function renderContactShareCards() {
    const contacts = getRegisteredContacts();
    sosContactsList.innerHTML = '';
    hideSendConfirm();

    if (contacts.length === 0) {
      const note = document.createElement('p');
      note.className = 'helper-text';
      note.textContent =
        'No emergency contact phone numbers saved yet. Add a Primary or Secondary contact in Medical ID below to message or call them.';
      sosContactsList.appendChild(note);
      return;
    }

    contacts.forEach((contact) => {
      const card = document.createElement('div');
      card.className = 'sos-contact-card';

      const heading = document.createElement('p');
      const strong = document.createElement('strong');
      strong.textContent = `${contact.label}: ${contact.name}`;
      heading.appendChild(strong);

      const phoneLine = document.createElement('p');
      phoneLine.className = 'helper-text';
      phoneLine.textContent = contact.phone;

      const actions = document.createElement('div');
      actions.className = 'action-row';

      const smsPhone = sanitizePhoneForSms(contact.phone);
      const waDigits = sanitizePhoneForWhatsApp(contact.phone);
      const encodedMsg = encodeURIComponent(currentLocationMessage);

      const smsBtn = document.createElement('button');
      smsBtn.type = 'button';
      smsBtn.className = 'btn btn-outline btn-xs';
      smsBtn.textContent = 'Send SMS';
      smsBtn.disabled = !smsPhone;
      smsBtn.addEventListener('click', () => {
        openSendConfirm('SMS', contact, `sms:${smsPhone}?body=${encodedMsg}`);
      });

      const waBtn = document.createElement('button');
      waBtn.type = 'button';
      waBtn.className = 'btn btn-outline btn-xs';
      waBtn.textContent = 'WhatsApp';
      waBtn.disabled = !waDigits;
      waBtn.addEventListener('click', () => {
        openSendConfirm('WhatsApp', contact, `https://wa.me/${waDigits}?text=${encodedMsg}`);
      });

      const callLink = document.createElement('a');
      callLink.className = 'btn btn-quiet btn-xs';
      callLink.textContent = 'Call';
      callLink.href = smsPhone ? `tel:${smsPhone}` : '#';

      actions.append(smsBtn, waBtn, callLink);
      card.append(heading, phoneLine, actions);
      sosContactsList.appendChild(card);
    });
  }

  function setLocationMessage(text) {
    currentLocationMessage = text;
    sosGpsMessage.textContent = text;
    renderContactShareCards();
  }

  function requestCurrentLocation({ isSos = false } = {}) {
    const data = collectMedicalFormData();
    const who = data.fullName ? `${data.fullName}: ` : '';
    const prefix = isSos
      ? `EMERGENCY! ${who}I need help.`
      : `${who}Here is my current location.`;

    sosGpsBox.hidden = false;
    setLocationMessage(`${prefix} Finding current GPS coordinates…`);

    if (!navigator.geolocation) {
      setLocationMessage(`${prefix} (GPS location is not available in this browser.)`);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setLocationMessage(`${prefix} My current location: https://maps.google.com/?q=${lat},${lng}`);
      },
      () => {
        setLocationMessage(`${prefix} (Location permission was denied or unavailable.)`);
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }

  function triggerSOS() {
    startSiren();
    if (navigator.vibrate) {
      navigator.vibrate([400, 150, 400, 150, 400]);
    }
    requestCurrentLocation({ isSos: true });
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

  sosShareLocationBtn.addEventListener('click', () => requestCurrentLocation({ isSos: false }));
  sosBtn.addEventListener('pointerdown', beginHold);
  sosBtn.addEventListener('pointerup', cancelHold);
  sosBtn.addEventListener('pointerleave', cancelHold);
  sosBtn.addEventListener('pointercancel', cancelHold);
  sosBtn.addEventListener('keydown', beginHold);
  sosBtn.addEventListener('keyup', cancelHold);
  sosStopBtn.addEventListener('click', stopSiren);

  sosCopyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(currentLocationMessage || sosGpsMessage.textContent);
      showToast('Location message copied');
    } catch {
      showToast('Copy failed — select the message text directly.');
    }
  });

  sosDeviceShareBtn.addEventListener('click', async () => {
    const text = currentLocationMessage || sosGpsMessage.textContent;
    if (!text) return;
    if (!navigator.share) {
      showToast('Device Share is not supported in this browser — use Copy or SMS/WhatsApp.');
      return;
    }
    try {
      await navigator.share({
        title: 'BridgeTalk Emergency Location',
        text
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        showToast('Could not open device share sheet.');
      }
    }
  });

  sosConfirmLink.addEventListener('click', () => {
    setTimeout(hideSendConfirm, 200);
  });
  sosConfirmCancel.addEventListener('click', hideSendConfirm);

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
    ];

    // Only include additional personal details in the QR payload when explicitly opted in.
    if (data.includePersonalInQr) {
      if (data.dateOfBirth) lines.push(`DOB/Age: ${data.dateOfBirth}`);
      if (data.preferredLanguage) lines.push(`Language: ${data.preferredLanguage}`);
      if (data.accessibilityNeeds) lines.push(`Accessibility: ${data.accessibilityNeeds}`);
      if (data.homeAddress) lines.push(`Address: ${data.homeAddress}`);
      if (data.secondaryContactName || data.secondaryContactPhone) {
        lines.push(
          `Secondary Contact: ${data.secondaryContactName || ''} ${data.secondaryContactPhone || ''}`.trim()
        );
      }
    }

    const filtered = lines.filter(Boolean);
    return filtered.length > 1 ? filtered.join('\n') : 'BridgeTalk Medical ID (Not filled in yet)';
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
        const suffix = data.includePersonalInQr ? ' (includes personal details)' : '';
        qrCaption.textContent = data.fullName
          ? `QR ready for ${data.fullName}${suffix}`
          : `Medical ID QR updated${suffix}`;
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
      if (includePersonalQrBox) {
        includePersonalQrBox.checked = Boolean(medical.includePersonalInQr);
      }
      await renderMedicalQr(medical);
      if (!sosGpsBox.hidden) {
        renderContactShareCards();
      }
    } catch {
      qrCaption.textContent = 'Could not load Medical ID.';
    }
  }

  if (includePersonalQrBox) {
    includePersonalQrBox.addEventListener('change', () => {
      renderMedicalQr(collectMedicalFormData());
    });
  }

  medForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const payload = collectMedicalFormData();

    try {
      const res = await api.saveMedical(payload);
      await renderMedicalQr(res.medical || payload);
      if (!sosGpsBox.hidden) {
        renderContactShareCards();
      }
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
