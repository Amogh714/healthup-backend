const { z } = require("zod");
const { HttpError } = require("./errors");

// Checks req.body against a schema. Bad input gets a 400 before the route runs,
// and req.body is replaced with the cleaned data.
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HttpError(400, `${first.path.join(".") || "body"}: ${first.message}`);
  }
  req.body = result.data;
  next();
};

// ---- Auth (for your authrouter) ----
const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(50),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});

// ---- Workouts ----
const setSchema = z.object({
  weight: z.number().min(0).max(1000).nullable(),
  reps: z.number().int().min(0).max(1000).nullable(),
  done: z.boolean(),
});

const exerciseSchema = z.object({
  name: z.string().trim().min(1).max(60),
  sets: z.array(setSchema).max(30),
});

const createWorkoutSchema = z.object({
  title: z.string().trim().min(1).max(60).optional(),
});

const updateWorkoutSchema = z.object({
  title: z.string().trim().min(1).max(60).optional(),
  exercises: z.array(exerciseSchema).max(30).optional(),
  finished: z.boolean().optional(),
});

// ---- Habits ----
// A day is sent as "YYYY-MM-DD" in the user's own timezone.
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

const createHabitSchema = z.object({
  name: z.string().trim().min(1).max(40),
  // Days of the week the habit is planned for: 0 = Sunday ... 6 = Saturday.
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
});

const updateHabitSchema = createHabitSchema.partial().extend({
  archived: z.boolean().optional(),
});

const toggleHabitSchema = z.object({ date: day });

module.exports = {
  validate,
  signupSchema,
  loginSchema,
  createWorkoutSchema,
  updateWorkoutSchema,
  createHabitSchema,
  updateHabitSchema,
  toggleHabitSchema,
};
