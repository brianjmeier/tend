import { describe, expect, test } from "bun:test";
import { PassStopped, passSteps } from "./pass-step";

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
