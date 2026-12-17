const { z } = require("zod");

// The weekly split the model must produce. Tight limits on purpose: the model's
// output is untrusted, so anything outside these bounds is rejected before it
// reaches the user. A split repeats every week until the goal date.
const planSchema = z
  .object({
    title: z.string().trim().min(1).max(80),
    rationale: z.string().trim().min(1).max(600),
    split: z
      .array(
        z.object({
          weekday: z.number().int().min(1).max(7), // 1 = Monday ... 7 = Sunday
          focus: z.string().trim().min(1).max(60),
          exercises: z
            .array(
              z.object({
                name: z.string().trim().min(1).max(60),
                sets: z.number().int().min(1).max(10),
                reps: z.number().int().min(1).max(30),
                weightKg: z.number().min(0).max(500), // 0 for bodyweight work
              })
            )
            .min(1)
            .max(8),
        })
      )
      .min(2)
      .max(6),
  })
  .refine((p) => new Set(p.split.map((d) => d.weekday)).size === p.split.length, {
    message: "each weekday can appear only once",
    path: ["split"],
  });

const GOAL_TYPES = ["fat_loss", "muscle_gain", "strength", "recomposition"];
const EQUIPMENT = ["full_gym", "home_dumbbells", "bodyweight_only"];
const EXPERIENCE = ["beginner", "intermediate", "advanced"];
const MAX_GOAL_DAYS = 730;
const DAY_MS = 24 * 60 * 60 * 1000;
const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");

// What PUT /api/goal accepts. `notes` is free text typed by the user, so it is
// length-capped here and treated as untrusted data when the agent reads it.
const goalSchema = z.object({
  goalType: z.enum(GOAL_TYPES),
  targetDate: dayString.refine((d) => !Number.isNaN(Date.parse(d)), "not a real date"),
  daysPerWeek: z.number().int().min(2).max(6),
  equipment: z.enum(EQUIPMENT),
  experience: z.enum(EXPERIENCE),
  notes: z.string().trim().max(300).default(""),
});

// "Today" in the user's timezone, sent by the app, for /api/plan/today.
const todayQuerySchema = z.object({ date: dayString });

// What /api/agent/run accepts. The length cap bounds token cost and the room
// for a long prompt-injection payload.
const MAX_PROMPT_CHARS = 500;
const runSchema = z.object({ prompt: z.string().trim().min(1).max(MAX_PROMPT_CHARS) });

const approveSchema = z.object({ planId: z.string().uuid() });

const exerciseName = z.string().trim().min(1).max(60);

module.exports = {
  planSchema, goalSchema, todayQuerySchema, runSchema, approveSchema, exerciseName,
  MAX_PROMPT_CHARS, MAX_GOAL_DAYS, DAY_MS, GOAL_TYPES, EQUIPMENT, EXPERIENCE,
};
