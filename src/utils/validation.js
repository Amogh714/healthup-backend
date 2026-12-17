const { z } = require("zod");
const validator = require("validator");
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
// Field names follow the user model (models/user.js).
const signupSchema = z.object({
  firstName: z.string().trim().min(1, "Name is required").max(50),
  lastName: z.string().trim().max(100).optional(),
  emailId: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

const loginSchema = z.object({
  emailId: z.string().trim().toLowerCase().email("Enter a valid email"),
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

// Adding one exercise to a workout. Sets are optional: it can start empty.
const addExerciseSchema = z.object({
  name: z.string().trim().min(1).max(60),
  sets: z.array(setSchema).max(30).optional(),
});

const createWorkoutSchema = z.object({
  title: z.string().trim().min(1).max(60).optional(),
  // Log a workout for an earlier day: "YYYY-MM-DD" in the user's timezone. Omit for "now".
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").optional(),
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
const validationatsignup=(req)=>{
    const {firstName,emailId,password}=req.body||{};
    if(typeof firstName!=="string"||firstName.trim()===""){
        throw new HttpError(400,"name is invalid please write a valid name");
    }
    else if(typeof emailId!=="string"||!validator.isEmail(emailId)){
        throw new HttpError(400,"email is invalid");
    }
    else if(typeof password!=="string"||!validator.isStrongPassword(password)){
        throw new HttpError(400,"please enter a strong password");
    }
}
const toggleHabitSchema = z.object({ date: day });

// The heatmap's date range. It arrives in the URL (?from=...&to=...), not the body.
const heatmapQuerySchema = z.object({ from: day, to: day });

// The workout heatmap also needs the user's timezone (an IANA name such as
// "Asia/Kolkata"), because a workout counts on the calendar day it happened for them.
const workoutHeatmapQuerySchema = heatmapQuerySchema.extend({ tz: z.string().max(64).default("UTC") });

// "Today" in the user's timezone, sent by the app (?date=...) for streaks.
const streakQuerySchema = z.object({ date: day });
const updateProfileValidation=(req)=>{
    const appendablefeilds=[
        "firstName",
        "lastName",
        "age",
        "gender"
    ];
    const feilds=Object.keys(req.body||{});
    //an empty or missing body has nothing to update
    const isvalidate=feilds.length>0&&feilds.every((feild)=>appendablefeilds.includes(feild));

    return isvalidate;
}

module.exports = {
  validate,
  validationatsignup,
  updateProfileValidation,
  signupSchema,
  loginSchema,
  createWorkoutSchema,
  updateWorkoutSchema,
  addExerciseSchema,
  createHabitSchema,
  updateHabitSchema,
  toggleHabitSchema,
  heatmapQuerySchema,
  workoutHeatmapQuerySchema,
  streakQuerySchema,
};
