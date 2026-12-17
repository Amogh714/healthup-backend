const express = require("express");
const Workout = require("../models/workout");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const { emitToUser } = require("../socket");
const { projectLift } = require("../utils/lift");
const { bestE1RMBySession } = require("../utils/e1rm");
const { coachingFor } = require("../utils/gemini");
const {
  validate,
  createWorkoutSchema,
  updateWorkoutSchema,
  addExerciseSchema,
  workoutHeatmapQuerySchema,
} = require("../utils/validation");

const workoutRouter = express.Router();

// A workout with no edits for this long counts as abandoned.
const STALE_AFTER_MS = 3 * 60 * 60 * 1000; // 3 hours
const MAX_EXERCISES = 30; // same limit as updateWorkoutSchema
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HEATMAP_DAYS = 366; // same limit as the habit heatmap
const MAX_BACKDATE_DAYS = 366; // how far back a workout can be logged

// Every query includes `user: req.user._id`, so nobody can read or change
// someone else's workout even if they guess its id.
const findOwnWorkout = async (req) => {
  const workout = await Workout.findOne({ _id: req.params.id, user: req.user._id });
  if (!workout) throw new HttpError(404, "Workout not found");
  return workout;
};

// Closes workouts the user forgot to finish. The end time is the last edit,
// so durations stay honest. A workout with no finished sets is deleted.
// Runs only when this user opens or starts a workout, so no cron job is needed.
const closeStaleWorkouts = async (userId) => {
  const cutoff = new Date(Date.now() - STALE_AFTER_MS);
  const stale = await Workout.find({ user: userId, finishedAt: null, updatedAt: { $lt: cutoff } });

  for (const w of stale) {
    const hasDoneSet = w.exercises.some((ex) => ex.sets.some((s) => s.done));
    if (!hasDoneSet) {
      await w.deleteOne();
      continue;
    }
    // updateOne with timestamps off, so updatedAt isn't bumped to "now".
    await Workout.updateOne({ _id: w._id }, { finishedAt: w.updatedAt, autoClosed: true }, { timestamps: false });
  }
};

// GET /api/workouts — your recent workouts, newest first
workoutRouter.get("/workouts", userauth, async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 50);
  const workouts = await Workout.find({ user: req.user._id }).sort({ startedAt: -1 }).limit(limit);
  res.json({ workouts });
});

// GET /api/workouts/active — the unfinished workout, so the app can resume it
workoutRouter.get("/workouts/active", userauth, async (req, res) => {
  await closeStaleWorkouts(req.user._id);
  const workout = await Workout.findOne({ user: req.user._id, finishedAt: null }).sort({ startedAt: -1 });
  res.json({ workout });
});

// GET /api/workouts/previous?exercise=Bench%20press&exclude=<workoutId>
// The sets from the last time you did this exercise: the "Previous" column.
// Must be defined before "/workouts/:id", or "previous" would be read as an id.
workoutRouter.get("/workouts/previous", userauth, async (req, res) => {
  const name = String(req.query.exercise || "").trim();
  if (!name) throw new HttpError(400, "exercise is required");

  const filter = { user: req.user._id, "exercises.name": name };
  if (req.query.exclude) filter._id = { $ne: req.query.exclude };

  const last = await Workout.findOne(filter)
    .collation({ locale: "en", strength: 2 }) // "bench press" matches "Bench Press"
    .sort({ startedAt: -1 })
    .select({ startedAt: 1, "exercises.$": 1 }); // only the matching exercise

  res.json({ date: last?.startedAt ?? null, sets: last?.exercises[0]?.sets ?? [] });
});

// GET /api/workouts/heatmap?from=2026-09-21&to=2026-12-14&tz=Asia/Kolkata
// How many workouts you did on each day in the range (both ends included). Only
// workouts with at least one finished set count. Days with none are left out.
// Same shape as the habit heatmap: [{ date, count }], so the app can draw it the same way.
workoutRouter.get("/workouts/heatmap", userauth, async (req, res) => {
  const result = workoutHeatmapQuerySchema.safeParse(req.query);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HttpError(400, `${first.path.join(".")}: ${first.message}`);
  }
  const { from, to, tz } = result.data;

  try {
    new Intl.DateTimeFormat("en", { timeZone: tz }); // throws RangeError for an unknown zone
  } catch {
    throw new HttpError(400, "tz: unknown timezone");
  }
  if (from > to) throw new HttpError(400, "from must not be after to");
  const span = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (!(span <= MAX_HEATMAP_DAYS)) {
    throw new HttpError(400, `Range must be a valid one of at most ${MAX_HEATMAP_DAYS} days`);
  }

  const days = await Workout.aggregate([
    {
      // A padded window uses the (user, startedAt) index; the exact day check comes after grouping.
      $match: {
        user: req.user._id,
        "exercises.sets.done": true,
        startedAt: { $gte: new Date(Date.parse(from) - DAY_MS), $lt: new Date(Date.parse(to) + 2 * DAY_MS) },
      },
    },
    // The calendar day in the user's timezone, as "YYYY-MM-DD", so late evenings stay on their own day.
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$startedAt", timezone: tz } }, count: { $sum: 1 } } },
    { $match: { _id: { $gte: from, $lte: to } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, date: "$_id", count: 1 } },
  ]);

  res.json({ from, to, days });
});

