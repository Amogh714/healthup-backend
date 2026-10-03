const mongoose = require("mongoose");

const habitSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true, trim: true, maxlength: 40 },
    // Days of the week this habit is planned for: 0 = Sunday ... 6 = Saturday.
    days: { type: [Number], default: [0, 1, 2, 3, 4, 5, 6] },
    // Archived habits are hidden but their history stays for the heatmap.
    archived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

habitSchema.index({ user: 1, archived: 1 });

module.exports = mongoose.model("Habit", habitSchema);
