const express = require("express");
const cors = require("cors");

const {
  createSession,
  loadSession,
  saveMessage,
  updateSession,
} = require("./database");

const { getNextQuestion } = require("./medical-flow");

const {
  trackLatency,
  trackEmotion,
  trackAccuracy,
  endSession,
  generateReport,
} = require("./metrics");

const app = express();
app.use(cors());
app.use(express.json());

function sendSSEResponse(res, text) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const id = `chatcmpl-${Date.now()}`;
  const timestamp = Math.floor(Date.now() / 1000);

  const chunk = {
    id,
    object: "chat.completion.chunk",
    created: timestamp,
    choices: [
      {
        index: 0,
        delta: { role: "assistant", content: text },
        finish_reason: null,
      },
    ],
  };

  const done = {
    id,
    object: "chat.completion.chunk",
    created: timestamp,
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
  };

  res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  res.write(`data: ${JSON.stringify(done)}\n\n`);
  res.write(`data: [DONE]\n\n`);
  res.end();
}

app.post("/chat/completions", (req, res) => {
  const requestStartTime = Date.now();

  const messages = req.body.messages || [];
  const sessionId =
    req.body.custom_session_id ||
    req.query.custom_session_id ||
    `medical-session-${Date.now()}`;

  const realUserMessages = messages.filter(
    (m) =>
      m.role === "user" &&
      m.content &&
      !m.content.toLowerCase().includes("speak your greeting") &&
      !m.content.toLowerCase().includes("context:") &&
      !m.content.toLowerCase().includes("you are an") &&
      m.content.trim().length > 0 &&
      m.content.trim() !== ".",
  );

  if (realUserMessages.length === 0) {
    let session = loadSession(sessionId);
    if (!session) {
      session = createSession(sessionId, sessionId);
    }

    const firstQuestion = getNextQuestion(session);
    saveMessage(sessionId, { role: "assistant", text: firstQuestion });

    const latency = Date.now() - requestStartTime;
    trackLatency(sessionId, "initial_question", latency);

    // ══════ METRICS LOG ══════
    console.log("═══════════════ 📊 METRICS (Hume EVI) ═══════════════");
    console.log(`📊 Type:        Greeting (initial question)`);
    console.log(`📊 Backend:     ${latency}ms`);
    console.log(`📊 Response:    "${firstQuestion.substring(0, 60)}..."`);
    console.log(
      `📊 Note:        STT + Emotion handled by Hume EVI (not measured here)`,
    );
    console.log("═══════════════════════════════════════════════════════");

    return sendSSEResponse(res, firstQuestion);
  }

  const userText = realUserMessages[realUserMessages.length - 1].content.trim();

  // ── Extract emotions from Hume EVI prosody ──
  const emotionStart = Date.now();
  const lastMessage = messages[messages.length - 1];
  let topEmotions = [];
  let emotionSource = "none";

  if (
    lastMessage.models &&
    lastMessage.models.prosody &&
    lastMessage.models.prosody.scores
  ) {
    trackEmotion(sessionId, userText, lastMessage.models.prosody.scores);
    emotionSource = "Hume EVI prosody";

    topEmotions = Object.entries(lastMessage.models.prosody.scores)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([emotion, score]) => ({ emotion, score }));
  }
  const emotionTime = Date.now() - emotionStart;

  // ── Session + question logic ──
  const logicStart = Date.now();

  let session = loadSession(sessionId);
  if (!session) {
    session = createSession(sessionId, sessionId);
  }

  const lastSavedMessage =
    session.messages.length > 0
      ? session.messages[session.messages.length - 1]
      : null;

  // Strip emotion tags for comparison: {slightly sad, ...}
  const cleanNewText = userText
    .replace(/\{[^}]+\}/g, "")
    .trim()
    .toLowerCase();

  // ═══ CHECK FOR CONTINUATION FIRST ═══
  // If the last saved message is from the user, check if this is just a longer version
  if (lastSavedMessage && lastSavedMessage.role === "user") {
    const cleanOldText = lastSavedMessage.text
      .replace(/\{[^}]+\}/g, "")
      .trim()
      .toLowerCase();

    // It's a continuation if new text is longer and starts with similar words
    const oldStart = cleanOldText.substring(
      0,
      Math.min(15, cleanOldText.length),
    );
    const isContinuation =
      cleanNewText.length >= cleanOldText.length &&
      (cleanNewText.includes(oldStart) || cleanNewText.startsWith(oldStart));

    if (isContinuation) {
      console.log(
        "⚠️ Continuation detected — updating previous answer, not advancing",
      );
      // Update the existing user message with the fuller version
      session.messages[session.messages.length - 1].text = userText;
      saveMessage(sessionId, { role: "user_update", text: userText }); // just for logging

      // Return the SAME question we already asked (don't advance)
      const lastAssistant = [...session.messages]
        .reverse()
        .find((m) => m.role === "assistant");
      const sameQuestion = lastAssistant
        ? lastAssistant.text
        : getNextQuestion(session);

      const latency = Date.now() - requestStartTime;
      console.log(
        `📊 Returning same question (continuation). Latency: ${latency}ms`,
      );
      return sendSSEResponse(res, sameQuestion);
    } else {
      // Genuinely new message after a previous user message — shouldn't normally happen
      // but save it anyway
      saveMessage(sessionId, { role: "user", text: userText });
    }
  } else if (lastSavedMessage && lastSavedMessage.role === "assistant") {
    // Normal case: user responding to assistant's question
    saveMessage(sessionId, { role: "user", text: userText });
  } else {
    // No previous messages, just save
    saveMessage(sessionId, { role: "user", text: userText });
  }

  session = loadSession(sessionId);
  const nextQuestion = getNextQuestion(session);
  saveMessage(sessionId, { role: "assistant", text: nextQuestion });

  const logicTime = Date.now() - logicStart;

  // ── Accuracy tracking ──
  const answerLength = userText.replace(/\{[^}]+\}/g, "").trim().length;
  const isComplete = answerLength > 10;
  trackAccuracy(sessionId, userText, nextQuestion);

  // ── Total latency ──
  const totalLatency = Date.now() - requestStartTime;
  trackLatency(sessionId, "question_response", totalLatency);

  // ══════════════════════════════════════════
  // 📊 METRICS LOG (matching 4-service format)
  // ══════════════════════════════════════════
  console.log("═══════════════ 📊 METRICS (Hume EVI) ═══════════════");
  console.log(`📊 STT:         Handled by Hume EVI (not measured separately)`);
  console.log(`📊 Emotion:     ${emotionTime}ms (${emotionSource})`);
  if (topEmotions.length > 0) {
    console.log(
      `📊 Top emotion: ${topEmotions[0].emotion} (${(topEmotions[0].score * 100).toFixed(1)}%)`,
    );
  }
  console.log(`📊 Logic:       ${logicTime}ms`);
  console.log(`📊 TTS:         Handled by Hume EVI (not measured separately)`);
  console.log(`📊 Backend total: ${totalLatency}ms`);
  console.log(`📊 Transcript:  "${userText.substring(0, 80)}"`);
  console.log(
    `📊 Accuracy:    ${isComplete ? "complete" : "short"} answer (${answerLength} chars)`,
  );
  console.log(`📊 Response:    "${nextQuestion.substring(0, 60)}..."`);
  console.log("═══════════════════════════════════════════════════════");

  return sendSSEResponse(res, nextQuestion);
});

