/**
 * conversation.js — Feature 3: Conversation Mode (Two people on one laptop)
 *
 * Left side: "Person A speaks" (live SpeechRecognition captions).
 * Right side: "Person B types" (typed reply spoken aloud via speechSynthesis).
 * Supports Swap Sides, quick-reply chips, chat transcript, Export .txt,
 * and saving/loading/deleting conversations via /api/conversations.
 */

import { api } from './api.js';
import { speakText } from './speak.js';
import { getFriendlyMediaError } from './devices.js';

export function initConversation({ setGlobalStatus, showToast, registerStopper }) {
  const splitGrid = document.getElementById('conv-split-grid');
  const swapBtn = document.getElementById('conv-swap-btn');
  const saveBtn = document.getElementById('conv-save-btn');
  const exportBtn = document.getElementById('conv-export-btn');
  const clearBtn = document.getElementById('conv-clear-btn');
  const statusEl = document.getElementById('conv-status');

  const langSelect = document.getElementById('conv-lang');
  const micBtn = document.getElementById('conv-mic-btn');
  const micLabel = document.getElementById('conv-mic-label');
  const liveCaptionEl = document.getElementById('conv-live-caption');

  const typeInput = document.getElementById('conv-type-input');
  const speakBtn = document.getElementById('conv-speak-btn');
  const quickRepliesWrap = document.getElementById('conv-quick-replies');
  const historyLog = document.getElementById('conv-history-log');
  const savedList = document.getElementById('conv-saved-list');

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  let recognition = null;
  let micActive = false;
  let entries = [];

  function renderHistory() {
    historyLog.innerHTML = '';
    if (entries.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'helper-text';
      empty.textContent = 'Messages from both sides appear here in order.';
      historyLog.appendChild(empty);
      return;
    }

    entries.forEach((entry) => {
      const li = document.createElement('li');
      li.className = `chat-entry ${entry.speaker.includes('B') ? 'is-person-b' : 'is-person-a'}`;

      const meta = document.createElement('div');
      meta.className = 'chat-meta';
      meta.textContent = `${entry.speaker} · ${entry.time}`;

      const body = document.createElement('div');
      body.textContent = entry.text;

      li.append(meta, body);
      historyLog.appendChild(li);
    });
    historyLog.scrollTop = historyLog.scrollHeight;
  }

  function addEntry(speaker, text) {
    const cleaned = text.trim();
    if (!cleaned) return;
    entries.push({
      speaker,
      text: cleaned,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    });
    renderHistory();
  }

  function stopConvMic() {
    micActive = false;
    if (recognition) {
      try {
        recognition.onend = null;
        recognition.stop();
      } catch {
        // Ignore stop errors
      }
      recognition = null;
    }
    micBtn.classList.remove('is-active-listening');
    micLabel.textContent = 'Start Person A Mic';
    statusEl.textContent = 'Conversation ready';
    setGlobalStatus('Mic ready', false);
  }

  function startConvMic() {
    if (!SpeechRecognition) {
      showToast('Speech recognition requires Google Chrome or Edge.');
      return;
    }

    const rec = new SpeechRecognition();
    rec.lang = langSelect.value;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onstart = () => {
      micActive = true;
      micBtn.classList.add('is-active-listening');
      micLabel.textContent = 'Stop Person A Mic';
      statusEl.textContent = 'Listening to Person A…';
      setGlobalStatus('Listening (Conversation)…', true);
    };

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript || '';
        if (res.isFinal) {
          addEntry('Person A (Spoke)', text);
          liveCaptionEl.textContent = text.trim();
        } else {
          interim += text;
        }
      }
      if (interim) {
        liveCaptionEl.textContent = interim;
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        stopConvMic();
        showToast(getFriendlyMediaError({ name: 'NotAllowedError' }, 'Microphone'));
      } else if (event.error === 'audio-capture') {
        stopConvMic();
        showToast('No microphone audio detected. Check Device Check.');
      } else if (event.error === 'network') {
        stopConvMic();
        statusEl.textContent = 'Speech service unreachable (check internet)';
        showToast('Chrome speech recognition needs an active internet connection.');
      }
    };

    rec.onend = () => {
      if (micActive) {
        setTimeout(() => {
          if (micActive) startConvMic();
        }, 220);
      }
    };

    recognition = rec;
    try {
      rec.start();
    } catch {
      stopConvMic();
    }
  }

  function speakPersonB(textOverride) {
    const text = (typeof textOverride === 'string' ? textOverride : typeInput.value).trim();
    if (!text) {
      showToast('Type a reply first.');
      typeInput.focus();
      return;
    }

    addEntry('Person B (Typed)', text);
    if (typeof textOverride !== 'string') {
      typeInput.value = '';
    }

    try {
      speakText(text, { lang: langSelect.value });
      statusEl.textContent = 'Speaking Person B reply…';
    } catch (err) {
      showToast(err.message);
    }
  }

  function renderQuickReplies(phrases) {
    quickRepliesWrap.innerHTML = '';
    const items = phrases && phrases.length > 0
      ? phrases.slice(0, 8)
      : [
          { text: 'Yes' },
          { text: 'No' },
          { text: 'Please repeat that' },
          { text: 'One moment' }
        ];

    items.forEach((phrase) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = phrase.text;
      btn.addEventListener('click', () => speakPersonB(phrase.text));
      quickRepliesWrap.appendChild(btn);
    });
  }

  async function refreshSavedConversations() {
    try {
      const data = await api.getConversations();
      const convs = (data.conversations || []).filter((c) => c.type !== 'listen');
      savedList.innerHTML = '';

      if (convs.length === 0) {
        const li = document.createElement('li');
        li.className = 'helper-text';
        li.textContent = 'No saved conversations yet.';
        savedList.appendChild(li);
        return;
      }

      convs.forEach((conv) => {
        const li = document.createElement('li');
        li.className = 'saved-item';

        const title = document.createElement('strong');
        title.textContent = conv.title;

        const meta = document.createElement('span');
        meta.className = 'helper-text';
        meta.textContent = `${conv.entries?.length || 0} messages · ${new Date(conv.createdAt).toLocaleString()}`;

        const row = document.createElement('div');
        row.className = 'saved-item-actions';

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = 'btn btn-outline btn-xs';
        loadBtn.textContent = 'Load';
        loadBtn.addEventListener('click', () => {
          entries = [...(conv.entries || [])];
          renderHistory();
          showToast('Loaded conversation');
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-quiet btn-xs';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          try {
            await api.deleteConversation(conv.id);
            await refreshSavedConversations();
            showToast('Conversation deleted');
          } catch (err) {
            showToast(err.message);
          }
        });

        row.append(loadBtn, delBtn);
        li.append(title, meta, row);
        savedList.appendChild(li);
      });
    } catch {
      savedList.innerHTML = '<li class="helper-text">Could not load saved conversations.</li>';
    }
  }

  micBtn.addEventListener('click', () => {
    if (micActive) stopConvMic();
    else startConvMic();
  });

  langSelect.addEventListener('change', () => {
    if (micActive) {
      stopConvMic();
      startConvMic();
    }
  });

  speakBtn.addEventListener('click', () => speakPersonB());
  typeInput.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      speakPersonB();
    }
  });

  swapBtn.addEventListener('click', () => {
    splitGrid.classList.toggle('is-swapped');
    showToast('Swapped sides');
  });

  clearBtn.addEventListener('click', () => {
    entries = [];
    liveCaptionEl.textContent = 'Waiting for speech…';
    renderHistory();
  });

  exportBtn.addEventListener('click', () => {
    if (entries.length === 0) {
      showToast('No messages to export yet.');
      return;
    }
    const text = entries.map((e) => `[${e.time}] ${e.speaker}: ${e.text}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bridgetalk-conversation-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  saveBtn.addEventListener('click', async () => {
    if (entries.length === 0) {
      showToast('Send or speak at least one message before saving.');
      return;
    }
    try {
      await api.saveConversation({
        type: 'conversation',
        title: `Conversation (${new Date().toLocaleDateString()})`,
        language: langSelect.value,
        entries
      });
      await refreshSavedConversations();
      showToast('Conversation saved');
    } catch (err) {
      showToast(err.message);
    }
  });

  registerStopper('conversation', () => {
    stopConvMic();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  });

  renderHistory();
  renderQuickReplies([]);
  refreshSavedConversations();

  return { renderQuickReplies };
}
