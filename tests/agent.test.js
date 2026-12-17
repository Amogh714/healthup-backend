const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./helpers");
const SavedPlan = require("../src/models/savedplan");
const { setModelForTests } = require("../src/agent/model");
const { stats } = require("../src/mcp/server");

before(h.startDb);
after(h.stopDb);

const approve = (cookie, planId) => h.request(h.app).post("/api/agent/approve").set("Cookie", cookie).send({ planId });

test("agent routes require authentication", async () => {
  await h.request(h.app).post("/api/agent/run").send({ prompt: "hi" }).expect(401);
  await h.request(h.app).post("/api/agent/approve").send({ planId: "x" }).expect(401);
  await h.request(h.app).get("/api/agent/logs").expect(401);
});

test("the agent stops after 6 steps even if the model keeps calling tools", async () => {
  setModelForTests(h.scriptedModel((n) => h.toolCall(`c${n}`, "detect_plateau", { exercise: "Bench press" })));
  const { cookie } = await h.signup();

  const { status, events } = await h.runAgent(cookie, "My bench has stalled");

  assert.equal(status, 200);
  assert.equal(events.filter((e) => e.type === "step_start").length, 6);
  assert.equal(events.at(-1).type, "done");
  assert.equal(events.at(-1).data.stoppedBy, "step_limit");
});

test("every tool call reaches its tool through MCP", async () => {
  setModelForTests(
    h.scriptedModel((n) =>
      n === 0 ? h.toolCall("a", "get_goal", {}) : n === 1 ? h.toolCall("b", "get_history", { exercise: "Squat" }) : h.text("ok")
    )
  );
  const { cookie } = await h.signup();
  const before = stats.calls;

  const { events } = await h.runAgent(cookie, "check my data");

  const toolCalls = events.filter((e) => e.type === "tool_call").length;
  assert.equal(toolCalls, 2);
  assert.equal(stats.calls - before, toolCalls, "each tool call must be counted by the MCP server");
  assert.ok(events.some((e) => e.type === "tool_result" && e.data.name === "get_goal"));
});

test("a plan is only saved after the user approves it, and becomes the active plan", async () => {
  setModelForTests(
    h.scriptedModel((n) => (n === 0 ? h.toolCall("c0", "propose_plan", h.validPlan) : h.text("Here is your plan.")))
  );
  const { cookie } = await h.signup();

  const { events } = await h.runAgent(cookie, "Plan my training");
  const pending = events.find((e) => e.type === "plan_pending");
  assert.ok(pending, "the plan should be offered to the user");
  assert.equal(await SavedPlan.countDocuments(), 0, "proposing must not write to the database");

  // someone else cannot approve it
  const other = await h.signup();
  await approve(other.cookie, pending.data.planId).expect(404);

  await approve(cookie, pending.data.planId).expect(201);
  assert.equal(await SavedPlan.countDocuments(), 1);
  const active = await h.request(h.app).get("/api/plan/active").set("Cookie", cookie).expect(200);
  assert.equal(active.body.plan.title, "Strength block");

  // approving twice must not save twice
  await approve(cookie, pending.data.planId).expect(404);
  assert.equal(await SavedPlan.countDocuments(), 1);
});

test("approving a second plan replaces the first as the active plan", async () => {
  const { cookie, id } = await h.signup();
  for (const title of ["First plan", "Second plan"]) {
    setModelForTests(
      h.scriptedModel((n) => (n === 0 ? h.toolCall("c0", "propose_plan", { ...h.validPlan, title }) : h.text("done")))
    );
    const { events } = await h.runAgent(cookie, "Plan my training");
    await approve(cookie, events.find((e) => e.type === "plan_pending").data.planId).expect(201);
  }
  const plans = await SavedPlan.find({ user: id });
  assert.equal(plans.length, 2);
  assert.deepEqual(plans.filter((p) => p.active).map((p) => p.title), ["Second plan"]);
});

test("a plan that breaks the schema is rejected and never offered", async () => {
  const badPlan = {
    ...h.validPlan,
    split: h.validPlan.split.map((d, i) => (i === 0 ? { ...d, exercises: [{ name: "Bench", sets: 3, reps: 999, weightKg: 70 }] } : d)),
  };
  setModelForTests(h.scriptedModel((n) => (n === 0 ? h.toolCall("c0", "propose_plan", badPlan) : h.text("Sorry."))));
  const { cookie } = await h.signup();

  const { events } = await h.runAgent(cookie, "Plan my training");

  assert.ok(events.some((e) => e.type === "tool_error"));
  assert.ok(!events.some((e) => e.type === "plan_pending"));
});

test("a split with the wrong number of days for the goal is rejected", async () => {
  const user = await h.signup();
  await h.request(h.app).put("/api/goal").set("Cookie", user.cookie).send({ ...h.goalBody, daysPerWeek: 4 }).expect(200);
  // validPlan has 3 days, the goal says 4
  setModelForTests(h.scriptedModel((n) => (n === 0 ? h.toolCall("c0", "propose_plan", h.validPlan) : h.text("Sorry."))));

  const { events } = await h.runAgent(user.cookie, "Plan my training");

  const err = events.find((e) => e.type === "tool_error");
  assert.match(err.data.error, /exactly 4 training days/);
  assert.ok(!events.some((e) => e.type === "plan_pending"));
});

test("stopping the request cancels the model call", async () => {
  let modelSignal;
  setModelForTests(
    new h.MockLanguageModelV4({
      doStream: async (options) => {
        modelSignal = options.abortSignal;
        // slow stream, so there is something to cancel
        return {
          stream: h.simulateReadableStream({ chunks: h.text("one two three four five"), initialDelayInMs: 0, chunkDelayInMs: 300 }),
        };
      },
    })
  );
  const { cookie } = await h.signup();
  const server = h.app.listen(0);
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

test("a hung model call ends with an error event after the run timeout", async () => {
  const { MockLanguageModelV4 } = require("ai/test");
  // A model that never answers, but gives up when the request is aborted (like fetch does).
  const hung = new MockLanguageModelV4({
    doStream: ({ abortSignal }) =>
      new Promise((_, reject) => abortSignal?.addEventListener("abort", () => reject(new Error("aborted")))),
  });
  setModelForTests(hung);
  process.env.AGENT_TIMEOUT_MS = "300";
  try {
    const { cookie } = await h.signup();
    const { status, events } = await h.runAgent(cookie, "plan my week");
    assert.equal(status, 200);
    const err = events.find((e) => e.type === "error");
    assert.match(err.data.message, /too long/);
  } finally {
    delete process.env.AGENT_TIMEOUT_MS;
  }
});
