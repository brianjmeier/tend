import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { askGcloud, revokeGcloud, spawnedGcloud, type GcloudAsk, type GcloudDeps } from "./gcloud-asks";
import type { ManagedCommandOptions } from "./managed-command";

const FAKE_GCLOUD = `#!/bin/sh
printf '%s\\n' "$*" >> "$GCLOUD_CALLS"
echo "Go to the following link in your browser, and complete the sign-in prompts:" >&2
echo "" >&2
echo "    https://accounts.google.com/o/oauth2/auth?client_id=fake&redirect_uri=x" >&2
echo "" >&2
printf 'Once finished, enter the verification code provided in your browser: ' >&2
read code
printf '%s\\n' "$code" >> "$GCLOUD_CODES"
if [ "$code" = "good-code" ]; then
  echo "You are now logged in as [brian@example.com]."
  exit 0
fi
echo "ERROR: (gcloud.auth.login) invalid_grant: Bad Request" >&2
exit 1
`;

const SCOPE = "read gs://acme-staging-uploads in acme-staging; no writes";
let directory: string;
let environment: Record<string, string>;

beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), "tend-gcloud-asks-"));
	mkdirSync(join(directory, "bin"));
	writeFileSync(join(directory, "bin", "gcloud"), FAKE_GCLOUD);
	chmodSync(join(directory, "bin", "gcloud"), 0o755);
	environment = { PATH: `${join(directory, "bin")}:/usr/bin:/bin`, GCLOUD_CALLS: join(directory, "calls"), GCLOUD_CODES: join(directory, "codes") };
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

const lines = (name: string): string[] => {
	try {
		return readFileSync(join(directory, name), "utf8").trim().split("\n").filter((line) => line !== "");
	} catch {
		return [];
	}
};

const person = () => {
	rmSync(join(directory, "calls"), { force: true });
	rmSync(join(directory, "codes"), { force: true });
	const asked: GcloudAsk[] = [];
	const commands: { argv: readonly string[]; options: ManagedCommandOptions | undefined }[] = [];
	const deps: GcloudDeps = {
		ask: async (request) => {
			asked.push(request);
			return { id: `ask:${asked.length}` };
		},
		processes: spawnedGcloud(Bun.spawn, environment, { manage: (start) => start().result }),
		commands: { run: async (argv, options) => { commands.push({ argv, options }); return { exitCode: 0, stdout: "Revoked credentials.", stderr: "" }; } },
	};
	return { deps, asked, commands };
};

test("approve, then the secret: gcloud starts without a browser, the code reaches its stdin alone, and the session hears the mode and account, never the code", async () => {
	const { deps, asked } = person();
	const result = await askGcloud(deps, { mode: "login", scope: SCOPE });
	expect(result).toEqual({ ask: "ask:1", message: "Asked the person (ask:1). Finish what does not need gcloud, then end your turn: whether you are authenticated reaches you as a message." });
	expect(asked[0]!.question).toContain(`for this scope: ${SCOPE}`);
	expect(asked[0]!.answer).toMatchObject({ kind: "words", options: [{ label: "Allow" }, { label: "Deny" }] });
	expect(lines("calls")).toEqual([]);

	const allowed = await asked[0]!.answered("Allow");
	expect(allowed).toMatch(/^Allowed\./);
	expect(lines("calls")).toEqual(["auth login --no-launch-browser"]);
	const secret = asked[1]!;
	if (secret.answer.kind !== "secret") throw new Error("The second question must take a secret.");
	expect(await secret.answer.open()).toBe("https://accounts.google.com/o/oauth2/auth?client_id=fake&redirect_uri=x");

	const heard = await secret.answered("good-code");
	expect(lines("codes")).toEqual(["good-code"]);
	expect(heard).toBe(`Authenticated (login) as brian@example.com. Scope: ${SCOPE}. Call revokeGcloud with mode login when this work is done.`);
	expect([result.message, allowed, heard, ...asked.map((ask) => `${ask.context} ${ask.question}`)].join("\n")).not.toContain("good-code");
});

test("application-default rides the same asks with its own arguments", async () => {
	const { deps, asked } = person();
	await askGcloud(deps, { mode: "application-default", scope: "run the ingest script against acme-staging, read-only" });
	await asked[0]!.answered("Allow");
	expect(lines("calls")).toEqual(["auth application-default login --no-launch-browser"]);
	expect(await asked[1]!.answered("good-code")).toMatch(/^Authenticated \(application-default\)/);
});

test("deny: nothing runs, and the session is told to carry on without gcloud", async () => {
	const { deps, asked } = person();
	await askGcloud(deps, { mode: "login", scope: SCOPE });
	expect(await asked[0]!.answered("Deny")).toBe("The person denied gcloud access for this scope. Carry on without it and say what that leaves undone.");
	expect(asked).toHaveLength(1);
	expect(lines("calls")).toEqual([]);
});

test("a refused code is refused to the person with gcloud's reason and a fresh sign-in behind the same question; the next code signs in", async () => {
	const { deps, asked } = person();
	await askGcloud(deps, { mode: "login", scope: SCOPE });
	await asked[0]!.answered("Allow");
	const secret = asked[1]!;
	await expect(secret.answered("bad-code")).rejects.toThrow("gcloud refused that code: ERROR: (gcloud.auth.login) invalid_grant: Bad Request. Open the sign-in page again for a fresh code.");
	expect(lines("calls")).toEqual(["auth login --no-launch-browser", "auth login --no-launch-browser"]);
	expect(await secret.answered("good-code")).toMatch(/^Authenticated \(login\)/);
	expect(lines("codes")).toEqual(["bad-code", "good-code"]);
});

test("a sign-in closed unanswered stops the waiting gcloud", async () => {
	const { deps, asked } = person();
	await askGcloud(deps, { mode: "login", scope: SCOPE });
	await asked[0]!.answered("Allow");
	asked[1]!.closed("its session was archived");
	expect(lines("codes")).toEqual([]);
});

test("a vague scope and an unknown mode are refused before the person is asked", async () => {
	const { deps, asked } = person();
	await expect(askGcloud(deps, { mode: "login", scope: "use gcloud" })).rejects.toThrow("Name the scope in at least 20 characters");
	await expect(askGcloud(deps, { mode: "owner", scope: SCOPE })).rejects.toThrow("mode must be login or application-default.");
	expect(asked).toEqual([]);
});

test("revokeGcloud revokes the mode only after the person confirms; kept, nothing runs", async () => {
	const { deps, asked, commands } = person();
	const result = await revokeGcloud(deps, { mode: "application-default" });
	expect(result.ask).toBe("ask:1");
	expect(asked[0]!.question).toBe("Revoke Google Cloud access? gcloud auth application-default revoke --quiet");
	expect(commands).toEqual([]);
	expect(await asked[0]!.answered("Revoke")).toBe("Revoked (application-default). gcloud is no longer authenticated for this mode.");
	expect(commands.map((command) => command.argv)).toEqual([["gcloud", "auth", "application-default", "revoke", "--quiet"]]);

	const kept = person();
	await revokeGcloud(kept.deps, { mode: "login" });
	expect(await kept.asked[0]!.answered("Keep")).toBe("The person kept the gcloud credential in place; it is still authenticated.");
	expect(kept.commands).toEqual([]);
});
