/**
 * speak.js — Feature 2: Speak (Text-to-Speech + Quick Phrases Library)
 *
 * Uses the browser's speechSynthesis API with voice, speed, pitch,
 * Pause / Resume / Stop, and full Create / Edit / Delete for Quick Phrases
 * stored in /data/phrases.json via /api/phrases.
 */

import { api } from './api.js';

export function speakText(text, options = {}) {
  if (!('speechSynthesis' in window)) {
    throw new Error('Text-to-speech is not supported in this browser.');
  }
  const cleaned = String(text || '').trim();
  if (!cleaned) return null;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(cleaned);
  if (options.voice) utter.voice = options.voice;
  if (typeof options.rate === 'number') utter.rate = options.rate;
  if (typeof options.pitch === 'number') utter.pitch = options.pitch;
  if (typeof options.lang === 'string') utter.lang = options.lang;

  window.speechSynthesis.speak(utter);
  return utter;
}

export function initSpeak({ showToast, registerStopper, onPhrasesChanged }) {
  const textarea = document.getElementById('speak-textarea');
  const voiceSelect = document.getElementById('speak-voice');
  const rateSlider = document.getElementById('speak-rate');
  const rateOut = document.getElementById('speak-rate-out');
  const pitchSlider = document.getElementById('speak-pitch');
  const pitchOut = document.getElementById('speak-pitch-out');
  const playBtn = document.getElementById('speak-play-btn');
  const pauseBtn = document.getElementById('speak-pause-btn');
  const resumeBtn = document.getElementById('speak-resume-btn');
  const stopBtn = document.getElementById('speak-stop-btn');
  const clearBtn = document.getElementById('speak-clear-btn');
  const statusEl = document.getElementById('speak-status');

  const phraseForm = document.getElementById('phrase-form');
  const editIdInput = document.getElementById('phrase-edit-id');
  const phraseTextInput = document.getElementById('phrase-text-input');
  const phraseCatInput = document.getElementById('phrase-category-input');
  const phraseSubmitBtn = document.getElementById('phrase-submit-btn');
  const phraseCancelEditBtn = document.getElementById('phrase-cancel-edit-btn');
  const phrasesList = document.getElementById('speak-phrases-list');

  let voices = [];

  function populateVoices() {
    if (!('speechSynthesis' in window)) {
      voiceSelect.innerHTML = '<option value="">Speech unavailable</option>';
      statusEl.textContent = 'Speech synthesis unavailable';
      return;
    }

    voices = window.speechSynthesis.getVoices();
    const currentUri = voiceSelect.value;
    voiceSelect.innerHTML = '';

    if (voices.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Default system voice';
      voiceSelect.appendChild(opt);
      return;
    }

    voices.forEach((voice, idx) => {
      const opt = document.createElement('option');
      opt.value = voice.voiceURI;
      opt.textContent = `${voice.name} (${voice.lang})`;
      if (voice.voiceURI === currentUri || (!currentUri && voice.default && idx >= 0)) {
        opt.selected = true;
      }
      voiceSelect.appendChild(opt);
    });
  }

  function getSelectedVoice() {
    return voices.find((v) => v.voiceURI === voiceSelect.value) || null;
  }

  function playMessage(customText) {
    const text = typeof customText === 'string' ? customText : textarea.value;
    if (!text.trim()) {
      showToast('Type a message first.');
      textarea.focus();
      return;
    }

    try {
      const utter = speakText(text, {
        voice: getSelectedVoice(),
        rate: Number(rateSlider.value),
        pitch: Number(pitchSlider.value)
      });
      if (!utter) return;
      statusEl.textContent = 'Speaking…';
      utter.onend = () => {
        statusEl.textContent = 'Speaker ready';
      };
      utter.onerror = () => {
        statusEl.textContent = 'Speaker ready';
      };
    } catch (err) {
      showToast(err.message);
    }
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    statusEl.textContent = 'Speaker ready';
  }

  function resetPhraseForm() {
    editIdInput.value = '';
    phraseTextInput.value = '';
    phraseCatInput.value = '';
    phraseSubmitBtn.textContent = 'Add Phrase';
    phraseCancelEditBtn.hidden = true;
  }

  async function loadPhrases() {
    try {
      const data = await api.getPhrases();
      const phrases = data.phrases || [];
      renderPhrases(phrases);
      if (typeof onPhrasesChanged === 'function') {
        onPhrasesChanged(phrases);
      }
    } catch {
      phrasesList.innerHTML = '<li class="helper-text">Could not load quick phrases.</li>';
    }
  }

  function renderPhrases(phrases) {
    phrasesList.innerHTML = '';
    if (phrases.length === 0) {
      const li = document.createElement('li');
      li.className = 'helper-text';
      li.textContent = 'No quick phrases yet. Add one above.';
      phrasesList.appendChild(li);
      return;
    }

    phrases.forEach((phrase) => {
      const li = document.createElement('li');
      li.className = 'phrase-item';

      const top = document.createElement('div');
      top.className = 'phrase-item-top';

      const speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'phrase-speak-btn';
      speakBtn.textContent = phrase.text;
      speakBtn.setAttribute('aria-label', `Speak phrase: ${phrase.text}`);
      speakBtn.addEventListener('click', () => {
        textarea.value = phrase.text;
        playMessage(phrase.text);
      });

      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = phrase.category || 'Custom';

      top.append(speakBtn, badge);

      const actions = document.createElement('div');
      actions.className = 'phrase-item-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-outline btn-xs';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => {
        editIdInput.value = phrase.id;
        phraseTextInput.value = phrase.text;
        phraseCatInput.value = phrase.category || '';
        phraseSubmitBtn.textContent = 'Save Edit';
        phraseCancelEditBtn.hidden = false;
        phraseTextInput.focus();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-quiet btn-xs';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        try {
          await api.deletePhrase(phrase.id);
          if (editIdInput.value === phrase.id) resetPhraseForm();
          await loadPhrases();
          showToast('Phrase deleted');
        } catch (err) {
          showToast(err.message);
        }
      });

      actions.append(editBtn, delBtn);
      li.append(top, actions);
      phrasesList.appendChild(li);
    });
  }

  rateSlider.addEventListener('input', () => {
    rateOut.textContent = `${Number(rateSlider.value).toFixed(1)}x`;
  });

  pitchSlider.addEventListener('input', () => {
    pitchOut.textContent = Number(pitchSlider.value).toFixed(1);
  });

  playBtn.addEventListener('click', () => playMessage());

  pauseBtn.addEventListener('click', () => {
    if ('speechSynthesis' in window && window.speechSynthesis.speaking) {
      window.speechSynthesis.pause();
      statusEl.textContent = 'Paused';
    }
  });

  resumeBtn.addEventListener('click', () => {
    if ('speechSynthesis' in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
      statusEl.textContent = 'Speaking…';
    }
  });

  stopBtn.addEventListener('click', stopSpeaking);
  clearBtn.addEventListener('click', () => {
    textarea.value = '';
    textarea.focus();
  });

  phraseForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = phraseTextInput.value.trim();
    if (!text) return;

    try {
      await api.savePhrase({
        id: editIdInput.value || undefined,
        text,
        category: phraseCatInput.value.trim() || 'Custom'
      });
      const wasEditing = Boolean(editIdInput.value);
      resetPhraseForm();
      await loadPhrases();
      showToast(wasEditing ? 'Phrase updated' : 'Phrase added');
    } catch (err) {
      showToast(err.message);
    }
  });

  phraseCancelEditBtn.addEventListener('click', resetPhraseForm);

  if ('speechSynthesis' in window) {
    populateVoices();
    window.speechSynthesis.addEventListener('voiceschanged', populateVoices);
  }

  registerStopper('speak', stopSpeaking);
  loadPhrases();

  return { refreshPhrases: loadPhrases };
}
