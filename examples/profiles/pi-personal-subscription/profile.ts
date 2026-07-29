import { homedir } from "node:os";
import { join } from "node:path";

export const LLM_CREDENTIAL_ENVIRONMENT_VARIABLES = [
	"OPENAI_API_KEY",
	"OPENAI_BASE_URL",
	"PI_OPENAI_API_KEY",
	"ANTHROPIC_API_KEY",
	"ANTHROPIC_BASE_URL",
	"ANTHROPIC_OAUTH_TOKEN",
	"PI_ANTHROPIC_API_KEY",
	"GEMINI_API_KEY",
	"GOOGLE_API_KEY",
	"GOOGLE_APPLICATION_CREDENTIALS",
	"GOOGLE_CLOUD_PROJECT",
	"GCLOUD_PROJECT",
	"CLOUDSDK_CORE_PROJECT",
	"VERTEX_AI_PROJECT",
	"VERTEX_API_KEY",
	"VERTEX_AI_LOCATION",
	"VERTEX_PROJECT",
	"VERTEX_LOCATION",
	"AZURE_OPENAI_API_KEY",
	"AZURE_OPENAI_BASE_URL",
	"AZURE_OPENAI_RESOURCE_NAME",
	"AZURE_OPENAI_API_VERSION",
	"AZURE_OPENAI_DEPLOYMENT_NAME_MAP",
	"AWS_PROFILE",
	"AWS_DEFAULT_PROFILE",
	"AWS_ACCESS_KEY_ID",
	"AWS_SECRET_ACCESS_KEY",
	"AWS_SESSION_TOKEN",
	"AWS_BEARER_TOKEN_BEDROCK",
	"AWS_ROLE_ARN",
	"AWS_WEB_IDENTITY_TOKEN_FILE",
	"AWS_REGION",
	"AWS_DEFAULT_REGION",
	"OPENROUTER_API_KEY",
	"AI_GATEWAY_API_KEY",
	"GROQ_API_KEY",
	"CEREBRAS_API_KEY",
	"XAI_API_KEY",
	"ZAI_API_KEY",
	"MISTRAL_API_KEY",
	"MINIMAX_API_KEY",
	"OPENCODE_API_KEY",
	"KIMI_API_KEY",
	"COHERE_API_KEY",
	"TOGETHER_API_KEY",
	"DEEPSEEK_API_KEY",
	"FIREWORKS_API_KEY",
	"REPLICATE_API_TOKEN",
	"HUGGINGFACE_API_KEY",
	"NVIDIA_API_KEY",
] as const;

export interface PiProfileExtensions {
	readonly tend: string;
}

const defaultProfilePath = (fileName: string) =>
	join(
		homedir(),
		".config",
		"tend",
		"profiles",
		"pi-personal-subscription",
		fileName,
	);

export function defaultPiPersonalSubscriptionExtensions(): PiProfileExtensions {
	return {
		tend: defaultProfilePath("pi-extension.ts"),
	};
}

export function defaultPiPersonalSubscriptionTheme(): string {
	return defaultProfilePath("tend-paper.json");
}

export interface PiProfileThemes {
	readonly light: string;
	readonly dark: string;
}

export function defaultPiPersonalSubscriptionThemes(): PiProfileThemes {
	return {
		light: defaultPiPersonalSubscriptionTheme(),
		dark: defaultProfilePath("tend-paper-dark.json"),
	};
}

export interface PiPersonalSubscriptionOptions {
	readonly sessionId: string;
	readonly sessionRoot: string;
	readonly initialPrompt?: string;
	readonly extensions: PiProfileExtensions;
	readonly themes?: PiProfileThemes;
}

export interface ProgramLaunch {
	readonly executable: "/usr/bin/env";
	readonly args: readonly string[];
}

const TEND_TEAM_PROMPT =
	"You are a Tend teammate. Inspect Tend first. Perform assigned work in this session. Use a context's session-creation command to delegate only when the user explicitly asks you to create, start, or delegate another session. Use other context commands when appropriate, and report progress clearly.";

export function buildPiPersonalSubscriptionLaunch(
	options: PiPersonalSubscriptionOptions,
): ProgramLaunch {
	if (!options.sessionId) throw new Error("sessionId is required");

	const prompt = options.initialPrompt?.trim() || undefined;
	const sessionDirectory = join(options.sessionRoot, `id-${encodeURIComponent(options.sessionId)}`);
	const themes = options.themes ?? defaultPiPersonalSubscriptionThemes();
	return {
		executable: "/usr/bin/env",
		args: [
			...LLM_CREDENTIAL_ENVIRONMENT_VARIABLES.flatMap((name) => ["-u", name]),
			"PI_MODEL_PROFILE=personal-subscription",
			"pi",
			"--model",
			"openai-codex/gpt-5.4",
			"--thinking",
			"high",
			"--append-system-prompt",
			TEND_TEAM_PROMPT,
			"--extension",
			options.extensions.tend,
			"--theme",
			themes.light,
			"--theme",
			themes.dark,
			"--session-dir",
			sessionDirectory,
			...(prompt === undefined ? [] : [prompt]),
		],
	};
}

export interface CreatePiPersonalSubscriptionContextBuilderAdapterOptions {
	/**
	 * Where the Context Builder's pi conversation history lives. Required: the
	 * daemon sidecar composes it from the registry path it is already told —
	 * `join(dirname(registryPath), "state", "context-builder", "sessions")` —
	 * so the adapter itself never guesses a platform root.
	 */
	readonly sessionRoot: string;
}

export function createPiPersonalSubscriptionContextBuilderAdapter({
	sessionRoot,
}: CreatePiPersonalSubscriptionContextBuilderAdapterOptions) {
	return {
		launch: ({
			initialPrompt,
		}: { readonly initialPrompt: string }): ProgramLaunch =>
			buildPiPersonalSubscriptionLaunch({
				sessionId: "context-builder",
				sessionRoot,
				initialPrompt,
				extensions: defaultPiPersonalSubscriptionExtensions(),
			}),
	};
}