// GET /api/workouts/predict?exercise=Bench%20press
// Estimates your one-rep max for each past session (Epley), fits a trend line and
// projects it 4 weeks ahead. Gemini then explains it in plain English.
// Must be defined before "/workouts/:id" for the same reason as "previous".
workoutRouter.get("/workouts/predict", userauth, async (req, res) => {
  const name = String(req.query.exercise || "").trim();
  if (!name) throw new HttpError(400, "exercise is required");

  const rows = await bestE1RMBySession(req.user._id, name);

  if (rows.length < 2) {
    throw new HttpError(400, "Need at least 2 workouts with finished sets for this exercise");
  }

  const sessions = rows.map((r) => ({ date: r.date, e1rm: r.e1rm }));
  const projection = projectLift(sessions);
  const coaching = await coachingFor(name, sessions, projection);

  res.json({ exercise: name, sessions, ...projection, coaching });
});

// POST /api/workouts — start a workout (only one unfinished at a time)
workoutRouter.post("/workouts", userauth, validate(createWorkoutSchema), async (req, res) => {
  await closeStaleWorkouts(req.user._id);
  const active = await Workout.findOne({ user: req.user._id, finishedAt: null });
  if (active) throw new HttpError(409, "Finish your current workout first");

  // Logging an earlier day: the workout is stamped at noon UTC of that date, which is the
  // same calendar day for anyone from UTC-12 to UTC+11. Without a date it starts now.
  const { date } = req.body;
  let startedAt;
  if (date) {
    const daysAgo = (Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(date)) / DAY_MS;
    if (Number.isNaN(daysAgo) || daysAgo < -1 || daysAgo > MAX_BACKDATE_DAYS) {
      throw new HttpError(400, `date must be a real day, not in the future, within ${MAX_BACKDATE_DAYS} days`);
    }
    if (daysAgo >= 1) startedAt = new Date(`${date}T12:00:00Z`);
  }

  const workout = await Workout.create({ user: req.user._id, title: req.body.title, startedAt });
  emitToUser(req.user._id, "workout:changed", { workout });
  res.status(201).json({ workout });
});

// GET /api/workouts/:id
workoutRouter.get("/workouts/:id", userauth, async (req, res) => {
  res.json({ workout: await findOwnWorkout(req) });
});

// PUT /api/workouts/:id — save the title, the whole exercise list, or finish it
workoutRouter.put("/workouts/:id", userauth, validate(updateWorkoutSchema), async (req, res) => {
  const workout = await findOwnWorkout(req);
  const { title, exercises, finished } = req.body;

  if (title !== undefined) workout.title = title;
  if (exercises !== undefined) workout.exercises = exercises;
  if (finished) workout.finishedAt = workout.finishedAt ?? new Date();

  await workout.save();
  emitToUser(req.user._id, "workout:changed", { workout });
  res.json({ workout });
});

// POST /api/workouts/:id/exercises  { "name": "Bench press", "sets"?: [...] }
// Adds one exercise to the end of the workout.
workoutRouter.post("/workouts/:id/exercises", userauth, validate(addExerciseSchema), async (req, res) => {
  const workout = await findOwnWorkout(req);
  if (workout.exercises.length >= MAX_EXERCISES) {
    throw new HttpError(400, `A workout can have at most ${MAX_EXERCISES} exercises`);
  }

  workout.exercises.push({ name: req.body.name, sets: req.body.sets ?? [] });
  await workout.save();
  emitToUser(req.user._id, "workout:changed", { workout });
  res.status(201).json({ workout });
});

// DELETE /api/workouts/:id/exercises/:index — remove one exercise and its sets
// Exercises have no id of their own, so they are picked by position: 0 is the first.
workoutRouter.delete("/workouts/:id/exercises/:index", userauth, async (req, res) => {
  const workout = await findOwnWorkout(req);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0 || index >= workout.exercises.length) {
    throw new HttpError(404, "Exercise not found");
  }

  workout.exercises.splice(index, 1);
  await workout.save();
  emitToUser(req.user._id, "workout:changed", { workout });
  res.json({ workout });
});

// DELETE /api/workouts/:id
workoutRouter.delete("/workouts/:id", userauth, async (req, res) => {
  const workout = await findOwnWorkout(req);
  await workout.deleteOne();
  emitToUser(req.user._id, "workout:deleted", { id: workout._id });
  res.status(204).end();
});

module.exports = workoutRouter;
