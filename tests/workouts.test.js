const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const Workout = require("../src/models/workout");

before(h.startDb);
after(h.stopDb);

const api = (method, url, cookie) => h.request(h.app)[method](url).set("Cookie", cookie);
const done = [{ name: "Squat", sets: [{ weight: 100, reps: 5, done: true }] }];
const notDone = [{ name: "Squat", sets: [{ weight: 100, reps: 5, done: false }] }];
const at = (iso, user, exercises = done) => ({ user, startedAt: new Date(iso), finishedAt: new Date(iso), exercises });
const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

test("workout heatmap requires authentication", async () => {
  await h.request(h.app).get("/workouts/heatmap?from=2026-12-01&to=2026-12-14").expect(401);
});

test("workout heatmap counts finished-set workouts per day, for this user only", async () => {
  const a = await h.signup();
  const b = await h.signup();
  await Workout.insertMany([
    at("2026-12-10T12:00:00Z", a.id),
    at("2026-12-10T18:00:00Z", a.id), // second workout the same day
    at("2026-12-12T12:00:00Z", a.id),
    at("2026-12-11T12:00:00Z", a.id, notDone), // nothing finished: does not count
    at("2026-11-01T12:00:00Z", a.id), // outside the range
    at("2026-12-10T12:00:00Z", b.id), // someone else's
  ]);

  const res = await api("get", "/workouts/heatmap?from=2026-12-01&to=2026-12-14", a.cookie).expect(200);
  assert.deepEqual(res.body.days, [
    { date: "2026-12-10", count: 2 },
    { date: "2026-12-12", count: 1 },
  ]);
});

test("workout heatmap puts a workout on the day it happened in the user's timezone", async () => {
  const { cookie, id } = await h.signup();
  await Workout.create(at("2026-12-14T20:00:00Z", id)); // 01:30 on the 15th in India

  const utc = await api("get", "/workouts/heatmap?from=2026-12-13&to=2026-12-16&tz=UTC", cookie).expect(200);
  const india = await api("get", "/workouts/heatmap?from=2026-12-13&to=2026-12-16&tz=Asia/Kolkata", cookie).expect(200);

  assert.deepEqual(utc.body.days, [{ date: "2026-12-14", count: 1 }]);
  assert.deepEqual(india.body.days, [{ date: "2026-12-15", count: 1 }]);
});

test("workout heatmap rejects bad input", async () => {
  const { cookie } = await h.signup();
  for (const q of [
    "from=2026-12-14&to=2026-12-01", // backwards
    "from=2024-01-01&to=2026-12-01", // more than 366 days
    "from=2026-12-01&to=2026-12-14&tz=Mars/Base",
    "from=yesterday&to=today",
    "from=2026-12-01",
  ]) {
    await api("get", `/workouts/heatmap?${q}`, cookie).expect(400);
  }
});

test("a workout can be logged for an earlier day, but not a future one", async () => {
  const { cookie } = await h.signup();
  const date = daysAgo(3);

  const created = await api("post", "/workouts", cookie).send({ title: "Leg day", date }).expect(201);
  assert.equal(created.body.workout.startedAt, `${date}T12:00:00.000Z`);

  await api("put", `/workouts/${created.body.workout._id}`, cookie).send({ exercises: done, finished: true }).expect(200);
  // it now shows on that day in the heatmap
  const map = await api("get", `/workouts/heatmap?from=${daysAgo(7)}&to=${daysAgo(0)}&tz=UTC`, cookie).expect(200);
  assert.deepEqual(map.body.days, [{ date, count: 1 }]);

  await api("post", "/workouts", cookie).send({ date: "2099-01-01" }).expect(400);
  await api("post", "/workouts", cookie).send({ date: "2020-01-01" }).expect(400);
  await api("post", "/workouts", cookie).send({ date: "13/12/2026" }).expect(400);
});
