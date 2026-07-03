// app/diff-doc.js
// The ONE unified-diff core (reimagine-tend slice 10, M1 of the locked
// review-surfaces plan). Extracted verbatim from src/review-diff-preview.mjs,
// which re-imports it — the review view, the DSL v2 `diff` block, and the
// node-side preview packaging all parse through this single function, and the
// identity lock in src/diff-doc.test.mjs makes a silent fork impossible.
// DOM-free, dependency-free (no Buffer/node APIs): safe in the webview.

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnifiedDiff(text) {
	const files = [];
	if (!text || text.trim().length === 0) {
		return { files };
	}

	let current = null;
	let oldLine = 0;
	let newLine = 0;

	const beginFile = (oldPath, newPath) => {
		current = {
			oldPath,
			newPath,
			path: displayPath({ oldPath, newPath }),
			lines: [],
			additions: 0,
			deletions: 0,
			isBinary: false,
			isNew: false,
			isDeleted: false,
			renameFrom: undefined,
			renameTo: undefined,
		};
		files.push(current);
		oldLine = 0;
		newLine = 0;
	};

	for (const rawLine of text.split("\n")) {
		if (rawLine.startsWith("diff --git ")) {
			const { old, next } = parseGitHeaderPaths(rawLine);
			beginFile(old, next);
			continue;
		}

		if (rawLine.startsWith("new file mode ")) {
			if (current) current.isNew = true;
			continue;
		}

		if (rawLine.startsWith("deleted file mode ")) {
			if (current) current.isDeleted = true;
			continue;
		}

		if (rawLine.startsWith("rename from ")) {
			if (current) current.renameFrom = rawLine.slice("rename from ".length).trim();
			continue;
		}

		if (rawLine.startsWith("rename to ")) {
			if (current) current.renameTo = rawLine.slice("rename to ".length).trim();
			continue;
		}

		if (rawLine.startsWith("--- ")) {
			const oldPath = stripPathPrefix(rawLine.slice(4));
			if (!current) {
				beginFile(oldPath, null);
			} else {
				current.oldPath = oldPath;
				current.path = displayPath(current);
				current.isDeleted = oldPath !== null && current.newPath === null;
			}
			continue;
		}

		if (rawLine.startsWith("+++ ")) {
			const newPath = stripPathPrefix(rawLine.slice(4));
			if (current) {
				current.newPath = newPath;
				current.path = displayPath(current);
				current.isNew = current.oldPath === null && newPath !== null;
			}
			continue;
		}

		if (rawLine.startsWith("Binary files") || rawLine.startsWith("GIT binary patch")) {
			if (current) {
				current.isBinary = true;
				current.lines.push(metaLine(rawLine));
			}
			continue;
		}

		const hunk = HUNK_HEADER.exec(rawLine);
		if (hunk) {
			if (!current) {
				beginFile(null, null);
			}
			oldLine = Number.parseInt(hunk[1], 10);
			newLine = Number.parseInt(hunk[2], 10);
			current.lines.push({
				kind: "hunk",
				content: rawLine,
				oldLineNumber: null,
				newLineNumber: null,
			});
			continue;
		}

		if (!current) {
			continue;
		}

		if (rawLine.startsWith("+")) {
			current.lines.push({
				kind: "add",
				content: rawLine.slice(1),
				oldLineNumber: null,
				newLineNumber: newLine,
			});
			current.additions += 1;
			newLine += 1;
			continue;
		}

		if (rawLine.startsWith("-")) {
			current.lines.push({
				kind: "remove",
				content: rawLine.slice(1),
				oldLineNumber: oldLine,
				newLineNumber: null,
			});
			current.deletions += 1;
			oldLine += 1;
			continue;
		}

		if (rawLine.startsWith("\\")) {
			current.lines.push(metaLine(rawLine));
			continue;
		}

		if (rawLine.startsWith(" ")) {
			current.lines.push({
				kind: "context",
				content: rawLine.slice(1),
				oldLineNumber: oldLine,
				newLineNumber: newLine,
			});
			oldLine += 1;
			newLine += 1;
			continue;
		}

		current.lines.push(metaLine(rawLine));
	}

	return { files };
}

export function displayPath(file) {
	return file.newPath ?? file.oldPath ?? "unknown";
}

function parseGitHeaderPaths(line) {
	const body = line.slice("diff --git ".length);
	const marker = body.indexOf(" b/");
	if (marker < 0) {
		return { old: null, next: null };
	}
	return {
		old: stripPathPrefix(body.slice(0, marker)),
		next: stripPathPrefix(body.slice(marker + 1)),
	};
}

function stripPathPrefix(raw) {
	const trimmed = raw.trim();
	if (trimmed === "/dev/null") {
		return null;
	}
	return trimmed.replace(/^[ab]\//, "");
}

function metaLine(content) {
	return { kind: "meta", content, oldLineNumber: null, newLineNumber: null };
}
