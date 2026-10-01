/**
 * What a delegation asks of Tend: the sessions verbs it drives and the
 * shapes it reads them through. Every other delegation file speaks to the
 * daemon through this seam and nothing wider.
 */
import type { AgentModel } from "tend";
import type { Card } from "./card";
import type { ManagedCommandHost } from "./managed-command";
import type { WorkerTranscript } from "./worker-diagnostics";
import type { LifecycleSession } from "./worker-lifecycle";
import type { WorkerLaunchLink, WorkerLaunchRef } from "./worker-roster";

export type WorkerCard = Card;

export type WorkerSession = LifecycleSession;

export interface WorkerStation {
	id?: string;
	sessions: WorkerSession[];
}

/** The sessions a pass can see, by id. */
export type Seen = ReadonlyMap<string, WorkerSession>;

/** How mail is stamped on the wire — speech, never authority. */
export type MailAuthor =
	{ kind: "user" } | { kind: "agent"; sessionId: string } | { kind: "station"; stationId: string };

export interface WorkerTend extends ManagedCommandHost {
	stations?: {
		models(input: { stationId: string; program: string }): Promise<{
			models: unknown; thinkingLevels: unknown;
			status?: "ok" | "unavailable"; sourceProgram?: string; sourceSessionId?: string;
		}>;
	};
	sessions: {
		/** A lane is a conversation (chat-surface law): the daemon derives the
		 *  child from the station's declared agent program, owns its session
		 *  file, and re-wears model/thinkingLevel at every revive. */
		spawn(input: {
			displayName: string;
			subtitle?: string;
			conversation: {
				program?: string;
				prompt?: string;
				cwd?: string;
				model?: AgentModel;
				thinkingLevel?: string;
			};
			/** The daemon's SpawnLink: the shape this session stands for. */
			link?: WorkerLaunchLink;
			/** What the session is on, worn as chips from the start. */
			refs?: WorkerLaunchRef[];
		}): Promise<{ id: string }>;
		draw(id: string, card: Card): Promise<unknown>;
		revive(id: string): Promise<unknown>;
		/** Words into a standing conversation. Delegation does not use it —
		 *  mail reaches its recipient on its own — but other stations do. */
		prompt(input: { id: string; message: string; mode?: "steer" | "followUp"; recall: string | null }): Promise<unknown>;
		/** The one archive path: it runs core's verb and this station's
		 *  `sessionLifecycle.remove` hook, never a private cleanup route. */
		archive(id: string): Promise<void>;
		/** Permanently deletes an archived session; only a New worker draft
		 *  nobody holds is ended this way, right after its archive. */
		delete(id: string): Promise<void>;
		/** The display name, once the conversation has earned a real one. */
		rename(id: string, identity: { displayName: string; subtitle?: string | null }): Promise<unknown>;
		/** The conversation's items, read whole and excerpted here. */
		transcript(input: { id: string }): Promise<WorkerTranscript>;
		abort?(id: string): Promise<void>;
		agentInfo?(input: { id: string; program?: string }): Promise<{
			models: unknown; thinkingLevels: unknown;
			status?: "ok" | "unavailable"; sourceProgram?: string; sourceSessionId?: string;
		}>;
		await?(input: {
			session: { id: string; until: "resting" };
			timeoutMs?: number;
		}): Promise<unknown>;
		send(input: { id: string; body: string; delivery: "queue" | "steer"; tags?: string[] }): Promise<unknown>;
		messages(input: { id?: string; afterRevision?: number; limit?: number }): Promise<{
			messages: Array<{
				id: string;
				revision: number;
				from: MailAuthor;
				body: string;
				createdAt: string;
			}>;
			nextRevision: number;
		}>;
	};
}
