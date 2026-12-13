// Run with: npm test. Uses an in-memory MongoDB and a scripted mock model, so it
// never touches Atlas or calls Gemini.
process.env.JWT_ACCESS_SECRET = "test-access";
process.env.JWT_REFRESH_SECRET = "test-refresh";
process.env.CLIENT_URL = "http://localhost:5173";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { simulateReadableStream } = require("ai");
const { MockLanguageModelV4 } = require("ai/test");

const app = require("../src/app");
const SavedPlan = require("../src/models/savedplan");
const { setModelForTests } = require("../src/agent/model");

let mongod;
before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});
after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

// ---- helpers ----
const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const toolCall = (id, name, input) => [
  { type: "tool-call", toolCallId: id, toolName: name, input: JSON.stringify(input) },
  { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
];
const text = (t) => [
  { type: "text-start", id: "t" },
  { type: "text-delta", id: "t", delta: t },
  { type: "text-end", id: "t" },
  { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
];
// `chunksForStep(n)` decides what the fake model says on its n-th call.
const scriptedModel = (chunksForStep) => {
  let n = 0;
  return new MockLanguageModelV4({
    doStream: async () => ({ stream: simulateReadableStream({ chunks: chunksForStep(n++) }) }),
  });
};

// Signs up a user and returns the Cookie header for later requests. The cookies are
// `secure`, which supertest's cookie jar won't send over http, so it is built by hand.
let counter = 0;
const signup = async () => {
  const res = await request(app)
    .post("/signup")
    .send({
      firstName: "Test", lastName: "User", emailId: `agent${Date.now()}${counter++}@example.com`,
      password: "Str0ng!Pass#99", age: 25, gender: "male",
    })
    .expect(201);
  return res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; ");
};

// Reads the whole SSE body and turns it into [{ type, data }].
const runAgent = async (cookie, prompt) => {
  const res = await request(app)
    .post("/api/agent/run")
    .set("Cookie", cookie)
    .send({ prompt })
    .buffer(true)
    .parse((r, cb) => {
      let body = "";
      r.on("data", (c) => (body += c));
      r.on("end", () => cb(null, body));
    });
  const events = res.body
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const [, type] = /^event: (.*)$/m.exec(block);
      const [, data] = /^data: (.*)$/m.exec(block);
      return { type, data: JSON.parse(data) };
    });
  return { status: res.status, events };
};

const validPlan = {
  title: "Bench reset",
  rationale: "Deload then rebuild.",
  sessions: [{ day: 1, focus: "Push", exercises: [{ name: "Bench press", sets: 3, reps: 5, weightKg: 70 }] }],
};

// ---- tests ----
test("agent routes require authentication", async () => {
  await request(app).post("/api/agent/run").send({ prompt: "hi" }).expect(401);
  await request(app).post("/api/agent/approve").send({ planId: "x" }).expect(401);
  await request(app).get("/api/agent/logs").expect(401);
});

test("the agent stops after 6 steps even if the model keeps calling tools", async () => {
  setModelForTests(scriptedModel((n) => toolCall(`c${n}`, "detect_plateau", { exercise: "Bench press" })));
  const cookie = await signup();

  const { status, events } = await runAgent(cookie, "My bench has stalled");

  assert.equal(status, 200);
  assert.equal(events.filter((e) => e.type === "step_start").length, 6);
  assert.equal(events.at(-1).type, "done");
  assert.equal(events.at(-1).data.stoppedBy, "step_limit");
});

test("a plan is only saved after the user approves it", async () => {
  setModelForTests(
    scriptedModel((n) => (n === 0 ? toolCall("c0", "propose_plan", validPlan) : text("Here is your plan.")))
  );
  const cookie = await signup();

  const { events } = await runAgent(cookie, "Plan my next 2 weeks");
  const pending = events.find((e) => e.type === "plan_pending");
  assert.ok(pending, "the plan should be offered to the user");
  assert.equal(await SavedPlan.countDocuments(), 0, "proposing must not write to the database");

  // someone else cannot approve it
  const other = await signup();
  await request(app).post("/api/agent/approve").set("Cookie", other).send({ planId: pending.data.planId }).expect(404);

  await request(app).post("/api/agent/approve").set("Cookie", cookie).send({ planId: pending.data.planId }).expect(201);
  assert.equal(await SavedPlan.countDocuments(), 1);

  // approving twice must not save twice
  await request(app).post("/api/agent/approve").set("Cookie", cookie).send({ planId: pending.data.planId }).expect(404);
  assert.equal(await SavedPlan.countDocuments(), 1);
});

test("a plan that breaks the schema is rejected and never offered", async () => {
  const badPlan = { ...validPlan, sessions: [{ day: 1, focus: "Push", exercises: [{ name: "Bench", sets: 3, reps: 999, weightKg: 70 }] }] };
  setModelForTests(scriptedModel((n) => (n === 0 ? toolCall("c0", "propose_plan", badPlan) : text("Sorry."))));
  const cookie = await signup();

  const { events } = await runAgent(cookie, "Plan my next 2 weeks");

  assert.ok(events.some((e) => e.type === "tool_error"));
  assert.ok(!events.some((e) => e.type === "plan_pending"));
});

test("stopping the request cancels the model call", async () => {
  let modelSignal;
  setModelForTests(
    new MockLanguageModelV4({
      doStream: async (options) => {
        modelSignal = options.abortSignal;
        // slow stream, so there is something to cancel
        return { stream: simulateReadableStream({ chunks: text("one two three four five"), initialDelayInMs: 0, chunkDelayInMs: 300 }) };
      },
    })
  );
  const cookie = await signup();
  const server = app.listen(0);
  const controller = new AbortController();

  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/agent/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ prompt: "hello" }),
      signal: controller.signal,
    });
    const reader = res.body.getReader();
    await reader.read(); // wait for the first bytes, then press "Stop"
    controller.abort();

    for (let i = 0; i < 20 && !modelSignal?.aborted; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(modelSignal?.aborted, true);
  } finally {
    server.close();
  }
});
