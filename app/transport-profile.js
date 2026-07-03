// app/transport-profile.js
// DOM-free transport-profile contract. A "profile" is the single source of
// truth for whether context commands run locally or over SSH: the renderer
// resolves ONE profile (from the in-app selector, persisted to localStorage)
// and applies it to every request, so no call site re-derives transport.
//
// Shared by the webview renderer (app/main.js) and node tests
// (src/transport-profile.test.mjs); holds no DOM references.

/** The zero-config default: everything runs on the local machine. */
export const LOCAL_PROFILE = { kind: "local" };

/**
 * Normalize any transport-ish input — a stored profile or a board-state echo
 * (which mirrors transport as flat sshTarget/remoteStateDir) — into a canonical
 * profile:
 *   { kind: "local", name?, stateDir? }
 *   { kind: "ssh", target, name?, remoteStateDir?, sshOptions? }
 * Anything without an ssh target resolves to local (the default).
 */
export function resolveProfile(raw) {
	if (!raw || typeof raw !== "object") return { kind: "local" };
	const rawTarget =
		typeof raw.target === "string" ? raw.target : typeof raw.sshTarget === "string" ? raw.sshTarget : "";
	const target = rawTarget.trim();
	if (raw.kind === "ssh" || target) {
		if (!target) return { kind: "local" };
		const profile = { kind: "ssh", target };
		if (typeof raw.name === "string" && raw.name.trim()) profile.name = raw.name.trim();
		if (typeof raw.remoteStateDir === "string" && raw.remoteStateDir.trim()) {
			profile.remoteStateDir = raw.remoteStateDir.trim();
		}
		if (Array.isArray(raw.sshOptions)) {
			const opts = raw.sshOptions.filter((opt) => typeof opt === "string" && opt.length > 0);
			if (opts.length) profile.sshOptions = opts;
		}
		// Session multiplexer is per-profile (it depends on what the devbox has):
		// zellij is the default, tmux is opt-out. Stored only when explicitly chosen.
		if (raw.mux === "tmux" || raw.mux === "zellij") profile.mux = raw.mux;
		return profile;
	}
	const local = { kind: "local" };
	if (typeof raw.name === "string" && raw.name.trim()) local.name = raw.name.trim();
	if (typeof raw.stateDir === "string" && raw.stateDir.trim()) local.stateDir = raw.stateDir.trim();
	return local;
}

/** True when the profile addresses a remote devbox over SSH. */
export function isRemoteProfile(profile) {
	return Boolean(profile && profile.kind === "ssh" && profile.target);
}

/** Human label for a profile, for the in-app selector. */
export function profileLabel(profile) {
	if (!isRemoteProfile(profile)) return profile && profile.name ? `Local · ${profile.name}` : "Local";
	return profile.name ? `${profile.name} (${profile.target})` : profile.target;
}

/**
 * Splat a resolved profile onto an outgoing request, emitting BOTH the flat
 * mirror fields (sshTarget / remoteStateDir / sshOptions) AND the nested
 * `request.transport` that the native commands read. `stateDir` is the resolved
 * LOCAL tend-state dir (from board state) and is added on local profiles only —
 * a local path must never cross the transport (a devbox handed /Users/... dies
 * EACCES on mkdir); remote requests carry remoteStateDir or nothing, and the
 * devbox's own ~/.pi/tend default covers the rest. Local profiles add no
 * transport/sshTarget. Returns the same request object for chaining.
 */
export function applyTransport(request, profile, stateDir) {
	if (stateDir && !isRemoteProfile(profile)) request.stateDir = stateDir;
	if (!isRemoteProfile(profile)) return request;
	request.sshTarget = profile.target;
	request.transport = { kind: "ssh", target: profile.target };
	if (profile.remoteStateDir) {
		request.remoteStateDir = profile.remoteStateDir;
		request.transport.remoteStateDir = profile.remoteStateDir;
	}
	if (Array.isArray(profile.sshOptions) && profile.sshOptions.length) {
		request.sshOptions = profile.sshOptions.slice();
		request.transport.sshOptions = profile.sshOptions.slice();
	}
	if (profile.mux) {
		request.mux = profile.mux;
		request.transport.mux = profile.mux;
	}
	return request;
}
