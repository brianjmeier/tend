import { expect, test } from "bun:test";

import { createTunnelsController, scriptEnvironment, sshUserOf, withScriptEnvironment } from "./controller";

const sshConfig = `
Host github.com
  User git

Host dev-brian dev-brian-2
  HostName dev-brian
  ProxyCommand gcloud compute start-iap-tunnel %h 22 --listen-on-stdin
  User brian_theoai_ai
  IdentityFile ~/.ssh/google_compute_engine
`;

test("the tunnel script's two variables ride the argv from the context's own facts, not the daemon's shell", () => {
	expect(sshUserOf(sshConfig, "dev-brian")).toBe("brian_theoai_ai");
	expect(sshUserOf(sshConfig, "dev-brian-2")).toBe("brian_theoai_ai");
	expect(sshUserOf(sshConfig, "elsewhere")).toBeUndefined();
	const environment = scriptEnvironment({ remoteHost: "dev-brian", remoteUser: "brian_theoai_ai", env: {} });
	expect(environment).toEqual({ WORK_HOST: "dev-brian", WORK_USER: "brian_theoai_ai" });
	expect(withScriptEnvironment(["/usr/local/bin/tunnel", "ls"], environment)).toEqual(["env", "WORK_HOST=dev-brian", "WORK_USER=brian_theoai_ai", "/usr/local/bin/tunnel", "ls"]);
	expect(withScriptEnvironment(["tunnel", "ls"], {})).toEqual(["tunnel", "ls"]);
	expect(scriptEnvironment({ remoteHost: "dev-brian", env: { WORK_USER: "from-shell" } })).toEqual({ WORK_HOST: "dev-brian", WORK_USER: "from-shell" });
});

test("list and open run the script with its environment, and refuse plainly when the user is unknown", async () => {
	const runs: string[][] = [];
	const runner = { run: async (argv: readonly string[]) => { runs.push([...argv]); return { exitCode: 0, stdout: "", stderr: "" }; } };
	const known = createTunnelsController({ script: "/bin/tunnel", remoteHost: "dev-brian", remoteUser: "brian_theoai_ai", mailbox: "m", env: {} });
	expect(await known.list(runner)).toEqual([]);
	expect(runs[0]!.slice(0, 4)).toEqual(["env", "WORK_HOST=dev-brian", "WORK_USER=brian_theoai_ai", "/bin/tunnel"]);
	const unknown = createTunnelsController({ script: "/bin/tunnel", remoteHost: "dev-brian", mailbox: "m", env: {} });
	await expect(unknown.list(runner)).rejects.toThrow("WORK_USER must be known for the tunnel script");
});
