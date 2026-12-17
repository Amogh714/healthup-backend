// Shared test setup. Tests run against an in-memory MongoDB and a scripted mock
// model, so they never touch Atlas or call Gemini.
process.env.JWT_ACCESS_SECRET = "test-access";
process.env.JWT_REFRESH_SECRET = "test-refresh";
process.env.CLIENT_URL = "http://localhost:5173";

const mongoose = require("mongoose");
const request = require("supertest");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { simulateReadableStream } = require("ai");
const { MockLanguageModelV4 } = require("ai/test");

const app = require("../src/app");

let mongod;
const startDb = async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  return mongod.getUri();
};
const stopDb = async () => {
  await mongoose.disconnect();
  await mongod.stop();
};

// ---- fake model ----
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

// ---- users and requests ----
// Signs up a user and returns { cookie, id }. The cookies are `secure`, which
// supertest's cookie jar won't send over http, so the header is built by hand.
let counter = 0;
const signup = async () => {
  const emailId = `t${Date.now()}${counter++}@example.com`;
  const res = await request(app)
    .post("/signup")
    .send({ firstName: "Test", lastName: "User", emailId, password: "Str0ng!Pass#99", age: 25, gender: "male" })
    .expect(201);
  return {
    cookie: res.headers["set-cookie"].map((c) => c.split(";")[0]).join("; "),
    id: res.body._id,
    emailId,
  };
};

// Runs the agent and returns the whole SSE body as [{ type, data }].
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
    .filter((block) => block && !block.startsWith(":")) // ": open" is an SSE comment
    .map((block) => {
      const [, type] = /^event: (.*)$/m.exec(block);
      const [, data] = /^data: (.*)$/m.exec(block);
      return { type, data: JSON.parse(data) };
    });
  return { status: res.status, events };
};

const validPlan = {
  title: "Strength block",
  rationale: "Three full-body days a week.",
  split: [
    { weekday: 1, focus: "Push", exercises: [{ name: "Bench press", sets: 3, reps: 5, weightKg: 70 }] },
    { weekday: 3, focus: "Legs", exercises: [{ name: "Squat", sets: 3, reps: 5, weightKg: 100 }] },
    { weekday: 5, focus: "Pull", exercises: [{ name: "Row", sets: 3, reps: 8, weightKg: 60 }] },
  ],
};

const goalBody = {
  goalType: "strength",
  targetDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  daysPerWeek: 3,
  equipment: "full_gym",
  experience: "intermediate",
  notes: "Bench 100 kg",
};

module.exports = {
  app, request, startDb, stopDb, usage, toolCall, text, scriptedModel, signup, runAgent, validPlan, goalBody,
  MockLanguageModelV4, simulateReadableStream,
};
