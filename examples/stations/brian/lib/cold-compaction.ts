import { isWorthCompacting, type AgentFallback } from "tend";

export type CompactionTarget = { conversation?: { contextPercent?: number } }

export type CompactingSessions = {
	configure(input: { id: string; setting: "compact"; value: null }): Promise<void>;
};

export const compactIfWorthIt = async (sessions: CompactingSessions, id: string, target: CompactionTarget | undefined, fallback: AgentFallback | null): Promise<void> => {
	if (target === undefined || fallback === null || !isWorthCompacting(target.conversation?.contextPercent, fallback.rules.compactFromPercent)) return;
	await sessions.configure({ id, setting: "compact", value: null });
};
