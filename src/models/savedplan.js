const mongoose = require("mongoose");

// A plan the agent proposed and the user approved. The shape is checked by the
// zod planSchema before it gets here, so the model only has to store it.
const savedPlanSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true },
    rationale: { type: String, required: true },
    sessions: [
      {
        _id: false,
        day: Number,
        focus: String,
        exercises: [{ _id: false, name: String, sets: Number, reps: Number, weightKg: Number }],
      },
    ],
  },
  { timestamps: true }
);

savedPlanSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("SavedPlan", savedPlanSchema);
