import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localMachine } from "../../world/src/index";
import { realWorld } from "../../world/src/real";
import { sshPipe } from "./ssh";
import { standInSsh } from "./stand-in-ssh";

test("OpenSSH accepts the pipe's options without contacting a host", async () => {
  const program = Bun.which("ssh");
  if (!program)
    throw new Error(
      "Install OpenSSH to verify the effective SSH configuration.",
    );
  const folder = await mkdtemp(join(tmpdir(), "ssh-options-"));
  try {
    const ssh = join(folder, "ssh");
    await writeFile(
      ssh,
      standInSsh({
        "tend-options": `exec ${JSON.stringify(program)} -F /dev/null "$@" -G tend-made-up.invalid`,
      }),
      { mode: 0o700 },
    );
    const pipe = sshPipe(realWorld(), {
      ssh,
      host: () => "tend-options",
      remote: [],
    });
    const shown = await pipe.run(localMachine(), new Uint8Array(), null);
    if (shown.kind !== "ran")
      throw new Error(`ssh -G failed: ${JSON.stringify(shown)}`);
    expect(shown.output.exit).toEqual({ kind: "code", code: 0 });
    const lines = new TextDecoder().decode(shown.output.stdout).split("\n");
    expect(lines).toEqual(
      expect.arrayContaining([
        "batchmode yes",
        "controlmaster false",
        "requesttty false",
        "serveraliveinterval 5",
        "serveralivecountmax 4",
        "connecttimeout 30",
      ]),
    );
    expect(lines.some((line) => line.startsWith("controlpath "))).toBe(false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
