import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(path, "utf8");

function blockBetween(source, start, end) {
	const startIndex = source.indexOf(start);
	assert.notEqual(startIndex, -1, `${start} exists`);
	const endIndex = source.indexOf(end, startIndex + start.length);
	assert.notEqual(endIndex, -1, `${end} exists after ${start}`);
	return source.slice(startIndex, endIndex);
}

test("React context overview exposes an enabled working-session creation form", () => {
	const app = read("react-app/src/App.tsx");
	const contextOverview = blockBetween(app, "function ContextOverview", "function ContextSlab");
	const newSessionShell = blockBetween(app, "function NewSessionShell", "function sessionCountText");

	assert.match(contextOverview, /createSession:\s*\(contextId: string, input: string, value: string\) => Promise<void>/);
	assert.match(contextOverview, /<NewSessionShell[\s\S]*createSession=\{createSession\}[\s\S]*\/>/);

	assert.match(newSessionShell, /const \[draft, setDraft\] = useState\(form\.defaultValue\);/);
	assert.match(newSessionShell, /async function handleSubmit\(event: FormEvent<HTMLFormElement>\)/);
	assert.match(newSessionShell, /await createSession\(id, form\.input, trimmed\);/);
	assert.match(newSessionShell, /onSubmit=\{handleSubmit\}/);
	assert.match(newSessionShell, /onChange=\{\(event\) => setDraft\(event\.currentTarget\.value\)\}/);
	assert.match(newSessionShell, /placeholder=\{form\.placeholder\}/);
	assert.match(newSessionShell, /type="submit"/);
	assert.match(newSessionShell, /disabled=\{submitting \|\| draft\.trim\(\)\.length === 0\}/);
	assert.match(newSessionShell, />\s*<span className="button-icon" aria-hidden="true">\s*\+\s*<\/span>\s*<span>Start<\/span>/);
	assert.doesNotMatch(newSessionShell, /readOnly/);
	assert.doesNotMatch(newSessionShell, /<Button[^>]*disabled>/);
	assert.doesNotMatch(newSessionShell, /tooltip-disabled-anchor/);
});

test("React shell delegates new session starts to the Tend working-session command", () => {
	const shell = read("react-app/src/state/useTendShellState.ts");
	const board = read("react-app/src/state/useTendBoardData.ts");

	assert.match(shell, /createSession:\s*\(contextId: string, input: string, value: string\) => Promise<void>/);
	assert.match(shell, /async function createSession\(contextId: string, input: string, value: string\)/);
	assert.match(shell, /await board\.createSession\(context\.id, input, value\)/);
	assert.match(shell, /setLastAction\(\{ label: `Starting \$\{context\.label\} session` \}\)/);

	assert.match(board, /createSession:\s*\(contextId: string, input: string, value: string\) => Promise<TendIpcResult>/);
	assert.match(board, /function sessionStartRequest\(contextId: string, input: string, value: string\)/);
	assert.match(board, /input === "pr" \? \{ contextId, headRefName: trimmed \} : \{ contextId, branch: trimmed \}/);
	assert.match(board, /async function createSession\(contextId: string, input: string, value: string\)/);
	assert.match(board, /client\.invokeTend\("tend_working_session_start", sessionStartRequest\(contextId, input, value\)\)/);
	assert.match(board, /const target = startedSessionTarget\(response\.data\);/);
	assert.match(board, /openSession\(target\.contextId, target\.sessionId\)/);
	assert.match(board, /reloadBoard\(\)/);
});
