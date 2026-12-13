// npm run seed — creates (or resets) a demo user with 8 weeks of workouts in which
// the bench press clearly plateaus, so the agent has something real to analyse.
// Safe to run again: it only touches the demo user's own data.
require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const connectDB = require("../src/config/database");
const { User } = require("../src/models/user");
const Workout = require("../src/models/workout");
const SavedPlan = require("../src/models/savedplan");
const AgentLog = require("../src/models/agentlog");

const DEMO = { emailId: "demo@healthup.dev", password: "Demo!Pass123" };
const WEEKS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

const sets = (...pairs) => pairs.map(([weight, reps]) => ({ weight, reps, done: true }));

// Bench: climbs 60 -> 80 kg over weeks 1-5, then sits at 80 kg for 4 weeks and
// slips (5, 5, 4, 4 reps), so the estimated 1RM stops rising and starts falling.
const benchMonday = [60, 65, 70, 75, 80, 80, 80, 80];
const benchMondayReps = [5, 5, 5, 5, 5, 5, 4, 4];
const squatMonday = [80, 85, 85, 90, 90, 95, 95, 100];
const ohp = [40, 40, 42.5, 42.5, 45, 45, 47.5, 47.5];

const buildWorkouts = (userId) => {
  const start = Date.now() - WEEKS * 7 * DAY_MS;
  const workouts = [];

  for (let w = 0; w < WEEKS; w++) {
    const at = (dayOffset, hour) => {
      const d = new Date(start + (w * 7 + dayOffset) * DAY_MS);
      d.setUTCHours(hour, 0, 0, 0);
      return d;
    };
    const make = (title, startedAt, exercises) => ({
      user: userId,
      title,
      startedAt,
      finishedAt: new Date(startedAt.getTime() + 60 * 60 * 1000),
      exercises,
    });

    const reps = benchMondayReps[w];
    workouts.push(
      make("Push A", at(0, 18), [
        { name: "Bench press", sets: sets([benchMonday[w], 5], [benchMonday[w], reps], [benchMonday[w], reps]) },
        { name: "Overhead press", sets: sets([ohp[w], 8], [ohp[w], 7], [ohp[w], 6]) },
      ]),
      make("Legs", at(2, 18), [
        { name: "Squat", sets: sets([squatMonday[w], 5], [squatMonday[w], 5], [squatMonday[w], 5]) },
      ]),
      // Friday is lighter weight for more reps, so the estimated 1RM stays flat too.
      make("Push B", at(4, 18), [
        { name: "Bench press", sets: sets([benchMonday[w] - 5, 8], [benchMonday[w] - 5, 7], [benchMonday[w] - 5, 6]) },
      ])
    );
  }
  return workouts;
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
  ]);
  const workouts = await Workout.insertMany(buildWorkouts(user._id));

  console.log(`Seeded ${workouts.length} workouts for ${DEMO.emailId}`);
  console.log(`Login: ${DEMO.emailId} / ${DEMO.password}`);
  await mongoose.disconnect();
})().catch((err) => {
  console.error("Seed failed:", err.message);
  process.exit(1);
});
