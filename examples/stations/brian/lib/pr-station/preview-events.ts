export type Deploy = "waiting for CI" | "requested" | "deploying" | "live" | "failed" | "torn down" | "never armed";
export type PreviewComment = { id: string; body: string; at: number };
export type DeployEvent = { deploy: Deploy; commit: string | null };

const MARKER = /^<!--\s*theo-preview-environment(?::(status|teardown))?\s*-->/;
const HEADING = /^##\s+(.*)$/m;
const STALE = /^>\s*⚠️\s*\*\*STALE\b/m;
const COMMIT = /\*\*Commit:?\*\*:?\s*(?:\|\s*)?`([0-9a-f]{7,40})`/;

const deployOf = (kind: string | undefined, heading: string, body: string): Deploy | null => {
	if (/fail/i.test(heading)) return "failed";
	if (kind === "teardown") return "torn down";
	if (kind === "status") return "deploying";
	if (/Preview live/i.test(heading) && !STALE.test(body)) return "live";
	return null;
};

export const eventOf = (body: string): DeployEvent | null => {
	const marker = MARKER.exec(body.trimStart());
	if (marker === null) return null;
	const deploy = deployOf(marker[1], HEADING.exec(body)?.[1] ?? "", body);
	if (deploy === null) return null;
	return { deploy, commit: COMMIT.exec(body)?.[1]?.slice(0, 7) ?? null };
};
