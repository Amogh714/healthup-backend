const { z } = require("zod");

// The plan the model must produce. Tight limits on purpose: the model's output is
// untrusted, so anything outside these bounds is rejected before it reaches the user.
const planSchema = z.object({
  title: z.string().trim().min(1).max(80),
  rationale: z.string().trim().min(1).max(600),
  sessions: z
    .array(
      z.object({
        day: z.number().int().min(1).max(14), // day number within the 2 weeks
        focus: z.string().trim().min(1).max(60),
        exercises: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(60),
              sets: z.number().int().min(1).max(10),
              reps: z.number().int().min(1).max(30),
              weightKg: z.number().min(0).max(500),
            })
          )
          .min(1)
          .max(8),
      })
    )
    .min(1)
    .max(14),
});

// What /api/agent/run accepts. The length cap bounds token cost and the room
// for a long prompt-injection payload.
const MAX_PROMPT_CHARS = 500;
const runSchema = z.object({ prompt: z.string().trim().min(1).max(MAX_PROMPT_CHARS) });

const approveSchema = z.object({ planId: z.string().uuid() });

const exerciseName = z.string().trim().min(1).max(60);

module.exports = { planSchema, runSchema, approveSchema, exerciseName, MAX_PROMPT_CHARS };
