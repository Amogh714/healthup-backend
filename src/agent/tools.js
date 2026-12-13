const { tool } = require("ai");
const { z } = require("zod");
const Workout = require("../models/workout");
const AgentLog = require("../models/agentlog");
const { bestE1RMBySession } = require("../utils/e1rm");
const { detectPlateau } = require("../utils/lift");
const { planSchema, exerciseName } = require("./schemas");
const pending = require("./pending");

const DAY_MS = 24 * 60 * 60 * 1000;

// ---- schemas: every tool has both an input and an output schema ----
const historyInput = z.object({
  exercise: exerciseName,
  days: z.number().int().min(7).max(120).default(56),
});
const historyOutput = z.object({
  exercise: z.string(),
  sessions: z.array(
    z.object({ date: z.string(), sets: z.array(z.object({ weightKg: z.number(), reps: z.number() })) })
  ),
});

const plateauInput = z.object({ exercise: exerciseName });
const plateauOutput = z.object({
  exercise: z.string(),
  status: z.enum(["stalled", "progressing", "insufficient_data"]),
  sessionsAnalysed: z.number(),
  bestEarlier1RM: z.number().optional(),
  bestRecent1RM: z.number().optional(),
  changePerWeek: z.number().optional(),
});

const proposeOutput = z.object({ status: z.literal("PENDING"), planId: z.string(), message: z.string() });

// Runs one tool call with timing, one retry on failure, a zod check of what it
// returned, and a row in agent_logs. Tool errors are rethrown, so the SDK reports
// them to the model as a tool error instead of crashing the run.
const instrumented = ({ userId, runId }, name, outputSchema, fn) => async (input) => {
  let lastError;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    try {
      const output = outputSchema.parse(await fn(input));
      await AgentLog.create({ user: userId, runId, kind: "tool", name, durationMs: Date.now() - started, success: true });
      return output;
    } catch (err) {
      lastError = err;
      await AgentLog.create({
        user: userId, runId, kind: "tool", name, durationMs: Date.now() - started, success: false, error: err.message,
      }).catch(() => {}); // a logging failure must not hide the real error
    }
  }
  throw lastError;
};

// `userId` comes from the verified JWT in the route. It is captured here, not part of
// any tool's input schema, so the model has no way to ask for another user's data.
// `onPlan` is how a proposed plan reaches the SSE stream.
const buildTools = ({ userId, runId, onPlan }) => {
  const ctx = { userId, runId };

  return {
    get_history: tool({
      description:
        "Get the user's logged sets for one exercise over the last N days, oldest first. Use this to see their recent training before judging progress.",
      inputSchema: historyInput,
      outputSchema: historyOutput,
      execute: instrumented(ctx, "get_history", historyOutput, async ({ exercise, days }) => {
        const since = new Date(Date.now() - days * DAY_MS);
        const workouts = await Workout.find({ user: userId, startedAt: { $gte: since }, "exercises.name": exercise })
          .collation({ locale: "en", strength: 2 })
          .sort({ startedAt: 1 })
          .limit(30)
          .select("startedAt exercises");

        const sessions = [];
        for (const w of workouts) {
          const ex = w.exercises.find((e) => e.name.toLowerCase() === exercise.toLowerCase());
          const sets = (ex?.sets ?? [])
            .filter((s) => s.done && s.weight > 0 && s.reps > 0)
            .slice(0, 10)
            .map((s) => ({ weightKg: s.weight, reps: s.reps }));
          if (sets.length) sessions.push({ date: w.startedAt.toISOString().slice(0, 10), sets });
        }
        return { exercise, sessions };
      }),
    }),

    detect_plateau: tool({
      description:
        "Decide whether progress on one exercise has stalled, using estimated one-rep max (Epley formula) over the last sessions.",
      inputSchema: plateauInput,
      outputSchema: plateauOutput,
      execute: instrumented(ctx, "detect_plateau", plateauOutput, async ({ exercise }) => {
        const sessions = await bestE1RMBySession(userId, exercise, 12);
        return { exercise, ...detectPlateau(sessions) };
      }),
    }),

    propose_plan: tool({
      description:
        "Show a 2-week training plan to the user for approval. This does NOT save anything; the user must approve it in the app. Call it once, when the plan is ready.",
      inputSchema: planSchema,
      outputSchema: proposeOutput,
      execute: instrumented(ctx, "propose_plan", proposeOutput, async (plan) => {
        const planId = pending.add(userId, plan);
        onPlan({ planId, plan });
        return { status: "PENDING", planId, message: "Shown to the user for approval. Nothing is saved yet." };
      }),
    }),
  };
};

module.exports = { buildTools };
