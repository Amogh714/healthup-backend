const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { buildToolSpecs } = require("../agent/tools");

// Counts tool calls that really went through MCP. The tests use it to prove the agent
// reaches its tools over MCP and not through a shortcut.
const stats = { calls: 0 };

// A new server per request, not one shared server. `ctx.userId` is the authenticated
// user of THIS request and is baked into the tool handlers, so one user's connection
// can never see another's data, and the tool arguments never carry an identity.
const createMcpServer = (ctx) => {
  const server = new McpServer({ name: "healthup-training-coach", version: "1.0.0" });

  for (const spec of buildToolSpecs(ctx)) {
    server.registerTool(
      spec.name,
      {
        description: spec.description,
        inputSchema: spec.inputSchema, // the same zod schemas the tools always had
        outputSchema: spec.outputSchema,
      },
      async (args) => {
        stats.calls++;
        const output = await spec.run(args);
        // structuredContent is the typed result; the text copy is for clients that
        // only read `content`.
        return { content: [{ type: "text", text: JSON.stringify(output) }], structuredContent: output };
      }
    );
  }
  return server;
};

module.exports = { createMcpServer, stats };
