const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const SavedPlan = require("../src/models/savedplan");

before(h.startDb);
after(h.stopDb);

const api = (method, url, cookie) => h.request(h.app)[method](url).set("Cookie", cookie);

test("goal and plan routes require authentication", async () => {
  await h.request(h.app).get("/api/goal").expect(401);
  await h.request(h.app).put("/api/goal").send(h.goalBody).expect(401);
  await h.request(h.app).get("/api/plan/today?date=2026-12-14").expect(401);
});

test("a goal can be saved, read back and replaced", async () => {
  const { cookie } = await h.signup();
  assert.equal((await api("get", "/api/goal", cookie).expect(200)).body.goal, null);

  await api("put", "/api/goal", cookie).send(h.goalBody).expect(200);
  const got = (await api("get", "/api/goal", cookie).expect(200)).body.goal;
  assert.equal(got.goalType, "strength");
  assert.equal(got.daysPerWeek, 3);

  await api("put", "/api/goal", cookie).send({ ...h.goalBody, goalType: "fat_loss", daysPerWeek: 5 }).expect(200);
  const again = (await api("get", "/api/goal", cookie).expect(200)).body.goal;
  assert.equal(again.goalType, "fat_loss");
  assert.equal(again.daysPerWeek, 5);
});

test("a goal with invalid fields is rejected", async () => {
  const { cookie } = await h.signup();
  const bad = [
    { daysPerWeek: 1 },
    { daysPerWeek: 7 },
    { goalType: "bulking" },
    { equipment: "yacht" },
    { notes: "x".repeat(301) },
    { targetDate: "2020-01-01" }, // in the past
    { targetDate: "next month" },
    { targetDate: "2099-01-01" }, // too far away
  ];
  for (const patch of bad) {
    await api("put", "/api/goal", cookie).send({ ...h.goalBody, ...patch }).expect(400);
  }
});

test("/plan/today returns the session for the given weekday, or a rest day", async () => {
  const { cookie, id } = await h.signup();
  assert.equal((await api("get", "/api/plan/today?date=2026-12-14", cookie).expect(200)).body.plan, null);

  await SavedPlan.create({ user: id, title: "Strength block", rationale: "x", active: true, split: h.validPlan.split });

  // 2026-12-14 is a Monday, 2026-12-15 a Tuesday, 2026-12-20 a Sunday
  const monday = (await api("get", "/api/plan/today?date=2026-12-14", cookie).expect(200)).body;
  assert.equal(monday.weekday, 1);
  assert.equal(monday.session.focus, "Push");

  const tuesday = (await api("get", "/api/plan/today?date=2026-12-15", cookie).expect(200)).body;
  assert.equal(tuesday.session, null);
  assert.equal(tuesday.plan.title, "Strength block");

  assert.equal((await api("get", "/api/plan/today?date=2026-12-20", cookie).expect(200)).body.weekday, 7);
  await api("get", "/api/plan/today?date=tomorrow", cookie).expect(400);
});

test("one user cannot see another user's goal or plan", async () => {
  const a = await h.signup();
  const b = await h.signup();
  await api("put", "/api/goal", a.cookie).send(h.goalBody).expect(200);
  await SavedPlan.create({ user: a.id, title: "A only", rationale: "x", active: true, split: h.validPlan.split });

  assert.equal((await api("get", "/api/goal", b.cookie)).body.goal, null);
  assert.equal((await api("get", "/api/plan/active", b.cookie)).body.plan, null);
});
