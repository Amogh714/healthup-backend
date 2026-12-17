// npm run mcp: serves the same tools to an external MCP client (Claude Desktop, the
// MCP inspector, ...) over stdio. It is locked to ONE user, chosen with MCP_USER_EMAIL,
// because stdio has no login: whoever can start this process is that user.
//
// stdout carries the protocol, so everything human-readable goes to stderr.
require("dotenv").config({ quiet: true });
const crypto = require("crypto");
const mongoose = require("mongoose");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const connectDB = require("../config/database");
const { User } = require("../models/user");
const { createMcpServer } = require("./server");

const fail = (message) => {
  console.error(`mcp: ${message}`);
  process.exit(1);
};

(async () => {
  const email = process.env.MCP_USER_EMAIL?.trim().toLowerCase();
  if (!email) fail("set MCP_USER_EMAIL (for example demo@healthup.dev) so the tools know whose data to use");

  await connectDB();
  const user = await User.findOne({ emailId: email });
  if (!user) fail(`no user with email ${email}. Run npm run seed first.`);

  const server = createMcpServer({ userId: user._id, runId: crypto.randomUUID() });
  await server.connect(new StdioServerTransport());
  console.error(`mcp: serving tools for ${email}`);

  process.on("SIGINT", async () => {
    await server.close();
    await mongoose.disconnect();
    process.exit(0);
  });
})().catch((err) => fail(err.message));
