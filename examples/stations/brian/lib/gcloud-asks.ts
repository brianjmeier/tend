import type { ManagedCommandRunner } from "./managed-command";

export type GcloudMode = "login" | "application-default";

const MODES: Readonly<Record<GcloudMode, { readonly args: readonly string[]; readonly what: string; readonly revoke: readonly string[] }>> = {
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

export const GCLOUD_SCOPE_MIN = 20;
const REVOKE_TIMEOUT_MS = 30_000;

export type GcloudAsk = {
	context: string;
	question: string;
	answer: { kind: "words"; options: { label: string; consequence: string }[] } | { kind: "secret"; open(): Promise<string> };
	answered(value: string): Promise<string>;
	closed(why: string): void;
};

export type GcloudAsker = (request: GcloudAsk) => Promise<{ readonly id: string }>;

export type GcloudProcess = {
	onOutput(listener: (text: string) => void): void;
	write(text: string): void;
	end(): void;
	readonly exited: Promise<number | null>;
	kill(): void;
};

export type GcloudProcesses = { start(args: readonly string[]): GcloudProcess };

export type GcloudDeps = {
	readonly ask: GcloudAsker;
	readonly processes: GcloudProcesses;
	readonly commands: Pick<ManagedCommandRunner, "run">;
};

export type GcloudAsked = { readonly ask: string; readonly message: string };

const ALLOW = "Allow";
const REVOKE = "Revoke";
const ADDRESS = /https:\/\/[^\s"'<>]+(?=[\s"'<>])/;
const CONTINUE = /Do you want to continue \(Y\/n\)\?/;
const CODE_PROMPT = /enter the (?:verification|authorization) code[^:]*:/i;

export const modeOf = (value: unknown): GcloudMode => {
	if (value === "login" || value === "application-default") return value;
	throw new Error("mode must be login or application-default.");
};

const scopeOf = (value: unknown): string => {
	if (typeof value !== "string" || value.trim().length < GCLOUD_SCOPE_MIN) {
		throw new Error(`Name the scope in at least ${GCLOUD_SCOPE_MIN} characters: the project, resources and operations you will touch, and what you will not do.`);
	}
	return value.trim();
};

const lastLine = (output: string): string => {
	const lines = output.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
	return lines.length === 0 ? "no output" : lines[lines.length - 1]!;
};

const accountOf = (output: string): string | null => {
	const loggedIn = /logged in as \[?([^\]\s]+)\]?/i.exec(output);
	if (loggedIn !== null) return loggedIn[1]!;
	const saved = /Credentials saved to file: \[?([^\]\s]+)\]?/i.exec(output);
	return saved === null ? null : saved[1]!;
};

type SignIn = {
	readonly address: string;
	answer(code: string): Promise<{ readonly code: number | null; readonly output: string }>;
	stop(): void;
};

const startSignIn = (processes: GcloudProcesses, args: readonly string[]): Promise<SignIn | { readonly failed: string }> =>
	new Promise((resolve) => {
		const child = processes.start(args);
		let output = "";
		let continued = false;
		let settled = false;
		const finish = (value: SignIn | { readonly failed: string }) => {
			if (settled) return;
			settled = true;
			resolve(value);
		};
		child.onOutput((text) => {
			output += text;
			if (settled) return;
			if (!continued && CONTINUE.test(output)) {
				continued = true;
				child.write("Y\n");
			}
			const found = ADDRESS.exec(output);
			if (found === null) return;
			finish({
				address: found[0],
				answer: async (code) => {
					child.write(`${code}\n`);
					child.end();
					const status = await child.exited;
					return { code: status, output: output.split(CODE_PROMPT).pop()! };
				},
				stop: () => child.kill(),
			});
		});
		void child.exited.then(() => finish({ failed: output }), (error: unknown) => finish({ failed: `${output}\n${String(error)}` }));
	});

const DENIED = "The person denied gcloud access for this scope. Carry on without it and say what that leaves undone.";

const signInFor = async (deps: GcloudDeps, mode: GcloudMode, scope: string): Promise<string> => {
	const first = await startSignIn(deps.processes, MODES[mode].args);
	if ("failed" in first) return `Not authenticated: gcloud did not offer a sign-in address. ${lastLine(first.failed)}`;
	let run = first;
	await deps.ask({
		context: `Signing in to Google Cloud (${mode}) for: ${scope}`,
		question: "Open the sign-in page, sign in with Google, and paste the authorization code it shows. The code goes to gcloud only.",
		answer: { kind: "secret", open: async () => run.address },
		answered: async (code) => {
			const verdict = await run.answer(code.trim());
			if (verdict.code === 0) {
				const account = accountOf(verdict.output);
				return `Authenticated (${mode})${account === null ? "" : ` as ${account}`}. Scope: ${scope}. Call revokeGcloud with mode ${mode} when this work is done.`;
			}
			const again = await startSignIn(deps.processes, MODES[mode].args);
			if ("failed" in again) return `Not authenticated: gcloud refused the code (${lastLine(verdict.output)}) and offered no fresh sign-in.`;
			run = again;
			throw new Error(`gcloud refused that code: ${lastLine(verdict.output)}. Open the sign-in page again for a fresh code.`);
		},
		closed: () => run.stop(),
	});
	return "Allowed. The sign-in question is on your board now; whether gcloud is authenticated reaches you as a message.";
};

