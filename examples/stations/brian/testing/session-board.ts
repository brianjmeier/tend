import type { AskAnswerer, SessionAsk, SessionAskRequest } from "tend";

export const heldSession = (id: string, asks: readonly SessionAsk[]) =>
	({ id, callsign: `called-${id}`, identityRevision: 0, machine: "brian@dev", displayName: id, alive: true, asks });

export const sessionBoard = (stationId: string) => {
	let asks: SessionAsk[] = [];
	let count = 0;
	return {
		asks: (): readonly SessionAsk[] => asks,
		raise: async (_sessionId: string, request: SessionAskRequest): Promise<SessionAsk> => {
			count += 1;
			const raised: SessionAsk = {
				id: `ask:core-${count}`,
				askedAt: "2026-10-21T14:02:00.000Z",
				raisedBy: { kind: "station", stationId },
				context: request.context,
				questions: request.questions.map((question) => ({ question: question.question, options: question.options, answer: { kind: "words" } })),
				wait: { waits: true },
				answer: null,
			};
			asks = [...asks, raised];
			return raised;
		},
		answer: (id: string, values: string[], by: AskAnswerer): void => {
			asks = asks.map((ask) => (ask.id === id ? { ...ask, answer: { at: "2026-10-21T14:05:00.000Z", by, values, delivery: { kind: "delivered", at: "2026-10-21T14:05:01.000Z" } } } : ask));
		},
	};
};
