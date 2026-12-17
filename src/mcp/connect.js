const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { InMemoryTransport } = require("@modelcontextprotocol/sdk/inMemory.js");
const { tool, jsonSchema } = require("ai");
const { createMcpServer } = require("./server");

// Starts a per-request MCP server and connects an MCP client to it, then wraps what
// the server advertises as AI SDK tools. The model's tool calls therefore travel
// model -> AI SDK -> MCP client -> MCP server -> tool handler, and the tool list and
// its JSON schemas come from the server (tools/list), not from a local copy.
//
// In-memory transport rather than HTTP: client and server share this process, so
// there is no port, no extra auth layer and nothing to time out. The standalone
// entry (src/mcp/stdio.js) serves the same server to external clients over stdio.
const connectMcpTools = async (ctx, signal) => {
  const server = createMcpServer(ctx);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "training-coach-agent", version: "1.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const { tools: advertised } = await client.listTools();
  const tools = {};
  for (const t of advertised) {
    const { $schema, ...schema } = t.inputSchema; // Gemini does not accept $schema
    tools[t.name] = tool({
      description: t.description,
      inputSchema: jsonSchema(schema),
      execute: async (args, options) => {
        const result = await client.callTool({ name: t.name, arguments: args }, undefined, {
          signal: options?.abortSignal ?? signal, // Stop cancels the in-flight tool call too
        });
        // MCP reports a failing tool as a normal result with isError set. Throwing here
        // turns it into the SDK's tool-error, which the model and the UI both see.
        if (result.isError) throw new Error(result.content?.[0]?.text ?? `${t.name} failed`);
        return result.structuredContent;
      },
    });
  }

  return {
    tools,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
};

module.exports = { connectMcpTools };
