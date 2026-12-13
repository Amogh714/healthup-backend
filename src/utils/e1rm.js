const Workout = require("../models/workout");

// One row per workout: the best Epley estimate (w * (1 + reps / 30)) among its
// finished sets for this exercise. Shared by /workouts/predict and the agent's
// plateau tool so both read the same numbers. `userId` must come from the JWT.
// Returns the most recent `limit` sessions, oldest first.
const bestE1RMBySession = async (userId, name, limit = 8) => {
  return Workout.aggregate([
    { $match: { user: userId, "exercises.name": name } },
    { $unwind: "$exercises" },
    { $match: { "exercises.name": name } },
    { $unwind: "$exercises.sets" },
    { $match: { "exercises.sets.done": true, "exercises.sets.weight": { $gt: 0 }, "exercises.sets.reps": { $gt: 0 } } },
    {
      $group: {
        _id: "$_id",
        date: { $first: "$startedAt" },
        e1rm: {
          $max: {
            $cond: [
              { $lte: ["$exercises.sets.reps", 1] },
              "$exercises.sets.weight",
              { $multiply: ["$exercises.sets.weight", { $add: [1, { $divide: ["$exercises.sets.reps", 30] }] }] },
            ],
          },
        },
      },
    },
    { $sort: { date: -1 } },
    { $limit: limit }, // recent form matters more than old history
    { $sort: { date: 1 } },
    { $project: { _id: 0, date: 1, e1rm: 1 } },
  ]).collation({ locale: "en", strength: 2 }); // "bench press" matches "Bench Press"
};

module.exports = { bestE1RMBySession };
