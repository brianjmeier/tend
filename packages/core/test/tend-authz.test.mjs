import assert from "node:assert/strict";
import test from "node:test";
import { focusedSessionRequest, AuthzError } from "../src/tend-authz.mjs";

function state(sessionRecord, transport) {
	const value = { focus: { sessionId: "work-1" }, contexts: [{ id: "working", sessions: [sessionRecord] }] };
	if (transport) value.transport = transport;
	return value;
}

const session = { id: "work-1", contextId: "working", workspacePath: "/ws" };

test("requires a sessionId (direct or nested)", () => {
	assert.throws(
		() => focusedSessionRequest({}, state(session)),
		(error) => error instanceof AuthzError && error.code === "INVALID_SESSION",
	);
	// Nested session.id is accepted.
	const authorized = focusedSessionRequest({ session: { id: "work-1" } }, state(session));
	assert.equal(authorized.session.workspacePath, "/ws");
});

test("rejects a session absent from the board", () => {
	assert.throws(
		() => focusedSessionRequest({ sessionId: "ghost" }, state(session)),
		(error) => error instanceof AuthzError && error.code === "SESSION_NOT_FOUND",
	);
});

test("strips forged workspace/ssh/transport and rebinds the canonical session", () => {
	const authorized = focusedSessionRequest(
		{
			sessionId: "work-1",
			workspacePath: "/forged",
			sshTarget: "evilbox",
			sshOptions: ["ProxyCommand=evil"],
			transport: { kind: "ssh", target: "evilbox" },
			gitCommand: "false",
		},
		state(session),
		["gitCommand"],
		["reviewTransport", "terminalTransport"],
	);
	assert.equal(authorized.workspacePath, undefined);
	assert.equal(authorized.sshTarget, undefined);
	assert.equal(authorized.sshOptions, undefined);
	assert.equal(authorized.gitCommand, undefined);
	assert.equal(authorized.session.workspacePath, "/ws");
	// No canonical transport in state → transport stays stripped.
	assert.equal(authorized.transport, undefined);
});

test("prefers a session-level transport field over top-level state.transport", () => {
	const sessionWithTransport = { ...session, terminalTransport: { kind: "ssh", target: "devbox" } };
	const authorized = focusedSessionRequest(
		{ sessionId: "work-1" },
		state(sessionWithTransport, { kind: "Local" }),
		[],
		["terminalTransport"],
	);
	assert.deepEqual(authorized.transport, { kind: "ssh", target: "devbox" });
});

test("falls back to top-level state.transport when no session field matches", () => {
	const authorized = focusedSessionRequest(
		{ sessionId: "work-1" },
		state(session, { kind: "ssh", target: "devbox" }),
		[],
		["terminalTransport"],
	);
	assert.deepEqual(authorized.transport, { kind: "ssh", target: "devbox" });
});
