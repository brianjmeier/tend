// Preloaded only by the source profiler. The normal benchmark builds and
// release daemon do not run this timer.
const intervalMs = 20;
const origin = performance.now();
let previous = origin;
let longestMs = 0;
let beganMs = 0;
let overOneSecond = 0;
setInterval(() => {
  const now = performance.now();
  const gap = now - previous;
  if (gap > longestMs) {
    longestMs = gap;
    beganMs = previous - origin;
  }
  if (gap > 1000) overOneSecond++;
  previous = now;
}, intervalMs).unref();
process.on("exit", () => {
  console.error("Event loop timer gaps", {
    intervalMs,
    longestMs,
    beganMs,
    overOneSecond,
  });
});
export {};
