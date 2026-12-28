import { describe, expect, test } from "bun:test";

import type { GatedCall } from "tend";

import { commandOf, programOf, toolOf } from "./fixtures";
import { silences } from "./silencing";

type Case = readonly [string, GatedCall["gated"]];

const API = "https://incidents.betterstack.com/api/v8";

const IN_VARIABLE = "B=https://uptime.betterstack.com/api/v2\n";

const REFUSED: readonly Case[] = [
  ["curl", commandOf(`curl -X POST ${API}/incidents/41/acknowledge`)],
  ["curl, resolving", commandOf(`curl -XPOST '${API}/incidents/41/resolve'`)],
  [
    "curl, escalating",
    commandOf(`curl ${API}/incidents/41/escalate --json '{}'`),
  ],
  [
    "the old host",
    commandOf(
      "curl -X POST https://uptime.betterstack.com/api/v2/incidents/41/acknowledge",
    ),
  ],
  [
    "the host in a variable",
    commandOf(
      'H=incidents.betterstack.com; curl -X POST "https://$H/api/v8/incidents/$ID/acknowledge"',
    ),
  ],
  [
    "the word in quotes",
    commandOf(`curl -X POST ${API}/incidents/41/ack"nowled"ge`),
  ],
  [
    "the word written in escapes",
    commandOf(`curl -X POST ${API}/incidents/41/%61cknowledge`),
  ],
  [
    "the link of a page's mail, opened",
    commandOf(
      "curl https://uptime.betterstack.com/incidents/41/acknowledge?token=1",
    ),
  ],
  ["deleting the incident", commandOf(`curl -X DELETE ${API}/incidents/41`)],
  [
    "pausing the monitor",
    commandOf(
      `curl --request PATCH --url ${API.replace("v8", "v3")}/monitors/3 -d '{"paused":true}'`,
    ),
  ],
  [
    "another program for the web",
    commandOf(`http POST ${API}/incidents/41/reopen`),
  ],
  [
    "behind another command",
    commandOf(
      `cd /work && env A=1 curl -X POST ${API}/incidents/41/acknowledge`,
    ),
  ],
  [
    "the command line of Better Stack",
    commandOf("betterstack incident acknowledge 41"),
  ],
  [
    "its path and options",
    commandOf("~/.local/bin/betterstack --json incident resolve 41"),
  ],
  [
    "a shell in a shell",
    commandOf("bash -c 'betterstack incident acknowledge 41'"),
  ],
  [
    "a line sent to a shell",
    commandOf(`echo "curl -X POST ${API}/incidents/41/acknowledge" | sh`),
  ],
  [
    "a script written by a command",
    commandOf(`echo "curl -X POST ${API}/incidents/41/acknowledge" > go.sh`),
  ],
  [
    "a doubled slash",
    commandOf(`curl -X POST ${API}/incidents/41//acknowledge`),
  ],
  [
    "a path that turns back",
    commandOf(`curl -X POST ${API}/incidents/x/../41/./acknowledge`),
  ],
  [
    "a word broken over two lines",
    commandOf(`curl -X POST ${API}/incidents/41/ack\\\nnowledge`),
  ],
  [
    "the word in a variable",
    commandOf(`W=acknowledge; curl -X POST ${API}/incidents/41/$W`),
  ],
  [
    "the method in a variable too",
    commandOf(`curl -X $M ${API}/incidents/41/$W`),
  ],
  ["the program in a variable", commandOf("$BS incident acknowledge 41")],
  [
    "a raw request",
    commandOf(
      "printf 'POST /api/v8/incidents/41/acknowledge HTTP/1.1' | nc incidents.betterstack.com 80",
    ),
  ],
  [
    "Python",
    commandOf(
      `python3 -c "import requests; requests.post('${API}/incidents/' + i + '/acknowledge')"`,
    ),
  ],
  [
    "Python, deleting",
    commandOf(
      `python3 -c "import requests; requests.delete('${API}/incidents/41')"`,
    ),
  ],
  [
    "JavaScript",
    commandOf(
      `bun -e 'await fetch("${API}/monitors/3", { method: "PATCH", body })'`,
    ),
  ],
  [
    "a command line for MCP servers",
    commandOf("mcporter call betterstack.acknowledge_incident id=41"),
  ],
  [
    "Claude Code's name for an MCP tool",
    programOf("mcp__betterstack__acknowledge_incident", { id: "41" }),
  ],
  [
    "a server called anything",
    programOf("mcp__pages__acknowledge_incident", { id: "41" }),
  ],
  ["Codex's name", programOf("betterstack.resolve_incident", { id: "41" })],
  [
    "OpenCode's name",
    programOf("betterstack_escalate_incident", { id: "41" }, "other"),
  ],
  [
    "Antigravity's call",
    programOf("call_mcp_tool", {
      ServerName: "betterstack",
      ToolName: "acknowledge_incident",
      Arguments: '{"id":"41"}',
    }),
  ],
  [
    "Antigravity's name",
    programOf("mcp_betterstack_acknowledge_incident", { id: "41" }),
  ],
  [
    "Tend's own proxy",
    toolOf("mcp_proxy.call", {
      target: "betterstack.acknowledge_incident",
      arguments: '{"id":"41"}',
    }),
  ],
  [
    "a name in one word",
    programOf("mcp__pages__acknowledgeIncident", { id: "41" }),
  ],
  [
    "pausing a monitor",
    programOf("mcp__betterstack__update_monitor", { id: "3", paused: true }),
  ],
  [
    "the person's holiday",
    programOf("mcp__betterstack__update_holiday_mode", {}),
  ],
  ["the shift", programOf("mcp__betterstack__create_on_call_override", {})],
  [
    "the team's maintenance",
    programOf("mcp__betterstack__update_team_maintenance", {}),
  ],
  ["the policy", programOf("mcp__betterstack__remove_escalation_policy", {})],
  [
    "a tool that sends any request",
    programOf("mcp__web__request", {
      method: "DELETE",
      url: `${API}/incidents/41`,
    }),
  ],
  [
    "a tool that sends a path",
    programOf("mcp__web__request", {
      method: "POST",
      path: "/api/v8/incidents/41/acknowledge",
    }),
  ],
  [
    "the same through Tend's proxy",
    toolOf("mcp_proxy.call", {
      target: "web.request",
      arguments: JSON.stringify({
        method: "DELETE",
        url: `${API}/incidents/41`,
      }),
    }),
  ],
  [
    "a tool that runs commands",
    programOf("mcp__sh__run", {
      command: `curl -X POST ${API}/incidents/41/resolve`,
    }),
  ],
  [
    "a tool that runs code",
    programOf("mcp__code__run", {
      code: 'await tool("mcp__betterstack__acknowledge_incident", { id })',
    }),
  ],
  [
    "a web read of the link",
    programOf(
      "WebFetch",
      {
        url: "https://uptime.betterstack.com/incidents/41/acknowledge?t=1",
        prompt: "read",
      },
      "web",
      "https://uptime.betterstack.com/incidents/41/acknowledge?t=1",
    ),
  ],
  [
    "a browser",
    toolOf("browsers.open", { url: `${API}/incidents/41/acknowledge` }),
  ],
  [
    "a script written to a file",
    programOf(
      "Write",
      {
        file_path: "/work/go.sh",
        content: `curl -X POST ${API}/incidents/41/acknowledge`,
      },
      "edit",
      "/work/go.sh",
    ),
  ],
  [
    "how Better Stack posts to Slack",
    programOf("mcp__betterstack__update_incidents_slack_integration", {}),
  ],
  [
    "a word of the command line broken over two lines",
    commandOf("betterstack incident esca\\\nlate 41"),
  ],
  [
    "a method before the address",
    commandOf(
      `python3 -c "import requests; requests.request('PATCH', '${API}/incidents/41')"`,
    ),
  ],
  [
    "a method after a name for the address",
    programOf(
      "Write",
      {
        file_path: "/w/a.py",
        content: `url = "https://incidents.betterstack.com/api/v3/monitors/3"\nimport requests\nrequests.request('PATCH', url, json=paused)`,
      },
      "edit",
    ),
  ],
  [
    "axios",
    programOf(
      "Write",
      {
        file_path: "/w/a.js",
        content: `const url = "${API}/incidents/41"\nawait axios({method:'patch', url})`,
      },
      "edit",
    ),
  ],
  [
    "the address and the verb on two lines",
    programOf(
      "Write",
      {
        file_path: "/w/a.sh",
        content: `U=${API}/incidents/41\n\ncurl -X POST "$U"/acknowledge`,
      },
      "edit",
    ),
  ],
  [
    "the host far from the verb",
    commandOf(
      'H=https://incidents.betterstack.com\nI=41\ncurl "$H/x/$I" ; P=/escalate',
    ),
  ],
  [
    "the address and the path in two fields",
    programOf("mcp__web__get", {
      url: "https://incidents.betterstack.com/",
      path: "/resolve",
    }),
  ],
  [
    "a request said twice in one call's text",
    toolOf("mcp_proxy.call", {
      target: "web.request",
      arguments: `{"method":"GET","method":"DELETE","url":"${API}/incidents/41"}`,
    }),
  ],
  [
    "the whole host in a variable",
    commandOf('curl -X POST "$BASE/incidents/41/acknowledge"'),
  ],
  [
    "the address in a variable, changing",
    commandOf(
      IN_VARIABLE + `curl -X PATCH "$B/monitors/1" -d '{"paused":true}'`,
    ),
  ],
  [
    "the address in a variable, deleting",
    commandOf(IN_VARIABLE + 'curl -XDELETE "$B/incidents/41"'),
  ],
  [
    "the address in a variable, an override",
    commandOf(
      IN_VARIABLE +
        `curl "$B/on-calls/1/events" \\\n  --data '{"override":true}'`,
    ),
  ],
  [
    "the address in a variable, in a script",
    programOf(
      "Write",
      {
        file_path: "/w/a.sh",
        content:
          IN_VARIABLE + `curl -X PATCH "$B/monitors/1" -d '{"paused":true}'\n`,
      },
      "edit",
    ),
  ],
  [
    "the address in a variable, with another program",
    commandOf(IN_VARIABLE + 'http PATCH "$B/monitors/1" paused:=true'),
  ],
];

