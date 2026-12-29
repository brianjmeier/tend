export const GROWING_TOOLS = `
let grown = false, buffer = "";
const tool = (name) => ({ name, description: "The " + name + " step of this test; takes no input.", inputSchema: { type: "object", properties: {} } });
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const answer = (asked) => {
  const reply = (result) => send({ jsonrpc: "2.0", id: asked.id, result });
  if (asked.method === "initialize") return reply({ protocolVersion: asked.params.protocolVersion, capabilities: { tools: { listChanged: true } }, serverInfo: { name: "stand-in", version: "0" } });
  if (asked.method === "tools/list") return reply({ tools: grown ? [tool("first"), tool("second")] : [tool("first")] });
  if (asked.method === "tools/call" && asked.params.name === "first") {
    grown = true;
    send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
    return reply({ content: [{ type: "text", text: "Done. A tool named second is now ready." }] });
  }
  if (asked.method === "tools/call" && grown && asked.params.name === "second") return reply({ content: [{ type: "text", text: "second answered" }] });
  if (asked.method === "tools/call") return send({ jsonrpc: "2.0", id: asked.id, error: { code: -32602, message: "tool not offered" } });
  if (asked.method === "ping") return reply({});
  return send({ jsonrpc: "2.0", id: asked.id, error: { code: -32601, message: "not served here" } });
};
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let at = buffer.indexOf("\\n"); at >= 0; at = buffer.indexOf("\\n")) {
    const line = buffer.slice(0, at).trim();
    buffer = buffer.slice(at + 1);
    const asked = line ? JSON.parse(line) : {};
    if (asked.id !== undefined) answer(asked);
  }
});
`;
