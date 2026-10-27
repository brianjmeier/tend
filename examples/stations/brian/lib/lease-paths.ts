import { stateRoot } from "./private-state";

export const leaseBookPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "leases", "book.json");
export const keeperBookPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "leases", "keepers.json");
export const pushLogPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "leases", "pushes.json");
export const feedPath = (environment: Readonly<Record<string, string | undefined>>, project: string): string => stateRoot(environment, "leases", "feed", `${project.replace(/[^A-Za-z0-9_-]/g, "_")}.jsonl`);
