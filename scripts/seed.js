// npm run seed: creates (or resets) a demo user with 12 weeks of workouts in which the
// bench press clearly plateaus, plus a strength goal, so the agent, the dashboard and
// the consistency heatmap all have something real to show.
// Safe to run again: it only touches the demo user's own data.
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const connectDB = require("../src/config/database");
const { User } = require("../src/models/user");
const Workout = require("../src/models/workout");
const SavedPlan = require("../src/models/savedplan");
const AgentLog = require("../src/models/agentlog");
const Goal = require("../src/models/goal");

const DEMO = { emailId: "demo@healthup.dev", password: "Demo!Pass123" };
const WEEKS = 12; // the heatmap shows the last 12 weeks, Monday to Sunday
const DAY_MS = 24 * 60 * 60 * 1000;

const sets = (...pairs) => pairs.map(([weight, reps]) => ({ weight, reps, done: true }));

// One value per week (week 0 is the oldest).
// Bench: climbs 50 -> 80 kg over weeks 1-8, then sits at 80 kg for 4 weeks and slips
// (5, 5, 4, 4 reps), so the estimated 1RM stops rising.
const bench = [50, 55, 60, 62.5, 67.5, 72.5, 77.5, 80, 80, 80, 80, 80];
const benchReps = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 4, 4];
const squat = [70, 75, 80, 80, 85, 90, 90, 95, 95, 100, 100, 105];
const ohp = [30, 32.5, 35, 35, 37.5, 40, 40, 42.5, 42.5, 45, 45, 47.5];

// Real life has gaps: a few missed sessions, and some Fridays with a second short workout.
const MISSED = new Set(["3:legs", "6:pushB", "9:pushB"]);
const EXTRA_ARMS = new Set([2, 5, 8, 11]);

const buildWorkouts = (userId) => {
  // Monday of the current week (UTC), then back to the Monday 11 weeks earlier.
  const now = new Date();
  const monday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - ((now.getUTCDay() + 6) % 7) * DAY_MS;
  const start = monday - (WEEKS - 1) * 7 * DAY_MS;
  const workouts = [];

  for (let w = 0; w < WEEKS; w++) {
    // Noon UTC keeps each workout on the same calendar day in almost every timezone.
    const at = (dayOffset, hour = 12) => new Date(start + (w * 7 + dayOffset) * DAY_MS + hour * 60 * 60 * 1000);
    const make = (title, startedAt, exercises) => ({
      user: userId,
      title,
      startedAt,
      finishedAt: new Date(startedAt.getTime() + 60 * 60 * 1000),
      exercises,
    });

    workouts.push(
      make("Push A", at(0), [
        { name: "Bench press", sets: sets([bench[w], 5], [bench[w], benchReps[w]], [bench[w], benchReps[w]]) },
        { name: "Overhead press", sets: sets([ohp[w], 8], [ohp[w], 7], [ohp[w], 6]) },
      ])
    );
    if (!MISSED.has(`${w}:legs`)) {
      workouts.push(make("Legs", at(2), [{ name: "Squat", sets: sets([squat[w], 5], [squat[w], 5], [squat[w], 5]) }]));
    }
    if (!MISSED.has(`${w}:pushB`)) {
      // Lighter weight for more reps, so the estimated 1RM stays flat too.
      workouts.push(
        make("Push B", at(4), [
          { name: "Bench press", sets: sets([bench[w] - 5, 8], [bench[w] - 5, 7], [bench[w] - 5, 6]) },
        ])
      );
    }
    if (EXTRA_ARMS.has(w)) {
      workouts.push(make("Arms", at(4, 17), [{ name: "Barbell curl", sets: sets([30, 10], [30, 9], [30, 8]) }]));
    }
  }
  // The current week is only partly over: drop anything dated in the future.
  return workouts.filter((x) => x.startedAt.getTime() <= Date.now());
};

(async () => {
  await connectDB();

  let user = await User.findOne({ emailId: DEMO.emailId });
  if (!user) {
    user = new User({
      firstName: "Demo",
      lastName: "Lifter",
      emailId: DEMO.emailId,
      password: await bcrypt.hash(DEMO.password, 10),
      age: 25,
      gender: "male",
    });
    await user.save();
  }

  await Promise.all([
    Workout.deleteMany({ user: user._id }),
    SavedPlan.deleteMany({ user: user._id }),
    AgentLog.deleteMany({ user: user._id }),
    Goal.deleteMany({ user: user._id }),
  ]);

  // A goal 12 weeks out, so the dashboard countdown and the coach have something to work with.
  const targetDate = new Date(Date.now() + 84 * DAY_MS).toISOString().slice(0, 10);
  await Goal.create({
    user: user._id,
    goalType: "strength",
    targetDate,
    daysPerWeek: 3,
    equipment: "full_gym",
    experience: "intermediate",
    notes: "I want to bench 100 kg. My left shoulder gets tired on high-volume days.",
  });

  const workouts = await Workout.insertMany(buildWorkouts(user._id));

  console.log(`Seeded ${workouts.length} workouts over ${WEEKS} weeks for ${DEMO.emailId}`);
  console.log(`Login: ${DEMO.emailId} / ${DEMO.password}`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error("Seed failed:", err.message);
  process.exit(1);
});
