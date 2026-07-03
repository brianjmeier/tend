// app/model-label.js
// Pure label formatter for the new-context model picker. The dropdown VALUE stays
// the raw pi model id ("provider/model") — that's what `--model` needs — and only
// the human LABEL is prettified here. DOM-free and side-effect-free, so it is
// unit-testable under node and reused verbatim by the renderer.

/**
 * Turn a raw pi model id ("provider/model") into a readable label. Brand/tier
 * words are cased, version digit-runs become dotted (gpt-5.4), release dates /
 * `:latest` tags move into a parenthetical, and provider context is appended only
 * when it disambiguates (ollama → "· local", the openai-codex variant → "· Codex").
 */
export function formatModelLabel(id) {
	const slash = id.indexOf("/");
	const provider = slash >= 0 ? id.slice(0, slash) : "";
	let model = slash >= 0 ? id.slice(slash + 1) : id;

	let paren = "";
	const colon = model.indexOf(":");
	if (colon >= 0) {
		const tag = model.slice(colon + 1);
		model = model.slice(0, colon);
		if (tag && tag !== "latest") paren = ` (${tag})`;
	}
	const dashedDate = model.match(/-(\d{4})-(\d{2})-(\d{2})$/);
	const compactDate = model.match(/-(\d{4})(\d{2})(\d{2})$/);
	if (dashedDate) {
		paren = ` (${dashedDate[1]}-${dashedDate[2]}-${dashedDate[3]})`;
		model = model.slice(0, dashedDate.index);
	} else if (compactDate) {
		paren = ` (${compactDate[1]}-${compactDate[2]}-${compactDate[3]})`;
		model = model.slice(0, compactDate.index);
	} else if (model.endsWith("-latest")) {
		paren = " (latest)";
		model = model.slice(0, -7);
	}

	// Deliberate casing (OpenAI writes "mini"/"nano" lowercase; the o-series too).
	const WORDS = {
		claude: "Claude",
		gemma: "Gemma",
		codex: "Codex",
		opus: "Opus",
		sonnet: "Sonnet",
		haiku: "Haiku",
		mini: "mini",
		nano: "nano",
		pro: "Pro",
		turbo: "Turbo",
		chat: "Chat",
		deep: "deep",
		research: "research",
		spark: "Spark",
		max: "Max",
	};

	// Split a word glued to a version ("gemma4" → "gemma" "4") but not the
	// single-letter o-series ("o3" stays "o3").
	const tokens = model.split("-").flatMap((token) => {
		const match = token.match(/^([a-z]{2,})(\d.*)$/i);
		return match ? [match[1], match[2]] : [token];
	});

	const parts = [];
	let numbers = [];
	const flushNumbers = () => {
		if (numbers.length) {
			parts.push(numbers.join("."));
			numbers = [];
		}
	};
	for (const token of tokens) {
		if (/^\d+$/.test(token)) {
			numbers.push(token);
			continue;
		}
		flushNumbers();
		const lower = token.toLowerCase();
		if (lower === "gpt") parts.push("GPT");
		else if (WORDS[lower]) parts.push(WORDS[lower]);
		else if (/^o\d+$/.test(lower)) parts.push(lower);
		else if (/\d/.test(token)) parts.push(token);
		else parts.push(token.charAt(0).toUpperCase() + token.slice(1));
	}
	flushNumbers();

	// GPT reads better hyphenated (GPT-5.4); everything else uses spaces.
	let label = parts.join(" ").replace(/^GPT (\d)/, "GPT-$1");
	if (provider === "ollama") label += " · local";
	else if (provider === "openai-codex" && !/codex/i.test(model)) label += " · Codex";
	return label + paren;
}
