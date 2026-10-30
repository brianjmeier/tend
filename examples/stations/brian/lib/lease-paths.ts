import { stateRoot } from "./private-state";

export const leaseBookPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "leases", "book.json");
export const keeperBookPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "leases", "keepers.json");
export const pushLogPath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "leases", "pushes.json");
const fileNameOf = (project: string): string => project.replace(/[^A-Za-z0-9_-]/g, "_");
export const feedPath = (environment: Readonly<Record<string, string | undefined>>, project: string): string => stateRoot(environment, "leases", "feed", `${fileNameOf(project)}.jsonl`);
export const keeperWorkdirPath = (environment: Readonly<Record<string, string | undefined>>, project: string): string => stateRoot(environment, "lock-keepers", fileNameOf(project));
export const reviewerPeoplePath = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "reviewers", "people.json");
