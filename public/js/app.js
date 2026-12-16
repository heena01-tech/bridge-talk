/**
 * app.js — Main coordinator for BridgeTalk (C2B)
 *
 * Responsibilities:
 * - Tab switching across the 9 panels
 * - Theme switching (Paper Cream / Dark Charcoal / High Contrast)
 * - Safely stopping active mic/camera streams when leaving a tab
 * - Initializing every feature module inside try/catch so one error never breaks the rest
 */

import { initDevices } from './devices.js';
import { initListen } from './listen.js';
import { initSpeak } from './speak.js';
import { initConversation } from './conversation.js';
import { initEmergency } from './emergency.js';
import { initSign } from './sign.js';
import { initTextToSign } from './textToSign.js';
import { initSee } from './see.js';
import { initSoundAlert } from './soundAlert.js';

const navButtons = document.querySelectorAll('.nav-btn[data-tab]');
const panels = document.querySelectorAll('.feature-panel');
const navList = document.getElementById('nav-list');
const mobileNavToggle = document.getElementById('mobile-nav-toggle');
const quickDeviceCheckBtn = document.getElementById('quick-device-check-btn');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const themeIconSun = document.getElementById('theme-icon-sun');
const themeIconMoon = document.getElementById('theme-icon-moon');
const themeToggleLabel = document.getElementById('theme-toggle-label');
const themeButtons = document.querySelectorAll('.theme-pill[data-theme-choice]');

const globalStatusLine = document.getElementById('global-status-line');
const globalStatusDot = document.getElementById('global-status-dot');
const toastEl = document.getElementById('app-toast');

const tabStoppers = new Map();
let activeTab = 'listen';
let toastTimeout = null;

function setGlobalStatus(text, isListening = false) {
  globalStatusLine.textContent = text;
  globalStatusDot.classList.toggle('is-listening', Boolean(isListening));
}

function showToast(message) {
  if (!message) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastEl.hidden = true;
  }, 3600);
}

function registerStopper(tabName, stopFn) {
  tabStoppers.set(tabName, stopFn);
}

function stopAllMediaExcept(nextTab) {
  for (const [tabName, stopFn] of tabStoppers.entries()) {
    if (tabName !== nextTab && typeof stopFn === 'function') {
      try {
        stopFn();
      } catch (err) {
        console.warn(`Cleanup warning for ${tabName}:`, err);
      }
    }
  }
}

function switchTab(nextTab) {
  if (!nextTab) return;
  stopAllMediaExcept(nextTab);
  activeTab = nextTab;

  panels.forEach((panel) => {
    const match = panel.id === `panel-${nextTab}`;
    panel.hidden = !match;
    panel.classList.toggle('is-active', match);
  });

  navButtons.forEach((btn) => {
    const isCurrent = btn.getAttribute('data-tab') === nextTab;
    btn.classList.toggle('is-active', isCurrent);
    if (isCurrent) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  // Close mobile drawer after selection
  navList.classList.remove('is-open');
  mobileNavToggle.setAttribute('aria-expanded', 'false');
}

function applyTheme(themeName) {
  const valid = ['paper', 'dark', 'high-contrast'];
  const chosen = valid.includes(themeName) ? themeName : 'paper';
  document.documentElement.setAttribute('data-theme', chosen);
  localStorage.setItem('bridgetalk-theme', chosen);

  const isDark = chosen === 'dark';
  if (themeToggleBtn) {
    themeToggleBtn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    themeToggleBtn.setAttribute(
      'aria-label',
      isDark ? 'Dark mode active. Switch to light mode' : 'Light mode active. Switch to dark mode'
    );
    themeToggleBtn.title = isDark ? 'Dark mode (click for light)' : 'Light mode (click for dark)';
  }
  if (themeIconSun && themeIconMoon) {
    themeIconSun.hidden = isDark;
    themeIconMoon.hidden = !isDark;
  }
  if (themeToggleLabel) {
    themeToggleLabel.textContent = isDark ? 'Dark' : 'Light';
  }

  themeButtons.forEach((btn) => {
    const active = btn.getAttribute('data-theme-choice') === chosen;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

// Navigation events
navButtons.forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
});

quickDeviceCheckBtn.addEventListener('click', () => switchTab('devices'));

mobileNavToggle.addEventListener('click', () => {
  const open = navList.classList.toggle('is-open');
  mobileNavToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
});

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'paper' : 'dark');
  });
}

themeButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyTheme(btn.getAttribute('data-theme-choice')));
});

// Always stop camera/mic tracks when leaving or closing the page
window.addEventListener('pagehide', () => stopAllMediaExcept(''));
document.addEventListener('visibilitychange', () => {
  if (document.hidden && activeTab !== 'sound-alert') {
    stopAllMediaExcept('');
  }
});

// Restore saved theme
applyTheme(localStorage.getItem('bridgetalk-theme') || 'paper');

// Initialize all modules independently inside try/catch blocks
const sharedCtx = { setGlobalStatus, showToast, registerStopper };

let conversationApi = null;
let signApi = null;
let textToSignApi = null;

try {
  initDevices(sharedCtx);
} catch (err) {
  console.error('Device Check failed to initialize:', err);
}

try {
  initListen(sharedCtx);
} catch (err) {
  console.error('Listen failed to initialize:', err);
}

try {
  conversationApi = initConversation(sharedCtx);
} catch (err) {
  console.error('Conversation failed to initialize:', err);
}

try {
  initSpeak({
    ...sharedCtx,
    onPhrasesChanged: (phrases) => conversationApi?.renderQuickReplies(phrases)
  });
} catch (err) {
  console.error('Speak failed to initialize:', err);
}

try {
  initEmergency(sharedCtx);
} catch (err) {
  console.error('Emergency failed to initialize:', err);
}

try {
  textToSignApi = initTextToSign({
    ...sharedCtx,
    onJumpToTeach: (word) => {
      switchTab('sign');
      signApi?.prefillTeachWord(word);
    }
  });
} catch (err) {
  console.error('Text to Sign failed to initialize:', err);
}

try {
  signApi = initSign({
    ...sharedCtx,
    onSignsChanged: (signs) => textToSignApi?.updateLibrary(signs)
  });
} catch (err) {
  console.error('Sign failed to initialize:', err);
}

try {
  initSee(sharedCtx);
} catch (err) {
  console.error('See failed to initialize:', err);
}

try {
  initSoundAlert(sharedCtx);
} catch (err) {
  console.error('Sound Alert failed to initialize:', err);
}
