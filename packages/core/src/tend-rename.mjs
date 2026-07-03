// tend-rename.mjs
//
// `tend_session_rename` — atomically rewrite a session record's `name` field.
// Port of src-tauri/src/tend_rename.rs.
//
// Authority comes from disk, not the request: we locate the session file by
// matching the record's own `id` (filenames are slugs, not guaranteed to equal
// the id), load THAT record, set `name`, and write it back atomically via a
// temp-file + rename. The request only supplies the id and the desired name.
// Remote (SSH) sessions are owned by the tend CLI on the devbox, so a
// transport/sshTarget request is declined (the contract remote guard fronts
// this, but the local decline is preserved for parity).

import { readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { resolveContextStateDir } from "./context-state-reader.mjs";

// A session name is a handful of words; cap it so a bad upstream value cannot
// bloat the record.
const MAX_NAME_LEN = 80;

class RenameError extends Error {
	constructor(code, message) {
		super(message);
		this.name = "RenameError";
		this.code = code;
	}
}

export function renameSession(request = {}) {
	// Remote sessions are owned by the tend CLI on the devbox; renaming is a
	// best-effort local convenience, so we decline (not fail) for remote.
	if (request?.transport !== undefined || request?.sshTarget !== undefined) {
		throw new RenameError("RENAME_NOT_LOCAL", "session rename is only supported for local sessions");
	}

	const sessionId = requiredString(request, "sessionId");
	const name = sanitizeName(requiredString(request, "name"));
	if (name.length === 0) {
		throw new RenameError("INVALID_REQUEST", "name must contain at least one usable character");
	}

	let stateDir;
	try {
		stateDir = resolveContextStateDir(request?.stateDir, { baseDir: request?.baseDir });
	} catch (error) {
		throw new RenameError(error?.code ?? "INVALID_STATE_DIR", error?.message ?? String(error));
	}
	const sessionsDir = path.join(stateDir, "sessions");

	const { filePath, record } = findSessionFile(sessionsDir, sessionId);
	if (!isPlainObject(record)) {
		throw new RenameError("INVALID_SESSION_RECORD", "session record is not an object");
	}
	record.name = name;

	writeAtomic(filePath, record);

	return { sessionId, name };
}

function requiredString(request, field) {
	const raw = request?.[field];
	if (typeof raw === "string") {
		const trimmed = raw.trim();
		if (trimmed) return trimmed;
	}
	throw new RenameError("INVALID_REQUEST", `${field} is required`);
}

/**
 * Trim to a single line and bound the length. Port of Rust `sanitize_name`.
 */
function sanitizeName(value) {
	const firstLine = value.split("\n")[0] ?? "";
	return [...firstLine.trim()].slice(0, MAX_NAME_LEN).join("");
}

/**
 * Locate the session JSON file whose record `id` matches `session_id`. Fast path
 * is `<id>.json`; otherwise scan the directory (filenames are slugs). Port of
 * Rust `find_session_file`.
 */
function findSessionFile(sessionsDir, sessionId) {
	const direct = path.join(sessionsDir, `${sessionId}.json`);
	const directRecord = readSessionRecord(direct, sessionId);
	if (directRecord !== null) {
		return { filePath: direct, record: directRecord };
	}

	let entries;
	try {
		entries = readdirSync(sessionsDir);
	} catch {
		throw new RenameError("SESSION_NOT_FOUND", `Context session not found: ${sessionId}`);
	}
	for (const entry of entries) {
		if (path.extname(entry) !== ".json") {
			continue;
		}
		const filePath = path.join(sessionsDir, entry);
		const record = readSessionRecord(filePath, sessionId);
		if (record !== null) {
			return { filePath, record };
		}
	}
	throw new RenameError("SESSION_NOT_FOUND", `Context session not found: ${sessionId}`);
}

function readSessionRecord(filePath, sessionId) {
	let value;
	try {
		value = JSON.parse(readFileSync(filePath, "utf8"));
	} catch {
		return null;
	}
	const id = typeof value?.id === "string" ? value.id.trim() : null;
	return id === sessionId ? value : null;
}

/**
 * Temp-file + rename: the reader never sees a half-written record. Port of Rust
 * `write_atomic`.
 */
function writeAtomic(filePath, record) {
	let bytes;
	try {
		bytes = `${JSON.stringify(record, null, 2)}`;
	} catch (error) {
		throw new RenameError("RENAME_SERIALIZE_FAILED", String(error?.message ?? error));
	}
	const tmp = `${filePath}.tmp`;
	try {
		writeFileSync(tmp, bytes);
	} catch (error) {
		throw new RenameError("RENAME_WRITE_FAILED", String(error?.message ?? error));
	}
	try {
		renameSync(tmp, filePath);
	} catch (error) {
		throw new RenameError("RENAME_WRITE_FAILED", String(error?.message ?? error));
	}
}

function isPlainObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
