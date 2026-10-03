const mongoose = require("mongoose");

// Sets and exercises live inside the workout document because they are always
// read and saved together with it, so one query gets everything.
const setSchema = new mongoose.Schema(
  {
    weight: { type: Number, min: 0, default: null }, // kg
    reps: { type: Number, min: 0, default: null },
    done: { type: Boolean, default: false },
  },
  { _id: false }
);

const exerciseSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    sets: { type: [setSchema], default: [] },
  },
  { _id: false }
);

const workoutSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, default: "Workout", trim: true },
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
    // true when the app closed a workout the user forgot to finish
    autoClosed: { type: Boolean, default: false },
    exercises: { type: [exerciseSchema], default: [] },
  },
  { timestamps: true }
);

// The most common query is "this user's workouts, newest first".
workoutSchema.index({ user: 1, startedAt: -1 });

module.exports = mongoose.model("Workout", workoutSchema);
