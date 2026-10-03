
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
