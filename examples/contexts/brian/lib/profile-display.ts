/** Values safe for views and configuration tools.  This module deliberately
 * does not import Tend's machine builders or any node-only launch code. */
export const PROFILE_MODES = ["work", "personal"] as const;
export type ProfileMode = (typeof PROFILE_MODES)[number];

export const PERSONAL_REPOSITORIES = ["tend", "michiadas"] as const;
export type PersonalRepository = (typeof PERSONAL_REPOSITORIES)[number];

export type ProfileSelection = {
	mode: ProfileMode;
	personalRepository: PersonalRepository;
};

export type ProfileContextIds = Readonly<Record<"workers" | "prs" | "shells", string>>;

const workflowContexts: ProfileContextIds = Object.freeze({ workers: "workers", prs: "prs", shells: "shells" });

/**
 * A profile changes one context set's dependencies, never the identities by
 * which Tend discovers and hands off that set.  Validate the selection here
 * anyway so callers cannot accidentally compose an invalid profile.
 */
export const profileContextIds = (selection: ProfileSelection): ProfileContextIds => {
	profileSelectionOf(selection);
	return workflowContexts;
};

const selectionError = "The workflow profile selection is invalid.";

export const isProfileMode = (value: unknown): value is ProfileMode =>
	typeof value === "string" && (PROFILE_MODES as readonly string[]).includes(value);

export const isPersonalRepository = (value: unknown): value is PersonalRepository =>
	typeof value === "string" && (PERSONAL_REPOSITORIES as readonly string[]).includes(value);

/** Decode the authored selection exactly: configuration gets no silent
 * fallback, because selecting the wrong execution environment is unsafe. */
export const profileSelectionOf = (value: unknown): ProfileSelection => {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error(selectionError);
	}
	const record = value as Record<string, unknown>;
	if (
		Object.keys(record).length !== 2 ||
		!("mode" in record) ||
		!("personalRepository" in record) ||
		!isProfileMode(record.mode) ||
		!isPersonalRepository(record.personalRepository)
	) {
		throw new Error(selectionError);
	}
	return { mode: record.mode, personalRepository: record.personalRepository };
};

/** A browser-safe, opaque activation fingerprint for one selected profile. */
export const profileConfigurationKey = (selection: ProfileSelection): string => {
	const chosen = profileSelectionOf(selection);
	return `workflow-profile/v1/${chosen.mode}/${chosen.personalRepository}`;
};
