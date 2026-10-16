import { createHash } from "node:crypto";

import type { Trouble } from "./lib/pantry-protocol";

export type GoldenState = "building" | "ready" | "failed" | "removing";

export type GoldenRecord = { key: string; digest: string; cli: string; workdir: string; createdAt: string; lastUsedAt: string };

export type Golden = GoldenRecord & (
	| { state: "building"; block: number }
	| { state: "ready"; image: string; builtAt: string }
	| { state: "failed"; trouble: Trouble; error: string }
	| { state: "removing" }
);

export type ReadyGolden = Golden & { state: "ready" };

export const goldenKeyOf = (digest: string, cli: string): string => createHash("sha256").update(`${digest}\0${cli}`).digest("hex");

export const shortKeyOf = (key: string): string => key.slice(0, 12);

export const goldenProjectOf = (key: string): string => `pantry-g-${shortKeyOf(key)}`;

export const recordOf = (golden: Golden): GoldenRecord =>
	({ key: golden.key, digest: golden.digest, cli: golden.cli, workdir: golden.workdir, createdAt: golden.createdAt, lastUsedAt: golden.lastUsedAt });

export const goldenRemoving = (golden: Golden): Golden => ({ ...recordOf(golden), state: "removing" });
