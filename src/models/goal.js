const mongoose = require("mongoose");
const { GOAL_TYPES, EQUIPMENT, EXPERIENCE } = require("../agent/schemas");

// One goal per user. targetDate is a "YYYY-MM-DD" string, like the habit days, so
// it means the same calendar day wherever the server runs.
const goalSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    goalType: { type: String, enum: GOAL_TYPES, required: true },
    targetDate: { type: String, required: true },
    daysPerWeek: { type: Number, min: 2, max: 6, required: true },
    equipment: { type: String, enum: EQUIPMENT, required: true },
    experience: { type: String, enum: EXPERIENCE, required: true },
    notes: { type: String, maxlength: 300, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Goal", goalSchema);
