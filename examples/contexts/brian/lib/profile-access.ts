import type { ManagedCommandRunner } from "./managed-command";

export type ProfileAccessResult =
	| { readonly kind: "available" }
	| { readonly kind: "authentication-required" | "unavailable"; readonly message: string };

export type ProfileAccess = {
	check(runner: ManagedCommandRunner): Promise<ProfileAccessResult>;
	authenticate(runner: ManagedCommandRunner): Promise<ProfileAccessResult>;
};

const authenticationRequired = (): ProfileAccessResult => ({
	kind: "authentication-required",
	message: "Work access needs gcloud authentication. Authenticate, then try again.",
});

const unavailable = (): ProfileAccessResult => ({
	kind: "unavailable",
	message: "Work access is unavailable. Check the network or remote host, then try again.",
});

const explicitGcloudAuthenticationFailure = (stderr: string): boolean => {
	const detail = stderr.toLowerCase();
	return (
		detail.includes("you do not currently have an active account selected") ||
		detail.includes("gcloud auth login") ||
		(detail.includes("gcloud.compute.start-iap-tunnel") && detail.includes("active account")) ||
		((detail.includes("expired") || detail.includes("reauthentication") || detail.includes("invalid_grant")) &&
			(detail.includes("credential") || detail.includes("gcloud") || detail.includes("token")))
	);
};

const workCheck = async (runner: ManagedCommandRunner): Promise<ProfileAccessResult> => {
	try {
		const result = await runner.run(
			["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "dev-example", "true"],
			{ timeoutMs: 12_000, source: "profile-work-access" },
		);
		if (result.exitCode === 0) return { kind: "available" };
		return explicitGcloudAuthenticationFailure(result.stderr) ? authenticationRequired() : unavailable();
	} catch {
		return unavailable();
	}
};

export const localProfileAccess: ProfileAccess = {
	check: async () => ({ kind: "available" }),
	authenticate: async () => ({ kind: "available" }),
};

export const workProfileAccess: ProfileAccess = {
	check: workCheck,
	authenticate: async (runner) => {
		try {
			const result = await runner.run(["gcloud", "auth", "login"], {
				timeoutMs: 600_000,
				source: "profile-work-auth",
			});
			if (result.exitCode !== 0) return authenticationRequired();
		} catch {
			return authenticationRequired();
		}
		return workCheck(runner);
	},
};