export const askGcloud = async (deps: GcloudDeps, input: { mode: unknown; scope: unknown }): Promise<GcloudAsked> => {
	const mode = modeOf(input.mode);
	const scope = scopeOf(input.scope);
	const raised = await deps.ask({
		context: `Asking for Google Cloud access (${mode})`,
		question: `Sign in to Google Cloud with ${MODES[mode].what}, for this scope: ${scope}`,
		answer: {
			kind: "words",
			options: [
				{ label: ALLOW, consequence: "Starts gcloud's sign-in on the Worker's machine; a second question takes the code, which goes to gcloud only." },
				{ label: "Deny", consequence: "Nothing runs; the Worker carries on without gcloud." },
			],
		},
		answered: (value) => (value.trim() === ALLOW ? signInFor(deps, mode, scope) : Promise.resolve(DENIED)),
		closed: () => {},
	});
	return { ask: raised.id, message: `Asked the person (${raised.id}). Finish what does not need gcloud, then end your turn: whether you are authenticated reaches you as a message.` };
};

export const revokeGcloud = async (deps: GcloudDeps, input: { mode: unknown }): Promise<GcloudAsked> => {
	const mode = modeOf(input.mode);
	const argv = ["gcloud", ...MODES[mode].revoke];
	const raised = await deps.ask({
		context: `Giving back Google Cloud access (${mode})`,
		question: `Revoke Google Cloud access? ${argv.join(" ")}`,
		answer: {
			kind: "words",
			options: [
				{ label: REVOKE, consequence: "Runs the revoke; gcloud is no longer authenticated for this mode." },
				{ label: "Keep", consequence: "The credential stays in place, for this session and any other using it." },
			],
		},
		answered: async (value) => {
			if (value.trim() !== REVOKE) return "The person kept the gcloud credential in place; it is still authenticated.";
			const result = await deps.commands.run(argv, { timeoutMs: REVOKE_TIMEOUT_MS, source: `gcloud-revoke-${mode}` });
			if (result.exitCode === 0) return `Revoked (${mode}). gcloud is no longer authenticated for this mode.`;
			return `Revoke failed (${mode}): ${lastLine(`${result.stdout}\n${result.stderr}`)}`;
		},
		closed: () => {},
	});
	return { ask: raised.id, message: `Asked the person (${raised.id}) to revoke. The outcome reaches you as a message.` };
};

export const gcloudInput = {
	mode: { type: "string" as const, enum: ["login", "application-default"], description: "login for the gcloud CLI itself; application-default for code that uses Google client libraries (ADC)." },
} as const;

export const gcloudScopeInput = {
	scope: { type: "string" as const, description: "Exactly what you will do with the access: project, resources, operations, and what you will not do. The person reads this before allowing." },
} as const;

type GcloudHost = { manage<T>(start: () => { result: Promise<T>; teardown(): void | Promise<void> }): Promise<T> };

const pump = async (stream: ReadableStream<Uint8Array>, listener: (text: string) => void): Promise<void> => {
	const decoder = new TextDecoder();
	const reader = stream.getReader();
	for (;;) {
		const read = await reader.read();
		if (read.done) return;
		listener(decoder.decode(read.value, { stream: true }));
	}
};

/** gcloud started on this machine with the station's environment, held by the
 *  activation so a reload or stop ends a sign-in still waiting for its code. */
export const spawnedGcloud = (spawn: typeof Bun.spawn, environment: Readonly<Record<string, string | undefined>>, host: GcloudHost): GcloudProcesses => ({
	start: (args) => {
		const child = spawn(["gcloud", ...args], { env: { ...environment }, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
		const stop = () => {
			try {
				child.kill();
			} catch {}
		};
		void host.manage(() => ({ result: child.exited, teardown: stop })).catch(() => {});
		let heard = "";
		const listeners: ((text: string) => void)[] = [];
		const hear = (text: string) => {
			heard += text;
			for (const listener of listeners) listener(text);
		};
		const drained = Promise.all([pump(child.stdout, hear).catch(() => {}), pump(child.stderr, hear).catch(() => {})]);
		return {
			onOutput: (listener) => {
				listeners.push(listener);
				if (heard !== "") listener(heard);
			},
			write: (text) => {
				try {
					child.stdin.write(text);
				} catch {}
			},
			end: () => {
				try {
					child.stdin.end();
				} catch {}
			},
			exited: Promise.all([child.exited, drained]).then(([code]) => code),
			kill: stop,
		};
	},
});
