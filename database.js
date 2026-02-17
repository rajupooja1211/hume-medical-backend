// database.js - In-memory session storage for Render deployment

const sessions = new Map();

function createSession(sessionId, chatId) {
  const existing = sessions.get(sessionId);
  if (existing) return existing;

  const newSession = {
    sessionId,
    chatId,
    startTime: new Date().toISOString(),
    status: "active",
    messages: [],
    lastUpdated: new Date().toISOString(),
  };

  sessions.set(sessionId, newSession);
  return newSession;
}

function loadSession(sessionId) {
  return sessions.get(sessionId) || null;
}

function saveMessage(sessionId, message) {
  const session = sessions.get(sessionId);
  if (!session) return;

  session.messages.push({
    role: message.role,
    text: message.text,
    timestamp: new Date().toISOString(),
  });

  session.lastUpdated = new Date().toISOString();
}

function updateSession(sessionId, updates) {
  const session = sessions.get(sessionId);
  if (!session) return;

  Object.assign(session, updates);
  session.lastUpdated = new Date().toISOString();
}

function getAllSessions() {
  return Array.from(sessions.values());
}

module.exports = {
  createSession,
  loadSession,
  saveMessage,
  updateSession,
  getAllSessions,
};
