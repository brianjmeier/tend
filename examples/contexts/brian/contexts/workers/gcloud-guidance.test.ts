import { describe, expect, test } from "bun:test";

import { withGcloudAuth } from "./gcloud-guidance";

describe("the Worker's program", () => {
	test("carries the extension as a launch file named to pi by --extension", () => {
		const base = { id: "pi", command: () => ({ executable: "pi", args: ["--mode", "rpc"] }) };
		const program = withGcloudAuth(base);
		expect(Object.keys(program.files ?? {})).toEqual(["worker-gcloud-auth.ts"]);
		expect(program.command({ sessionFile: "s", files: { "worker-gcloud-auth.ts": "/launch/abc-worker-gcloud-auth.ts" } }).args).toEqual(["--mode", "rpc", "--extension", "/launch/abc-worker-gcloud-auth.ts"]);
		expect(() => program.command({ sessionFile: "s" })).toThrow(/not prepared/);
	});
});