// Webhook for session end
app.post("/webhook", async (req, res) => {
  const event = req.body;
  const eventName = event.event_name || event.type;
  const sessionId =
    event.session_id || event.custom_session_id || event.chat_id;

  if (!sessionId) {
    return res.status(200).send("OK");
  }

  if (eventName === "chat_started") {
    createSession(sessionId, event.chat_id || "unknown");
    console.log("🆕 Session Started:", sessionId);
  } else if (eventName === "chat_ended") {
    updateSession(sessionId, {
      status: "completed",
      endTime: new Date().toISOString(),
    });

    // Generate final metrics
    const summary = endSession(sessionId);

    if (summary) {
      console.log("");
      console.log("╔══════════════════════════════════════════════════════╗");
      console.log("║         📊 SESSION SUMMARY (Hume EVI)               ║");
      console.log("╠══════════════════════════════════════════════════════╣");
      console.log(
        `║ Duration:        ${(summary.duration / 1000).toFixed(1).padStart(6)}s                         ║`,
      );
      console.log("╠══════════════════════════════════════════════════════╣");
      console.log("║ ⏱️  LATENCY                                          ║");
      console.log(
        `║   Avg backend:   ${String(summary.avgLatency).padStart(6)}ms                        ║`,
      );
      console.log(
        `║   P95 backend:   ${String(summary.p95Latency).padStart(6)}ms                        ║`,
      );
      console.log("║   Note: STT + TTS handled by Hume EVI (not split)   ║");
      console.log("╠══════════════════════════════════════════════════════╣");
      console.log("║ ✅ ACCURACY                                         ║");
      console.log(
        `║   Completion rate: ${summary.completionRate}%                            ║`,
      );
      console.log("╠══════════════════════════════════════════════════════╣");
      console.log("║ 🎭 TOP EMOTIONS (from voice prosody)                ║");
      if (summary.dominantEmotions && summary.dominantEmotions.length > 0) {
        summary.dominantEmotions.forEach((e) => {
          console.log(
            `║   ${e.emotion}: ${e.count} time(s)                                   ║`,
          );
        });
      } else {
        console.log("║   No emotions detected                               ║");
      }
      console.log("╚══════════════════════════════════════════════════════╝");
      console.log("");
    }
  }
  res.status(200).send("OK");
});

app.get("/metrics/:sessionId", (req, res) => {
  const { getSessionMetrics } = require("./metrics");
  const metrics = getSessionMetrics(req.params.sessionId);
  res.json(metrics || { error: "Session not found" });
});

app.get("/metrics", (req, res) => {
  const { getAllMetrics } = require("./metrics");
  res.json(getAllMetrics());
});

app.get("/report", (req, res) => {
  generateReport();
  res.json({ message: "Report generated in console" });
});

app.get("/health", (req, res) => res.json({ status: "Backend active" }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚀 Medical Backend (Hume EVI) running on port ${PORT}`);
  console.log(`📊 Metrics: GET /metrics`);
  console.log(`📊 Report:  GET /report\n`);
});
