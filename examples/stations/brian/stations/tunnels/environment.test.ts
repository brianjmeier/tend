import { expect, test } from "bun:test";

import type { ManagedCommandOptions } from "./lib/managed-command";
import { createTunnelsController } from "./controller";
import { takeMailbox } from "./devbox-mailbox";
import { requestTunnel } from "./lib/tunnel-requests";
import { sshUserOf } from "./ssh-config";
import { scriptEnvironment } from "./tunnel-script";

const sshConfig = `
Host github.com
  User git

Host dev-example dev-example-2
  HostName dev-example
  ProxyCommand gcloud compute start-iap-tunnel %h 22 --listen-on-stdin
  User brian_theoai_ai
  IdentityFile ~/.ssh/google_compute_engine
`;

test("the tunnel script's two variables come from the station's own facts, not the daemon's shell", () => {
	expect(sshUserOf(sshConfig, "dev-example")).toBe("brian_theoai_ai");
	expect(sshUserOf(sshConfig, "dev-example-2")).toBe("brian_theoai_ai");
	expect(sshUserOf(sshConfig, "elsewhere")).toBeUndefined();
	expect(scriptEnvironment({ remoteHost: "dev-example", remoteUser: "brian_theoai_ai", env: {} })).toEqual({ WORK_HOST: "dev-example", WORK_USER: "brian_theoai_ai" });
	expect(scriptEnvironment({ remoteHost: "dev-example", env: { WORK_USER: "from-shell" } })).toEqual({ WORK_HOST: "dev-example", WORK_USER: "from-shell" });
});

test("list, open and close run the script bare, its two variables in the run's environment; the mailbox poll carries none; the user unknown is refused plainly", async () => {
	const runs: { argv: string[]; options: ManagedCommandOptions | undefined }[] = [];
	const runner = { run: async (argv: readonly string[], options?: ManagedCommandOptions) => { runs.push({ argv: [...argv], options }); return { exitCode: 0, stdout: "", stderr: "" }; } };
	const known = createTunnelsController({ script: "/bin/tunnel", remoteHost: "dev-example", remoteUser: "brian_theoai_ai", mailbox: "m", env: {}, now: () => 0 });
	expect(await known.list(runner)).toEqual([]);
	await known.close(runner, 3000);
	expect(runs.map((run) => run.argv)).toEqual([["/bin/tunnel", "ls"], ["/bin/tunnel", "stop", "3000"]]);
	expect(runs.map((run) => run.options?.env)).toEqual([{ WORK_HOST: "dev-example", WORK_USER: "brian_theoai_ai" }, { WORK_HOST: "dev-example", WORK_USER: "brian_theoai_ai" }]);
	runs.splice(0);
	await known.reconcile(runner);
	expect(runs[0]!.argv[0]).toBe("ssh");
	expect(runs[0]!.options?.env).toBeUndefined();
	const unknown = createTunnelsController({ script: "/bin/tunnel", remoteHost: "dev-example", mailbox: "m", env: {}, now: () => 0 });
	await expect(unknown.list(runner)).rejects.toThrow("WORK_USER must be known for the tunnel script");
});

test("a failing script or mailbox tells its error line, however much it printed before it", async () => {
	const chatter = Array.from({ length: 200 }, (_, index) => `debug1: step ${index}`).join("\n");
	const failing = { run: async () => ({ exitCode: 255, stdout: "", stderr: `${chatter}\nERROR: (gcloud.compute.start-iap-tunnel) Error while connecting [4033: 'not authorized'].` }) };
	const tunnels = createTunnelsController({ script: "/bin/tunnel", remoteHost: "dev-example", remoteUser: "brian_theoai_ai", mailbox: "m", env: {}, now: () => 0 });
	const told = (work: Promise<unknown>) => work.then(() => "", (error: Error) => error.message);
	for (const failure of [await told(tunnels.list(failing)), await told(tunnels.open(failing, 3000)), await told(takeMailbox(failing, "dev-example", "m")), await told(requestTunnel(failing, "open", 3000))]) {
		expect(failure).toContain("ERROR: (gcloud.compute.start-iap-tunnel) Error while connecting [4033: 'not authorized'].");
		expect(failure).not.toContain("step 0");
	}
});
