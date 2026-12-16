/**
 * api.js — Simple JSON fetch helper for talking to the BridgeTalk backend.
 * All requests go to the same Express server (http://localhost:3000/api/...).
 */

async function request(path, options = {}) {
  const config = {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  };

  const response = await fetch(path, config);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message = data?.error || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

export const api = {
  getHealth: () => request('/api/health'),

  // Quick phrases
  getPhrases: () => request('/api/phrases'),
  savePhrase: (payload) =>
    request('/api/phrases', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deletePhrase: (id) =>
    request(`/api/phrases/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Taught signs
  getSigns: () => request('/api/signs'),
  saveSign: (word, samples) =>
    request('/api/signs', {
      method: 'POST',
      body: JSON.stringify({ word, samples })
    }),
  deleteSign: (word) =>
    request(`/api/signs/${encodeURIComponent(word)}`, {
      method: 'DELETE'
    }),

  // Saved conversations and listen transcripts
  getConversations: () => request('/api/conversations'),
  saveConversation: (payload) =>
    request('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),
  deleteConversation: (id) =>
    request(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  // Medical ID
  getMedical: () => request('/api/medical'),
  saveMedical: (payload) =>
    request('/api/medical', {
      method: 'POST',
      body: JSON.stringify(payload)
    })
};
