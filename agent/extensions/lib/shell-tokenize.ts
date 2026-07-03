/**
 * Split a shell-style command string into argv tokens, honoring single/double
 * quotes and backslash escapes (a backslash is literal inside single quotes).
 *
 * `quoteErrorSuffix` is appended to the "Unterminated <q> quote" message so each
 * caller can keep its existing error text.
 */
export function tokenize(input: string, quoteErrorSuffix = "."): string[] {
	const tokens: string[] = [];
	let current = "";
	let quote: '"' | "'" | null = null;
	let escaping = false;
	let tokenReady = false;

	for (const char of input) {
		if (escaping) {
			current += char;
			escaping = false;
			continue;
		}
		if (char === "\\" && quote !== "'") {
			escaping = true;
			continue;
		}
		if (quote) {
			if (char === quote) {
				quote = null;
				tokenReady = true;
			} else {
				current += char;
			}
			continue;
		}
		if (char === '"' || char === "'") {
			quote = char;
			continue;
		}
		if (/\s/.test(char)) {
			if (current.length > 0 || tokenReady) {
				tokens.push(current);
				current = "";
				tokenReady = false;
			}
			continue;
		}
		current += char;
		tokenReady = false;
	}
	if (quote) throw new Error(`Unterminated ${quote} quote${quoteErrorSuffix}`);
	if (escaping) current += "\\";
	if (current.length > 0 || tokenReady) tokens.push(current);
	return tokens;
}
