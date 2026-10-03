/**
 * gcloud sign-in for a Worker, with the person's hand on the code and the
 * agent's hand off it. Two pi tools ride the Worker's program as an
 * extension file beside pi (`--extension`), on the machine the Worker runs
 * on — which is where gcloud runs:
 *
 * - `ask_gcloud_auth {mode, scope}` — a confirm dialog puts the agent's
 *   scope in front of the person (Allow / Deny on the row, Yes / No on the
 *   desk). Deny answers the agent in one sentence and the run continues.
 *   Allow starts `gcloud auth [application-default] login
 *   --no-launch-browser`, reads the sign-in address off gcloud's output,
 *   and asks a SECRET input wearing that address: Tend opens it once on
 *   the device that pressed Allow, and draws a masked field. The pasted
 *   code goes down gcloud's stdin and nowhere else; the agent is told
 *   "authenticated as …" or "not authenticated", never the code. A code
 *   gcloud refuses starts gcloud over and asks again; Esc on the field
 *   (a cancelled dialog) stops. No timeout of Tend's own.
 * - `ask_gcloud_revoke {mode}` — confirms, then `gcloud auth revoke` or
 *   `gcloud auth application-default revoke --quiet`.
 *
 * The tools are named `ask_…` so Tend ties their dialogs to the running
 * tool the way it ties pi-ask-user's (the asker rule), and the dialog ends
 * with the tool. The prompt guidelines on the tool are the agent's
 * instruction: name the scope so plainly that the person and their permission
 * reviewer (which reads the transcript, where the call's `scope` lands)
 * know exactly what the access is for; do that and only that; revoke.
 *
 * The extension imports nothing: pi loads it from a launch file and the
 * bundler has no text loader, so it lives here as a source string (no
 * backticks or dollar-braces inside — it is a template literal).
 */

/** The envelope Tend's protocol folds into a secret ask
 *  (`secretAskPlaceholder` in packages/protocol). Spelled here by hand, and
 *  pinned to the protocol's by the test. */
