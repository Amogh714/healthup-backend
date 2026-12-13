const mongoose = require("mongoose");

// One row per LLM step or tool call the agent makes, so a run can be audited
// afterwards: what was called, how long it took, how many tokens it cost.
const agentLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    runId: { type: String, required: true },
    kind: { type: String, enum: ["llm", "tool"], required: true },
    name: { type: String, required: true }, // model id or tool name
    durationMs: { type: Number, required: true },
    inputTokens: { type: Number, default: null }, // LLM rows only
    outputTokens: { type: Number, default: null },
    success: { type: Boolean, required: true },
    error: { type: String, default: null },
  },
  { timestamps: true, collection: "agent_logs" }
);

agentLogSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("AgentLog", agentLogSchema);
