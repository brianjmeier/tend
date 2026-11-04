import { decodeSnapshot, type OgidocSnapshot } from "./snapshot";

export type OgidocAnswer = { readonly ok: true } | { readonly ok: false; readonly status: number; readonly error: string };

export type OgidocServer = {
	state(signal?: AbortSignal): Promise<OgidocSnapshot>;
	events(signal: AbortSignal): AsyncIterable<OgidocSnapshot>;
	post(path: OgidocPost, body: unknown): Promise<OgidocAnswer>;
};

export type OgidocPost = "/api/edit" | "/api/comment" | "/api/reply" | "/api/resolve" | "/api/choose" | "/api/settle" | "/api/pass" | "/api/undo" | "/api/finish";

const errorOf = async (response: Response): Promise<string> => {
	const said = await response.text();
	try {
		const parsed = JSON.parse(said) as { error?: unknown };
		if (typeof parsed.error === "string") return parsed.error;
	} catch {
		return said.trim() || `Ogidoc answered ${response.status}.`;
	}
	return `Ogidoc answered ${response.status}.`;
};

const framesOf = async function* (body: ReadableStream<Uint8Array>): AsyncIterable<string> {
	const decoder = new TextDecoder();
	const reader = body.getReader();
	let held = "";
	while (true) {
		const read = await reader.read();
		if (read.done) return;
		held += decoder.decode(read.value, { stream: true });
		let end = held.indexOf("\n\n");
		while (end >= 0) {
			yield held.slice(0, end);
			held = held.slice(end + 2);
			end = held.indexOf("\n\n");
		}
	}
};

export const ogidocServer = (fetch: typeof globalThis.fetch, port: number): OgidocServer => {
	const base = `http://127.0.0.1:${port}`;
	return {
		state: async (signal) => {
			const response = await fetch(`${base}/api/state`, { signal });
			if (!response.ok) throw new Error(await errorOf(response));
			return decodeSnapshot(await response.json());
		},
		events: async function* (signal) {
			const response = await fetch(`${base}/api/events`, { signal });
			if (!response.ok || response.body === null) throw new Error(`Ogidoc's events answered ${response.status}.`);
			for await (const frame of framesOf(response.body)) {
				const data = frame.split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
				if (data === "") continue;
				yield decodeSnapshot((JSON.parse(data) as { state?: unknown }).state);
			}
		},
		post: async (path, body) => {
			const response = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
			if (response.ok) {
				await response.body?.cancel();
				return { ok: true };
			}
			return { ok: false, status: response.status, error: await errorOf(response) };
		},
	};
};
