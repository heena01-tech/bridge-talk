/**
 * devices.js — Device Check panel + shared microphone/camera helpers.
 *
 * Why this matters:
 * - Lets beginners verify their mic, camera, and speakers before starting.
 * - Remembers the chosen mic/camera deviceId so other modules can use it.
 * - Provides friendly fix messages for blocked, missing, or busy hardware.
 * - Stops all tracks cleanly when leaving the Device Check tab.
 */

const selectedDevices = {
  audioInputId: '',
  videoInputId: ''
};

/**
 * Turn technical getUserMedia errors into clear, friendly advice.
 */
export function getFriendlyMediaError(err, kind = 'Microphone or camera') {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return `Permission blocked for ${kind}. Click the lock icon in the address bar and allow ${kind}, then try again.`;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${kind.toLowerCase()} was found. Check that it is plugged in and turned on, then click Refresh Devices.`;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `Your ${kind.toLowerCase()} is busy in another app (like Zoom, Teams, or another browser tab). Close that app and try again.`;
  }
  if (name === 'OverconstrainedError') {
    return `The selected ${kind.toLowerCase()} could not start with the requested settings. Try choosing another device in Device Check.`;
  }
  return `Could not start ${kind.toLowerCase()}: ${err?.message || 'Unknown device error.'}`;
}

export function getSelectedAudioConstraints() {
  return selectedDevices.audioInputId
    ? { deviceId: { exact: selectedDevices.audioInputId } }
    : true;
}

export function getSelectedVideoConstraints() {
  return selectedDevices.videoInputId
    ? { deviceId: { exact: selectedDevices.videoInputId }, width: { ideal: 640 }, height: { ideal: 480 } }
    : { width: { ideal: 640 }, height: { ideal: 480 } };
}

export function isMediaHardwareError(err) {
  return [
    'NotAllowedError',
    'PermissionDeniedError',
    'NotFoundError',
    'DevicesNotFoundError',
    'NotReadableError',
    'TrackStartError',
    'OverconstrainedError',
    'SecurityError'
  ].includes(err?.name || '');
}

/**
 * Request mic or camera safely: if a saved deviceId was unplugged
 * (OverconstrainedError), automatically retry with the default device.
 */
export async function getMediaStreamSafe({ audio = false, video = false }) {
  const constraints = {};
  if (audio) constraints.audio = getSelectedAudioConstraints();
  if (video) constraints.video = getSelectedVideoConstraints();

  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (err) {
    if (err?.name === 'OverconstrainedError') {
      const fallback = {};
      if (audio) fallback.audio = true;
      if (video) fallback.video = { width: { ideal: 640 }, height: { ideal: 480 } };
      return navigator.mediaDevices.getUserMedia(fallback);
    }
    throw err;
  }
}

export function stopStreamTracks(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped track errors
    }
  }
}

export function initDevices({ setGlobalStatus, showToast, registerStopper }) {
  const micPermEl = document.getElementById('perm-mic-state');
  const camPermEl = document.getElementById('perm-cam-state');
  const micSelect = document.getElementById('dev-mic-select');
  const camSelect = document.getElementById('dev-cam-select');
  const refreshBtn = document.getElementById('dev-refresh-btn');
  const micTestBtn = document.getElementById('dev-mic-test-btn');
  const speakerTestBtn = document.getElementById('dev-speaker-test-btn');
  const camTestBtn = document.getElementById('dev-cam-test-btn');
  const micMeterFill = document.getElementById('dev-mic-meter-fill');
  const micPct = document.getElementById('dev-mic-pct');
  const camVideo = document.getElementById('dev-cam-video');
  const camPlaceholder = document.getElementById('dev-cam-placeholder');
  const statusEl = document.getElementById('dev-status');
  const fixCallout = document.getElementById('dev-fix-callout');
  const fixMessage = document.getElementById('dev-fix-message');

  let micStream = null;
  let camStream = null;
  let audioCtx = null;
  let meterRaf = null;

  function showFix(message) {
    fixMessage.textContent = message;
    fixCallout.hidden = false;
  }

  function clearFix() {
    fixCallout.hidden = true;
    fixMessage.textContent = '';
  }

  async function refreshPermissions() {
    if (!navigator.permissions?.query) {
      micPermEl.textContent = 'prompt on use';
      camPermEl.textContent = 'prompt on use';
      return;
    }
    try {
      const micStatus = await navigator.permissions.query({ name: 'microphone' });
      micPermEl.textContent = micStatus.state;
      micStatus.onchange = () => {
        micPermEl.textContent = micStatus.state;
      };
    } catch {
      micPermEl.textContent = 'prompt on use';
    }

    try {
      const camStatus = await navigator.permissions.query({ name: 'camera' });
      camPermEl.textContent = camStatus.state;
      camStatus.onchange = () => {
        camPermEl.textContent = camStatus.state;
      };
    } catch {
      camPermEl.textContent = 'prompt on use';
    }
  }

  async function populateDeviceLists() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      showFix('This browser does not support listing microphones or cameras. Use Google Chrome on localhost.');
      statusEl.textContent = 'Media devices unavailable';
      return;
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === 'audioinput');
      const cams = devices.filter((d) => d.kind === 'videoinput');

      micSelect.innerHTML = '';
      if (mics.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No microphone detected';
        micSelect.appendChild(opt);
      } else {
        mics.forEach((mic, index) => {
          const opt = document.createElement('option');
          opt.value = mic.deviceId;
          opt.textContent = mic.label || `Microphone ${index + 1}`;
          if (mic.deviceId === selectedDevices.audioInputId) opt.selected = true;
          micSelect.appendChild(opt);
        });
        if (!selectedDevices.audioInputId && mics[0]?.deviceId) {
          selectedDevices.audioInputId = mics[0].deviceId;
        }
      }

      camSelect.innerHTML = '';
      if (cams.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No camera detected';
        camSelect.appendChild(opt);
      } else {
        cams.forEach((cam, index) => {
          const opt = document.createElement('option');
          opt.value = cam.deviceId;
          opt.textContent = cam.label || `Camera ${index + 1}`;
          if (cam.deviceId === selectedDevices.videoInputId) opt.selected = true;
          camSelect.appendChild(opt);
        });
        if (!selectedDevices.videoInputId && cams[0]?.deviceId) {
          selectedDevices.videoInputId = cams[0].deviceId;
        }
      }

      statusEl.textContent = `Found ${mics.length} mic(s) and ${cams.length} camera(s)`;
    } catch (err) {
      showFix(getFriendlyMediaError(err, 'Microphone or camera'));
    }
  }

  function stopMicTest() {
    if (meterRaf) {
      cancelAnimationFrame(meterRaf);
      meterRaf = null;
    }
    stopStreamTracks(micStream);
    micStream = null;
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    micMeterFill.style.width = '0%';
    micPct.textContent = '0%';
    micTestBtn.textContent = 'Start Mic Meter';
  }

  function stopCamTest() {
    stopStreamTracks(camStream);
    camStream = null;
    camVideo.srcObject = null;
    camPlaceholder.hidden = false;
    camTestBtn.textContent = 'Start Camera Preview';
  }

  function stopAllDeviceTests() {
    stopMicTest();
    stopCamTest();
    statusEl.textContent = 'Device tests stopped';
  }

  async function toggleMicTest() {
    if (micStream) {
      stopMicTest();
      statusEl.textContent = 'Mic meter stopped';
      setGlobalStatus('Mic ready', false);
      return;
    }

    clearFix();
    try {
      micStream = await getMediaStreamSafe({ audio: true });
      await refreshPermissions();
      await populateDeviceLists();

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(micStream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      micTestBtn.textContent = 'Stop Mic Meter';
      statusEl.textContent = 'Testing microphone…';
      setGlobalStatus('Testing mic…', true);

      const tick = () => {
        if (!micStream) return;
        analyser.getByteTimeDomainData(buffer);
        let peak = 0;
        for (let i = 0; i < buffer.length; i++) {
          const deviation = Math.abs(buffer[i] - 128) / 128;
          if (deviation > peak) peak = deviation;
        }
        const pct = Math.min(100, Math.round(peak * 160));
        micMeterFill.style.width = `${pct}%`;
        micPct.textContent = `${pct}%`;
        meterRaf = requestAnimationFrame(tick);
      };
      tick();
    } catch (err) {
      stopMicTest();
      const friendly = getFriendlyMediaError(err, 'Microphone');
      showFix(friendly);
      statusEl.textContent = 'Mic blocked or unavailable';
    }
  }

  async function toggleCamTest() {
    if (camStream) {
      stopCamTest();
      statusEl.textContent = 'Camera preview off';
      setGlobalStatus('Camera off', false);
      return;
    }

    clearFix();
    try {
      camStream = await getMediaStreamSafe({ video: true });
      await refreshPermissions();
      await populateDeviceLists();

      camVideo.srcObject = camStream;
      await camVideo.play().catch(() => {});
      camPlaceholder.hidden = true;
      camTestBtn.textContent = 'Stop Camera Preview';
      statusEl.textContent = 'Camera preview active';
      setGlobalStatus('Camera preview active', false);
    } catch (err) {
      stopCamTest();
      const friendly = getFriendlyMediaError(err, 'Camera');
      showFix(friendly);
      statusEl.textContent = 'Camera blocked or unavailable';
    }
  }

  function testSpeaker() {
    clearFix();
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;

      // Play a pleasant two-note chime
      [523.25, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.2, now + idx * 0.16 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.36);
      });

      setTimeout(() => ctx.close().catch(() => {}), 900);

      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance('BridgeTalk speaker check.');
        window.speechSynthesis.speak(utter);
      }

      statusEl.textContent = 'Speaker test played';
      showToast('Played speaker test chime');
    } catch {
      showFix('Could not play audio. Check that your laptop speakers are not muted.');
    }
  }

  micSelect.addEventListener('change', () => {
    selectedDevices.audioInputId = micSelect.value;
    if (micStream) {
      stopMicTest();
      toggleMicTest();
    }
  });

  camSelect.addEventListener('change', () => {
    selectedDevices.videoInputId = camSelect.value;
    if (camStream) {
      stopCamTest();
      toggleCamTest();
    }
  });

  refreshBtn.addEventListener('click', () => {
    clearFix();
    refreshPermissions();
    populateDeviceLists();
  });
  micTestBtn.addEventListener('click', toggleMicTest);
  camTestBtn.addEventListener('click', toggleCamTest);
  speakerTestBtn.addEventListener('click', testSpeaker);

  if (navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', populateDeviceLists);
  }

  registerStopper('devices', stopAllDeviceTests);
  refreshPermissions();
  populateDeviceLists();
}
