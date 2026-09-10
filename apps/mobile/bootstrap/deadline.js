/**
 * The plain-JS twin of `apps/daemon/src/runtime/deadline.ts` for the phone
 * launcher, which ships as static files and cannot import TypeScript. Same
 * contract: the work raced against a timer that is always cleared; `expired`
 * returns the deadline's answer (a value, or the aborted work itself) or
 * throws its refusal. The twin test under
 * `tooling/verification/` runs both against one behaviour table.
 */

export class DeadlineExceeded extends Error {
  constructor(deadlineMs) {
    super(`The wait exceeded its ${deadlineMs} ms deadline.`);
    this.name = "DeadlineExceeded";
    this.deadlineMs = deadlineMs;
  }
}

const realTimers = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) => clearTimeout(handle),
};

export const withDeadline = async (work, options) => {
  const timers = options.timers ?? realTimers;
  const pending = typeof work === "function" ? Promise.resolve().then(work) : work;
  let handle;
  const deadline = new Promise((resolve, reject) => {
    handle = timers.setTimeout(() => {
      if (options.expired === undefined) { reject(new DeadlineExceeded(options.ms)); return; }
      try { resolve(options.expired()); } catch (error) { reject(error); }
    }, options.ms);
  });
  try {
    return await Promise.race([pending, deadline]);
  } finally {
    timers.clearTimeout(handle);
  }
};
