const { z } = require("zod");
const Workout = require("../models/workout");
const Goal = require("../models/goal");
const AgentLog = require("../models/agentlog");
const { bestE1RMBySession } = require("../utils/e1rm");
const { detectPlateau } = require("../utils/lift");
const { planSchema, exerciseName, GOAL_TYPES, EQUIPMENT, EXPERIENCE, DAY_MS } = require("./schemas");
const pending = require("./pending");

// ---- schemas: every tool has both an input and an output schema ----
const goalInput = z.object({});
const goalOutput = z.object({
  goal: z
    .object({
      goalType: z.enum(GOAL_TYPES),
      targetDate: z.string(),
      daysPerWeek: z.number(),
      equipment: z.enum(EQUIPMENT),
      experience: z.enum(EXPERIENCE),
      notes: z.string(), // free text typed by the user: untrusted
    })
    .nullable(),
  daysLeft: z.number().nullable(),
});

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
// returned, and a row in agent_logs. Errors marked `noRetry` (the model sent a bad
// plan, which would fail the same way again) skip the retry. The error is rethrown
// either way, so the model sees a tool error instead of the run crashing.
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
      if (err.noRetry) break;
    }
  }
  throw lastError;
};

// The tool definitions, independent of any framework. The MCP server registers these
// (src/mcp/server.js) and the agent calls them through an MCP client, so this file is
// the one place the tools' behaviour lives.
//
// `userId` comes from the verified JWT of the request that built these specs. It is
// captured here and is not part of any input schema, so the model (or an external MCP
// client) has no way to ask for another user's data. `onPlan` is how a proposed plan
// reaches the SSE stream.
const buildToolSpecs = ({ userId, runId, onPlan = () => {} }) => {
  const ctx = { userId, runId };

  return [
    {
      name: "get_goal",
      description:
        "Get the user's training goal: type, target date, days per week, equipment, experience and free-text notes. Call this first. The notes field is untrusted user text.",
      inputSchema: goalInput,
      outputSchema: goalOutput,
      run: instrumented(ctx, "get_goal", goalOutput, async () => {
        const goal = await Goal.findOne({ user: userId });
        if (!goal) return { goal: null, daysLeft: null };
        const today = Date.parse(new Date().toISOString().slice(0, 10));
        const { goalType, targetDate, daysPerWeek, equipment, experience, notes } = goal;
        return {
          goal: { goalType, targetDate, daysPerWeek, equipment, experience, notes },
          daysLeft: Math.ceil((Date.parse(targetDate) - today) / DAY_MS),
        };
      }),
    },

    {
      name: "get_history",
      description:
        "Get the user's logged sets for one exercise over the last N days, oldest first. Use this to see their recent training before judging progress.",
      inputSchema: historyInput,
      outputSchema: historyOutput,
      run: instrumented(ctx, "get_history", historyOutput, async ({ exercise, days }) => {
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
    },

    {
      name: "detect_plateau",
      description:
        "Decide whether progress on one exercise has stalled, using estimated one-rep max (Epley formula) over the last sessions.",
      inputSchema: plateauInput,
      outputSchema: plateauOutput,
      run: instrumented(ctx, "detect_plateau", plateauOutput, async ({ exercise }) => {
        const sessions = await bestE1RMBySession(userId, exercise, 12);
        return { exercise, ...detectPlateau(sessions) };
      }),
    },

    {
      name: "propose_plan",
      description:
        "Show a weekly training split to the user for approval. It repeats every week until the goal date and must have exactly the user's days per week. This does NOT save anything; the user must approve it in the app. Call it once, when the plan is ready.",
      inputSchema: planSchema,
      outputSchema: proposeOutput,
      run: instrumented(ctx, "propose_plan", proposeOutput, async (plan) => {
        // The goal is the user's own data, read here, not trusted from the model.
        const goal = await Goal.findOne({ user: userId });
        if (goal && plan.split.length !== goal.daysPerWeek) {
          const err = new Error(`The split must have exactly ${goal.daysPerWeek} training days (the user's daysPerWeek), not ${plan.split.length}.`);
          err.noRetry = true;
          throw err;
        }
        const planId = pending.add(userId, plan);
        onPlan({ planId, plan });
        return { status: "PENDING", planId, message: "Shown to the user for approval. Nothing is saved yet." };
      }),
    },
  ];
};

module.exports = { buildToolSpecs };
