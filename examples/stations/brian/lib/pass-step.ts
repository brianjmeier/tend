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

export const SLOW_STEP_MS = 30_000;

export type NamedStepsIo = {
	readonly pass: string;
	readonly now: () => number;
	readonly report: (line: string) => void;
};

export const durationText = (ms: number): string => {
	const seconds = Math.floor(ms / 1_000);
	const minutes = Math.floor(seconds / 60);
	return minutes === 0 ? `${seconds}s` : `${minutes}m${seconds % 60}s`;
};

/** A pass run as named steps: once `signal` aborts no further step starts,
 *  and the abort reports the step in progress with each step's time so far.
 *  A pass that ends with a step over SLOW_STEP_MS reports its steps' times too. */
export const namedSteps = (signal: AbortSignal, io: NamedStepsIo) => {
	const began = io.now();
	const took = new Map<string, number>();
	let current: { readonly name: string; readonly at: number } | null = null;
	const timesText = (): string => {
		const times = [...took].filter(([, ms]) => ms >= 1_000).sort(([, left], [, right]) => right - left);
		return times.length === 0 ? "." : `; its steps took: ${times.map(([name, ms]) => `${name} ${durationText(ms)}`).join(", ")}.`;
	};
	const settle = () => {
		if (current === null) return;
		took.set(current.name, (took.get(current.name) ?? 0) + io.now() - current.at);
		current = null;
	};
	const tell = () => {
		if (current === null) return;
		const name = current.name;
		settle();
		io.report(`the ${io.pass} pass was stopped after ${durationText(io.now() - began)} in ${name}${timesText()}`);
	};
	signal.addEventListener("abort", tell, { once: true });
	return {
		step: async <A>(name: string, work: () => Promise<A>): Promise<A> => {
			if (signal.aborted) throw new PassStopped(name, signal.reason);
			const running = { name, at: io.now() };
			current = running;
			try { return await work(); }
			finally { if (current === running) settle(); }
		},
		end: () => {
			signal.removeEventListener("abort", tell);
			if (signal.aborted) return;
			if ([...took.values()].some((ms) => ms > SLOW_STEP_MS)) io.report(`the ${io.pass} pass took ${durationText(io.now() - began)}${timesText()}`);
		},
	};
};
