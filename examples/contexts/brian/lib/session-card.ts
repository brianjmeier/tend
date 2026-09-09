/**
 * The glance a controller takes of a session: the three facts every
 * controller reads from `ctx.sessions`, typed structurally so the lib stays
 * importable without the SDK.
 */
export type SessionGlance = {
	id: string;
	displayName: string;
	alive: boolean;
};

export type SessionsContext = { sessions: readonly SessionGlance[] };
