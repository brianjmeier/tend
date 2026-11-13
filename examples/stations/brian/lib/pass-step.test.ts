import { describe, expect, test } from "bun:test";
import { namedSteps, PassStopped, passSteps } from "./pass-step";

const clockAt = (start: number) => {
	let at = start;
	return { now: () => at, pass: (ms: number) => { at += ms; } };
};

describe("passSteps", () => {
	test("a step that ends passes its value through", async () => {
		const step = passSteps(new AbortController().signal);
		expect(await step("reading pull requests", Promise.resolve(3))).toBe(3);
	});

	test("an aborted pass ends the step it hangs on with that step's name", async () => {
		const pass = new AbortController();
		const step = passSteps(pass.signal);
		const hung = step("settling reports", new Promise<never>(() => {}));
		pass.abort(new Error("ran past its deadline"));
		const stopped = await hung.catch((error: unknown) => error);
		expect(stopped).toBeInstanceOf(PassStopped);
		expect((stopped as PassStopped).message).toBe("the pass was stopped while it waited on settling reports");
	});

	test("a step named by where the work stands is stopped with where it stood at the abort", async () => {
		const pass = new AbortController();
		let where = "the pull requests tick";
		const hung = passSteps(pass.signal)(() => where, new Promise<never>(() => {}));
		where = "the pull requests tick, in the review lane, on #2";
		pass.abort(new Error("ran past its deadline"));
		await expect(hung).rejects.toThrow("waited on the pull requests tick, in the review lane, on #2");
	});

	test("a step begun after the abort is refused at once", async () => {
		const pass = new AbortController();
		pass.abort();
		await expect(passSteps(pass.signal)("drawing", Promise.resolve())).rejects.toThrow("waited on drawing");
	});
});

test("named steps run in order and report nothing when the pass is not stopped", async () => {
	const ran: string[] = [];
	const told: string[] = [];
	const { step, end } = namedSteps(new AbortController().signal, { pass: "Workers", now: clockAt(0).now, report: (line) => told.push(line) });
	for (const name of ["first", "second", "third"]) await step(name, async () => { ran.push(name); });
	end();
	expect(ran).toEqual(["first", "second", "third"]);
	expect(told).toEqual([]);
});

test("an abort reports the step in progress and each step's time, slowest first, and no later step starts", async () => {
	const stop = new AbortController();
	const clock = clockAt(1_000);
	const ran: string[] = [];
	const told: string[] = [];
	const { step, end } = namedSteps(stop.signal, { pass: "Workers", now: clock.now, report: (line) => told.push(line) });
	await step("ticking databases", async () => { clock.pass(100_000); });
	await step("reading saved code", async () => { clock.pass(200); });
	await step("wearing chips", async () => { ran.push("wearing chips"); clock.pass(432_000); stop.abort(); });
	await expect(step("publishing the board", async () => { ran.push("publishing the board"); })).rejects.toBeInstanceOf(PassStopped);
	end();
	expect(ran).toEqual(["wearing chips"]);
	expect(told).toEqual(["the Workers pass was stopped after 8m52s in wearing chips; its steps took: wearing chips 7m12s, ticking databases 1m40s."]);
});

test("a pass that finishes logs its steps when one took over 30 s, and stays quiet when none did", async () => {
	const clock = clockAt(0);
	const told: string[] = [];
	const slow = namedSteps(new AbortController().signal, { pass: "Workers", now: clock.now, report: (line) => told.push(line) });
	await slow.step("ticking the lead", async () => { clock.pass(31_000); });
	await slow.step("wearing chips", async () => { clock.pass(2_000); });
	slow.end();
	const quick = namedSteps(new AbortController().signal, { pass: "Workers", now: clock.now, report: (line) => told.push(line) });
	await quick.step("ticking the lead", async () => { clock.pass(29_000); });
	quick.end();
	expect(told).toEqual(["the Workers pass took 33s; its steps took: ticking the lead 31s, wearing chips 2s."]);
});

test("an abort after the pass ended reports nothing", async () => {
	const stop = new AbortController();
	const told: string[] = [];
	const { step, end } = namedSteps(stop.signal, { pass: "Workers", now: clockAt(0).now, report: (line) => told.push(line) });
	await step("reading", async () => {});
	end();
	stop.abort();
	expect(told).toEqual([]);
});
