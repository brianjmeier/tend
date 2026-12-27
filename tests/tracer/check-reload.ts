import { readFile, writeFile } from "node:fs/promises";

// An installed daemon looks at its unedited shipped code only on a whole look.
const FIRST_EDIT_MS = 20_000;
const NEXT_EDIT_MS = 10_000;

export const RELOAD_CHECK_MS = FIRST_EDIT_MS + NEXT_EDIT_MS;

// Only called against a temporary copy of the release's code folder.
// The probe is visible to the Builder only once both edits have loaded.
export const checkReload = async (
  code: string,
  read: () => Promise<readonly string[]>,
) => {
  const tool = "branch.probe";
  const change = async (path: string, match: string, insert: string) => {
    const file = `${code}/${path}/index.ts`;
    const source = await readFile(file, "utf8");
    if (!source.includes(match))
      throw new Error(`Update the reload fixture in ${file}`);
    await writeFile(file, source.replace(match, match + insert));
    return () => writeFile(file, source);
  };
  const waitFor = async (expected: boolean, within: number) => {
    const deadline = performance.now() + within;
    while ((await read()).includes(tool) !== expected) {
      if (performance.now() > deadline)
        throw new Error(
          `Expected ${tool} to be ${expected ? "present" : "absent"}`,
        );
      await Bun.sleep(50);
    }
  };
  if ((await read()).includes(tool)) throw new Error("Unexpected probe tool");
  const restoreToolkit = await change(
    "toolkits/branch",
    "tools: {",
    'probe: { says: "Probe", input: {}, onlyReads: true, calledBy: "anyone", call: async () => { throw new Error("Unused"); } },',
  );
  const restoreRole = await change(
    "roles/builder",
    "tools: [",
    '"branch.probe",',
  );
  await waitFor(true, FIRST_EDIT_MS);
  await restoreRole();
  await restoreToolkit();
  await waitFor(false, NEXT_EDIT_MS);
};
