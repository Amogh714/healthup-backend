const express = require("express");
const Habit = require("../models/habit");
const HabitLog = require("../models/habitlog");
const { userAuth } = require("../middlewares/auth");
const { HttpError } = require("../utils/errors");
const {
  validate,
  createHabitSchema,
  updateHabitSchema,
  toggleHabitSchema,
} = require("../utils/validation");

const habitRouter = express.Router();

const findOwnHabit = async (req) => {
  const habit = await Habit.findOne({ _id: req.params.id, user: req.user._id });
  if (!habit) throw new HttpError(404, "Habit not found");
  return habit;
};

// GET /api/habits?date=2026-10-03
// Your active habits, each with `done: true/false` for that day.
// The app sends today's date in your timezone, so "today" is always your today.
habitRouter.get("/habits", userAuth, async (req, res) => {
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

// POST /api/habits — create a habit
habitRouter.post("/habits", userAuth, validate(createHabitSchema), async (req, res) => {
  const habit = await Habit.create({ ...req.body, user: req.user._id });
  res.status(201).json({ habit });
});

// PATCH /api/habits/:id — rename, change days, or archive
habitRouter.patch("/habits/:id", userAuth, validate(updateHabitSchema), async (req, res) => {
  const habit = await findOwnHabit(req);
  Object.assign(habit, req.body);
  await habit.save();
  res.json({ habit });
});

// DELETE /api/habits/:id — delete a habit and all its history
habitRouter.delete("/habits/:id", userAuth, async (req, res) => {
  const habit = await findOwnHabit(req);
  await HabitLog.deleteMany({ habit: habit._id });
  await habit.deleteOne();
  res.status(204).end();
});

// POST /api/habits/:id/toggle  { "date": "2026-10-03" }
// Ticks the habit for that day, or unticks it if it was already ticked.
habitRouter.post("/habits/:id/toggle", userAuth, validate(toggleHabitSchema), async (req, res) => {
  const habit = await findOwnHabit(req);
  const { date } = req.body;

  const removed = await HabitLog.findOneAndDelete({ habit: habit._id, date });
  if (!removed) {
    await HabitLog.create({ user: req.user._id, habit: habit._id, date });
  }
  res.json({ habitId: habit._id, date, done: !removed });
});

module.exports = habitRouter;
