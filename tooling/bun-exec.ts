import { ensurePinnedBun, withBunOnPath } from "./toolchain";

if (import.meta.main) {
  await ensurePinnedBun();
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error("usage: bun tooling/bun-exec.ts <bun-args...>");
    process.exit(2);
  }
  const child = Bun.spawn([process.execPath, ...args], {
    stdio: ["inherit", "inherit", "inherit"],
    env: withBunOnPath(),
  });
  process.exit(await child.exited);
}
