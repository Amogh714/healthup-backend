const mongoose = require("mongoose");

// One document = "this habit was done on this day".
// Ticking creates one, unticking deletes it.
const habitLogSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    habit: { type: mongoose.Schema.Types.ObjectId, ref: "Habit", required: true },
    // The user's local day as "YYYY-MM-DD". Storing the day as text (not a Date)
    // means 11:30 pm in India never slides into the next day in UTC.
    date: { type: String, required: true },
  },
  { timestamps: true }
);

// A habit can only be done once per day; double taps can't create duplicates.
habitLogSchema.index({ habit: 1, date: 1 }, { unique: true });
// For the streak and heatmap queries (Day 3 and 4): "this user's logs by day".
habitLogSchema.index({ user: 1, date: 1 });

module.exports = mongoose.model("HabitLog", habitLogSchema);
