// metrics.js - In-memory metrics tracking for Render deployment

const sessionsMetrics = new Map();

function getOrCreateSession(sessionId) {
  if (!sessionsMetrics.has(sessionId)) {
    sessionsMetrics.set(sessionId, {
      sessionId,
      startTime: new Date().toISOString(),
      latencies: [],
      emotions: [],
      accuracy: {
        totalQuestions: 0,
        answeredQuestions: 0,
        completeAnswers: 0,
        incompleteAnswers: 0,
      },
    });
  }
  return sessionsMetrics.get(sessionId);
}

function trackLatency(sessionId, requestType, latencyMs) {
  const session = getOrCreateSession(sessionId);
  session.latencies.push({
    type: requestType,
    latencyMs,
    timestamp: new Date().toISOString(),
  });
  console.log(`⏱️  Latency [${requestType}]: ${latencyMs}ms`);
}

function trackEmotion(sessionId, userMessage, emotionScores) {
  const session = getOrCreateSession(sessionId);
  const emotions = Object.entries(emotionScores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([emotion, score]) => ({ emotion, score }));

  session.emotions.push({
    userMessage,
    topEmotions: emotions,
    timestamp: new Date().toISOString(),
  });

  console.log(
    `😊 Top emotions: ${emotions.map((e) => `${e.emotion} (${(e.score * 100).toFixed(1)}%)`).join(", ")}`,
  );
}

function trackAccuracy(sessionId, userMessage, questionAsked) {
  const session = getOrCreateSession(sessionId);
  session.accuracy.totalQuestions++;

  const messageLength = userMessage.replace(/\{[^}]+\}/g, "").trim().length;
  if (messageLength > 0) {
    session.accuracy.answeredQuestions++;
    if (messageLength > 10) {
      session.accuracy.completeAnswers++;
    } else {
      session.accuracy.incompleteAnswers++;
    }
  }

  const completionRate = (
    (session.accuracy.completeAnswers / session.accuracy.totalQuestions) *
    100
  ).toFixed(1);

  console.log(
    `✅ Accuracy: ${session.accuracy.completeAnswers}/${session.accuracy.totalQuestions} complete (${completionRate}%)`,
  );
}

function endSession(sessionId) {
  const session = sessionsMetrics.get(sessionId);
  if (!session) return null;

  session.endTime = new Date().toISOString();

  const avgLatency =
    session.latencies.length > 0
      ? session.latencies.reduce((sum, l) => sum + l.latencyMs, 0) /
        session.latencies.length
      : 0;

  const sortedLatencies = session.latencies
    .map((l) => l.latencyMs)
    .sort((a, b) => a - b);
  const p95Index = Math.floor(sortedLatencies.length * 0.95);
  const p95Latency = sortedLatencies[p95Index] || 0;

  const emotionCounts = {};
  session.emotions.forEach((e) => {
    e.topEmotions.forEach(({ emotion }) => {
      emotionCounts[emotion] = (emotionCounts[emotion] || 0) + 1;
    });
  });

  const dominantEmotions = Object.entries(emotionCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([emotion, count]) => ({ emotion, count }));

  session.summary = {
    duration: new Date(session.endTime) - new Date(session.startTime),
    avgLatency: Math.round(avgLatency),
    p95Latency: Math.round(p95Latency),
    completionRate:
      session.accuracy.totalQuestions > 0
        ? (
            (session.accuracy.completeAnswers /
              session.accuracy.totalQuestions) *
            100
          ).toFixed(1)
        : "0",
    dominantEmotions,
  };

  return session.summary;
}

function getSessionMetrics(sessionId) {
  return sessionsMetrics.get(sessionId) || null;
}

function getAllMetrics() {
  return { sessions: Array.from(sessionsMetrics.values()) };
}

function generateReport() {
  console.log("📊 Report generated");
}

module.exports = {
  trackLatency,
  trackEmotion,
  trackAccuracy,
  endSession,
  getSessionMetrics,
  getAllMetrics,
  generateReport,
};
