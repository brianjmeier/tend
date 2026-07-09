import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	normalizeQuestionChoiceValue,
	questionChoiceOptions,
} from "../react-app/src/state/reviewDocsSurface.js";

const read = (path) => readFileSync(path, "utf8");

function questionChoiceSelectSource() {
	const app = read("react-app/src/App.tsx");
	const source = app.match(/function QuestionChoiceSelect[\s\S]*?function TerminalWell/)?.[0] ?? "";
	assert.ok(source, "QuestionChoiceSelect source exists");
	return source;
}

test("docs choice values are normalized against current Radix Select options", () => {
	assert.deepEqual(questionChoiceOptions({ options: ["Ready", 42, null] }), ["Ready", "42"]);
	assert.equal(
		normalizeQuestionChoiceValue({
			type: "choice",
			options: ["Ready", "Needs changes"],
			value: "Ready",
		}),
		"Ready",
	);
	assert.equal(
		normalizeQuestionChoiceValue({
			type: "choice",
			options: ["Ready", "Needs changes"],
			value: "Blocked",
		}),
		"",
	);
	assert.equal(normalizeQuestionChoiceValue({ type: "choice", options: [], value: "Ready" }), "");
	assert.equal(normalizeQuestionChoiceValue({ type: "freeform", value: "Ready" }), "");
});

test("QuestionChoiceSelect resets stale local value when question options change", () => {
	const source = questionChoiceSelectSource();

	assert.match(source, /const inputId = `\$\{formId\}-\$\{question\.id\}`;/);
	assert.match(source, /const options: string\[\] = questionChoiceOptions\(question\);/);
	assert.match(source, /const normalizedValue = normalizeQuestionChoiceValue\(question\);/);
	assert.match(source, /const \[selectedValue, setSelectedValue\] = useState\(normalizedValue\);/);
	assert.match(source, /const optionsKey = options\.join\("\\u001f"\);/);
	assert.match(source, /setSelectedValue\(normalizedValue\);/);
	assert.match(source, /\}, \[normalizedValue, optionsKey, question\.id\]\);/);
});

test("QuestionChoiceSelect stays a Radix Select root with full option-row items", () => {
	const source = questionChoiceSelectSource();

	assert.match(source, /<Select value=\{selectedValue\} onValueChange=\{setSelectedValue\} name=\{inputId\} disabled=\{disabled \|\| options\.length === 0\}>/);
	assert.match(source, /<SelectTrigger id=\{inputId\} aria-label=\{question\.label\} className="docs-choice-trigger">/);
	assert.match(source, /<SelectContent className="docs-choice-picker" id=\{`\$\{inputId\}-options`\} aria-label=\{question\.label\}>/);
	assert.match(source, /options\.map\(\(option\) => \(/);
	assert.match(source, /<SelectItem key=\{option\} textValue=\{option\} value=\{option\}>[\s\S]*<SelectItemText>\{option\}<\/SelectItemText>/);
	assert.doesNotMatch(source, /<select|<option|document\.addEventListener|onPointerDownOutside|aria-controls=/);
});
