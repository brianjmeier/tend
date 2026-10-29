import { messageOf } from "./errors";

const firstBadIndex = (text: string): number => {
	let at = 0;
	const stop = new Error("bad JSON");
	const fail = (): never => {
		throw stop;
	};
	const space = () => {
		while (at < text.length && " \t\n\r".includes(text[at]!)) at++;
	};
	const expectChar = (char: string) => {
		if (text[at] !== char) fail();
		at++;
	};
	const string = () => {
		expectChar('"');
		while (at < text.length && text[at] !== '"') {
			if (text.charCodeAt(at) < 0x20) fail();
			at += text[at] === "\\" ? 2 : 1;
		}
		expectChar('"');
	};
	const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
	const scalar = () => {
		for (const word of ["true", "false", "null"]) {
			if (text.startsWith(word, at)) {
				at += word.length;
				return;
			}
		}
		numberPattern.lastIndex = at;
		const number = numberPattern.exec(text);
		if (number === null) fail();
		at += number![0].length;
	};
	const items = (close: string, item: () => void) => {
		at++;
		space();
		if (text[at] === close) {
			at++;
			return;
		}
		for (;;) {
			item();
			space();
			if (text[at] === close) {
				at++;
				return;
			}
			expectChar(",");
			space();
		}
	};
	const value = (): void => {
		space();
		if (text[at] === "{") return items("}", () => {
			string();
			space();
			expectChar(":");
			value();
		});
		if (text[at] === "[") return items("]", value);
		if (text[at] === '"') return string();
		scalar();
	};
	try {
		value();
		space();
	} catch (error) {
		if (error !== stop) throw error;
	}
	return at;
};

export const parseJsonFile = (path: string, text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch (error) {
		const byte = new TextEncoder().encode(text.slice(0, firstBadIndex(text))).length;
		throw new Error(`${path} is not JSON at byte ${byte}: ${messageOf(error)}`);
	}
};
