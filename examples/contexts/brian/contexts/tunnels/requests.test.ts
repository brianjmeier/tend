import { expect, test } from "bun:test";

import { DEFAULT_MAILBOX as DRAINED_MAILBOX, PORT_MAX as DRAINED_MAX, PORT_MIN as DRAINED_MIN, parseMailbox } from "./controller";
import { DEFAULT_MAILBOX, PORT_MAX, PORT_MIN, requestArgv, requestTunnel } from "./lib/tunnel-requests";

test("the Workers writer and the Mac's tunnels drainer agree on the mailbox and the port bounds", () => {
	expect(DEFAULT_MAILBOX).toBe(DRAINED_MAILBOX);
	expect([PORT_MIN, PORT_MAX]).toEqual([DRAINED_MIN, DRAINED_MAX]);
});

test("a request is one appended line the drainer reads back as the same verb and port", async () => {
	const runs: string[][] = [];
	const runner = { run: async (argv: readonly string[]) => { runs.push([...argv]); return { exitCode: 0, stdout: "", stderr: "" }; } };
	const opened = await requestTunnel(runner, "open", 3000);
	expect(opened).toMatchObject({ verb: "open", port: 3000, url: "http://localhost:3000" });
	expect(opened.text).toContain("within 60 s");
	const [argv] = runs;
	expect(argv!.slice(-2)).toEqual(["open", "3000"]);
	expect(argv).toEqual([...requestArgv(DEFAULT_MAILBOX, "open", 3000)]);
	const line = `${argv![argv!.length - 2]} ${argv![argv!.length - 1]}`;
	expect(parseMailbox(`${line}\n`)).toEqual([{ line, request: { verb: "open", port: 3000 } }]);
	await expect(requestTunnel(runner, "close", 80)).rejects.toThrow("between 1024 and 65535");
	await expect(requestTunnel({ run: async () => ({ exitCode: 1, stdout: "", stderr: "disk full" }) }, "close", 3000)).rejects.toThrow("could not be written to the mailbox. disk full");
});
