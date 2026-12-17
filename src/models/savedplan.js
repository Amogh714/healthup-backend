const mongoose = require("mongoose");

// A weekly split the agent proposed and the user approved. The shape is checked by
// the zod planSchema before it gets here. Only one plan per user is `active`.
const savedPlanSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    rationale: { type: String, required: true },
    active: { type: Boolean, default: true },
    split: [
      {
        _id: false,
        weekday: Number, // 1 = Monday ... 7 = Sunday
        focus: String,
        exercises: [{ _id: false, name: String, sets: Number, reps: Number, weightKg: Number }],
      },
    ],
  },
  { timestamps: true }
);

savedPlanSchema.index({ user: 1, active: 1 });

module.exports = mongoose.model("SavedPlan", savedPlanSchema);
