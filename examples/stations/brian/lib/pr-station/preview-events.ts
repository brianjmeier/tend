export type Deploy = "requested" | "deploying" | "live" | "failed" | "torn down" | "never armed";
export type PreviewComment = { id: string; body: string; at: number };

const DEPLOY_SIGNS: readonly { deploy: Deploy; sign: RegExp }[] = [
	{ deploy: "torn down", sign: /theo-preview-environment:teardown|Preview torn down/i },
	{ deploy: "failed", sign: /theo-preview-environment[\s\S]*Preview[^\n]*fail/i },
	{ deploy: "live", sign: /<!--\s*theo-preview-environment\s*-->[\s\S]*Preview live/i },
	{ deploy: "deploying", sign: /theo-preview-environment:status/i },
];
export const deployOf = (body: string): Deploy | null => DEPLOY_SIGNS.find((each) => each.sign.test(body))?.deploy ?? null;
