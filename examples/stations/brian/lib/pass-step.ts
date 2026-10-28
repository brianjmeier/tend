export class PassStopped extends Error {
	constructor(readonly step: string, cause: unknown) {
		super(`the pass was stopped while it waited on ${step}`, { cause });
		this.name = "PassStopped";
	}
}

export type StepName = string | (() => string);

const nameOf = (step: StepName): string => (typeof step === "string" ? step : step());

export const passSteps = (signal: AbortSignal) => <A>(step: StepName, work: Promise<A>): Promise<A> => {
	if (signal.aborted) return Promise.reject(new PassStopped(nameOf(step), signal.reason));
	return new Promise<A>((resolve, reject) => {
		const stop = () => reject(new PassStopped(nameOf(step), signal.reason));
		signal.addEventListener("abort", stop, { once: true });
		work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
	});
};
