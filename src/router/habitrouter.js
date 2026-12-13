const express = require("express");
const Habit = require("../models/habit");
const HabitLog = require("../models/habitlog");
const { userauth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const { emitToUser } = require("../socket");
const { computeStreaks } = require("../utils/streaks");
const {
  validate,
  createHabitSchema,
  updateHabitSchema,
  toggleHabitSchema,
  heatmapQuerySchema,
  streakQuerySchema,
} = require("../utils/validation");

const habitRouter = express.Router();

// The longest range one heatmap request may cover.
const MAX_HEATMAP_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

const findOwnHabit = async (req) => {
  const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
  if (!habit) throw new HttpError(404, "Habit not found");
  return habit;
};

// GET /api/habits?date=2026-10-03
// Your active habits, each with `done: true/false` for that day.
// The app sends today's date in your timezone, so "today" is always your today.
habitRouter.get("/habits", userauth, async (req, res) => {
  const habits = await Habit.find({ user: req.user._id, archived: false }).sort({ createdAt: 1 });

  const date = req.query.date;
  let doneIds = new Set();
  if (date) {
    const logs = await HabitLog.find({ user: req.user._id, date }).select("habit");
    doneIds = new Set(logs.map((l) => l.habit.toString()));
  }

  res.json({
    habits: habits.map((h) => ({ ...h.toObject(), done: doneIds.has(h._id.toString()) })),
  });
});

// GET /api/habits/heatmap?from=2026-07-01&to=2026-10-08
// How many habits you ticked on each day in the range (both ends included).
// Days with no ticks are left out; the app treats a missing day as 0.
habitRouter.get("/habits/heatmap", userauth, async (req, res) => {
  const result = heatmapQuerySchema.safeParse(req.query);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HttpError(400, `${first.path.join(".")}: ${first.message}`);
  }
  const { from, to } = result.data;

  // "YYYY-MM-DD" strings sort in date order, so they can be compared directly.
  if (from > to) throw new HttpError(400, "from must not be after to");
  const span = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (!(span <= MAX_HEATMAP_DAYS)) {
    throw new HttpError(400, `Range must be a valid one of at most ${MAX_HEATMAP_DAYS} days`);
  }

  // One HabitLog = one tick, so the count for a day is its number of logs.
  const days = await HabitLog.aggregate([
    { $match: { user: req.user._id, date: { $gte: from, $lte: to } } },
    { $group: { _id: "$date", count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, date: "$_id", count: 1 } },
  ]);

  res.json({ from, to, days });
});

// GET /api/habits/streaks?date=2026-10-03
// Current and longest streak for each active habit. `date` is today in your timezone.
habitRouter.get("/habits/streaks", userauth, async (req, res) => {
  const result = streakQuerySchema.safeParse(req.query);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new HttpError(400, `${first.path.join(".")}: ${first.message}`);
  }
  const { date: today } = result.data;

  const habits = await Habit.find({ user: req.user._id, archived: false }).sort({ createdAt: 1 });

  // One row per habit holding all its tick dates in order, then the streak maths in JS.
  const rows = await HabitLog.aggregate([
    { $match: { user: req.user._id, habit: { $in: habits.map((h) => h._id) }, date: { $lte: today } } },
    { $sort: { date: 1 } },
    { $group: { _id: "$habit", dates: { $push: "$date" } } },
  ]);
  const datesByHabit = new Map(rows.map((r) => [r._id.toString(), r.dates]));

  res.json({
    streaks: habits.map((h) => ({
      habitId: h._id,
      ...computeStreaks(datesByHabit.get(h._id.toString()) ?? [], h.days, today),
    })),
  });
});

// POST /api/habits — create a habit
habitRouter.post("/habits", userauth, validate(createHabitSchema), async (req, res) => {
  const habit = await Habit.create({ ...req.body, user: req.user._id });
  emitToUser(req.user._id, "habit:changed", { habit });
  res.status(201).json({ habit });
});

// PATCH /api/habits/:id — rename, change days, or archive
habitRouter.patch("/habits/:id", userauth, validate(updateHabitSchema), async (req, res) => {
  const habit = await findOwnHabit(req);
  Object.assign(habit, req.body);
  await habit.save();
  emitToUser(req.user._id, "habit:changed", { habit });
  res.json({ habit });
});

// DELETE /api/habits/:id — delete a habit and all its history
habitRouter.delete("/habits/:id", userauth, async (req, res) => {
  const habit = await findOwnHabit(req);
  await HabitLog.deleteMany({ habit: habit._id });
  await habit.deleteOne();
  emitToUser(req.user._id, "habit:deleted", { id: habit._id });
  res.status(204).end();
});

// POST /api/habits/:id/toggle  { "date": "2026-10-03" }
// Ticks the habit for that day, or unticks it if it was already ticked.
habitRouter.post("/habits/:id/toggle", userauth, validate(toggleHabitSchema), async (req, res) => {
  const habit = await findOwnHabit(req);
  const { date } = req.body;

  const removed = await HabitLog.findOneAndDelete({ habit: habit._id, date });
  if (!removed) {
    await HabitLog.create({ user: req.user._id, habit: habit._id, date });
  }
  emitToUser(req.user._id, "habit:toggled", { habitId: habit._id, date, done: !removed });
  res.json({ habitId: habit._id, date, done: !removed });
});

module.exports = habitRouter;