export const GCLOUD_AUTH_EXTENSION_SOURCE = `
import { spawn } from "node:child_process";

const MODES = {
  login: {
    args: ["auth", "login", "--no-launch-browser"],
    what: "gcloud auth login (the gcloud CLI's own account)",
    revoke: ["auth", "revoke"],
  },
  "application-default": {
    args: ["auth", "application-default", "login", "--no-launch-browser"],
    what: "gcloud auth application-default login (Application Default Credentials for client libraries)",
    revoke: ["auth", "application-default", "revoke", "--quiet"],
  },
};

const SCOPE_GUIDELINES = [
  "Google Cloud access is the person's to grant, per task: call ask_gcloud_auth only when the work in front of you needs gcloud, and never before you know exactly what for.",
  "The scope you pass to ask_gcloud_auth is a promise. Write it so plainly that the person, and the reviewer reading this transcript, know the exact project, resources and operations you will touch (for example: 'read the objects in gs://acme-staging-uploads for project acme-staging; no writes'). Vague scope ('use gcloud', 'check things') is refused by the person and by you.",
  "Once authenticated, do only what the scope says. Anything more is a new ask_gcloud_auth with a new scope.",
  "When the scoped work is done — or abandoned — call ask_gcloud_revoke for the same mode before you finish. Do not leave the credential behind.",
  "If the person denies, carry on without gcloud and say what you could not do because of it.",
];

const text = (value) => ({ content: [{ type: "text", text: value }], details: null });

const run = (args, signal, io) =>
  new Promise((resolve) => {
    const child = io.spawn("gcloud", args, { env: io.environment, stdio: ["ignore", "pipe", "pipe"], signal });
    let output = "";
    child.stdout.on("data", (chunk) => { output += String(chunk); });
    child.stderr.on("data", (chunk) => { output += String(chunk); });
    child.on("error", (error) => resolve({ code: null, output: output + "\\n" + error.message }));
    child.on("close", (code) => resolve({ code, output }));
  });

const ADDRESS = /https:\\/\\/[^\\s"'<>]+/;

/** gcloud, started for a sign-in: the address it prints, and the hand
 *  that feeds it the code and waits for its verdict. */
const startSignIn = (args, signal, io) =>
  new Promise((resolve) => {
    const child = io.spawn("gcloud", args, { env: io.environment, stdio: ["pipe", "pipe", "pipe"], signal });
    child.stdin.on("error", () => {});
    let output = "";
    let address;
    let done = false;
    const exit = new Promise((settle) => {
      child.on("error", (error) => { output += "\\n" + error.message; settle(null); });
      child.on("close", (code) => settle(code));
    });
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    const read = (chunk) => {
      output += String(chunk);
      if (address !== undefined) return;
      const found = ADDRESS.exec(output);
      if (found === null) return;
      address = found[0];
      finish({
        address,
        answer: async (code) => {
          child.stdin.write(code + "\\n");
          child.stdin.end();
          const status = await exit;
          return { code: status, output };
        },
        stop: () => { child.kill(); },
      });
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    void exit.then(() => finish({ failed: output }));
  });

const accountOf = (output) => {
  const loggedIn = /logged in as \\[?([^\\]\\s]+)\\]?/i.exec(output);
  if (loggedIn !== null) return loggedIn[1];
  const saved = /Credentials saved to file: \\[?([^\\]\\s]+)\\]?/i.exec(output);
  return saved === null ? undefined : saved[1];
};

const lastLine = (output) => {
  const lines = output.split(/\\r?\\n/).map((line) => line.trim()).filter((line) => line !== "");
  return lines.length === 0 ? "no output" : lines[lines.length - 1];
};

export function registerGcloudAuth(pi, io) {
  pi.registerTool({
    name: "ask_gcloud_auth",
    label: "gcloud sign-in",
    description:
      "Ask the person for Google Cloud access, for one stated scope. They see your scope and allow or deny; if they allow, they sign in on their own computer and paste the code where you cannot see it. You are told only whether gcloud is now authenticated. Call ask_gcloud_revoke when the scoped work is done.",
    promptSnippet: "ask_gcloud_auth: ask the person for gcloud access for one plainly stated scope; ask_gcloud_revoke: give it back when done",
    promptGuidelines: SCOPE_GUIDELINES,
    executionMode: "sequential",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["mode", "scope"],
      properties: {
        mode: {
          type: "string",
          enum: ["login", "application-default"],
          description: "login for the gcloud CLI itself; application-default for code that uses Google client libraries (ADC).",
        },
        scope: {
          type: "string",
          minLength: 20,
          description: "Exactly what you will do with the access: project, resources, operations, and what you will not do. The person reads this before allowing.",
        },
      },
    },
    execute: async (_toolCallId, params, signal, _onUpdate, ctx) => {
      const mode = MODES[params.mode];
      if (mode === undefined) return text("mode must be login or application-default.");
      if (!ctx.hasUI) return text("Not authenticated: nobody can answer a gcloud sign-in here.");
      const allowed = await ctx.ui.confirm(
        "Sign in to Google Cloud? " + mode.what,
        "Scope: " + params.scope + "\\n\\nAllow opens Google's sign-in on this device; the code you paste goes to gcloud only.",
        { signal },
      );
      if (!allowed) return text("The person denied gcloud access for this scope. Carry on without it and say what that leaves undone.");
      for (;;) {
        const started = await startSignIn(mode.args, signal, io);
        if ("failed" in started) return text("Not authenticated: gcloud did not offer a sign-in address. " + lastLine(started.failed));
        const code = await ctx.ui.input(
          "Paste the Google authorization code",
          JSON.stringify({ tend: { kind: "secret", open: started.address } }),
          { signal },
        );
        if (code === undefined || code.trim() === "") {
          started.stop();
          return text("Not authenticated: the sign-in was cancelled.");
        }
        const verdict = await started.answer(code.trim());
        if (verdict.code === 0) {
          const account = accountOf(verdict.output);
          return text(
            "Authenticated (" + params.mode + ")" + (account === undefined ? "" : " as " + account) + ". Scope: " + params.scope + ". Call ask_gcloud_revoke with mode " + params.mode + " when this work is done.",
          );
        }
        const again = await ctx.ui.confirm(
          "gcloud refused that code",
          lastLine(verdict.output) + "\\n\\nTry again with a fresh sign-in?",
          { signal },
        );
        if (!again) return text("Not authenticated: gcloud refused the code and the person stopped.");
      }
    },
  });

  pi.registerTool({
    name: "ask_gcloud_revoke",
    label: "gcloud sign-out",
    description: "Give back the Google Cloud access the person granted: revokes the gcloud credential for the given mode after they confirm.",
    executionMode: "sequential",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["mode"],
      properties: {
        mode: { type: "string", enum: ["login", "application-default"], description: "The mode that was authenticated." },
      },
    },
    execute: async (_toolCallId, params, signal, _onUpdate, ctx) => {
      const mode = MODES[params.mode];
      if (mode === undefined) return text("mode must be login or application-default.");
      if (!ctx.hasUI) return text("Still authenticated: nobody can confirm a revoke here.");
      const allowed = await ctx.ui.confirm("Revoke Google Cloud access? " + mode.what, "gcloud " + mode.revoke.join(" "), { signal });
      if (!allowed) return text("The person kept the gcloud credential in place; it is still authenticated.");
      const result = await run(mode.revoke, signal, io);
      if (result.code === 0) return text("Revoked (" + params.mode + "). gcloud is no longer authenticated for this mode.");
      return text("Revoke failed (" + params.mode + "): " + lastLine(result.output));
    },
  });
}

export default function gcloudAuth(pi) {
  registerGcloudAuth(pi, { spawn, environment: process.env });
}
`;
