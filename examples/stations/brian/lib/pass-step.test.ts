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

	test("a step begun after the abort is refused at once", async () => {
		const pass = new AbortController();
		pass.abort();
		await expect(passSteps(pass.signal)("drawing", Promise.resolve())).rejects.toThrow("waited on drawing");
	});
});
