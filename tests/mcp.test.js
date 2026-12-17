const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");
const h = require("./helpers");
const Goal = require("../src/models/goal");
const Workout = require("../src/models/workout");
const { createMcpServer } = require("../src/mcp/server");

let mongoUri;
before(async () => {
  mongoUri = await h.startDb();
});
after(h.stopDb);

// Connects a client to a fresh per-user MCP server, the same way the agent does.
const connectAs = async (userId) => {
  const server = createMcpServer({ userId, runId: "test" });
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(s), client.connect(c)]);
  return client;
};

const call = async (client, name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  return res;
};

const squatSet = { name: "Squat", sets: [{ weight: 100, reps: 5, done: true }] };

test("the server advertises the four tools with input and output schemas", async () => {
  const { id } = await h.signup();
  const client = await connectAs(id);
  const { tools } = await client.listTools();

  assert.deepEqual(tools.map((t) => t.name).sort(), ["detect_plateau", "get_goal", "get_history", "propose_plan"]);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.outputSchema, `${t.name} should have an output schema`);
  }
  const history = tools.find((t) => t.name === "get_history");
  assert.deepEqual(history.inputSchema.required, ["exercise"]); // days has a default
});

test("tools only see the connected user's data, even if the arguments name someone else", async () => {
  const a = await h.signup();
  const b = await h.signup();
  await Goal.create({ user: a.id, ...h.goalBody });
  await Workout.create({ user: a.id, finishedAt: new Date(), exercises: [squatSet] });

  const asA = await connectAs(a.id);
  const asB = await connectAs(b.id);

  assert.equal((await call(asA, "get_goal")).structuredContent.goal.goalType, "strength");
  assert.equal((await call(asB, "get_goal")).structuredContent.goal, null);

  assert.equal((await call(asA, "get_history", { exercise: "Squat" })).structuredContent.sessions.length, 1);
  // B passes A's id as an extra argument: it must change nothing
  const sneaky = await call(asB, "get_history", { exercise: "Squat", userId: a.id });
  assert.equal(sneaky.structuredContent.sessions.length, 0);
});

test("an invalid tool call comes back as an error, not a crash", async () => {
  const { id } = await h.signup();
  const client = await connectAs(id);

  const badArgs = await client.callTool({ name: "get_history", arguments: { exercise: "" } }).catch((e) => ({ isError: true, e }));
  assert.equal(badArgs.isError, true);

  const badPlan = await client.callTool({ name: "propose_plan", arguments: { title: "x" } }).catch((e) => ({ isError: true, e }));
  assert.equal(badPlan.isError, true);
});

test("npm run mcp refuses to start without MCP_USER_EMAIL", async () => {
  const { spawnSync } = require("node:child_process");
  const res = spawnSync(process.execPath, [path.join(__dirname, "../src/mcp/stdio.js")], {
    env: { ...process.env, MONGODB_URI: mongoUri, MCP_USER_EMAIL: "" },
    encoding: "utf8",
    timeout: 20000,
  });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /MCP_USER_EMAIL/);
});

test("the standalone stdio server serves only the configured user", async () => {
  const user = await h.signup();
  await Goal.create({ user: user.id, ...h.goalBody, notes: "stdio user" });
  await h.signup(); // someone else exists too

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(__dirname, "../src/mcp/stdio.js")],
    env: { ...process.env, MONGODB_URI: mongoUri, MCP_USER_EMAIL: user.emailId },
    stderr: "ignore",
  });
  const client = new Client({ name: "external", version: "1.0.0" });
  await client.connect(transport);
  try {
    const { tools } = await client.listTools();
    assert.equal(tools.length, 4);
    const res = await client.callTool({ name: "get_goal", arguments: {} });
    assert.equal(res.structuredContent.goal.notes, "stdio user");
  } finally {
    await client.close();
  }
});
