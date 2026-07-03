import { execFileSync } from "node:child_process";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import {
	streamAnthropic,
	streamGoogleVertex,
	type Context,
	type Model,
	type ProviderStreamOptions,
	type SimpleStreamOptions,
} from "@mariozechner/pi-ai";
import { AnthropicVertex } from "@anthropic-ai/vertex-sdk";

function resolveProjectId(): string {
	const fromEnv = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || process.env.ANTHROPIC_VERTEX_PROJECT_ID;
	if (fromEnv) return fromEnv;
	try {
		const value = execFileSync("gcloud", ["config", "get-value", "project"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
		if (value && value !== "(unset)") return value;
	} catch {
		// ignore and fall through
	}
	throw new Error("Vertex models require a GCP project. Set GOOGLE_CLOUD_PROJECT/GCLOUD_PROJECT or configure gcloud project.");
}

function resolveClaudeRegion(): string {
	return process.env.VERTEX_CLAUDE_LOCATION || process.env.ANTHROPIC_VERTEX_REGION || "us-east5";
}

function resolveGoogleRegion(): string {
	return process.env.VERTEX_GOOGLE_LOCATION || process.env.GOOGLE_CLOUD_LOCATION || "us-central1";
}

function supportsAdaptiveThinking(modelId: string): boolean {
	return modelId.includes("opus-4-6") || modelId.includes("opus-4.6") || modelId.includes("sonnet-4-6") || modelId.includes("sonnet-4.6");
}

function mapThinkingLevelToEffort(level: SimpleStreamOptions["reasoning"], modelId: string): "low" | "medium" | "high" | "max" {
	switch (level) {
		case "minimal":
		case "low":
			return "low";
		case "medium":
			return "medium";
		case "xhigh":
			return modelId.includes("opus-4-6") || modelId.includes("opus-4.6") ? "max" : "high";
		case "high":
		default:
			return "high";
	}
}

function createClaudeVertexClient() {
	return new AnthropicVertex({
		projectId: resolveProjectId(),
		region: resolveClaudeRegion(),
	});
}

function streamVertexClaude(model: Model<any>, context: Context, options?: SimpleStreamOptions) {
	const client = createClaudeVertexClient();
	if (!options?.reasoning) {
		return streamAnthropic(model as any, context, {
			...options,
			client: client as any,
			thinkingEnabled: false,
		});
	}
	if (supportsAdaptiveThinking(model.id)) {
		return streamAnthropic(model as any, context, {
			...options,
			client: client as any,
			thinkingEnabled: true,
			effort: mapThinkingLevelToEffort(options.reasoning, model.id),
		});
	}
	return streamAnthropic(model as any, context, {
		...options,
		client: client as any,
		thinkingEnabled: true,
	});
}

function streamVertexGoogle(model: Model<any>, context: Context, options?: ProviderStreamOptions) {
	return streamGoogleVertex(model as any, context, {
		...options,
		project: resolveProjectId(),
		location: resolveGoogleRegion(),
		apiKey: undefined,
	});
}

export default function vertexProviderExtension(pi: ExtensionAPI) {
	pi.registerProvider("google-vertex", {
		baseUrl: "https://us-central1-aiplatform.googleapis.com",
		apiKey: "<ADC>",
		api: "google-vertex",
		streamSimple(model, context, options) {
			return streamVertexGoogle(model, context, options);
		},
	});

	pi.registerProvider("vertex-claude", {
		baseUrl: "https://us-east5-aiplatform.googleapis.com",
		apiKey: "<ADC>",
		api: "anthropic-vertex-messages",
		streamSimple(model, context, options) {
			return streamVertexClaude(model, context, options);
		},
		models: [
			{
				id: "claude-opus-4-6",
				name: "Claude Opus 4.6 (Vertex)",
				reasoning: true,
				input: ["text", "image"],
				contextWindow: 1000000,
				maxTokens: 32768,
				cost: { input: 15.0, output: 75.0, cacheRead: 1.5, cacheWrite: 18.75 }
			},
			{
				id: "claude-sonnet-4-6",
				name: "Claude Sonnet 4.6 (Vertex)",
				reasoning: true,
				input: ["text", "image"],
				contextWindow: 1000000,
				maxTokens: 16384,
				cost: { input: 3.0, output: 15.0, cacheRead: 0.3, cacheWrite: 3.75 }
			}
		]
	});
}
