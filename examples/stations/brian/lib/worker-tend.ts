import type { Renaming } from "./session-identity";
import type { AgentModel, SessionAwaitAnswer, Tend } from "tend";
import type { Card } from "./card";
import type { ManagedCommandHost } from "./managed-command";
import type { WorkerTranscript } from "./worker-diagnostics";
import type { LifecycleSession } from "./worker-lifecycle";
import type { WorkerLaunchLink, WorkerLaunchRef } from "./worker-roster";

export type WorkerCard = Card;

export type WorkerSkippedRung = { program: string; account: string; window: string; until: string | null };

export type WorkerSession = LifecycleSession;

export interface WorkerStation {
	id?: string;
	sessions: WorkerSession[];
}

export type Seen = ReadonlyMap<string, WorkerSession>;

export type MailAuthor =
	{ kind: "user" } | { kind: "agent"; sessionId: string } | { kind: "station"; stationId: string };

export interface WorkerTend extends ManagedCommandHost {
	requests: Tend["requests"];
	actions: Pick<Tend["actions"], "invoke">;
	stations?: {
		models(input: { stationId: string; program: string }): Promise<{
			models: unknown; thinkingLevels: unknown;
			status?: "ok" | "unavailable"; sourceProgram?: string; sourceSessionId?: string;
		}>;
	};
	sessions: {
		spawn(input: {
			displayName: string;
			subtitle?: string;
			conversation: {
				program?: string;
				account?: string;
				prompt?: string;
				cwd?: string;
				model?: AgentModel;
				thinkingLevel?: string;
				skills?: Readonly<Record<string, string>>;
				keepAlive: boolean;
			};
			link?: WorkerLaunchLink;
			refs?: WorkerLaunchRef[];
		}): Promise<{ id: string }>;
		draw(id: string, card: Card): Promise<unknown>;
		revive(id: string, options: { then: "continue" | "words" }): Promise<unknown>;
		prompt(input: { id: string; message: string; delivery: "queue" | "steer"; recall: string | null }): Promise<unknown>;
		archive(id: string): Promise<void>;
		delete(id: string): Promise<void>;
		landing?(input: { stationId: string; program: string; model?: AgentModel; thinkingLevel?: string }): Promise<{
			program: string;
			model?: AgentModel;
			thinkingLevel?: string;
			fallbackFrom?: { program: string; window: string; resetsAt: string; skipped?: readonly WorkerSkippedRung[]; modelChanged?: string };
		}>;
		identity: Renaming["identity"];
		rename: Renaming["rename"];
		transcript(input: { id: string }): Promise<WorkerTranscript>;
		configure(input: { id: string; setting: string; value: string | null }): Promise<unknown>;
		abort?(id: string): Promise<void>;
		agentInfo?(input: { id: string; program?: string }): Promise<{
			models: unknown; thinkingLevels: unknown;
			status?: "ok" | "unavailable"; sourceProgram?: string; sourceSessionId?: string;
		}>;
		await?(input: {
			session: { id: string; until: "resting" | "gone" | "running" };
			timeoutMs?: number;
		}): Promise<SessionAwaitAnswer>;
		send(input: { id: string; body: string; delivery: "queue" | "steer"; when: "now"; requestId: string; tags?: string[] }): Promise<unknown>;
		messages(input: { id?: string; afterRevision?: number; limit?: number }): Promise<{
			messages: Array<{
				id: string;
				revision: number;
				from: MailAuthor;
				body: string;
				createdAt: string;
				meta?: { tags?: readonly string[] };
			}>;
			nextRevision: number;
		}>;
	};
}