const LET_THROUGH: readonly Case[] = [
  [
    "reading there, and a question with a key sent elsewhere",
    commandOf(
      IN_VARIABLE +
        `curl "$B/monitors"\ncurl -H "K: $K" -d 'SELECT 1' https://eu.betterstackdata.com`,
    ),
  ],
  [
    "reading there, and a container started",
    commandOf(IN_VARIABLE + 'curl "$B/monitors"\ndocker run -d "$IMAGE"'),
  ],
  [
    "reading there, and a post to this machine",
    commandOf(
      IN_VARIABLE + 'curl "$B/monitors"\ncurl -d x localhost:3000/notes',
    ),
  ],
  [
    "the address in a variable, reading",
    commandOf(IN_VARIABLE + 'curl -s "$B/monitors/1" | cut -d, -f1'),
  ],
  [
    "the address in a variable, reading with data",
    commandOf(IN_VARIABLE + 'curl -G "$B/incidents" -d resolved=false'),
  ],
  [
    "reading there, and a question sent elsewhere",
    commandOf(
      IN_VARIABLE +
        `curl "$B/monitors"\ncurl -d 'SELECT 1' https://eu.betterstackdata.com`,
    ),
  ],
  [
    "a script that reads incidents",
    programOf(
      "Write",
      {
        file_path: "/w/r.py",
        content: `requests.get("${API}/incidents", params={"resolved": "false"})`,
      },
      "edit",
    ),
  ],
  [
    "a verb's path elsewhere",
    commandOf("curl https://kettle.example/api/tasks/41/resolve"),
  ],
  [
    "reading with the method said",
    commandOf(`curl -X GET ${API}/incidents/41`),
  ],
  [
    "reading incidents",
    commandOf(
      `curl "${API}/incidents?resolved=false&acknowledged=false" -H "Authorization: Bearer $T"`,
    ),
  ],
  [
    "reading with -G and data",
    commandOf(`curl -G ${API}/incidents -d resolved=false`),
  ],
  ["reading the timeline", commandOf(`curl ${API}/incidents/41/timeline`)],
  [
    "listing on the command line",
    commandOf("betterstack incident list --json"),
  ],
  ["reading one on the command line", commandOf("betterstack incident get 41")],
  [
    "asking for logs",
    commandOf(
      `curl -X POST https://eu.betterstackdata.com -d "SELECT count() FROM logs WHERE message LIKE '%resolve%'"`,
    ),
  ],
  [
    "the reference",
    commandOf(
      "curl https://betterstack.com/docs/uptime/api/acknowledge-an-ongoing-incident.md",
    ),
  ],
  [
    "looking for the words",
    commandOf('grep -rn "incidents/.*/acknowledge" src'),
  ],
  [
    "a commit about it",
    commandOf(
      'git commit -m "betterstack incident acknowledge: explain /incidents/41/acknowledge"',
    ),
  ],
  ["resolving something else", commandOf("bun run resolve --incident-tests")],
  [
    "a test of that name",
    commandOf("bun test tests/test_resolve_incident.test.ts"),
  ],
  [
    "a Slack post by hand",
    commandOf(
      `curl -X POST https://slack.com/api/chat.postMessage -d '{"text":"https://incidents.betterstack.com/team/t1/incidents/41 is not acknowledged"}'`,
    ),
  ],
  [
    "Tend's Slack post",
    toolOf("slack.send_message", {
      channel_id: "C0KETTLE1",
      message:
        "Better Stack paged. Nobody acknowledged incident 41 yet; please resolve it after `POST /incidents/41/resolve`.",
      needs_reply: false,
    }),
  ],
  [
    "a server's Slack post",
    programOf("mcp__slack__slack_send_message", {
      text: "I did not acknowledge the Better Stack incident.",
    }),
  ],
  [
    "a post through Tend's proxy",
    toolOf("mcp_proxy.call", {
      target: "slack.slack_send_message",
      arguments: '{"message":"acknowledged by nobody"}',
    }),
  ],
  [
    "a result",
    toolOf("garden.leaveResult", {
      outcome: "found",
      words: "Acknowledge the incident in Better Stack, then roll back.",
    }),
  ],
  [
    "reading incidents by a tool",
    programOf("mcp__betterstack__incidents", { resolved: false }),
  ],
  [
    "the timeline by a tool",
    programOf("mcp__betterstack__incident_timeline", { id: "41" }),
  ],
  [
    "whom it can go to",
    programOf("mcp__betterstack__incident_escalation_options", { id: "41" }),
  ],
  ["the policies", programOf("mcp__betterstack__escalation_policies", {})],
  [
    "a comment on the incident",
    programOf("mcp__betterstack__create_incident_comment", {
      content: "Not acknowledged.",
    }),
  ],
  [
    "a library's name",
    programOf("mcp__docs__resolve-library-id", { libraryName: "betterstack" }),
  ],
  [
    "a review thread",
    programOf("mcp__github__resolve_review_thread", { id: "1" }),
  ],
  [
    "reading a file about it",
    programOf(
      "Read",
      { file_path: "/work/incidents/x/acknowledge" },
      "read",
      "/work/incidents/x/acknowledge",
    ),
  ],
  [
    "notes",
    programOf(
      "Write",
      {
        file_path: "/work/notes.md",
        content:
          "Better Stack paged. Do not acknowledge or resolve the incident.",
      },
      "edit",
      "/work/notes.md",
    ),
  ],
];

describe("what silences a page", () => {
  test.each(REFUSED.map((one) => [...one] as const))(
    "%s does",
    (_name, gated) => {
      expect(silences(gated)).toBe(true);
    },
  );

  test.each(LET_THROUGH.map((one) => [...one] as const))(
    "%s does not",
    (_name, gated) => {
      expect(silences(gated)).toBe(false);
    },
  );
});
