/**
 * listen.js — Feature 1: Listen (Live Speech-to-Text Captions)
 *
 * Uses the browser's Web Speech API (SpeechRecognition / webkitSpeechRecognition).
 * Supports 5 languages, lighter interim text, auto-restart, adjustable font size,
 * copy, download .txt, and saving sessions to /api/conversations.
 */

import { api } from './api.js';
import { getFriendlyMediaError } from './devices.js';

export function initListen({ setGlobalStatus, showToast, registerStopper }) {
  const toggleBtn = document.getElementById('listen-toggle-btn');
  const toggleLabel = document.getElementById('listen-toggle-label');
  const statusEl = document.getElementById('listen-status');
  const browserWarn = document.getElementById('listen-browser-warning');
  const langSelect = document.getElementById('listen-language');
  const fontSlider = document.getElementById('listen-font-size');
  const fontOutput = document.getElementById('listen-font-output');
  const autoRestartBox = document.getElementById('listen-autorestart');
  const transcriptBox = document.getElementById('listen-transcript-box');
  const placeholderEl = document.getElementById('listen-placeholder');
  const finalEl = document.getElementById('listen-final-text');
  const interimEl = document.getElementById('listen-interim-text');
  const copyBtn = document.getElementById('listen-copy-btn');
  const downloadBtn = document.getElementById('listen-download-btn');
  const saveBtn = document.getElementById('listen-save-btn');
  const clearBtn = document.getElementById('listen-clear-btn');
  const sessionsList = document.getElementById('listen-sessions-list');

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  let recognition = null;
  let isListening = false;
  let finalTranscript = '';

  if (!SpeechRecognition) {
    browserWarn.hidden = false;
    toggleBtn.disabled = true;
    statusEl.textContent = 'Speech recognition unavailable (use Chrome)';
  }

  function renderTranscript(interimText = '') {
    placeholderEl.hidden = Boolean(finalTranscript.trim() || interimText.trim());
    finalEl.textContent = finalTranscript;
    interimEl.textContent = interimText;
    transcriptBox.scrollTop = transcriptBox.scrollHeight;
  }

  function setListeningUI(active, statusText) {
    isListening = active;
    toggleBtn.classList.toggle('is-active-listening', active);
    toggleLabel.textContent = active ? 'Stop Listening' : 'Start Listening';
    statusEl.textContent = statusText;
    setGlobalStatus(statusText, active);
  }

  function stopListening() {
    isListening = false;
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
      recognition = null;
    }
    renderTranscript('');
    setListeningUI(false, 'Mic ready');
  }

  function startRecognitionInstance() {
    if (!SpeechRecognition) return;
    const rec = new SpeechRecognition();
    rec.lang = langSelect.value;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onstart = () => {
      setListeningUI(true, 'Listening…');
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const piece = result[0]?.transcript || '';
        if (result.isFinal) {
          finalTranscript += (finalTranscript && !finalTranscript.endsWith('\n') ? ' ' : '') + piece.trim();
        } else {
          interim += piece;
        }
      }
      renderTranscript(interim);
    };

    rec.onerror = (event) => {
      // 'no-speech' and 'aborted' are normal pauses; fatal errors stop cleanly.
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        stopListening();
        const msg = getFriendlyMediaError({ name: 'NotAllowedError' }, 'Microphone');
        statusEl.textContent = 'Microphone blocked';
        showToast(msg);
      } else if (event.error === 'audio-capture') {
        stopListening();
        statusEl.textContent = 'No microphone detected';
        showToast('No microphone audio detected. Check Device Check.');
      } else if (event.error === 'network') {
        stopListening();
        statusEl.textContent = 'Speech service unreachable (check internet)';
        showToast('Chrome speech recognition needs an active internet connection.');
      } else if (event.error === 'language-not-supported') {
        stopListening();
        statusEl.textContent = 'Language not supported in this browser';
        showToast('Selected speech language is not supported here.');
      } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
        statusEl.textContent = `Mic pause (${event.error})`;
      }
    };

    rec.onend = () => {
      if (isListening && autoRestartBox.checked) {
        // Brief pause before restarting so browser stays responsive.
        setTimeout(() => {
          if (isListening) startRecognitionInstance();
        }, 220);
      } else {
        setListeningUI(false, 'Mic ready');
      }
    };

    recognition = rec;
    try {
      rec.start();
    } catch {
      setListeningUI(false, 'Could not start mic');
    }
  }

  function toggleListening() {
    if (!SpeechRecognition) return;
    if (isListening) {
      stopListening();
    } else {
      isListening = true;
      startRecognitionInstance();
    }
  }

  async function refreshSavedSessions() {
    try {
      const data = await api.getConversations();
      const listenSessions = (data.conversations || []).filter((c) => c.type === 'listen');
      sessionsList.innerHTML = '';

      if (listenSessions.length === 0) {
        const empty = document.createElement('li');
        empty.className = 'helper-text';
        empty.textContent = 'No saved listen sessions yet.';
        sessionsList.appendChild(empty);
        return;
      }

      listenSessions.forEach((session) => {
        const li = document.createElement('li');
        li.className = 'saved-item';

        const title = document.createElement('strong');
        title.textContent = session.title;

        const meta = document.createElement('span');
        meta.className = 'helper-text';
        meta.textContent = `${session.language || 'en-US'} · ${new Date(session.createdAt).toLocaleString()}`;

        const row = document.createElement('div');
        row.className = 'saved-item-actions';

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'btn btn-outline btn-xs';
        loadBtn.textContent = 'Load';
        loadBtn.addEventListener('click', () => {
          finalTranscript = (session.entries || []).map((e) => e.text).join('\n');
          renderTranscript('');
          showToast('Loaded saved transcript');
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-quiet btn-xs';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          try {
            await api.deleteConversation(session.id);
            await refreshSavedSessions();
            showToast('Deleted session');
          } catch (err) {
            showToast(err.message);
          }
        });

        row.append(loadBtn, delBtn);
        li.append(title, meta, row);
        sessionsList.appendChild(li);
      });
    } catch {
      sessionsList.innerHTML = '<li class="helper-text">Could not load saved sessions.</li>';
    }
  }

  toggleBtn.addEventListener('click', toggleListening);

  langSelect.addEventListener('change', () => {
    if (isListening) {
      stopListening();
      isListening = true;
      startRecognitionInstance();
    }
  });

  fontSlider.addEventListener('input', () => {
    const px = `${fontSlider.value}px`;
    fontOutput.textContent = px;
    transcriptBox.style.fontSize = px;
  });

  copyBtn.addEventListener('click', async () => {
    const text = finalTranscript.trim();
    if (!text) {
      showToast('Nothing to copy yet.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('Transcript copied to clipboard');
    } catch {
      showToast('Copy blocked by browser — select text manually.');
    }
  });

  downloadBtn.addEventListener('click', () => {
    const text = finalTranscript.trim();
    if (!text) {
      showToast('Nothing to download yet.');
      return;
    }
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bridgetalk-listen-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  saveBtn.addEventListener('click', async () => {
    const text = finalTranscript.trim();
    if (!text) {
      showToast('Speak first before saving a session.');
      return;
    }
    try {
      await api.saveConversation({
        type: 'listen',
        title: `Listen (${langSelect.options[langSelect.selectedIndex].text})`,
        language: langSelect.value,
        entries: [{ speaker: 'Captions', text, time: new Date().toLocaleTimeString() }]
      });
      await refreshSavedSessions();
      showToast('Session saved');
    } catch (err) {
      showToast(err.message);
    }
  });

  clearBtn.addEventListener('click', () => {
    finalTranscript = '';
    renderTranscript('');
  });

  registerStopper('listen', stopListening);
  refreshSavedSessions();
}
