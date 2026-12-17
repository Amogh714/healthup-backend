const express = require("express");
const SavedPlan = require("../models/savedplan");
const AgentLog = require("../models/agentlog");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const { validate } = require("../utils/validation");
const { runSchema, approveSchema } = require("../agent/schemas");
const { runAgent } = require("../agent/agent");
const { getModel } = require("../agent/model");
const pending = require("../agent/pending");

const agentRouter = express.Router();

// 60 s by default; AGENT_TIMEOUT_MS overrides it (the tests use a short one).
const RUN_TIMEOUT_MS = () => Number(process.env.AGENT_TIMEOUT_MS) || 60_000;

// POST /api/agent/run  { "prompt": "My bench has stalled, plan my next 2 weeks." }
// Streams the agent's progress as Server-Sent Events. SSE over WebSocket because the
// data only flows server -> client, and it is plain HTTP, so the cookie auth and
// CORS setup keep working unchanged.
agentRouter.post("/run", userauth, validate(runSchema), async (req, res) => {
  const model = getModel();
  if (!model) throw new HttpError(503, "The AI coach is not configured (missing GEMINI_API_KEY)");

  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // stops nginx-style proxies from holding the stream back
  });
  res.flushHeaders(); // send the headers now so the browser starts reading at once
  res.write(": open\n\n"); // an SSE comment: makes a buffering proxy forward the first bytes

  const emit = (type, data) => {
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  // The browser's Stop button aborts the fetch, which closes the socket. Passing the
  // signal down cancels the Gemini request instead of paying for tokens nobody reads.
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  // Overall deadline: a hung model call ends with a clear error event instead of
  // leaving the UI on "thinking" forever. Aborting also cancels the Gemini request.
  const timer = setTimeout(() => {
    emit("error", { message: "The coach took too long to respond. Please try again." });
    controller.abort();
  }, RUN_TIMEOUT_MS());

  try {
    await runAgent({ userId: req.user._id, prompt: req.body.prompt, model, signal: controller.signal, emit });
  } finally {
    clearTimeout(timer);
  }
  res.end();
});

// POST /api/agent/approve  { "planId": "<uuid from the plan_pending event>" }
// The only place a plan is saved. It saves the plan the agent proposed (held
// server-side), not whatever the client sends, so the user approves exactly what they saw.
agentRouter.post("/approve", userauth, validate(approveSchema), async (req, res) => {
  const plan = pending.take(req.user._id, req.body.planId);
  if (!plan) throw new HttpError(404, "That plan was not found or has expired");

  // Approving makes this the one active plan; older ones stay as history.
  await SavedPlan.updateMany({ user: req.user._id, active: true }, { active: false });
  const saved = await SavedPlan.create({ ...plan, user: req.user._id, active: true });
  res.status(201).json({ plan: saved });
});

// GET /api/agent/logs — the current user's most recent LLM and tool calls
agentRouter.get("/logs", userauth, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const logs = await AgentLog.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(limit);
  res.json({ logs });
});

module.exports = agentRouter;
