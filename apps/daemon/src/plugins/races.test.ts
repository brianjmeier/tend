import { describe, expect, test } from "bun:test";

import {
  pluginSheet,
  type Answer,
  type PluginSheet,
} from "../../../../packages/protocol/src/index";
import { decoded } from "../../../../packages/protocol/test-support/decoded";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import { systemCryptography } from "../../../../packages/world/src/post-quantum";
import { servedIn } from "./test-support/served";
import {
  linesKept,
  pluginsOf,
  type Fetch,
  type PluginPorts,
  type Plugins,
  type Serving,
} from "./index";

const ADDRESS = "https://example.com/someone/garden-tools.git";

const FIRST = "1111111111111111111111111111111111111111";

const SECOND = "2222222222222222222222222222222222222222";

const THIRD = "3333333333333333333333333333333333333333";

const MANIFEST = {
  name: "Reviewers",
  version: "0.1.0",
  writtenFor: 1,
  toolkits: ["reviewers"],
  roles: ["pull-reviewer"],
};

const LAMPS_LINE = {
  name: "Lamps",
  version: "1.0.0",
  writtenFor: 1,
  source: { kind: "folder", path: "/lamps" },
  toolkits: ["lamp"],
  roles: [],
  files: ["toolkits/lamp.ts"],
  sha256: "ab".repeat(32),
};

const signal = new AbortController().signal;

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

const sheetIn = (answer: Answer): PluginSheet => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return decoded(pluginSheet, answer.done["sheet"]);
};

const whyOf = (answer: { readonly kind: string }): string =>
  "refusal" in answer
    ? (answer as { readonly refusal: { readonly why: string } }).refusal.why
    : answer.kind;

const everything = async (
  files: Files,
  at: string,
): Promise<readonly (readonly [string, string])[]> => {
  const found: (readonly [string, string])[] = [];
  const walk = async (path: string): Promise<void> => {
    const kind = (await files.kind(path)).kind;
    if (kind === "file")
      found.push([path, new TextDecoder().decode(await files.read(path))]);
    if (kind === "folder")
      for (const child of await files.list(path)) await walk(child);
  };
  await walk(at);
  return found;
};

const lockNames = async (files: Files): Promise<readonly string[]> =>
  (
    JSON.parse(
      new TextDecoder().decode(await files.read("/mine/plugins.lock")),
    ) as {
      readonly plugins: readonly {
        readonly name: string;
        readonly version: string;
      }[];
    }
  ).plugins.map((line) => `${line.name} ${line.version}`);

type Moment = (files: Files) => Promise<void>;

const NOTHING: Moment = async () => {};

type Bench = {
  readonly files: Files;
  readonly plugins: Plugins;
  readonly loads: readonly Serving[];
  readonly install: () => Promise<{ readonly kind: string }>;
  readonly newest: (commit: string) => void;
  readonly duringFetch: (moment: Moment) => void;
  readonly duringLoad: (moments: readonly Moment[]) => void;
  readonly answerLoads: (answers: readonly (Serving | null)[]) => void;
};

const benchOf = async (wrap: (files: Files) => Files): Promise<Bench> => {
  const { files, world } = fakeWorld(FAKE_START);
  await write(files, `/commits/${FIRST}/plugin.json`, JSON.stringify(MANIFEST));
  await write(
    files,
    `/commits/${FIRST}/toolkits/reviewers/index.ts`,
    "export default reviewers",
  );
  await write(
    files,
    `/commits/${FIRST}/toolkits/reviewers/words.ts`,
    "export const words = 1",
  );
  await write(
    files,
    `/commits/${FIRST}/roles/pull-reviewer.ts`,
    "export default pull-reviewer",
  );
  await write(
    files,
    `/commits/${SECOND}/plugin.json`,
    JSON.stringify({ ...MANIFEST, version: "0.2.0", roles: [] }),
  );
  await write(
    files,
    `/commits/${SECOND}/toolkits/reviewers/index.ts`,
    "export default reviewers",
  );
  await write(
    files,
    `/commits/${SECOND}/toolkits/reviewers/words.ts`,
    "export const words = 2",
  );
  await write(
    files,
    `/commits/${SECOND}/toolkits/reviewers/extra.ts`,
    "export const extra = 2",
  );
  await write(
    files,
    `/commits/${THIRD}/plugin.json`,
    JSON.stringify({ ...MANIFEST, version: "0.3.0", roles: [] }),
  );
  await write(
    files,
    `/commits/${THIRD}/toolkits/reviewers/index.ts`,
    "export default reviewers",
  );
  await write(
    files,
    `/commits/${THIRD}/toolkits/reviewers/words.ts`,
    "export const words = 3",
  );
  await write(files, "/mine/toolkits/lamp.ts", "export default lamp");
  const state = {
    newest: FIRST,
    fetching: NOTHING,
    loading: [] as Moment[],
    answers: [] as (Serving | null)[],
  };
  const fetch: Fetch = async (_address, revision) => {
    const commit = revision ?? state.newest;
    await state.fetching(files);
    return {
      kind: "fetched",
      folder: `/commits/${commit}`,
      revision: commit,
      done: async () => {},
    };
  };
  const served = servedIn(files);
  const wrapped = wrap(files);
  const loads: Serving[] = [];
  const ports: PluginPorts = {
    hashing: { files: wrapped, digest: systemCryptography.digest },
    files: wrapped,
    ids: world.ids,
    fetch,
    place: async () => ({ kind: "named", folder: "/mine" }),
    held: () => [],
    carriers: () => [],
    served: async (folder) => {
      const moment = state.loading.shift() ?? NOTHING;
      const answer = state.answers.shift() ?? (await served(folder));
      loads.push(answer);
      await moment(files);
      return answer;
    },
  };
  const plugins = pluginsOf(ports);
  return {
    files,
    plugins,
    loads,
    install: async () =>
      plugins.press(
        sheetIn(
          await plugins.look(
            {
              kind: "install",
              wanted: { kind: "git", address: ADDRESS, folder: "." },
            },
            signal,
          ),
        ).press,
        signal,
      ),
    newest: (commit) => {
      state.newest = commit;
    },
    duringFetch: (moment) => {
      state.fetching = moment;
    },
    duringLoad: (moments) => {
      state.loading = [...moments];
    },
    answerLoads: (answers) => {
      state.answers = [...answers];
    },
  };
};

const installedBench = async (
  wrap: (files: Files) => Files,
): Promise<Bench> => {
  const bench = await benchOf(wrap);
  await bench.install();
  return bench;
};

const firstWriteInMine = () => {
  const armed: { moment: Moment | null } = { moment: null };
  const wrap = (files: Files): Files => ({
    ...files,
    writeAtomic: async (path, bytes) => {
      const moment = armed.moment;
      armed.moment = path.startsWith("/mine/") ? null : moment;
      if (moment !== null && path.startsWith("/mine/")) await moment(files);
      return files.writeAtomic(path, bytes);
    },
  });
  return { wrap, arm: (moment: Moment) => (armed.moment = moment) };
};

const lockWritesThen =
  (left: { count: number }) =>
  (files: Files): Files => ({
    ...files,
    writeAtomic: async (path, bytes) => {
      if (path === "/mine/plugins.lock" && left.count === 0)
        throw new Error("the disk is full");
      if (path === "/mine/plugins.lock") left.count -= 1;
      return files.writeAtomic(path, bytes);
    },
  });

const stagingHeld =
  (held: { on: boolean }) =>
  (files: Files): Files => ({
    ...files,
    remove: async (path) => {
      if (held.on && path.startsWith("/mine/.tend-staging-"))
        throw new Error("the staging folder is held open");
      return files.remove(path);
    },
  });

const updateLooked = async (bench: Bench): Promise<PluginSheet["press"]> =>
  sheetIn(
    await bench.plugins.look({ kind: "update", name: "Reviewers" }, signal),
  ).press;

const HAND =
  "you changed Reviewers by hand since it was placed, so Tend keeps your edit and updates nothing of it";

const YOURS =
  "toolkits/reviewers/extra.ts is in your folder already, and the plugin places a file there: Tend writes over nothing of yours, so move yours first";

describe("an update pressed while the person keeps working in their folder", () => {
  test("an existing folder at the staging path is neither reused nor cleaned up", async () => {
    const bench = await installedBench((files) => files);
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    await write(
      bench.files,
      "/mine/.tend-staging-id-2/kept.ts",
      "personal work",
    );
    const before = await everything(bench.files, "/mine");
    const answer = await bench.plugins.press(pressing, signal);
    expect(whyOf(answer)).toContain("already exists");
    expect(await everything(bench.files, "/mine")).toEqual(before);
  });

  test("an edit saved while the update fetches its source is kept, and Tend places nothing", async () => {
    const bench = await installedBench((files) => files);
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const before = await everything(bench.files, "/mine");
    bench.duringFetch((files) =>
      write(
        files,
        "/mine/toolkits/reviewers/words.ts",
        "export const words = 'mine'",
      ),
    );
    const answer = await bench.plugins.press(pressing, signal);
    const edited = before.map(([path, text]): readonly [string, string] => [
      path,
      path.endsWith("words.ts") ? "export const words = 'mine'" : text,
    ]);
    expect([whyOf(answer), await everything(bench.files, "/mine")]).toEqual([
      HAND,
      edited,
    ]);
  });

  test("a file saved where the update adds one, while Tend loads the folder before placing, is not written over", async () => {
    const bench = await installedBench((files) => files);
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    bench.duringLoad([
      (files) => write(files, "/mine/toolkits/reviewers/extra.ts", "mine"),
    ]);
    const answer = await bench.plugins.press(pressing, signal);
    expect([
      whyOf(answer),
      new TextDecoder().decode(
        await bench.files.read("/mine/toolkits/reviewers/extra.ts"),
      ),
      await lockNames(bench.files),
    ]).toEqual([YOURS, "mine", ["Reviewers 0.1.0"]]);
  });

  test("a file saved where the update adds one, as Tend starts writing, is not written over, and what Tend wrote is taken out again", async () => {
    const writing = firstWriteInMine();
    const bench = await installedBench(writing.wrap);
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const before = await everything(bench.files, "/mine");
    writing.arm((files) =>
      write(files, "/mine/toolkits/reviewers/extra.ts", "mine"),
    );
    const answer = await bench.plugins.press(pressing, signal);
    expect([
      whyOf(answer),
      await everything(bench.files, "/mine"),
      await bench.files.list("/mine"),
    ]).toEqual([
      YOURS,
      [...before, ["/mine/toolkits/reviewers/extra.ts", "mine"] as const].sort(
        ([one], [other]) => one.localeCompare(other),
      ),
      ["/mine/plugins.lock", "/mine/roles", "/mine/toolkits"],
    ]);
  });

  test("a later file the update adds, saved by the person with the very bytes the plugin brings, stays theirs while what Tend placed before it is taken out", async () => {
    const writing = firstWriteInMine();
    const bench = await installedBench(writing.wrap);
    await write(
      bench.files,
      `/commits/${SECOND}/toolkits/reviewers/more.ts`,
      "export const more = 2",
    );
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const before = await everything(bench.files, "/mine");
    writing.arm((files) =>
      write(files, "/mine/toolkits/reviewers/more.ts", "export const more = 2"),
    );
    const answer = await bench.plugins.press(pressing, signal);
    expect([
      whyOf(answer),
      await everything(bench.files, "/mine"),
      await bench.files.list("/mine"),
    ]).toEqual([
      "toolkits/reviewers/more.ts is in your folder already, and the plugin places a file there: Tend writes over nothing of yours, so move yours first. Tend took out what it placed, so your folder is as it was.",
      [
        ...before,
        ["/mine/toolkits/reviewers/more.ts", "export const more = 2"] as const,
      ].sort(([one], [other]) => one.localeCompare(other)),
      ["/mine/plugins.lock", "/mine/roles", "/mine/toolkits"],
    ]);
  });

  test("a plugins.lock that cannot be written after the files are placed puts every file back and says why", async () => {
    const left = { count: Number.POSITIVE_INFINITY };
    const bench = await installedBench(lockWritesThen(left));
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const before = await everything(bench.files, "/mine");
    left.count = 0;
    const answer = await bench.plugins.press(pressing, signal);
    expect([
      whyOf(answer),
      JSON.stringify(await everything(bench.files, "/mine")) ===
        JSON.stringify(before),
      bench.loads.at(-1),
    ]).toEqual([
      "the disk is full. Tend took out what it placed, so your folder is as it was.",
      true,
      {
        kind: "served",
        toolkits: ["lamp", "reviewers"],
        roles: ["pull-reviewer"],
        refused: [],
      },
    ]);
  });

  test("a plugins.lock that cannot be put back after a failed load says that taking the update out failed, never that the folder is as it was", async () => {
    const left = { count: Number.POSITIVE_INFINITY };
    const bench = await installedBench(lockWritesThen(left));
    await write(
      bench.files,
      `/commits/${SECOND}/toolkits/reviewers/extra.ts`,
      "throw does not build: an import is missing",
    );
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    left.count = 1;
    const answer = await bench.plugins.press(pressing, signal);
    expect([whyOf(answer), await lockNames(bench.files)]).toEqual([
      "Once Reviewers was placed, its code did not load as it should beside yours: Tend refused its toolkits/reviewers/extra.ts, which does not build: an import is missing. Tend could not take out all it placed: the disk is full.",
      ["Reviewers 0.2.0"],
    ]);
  });

  test("a line for another plugin written to plugins.lock while the update fetches stays in it", async () => {
    const bench = await installedBench((files) => files);
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    bench.duringFetch(async (files) => {
      const lock = JSON.parse(
        new TextDecoder().decode(await files.read("/mine/plugins.lock")),
      ) as { readonly plugins: readonly object[] };
      await write(
        files,
        "/mine/plugins.lock",
        JSON.stringify({ plugins: [LAMPS_LINE, ...lock.plugins] }),
      );
    });
    const answer = await bench.plugins.press(pressing, signal);
    expect([answer.kind, await lockNames(bench.files)]).toEqual([
      "done",
      ["Lamps 1.0.0", "Reviewers 0.2.0"],
    ]);
  });

  test("Reviewers updated by hand in plugins.lock while the update fetches is not overwritten by the older look", async () => {
    const bench = await installedBench((files) => files);
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const edited = { folder: [] as readonly (readonly [string, string])[] };
    bench.duringFetch(async (files) => {
      const lock = JSON.parse(
        new TextDecoder().decode(await files.read("/mine/plugins.lock")),
      ) as { readonly plugins: readonly { readonly version: string }[] };
      await write(
        files,
        "/mine/plugins.lock",
        JSON.stringify({
          plugins: lock.plugins.map((line) => ({ ...line, version: "0.1.1" })),
        }),
      );
      edited.folder = await everything(files, "/mine");
    });
    const answer = await bench.plugins.press(pressing, signal);
    expect([
      whyOf(answer),
      JSON.stringify(await everything(bench.files, "/mine")) ===
        JSON.stringify(edited.folder),
    ]).toEqual([
      "Reviewers changed in your plugins.lock after you pressed Update: look at it again",
      true,
    ]);
  });

  test("an update looked at before another update of the same plugin places nothing when pressed after it, and the newer one stays", async () => {
    const bench = await installedBench((files) => files);
    bench.newest(SECOND);
    const older = await updateLooked(bench);
    bench.newest(THIRD);
    const newer = await bench.plugins.press(await updateLooked(bench), signal);
    const before = await everything(bench.files, "/mine");
    const stale = await bench.plugins.press(older, signal);
    expect([
      newer.kind,
      whyOf(stale),
      JSON.stringify(await everything(bench.files, "/mine")) ===
        JSON.stringify(before),
      await lockNames(bench.files),
    ]).toEqual([
      "done",
      "Reviewers in your folder, or its source, changed since you were shown the update: look at it again before updating it",
      true,
      ["Reviewers 0.3.0"],
    ]);
  });

  test("an edit saved while the placed update loads, which then fails to load, is kept as written while the rest goes back", async () => {
    const bench = await installedBench((files) => files);
    await write(
      bench.files,
      `/commits/${SECOND}/toolkits/reviewers/extra.ts`,
      "throw does not build: an import is missing",
    );
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const before = await everything(bench.files, "/mine");
    bench.duringLoad([
      NOTHING,
      (files) =>
        write(
          files,
          "/mine/toolkits/reviewers/words.ts",
          "export const words = 'mine'",
        ),
    ]);
    const answer = await bench.plugins.press(pressing, signal);
    const edited = before.map(([path, text]): readonly [string, string] => [
      path,
      path.endsWith("words.ts") ? "export const words = 'mine'" : text,
    ]);
    expect([
      whyOf(answer),
      await everything(bench.files, "/mine"),
      (
        await linesKept({
          files: bench.files,
          digest: systemCryptography.digest,
        })("/mine")
      ).map((line) => `${line.version} ${line.state}`),
    ]).toEqual([
      "Once Reviewers was placed, its code did not load as it should beside yours: Tend refused its toolkits/reviewers/extra.ts, which does not build: an import is missing. Tend took out what it placed, except what you changed while it loaded, which it kept as you wrote it: toolkits/reviewers/words.ts.",
      edited,
      ["0.1.0 changed"],
    ]);
  });
});

describe("a first install whose load throws once its files are placed", () => {
  test("takes out every file it placed and the plugins.lock it wrote, loads the folder again, and says the thrown words", async () => {
    const bench = await benchOf((files) => files);
    const before = await everything(bench.files, "/mine");
    bench.duringLoad([
      NOTHING,
      async () => {
        throw new Error("the loader crashed");
      },
    ]);
    const answer = await bench.install();
    expect([
      whyOf(answer),
      await everything(bench.files, "/mine"),
      (await bench.files.kind("/mine/plugins.lock")).kind,
      bench.loads.length,
      bench.loads.at(-1),
    ]).toEqual([
      "the loader crashed. Tend took out what it placed, so your folder is as it was.",
      before,
      "missing",
      3,
      { kind: "served", toolkits: ["lamp"], roles: [], refused: [] },
    ]);
  });
});

describe("a press taken out again after its folder failed to load", () => {
  test("a folder that is refused when loaded again says the first reason, that the files went back, and that the folder did not load", async () => {
    const bench = await benchOf((files) => files);
    const before = await everything(bench.files, "/mine");
    bench.answerLoads([
      null,
      null,
      { kind: "refused", why: "toolkits/lamp.ts does not build" },
    ]);
    bench.duringLoad([
      NOTHING,
      async () => {
        throw new Error("the loader crashed");
      },
    ]);
    const answer = await bench.install();
    expect([whyOf(answer), await everything(bench.files, "/mine")]).toEqual([
      "the loader crashed. Tend took out what it placed, so your folder is as it was. Tend could not load your folder again afterwards: toolkits/lamp.ts does not build.",
      before,
    ]);
  });

  test("a folder whose load throws again says the files went back and that the folder did not load, never that taking them out failed", async () => {
    const bench = await benchOf((files) => files);
    const before = await everything(bench.files, "/mine");
    bench.duringLoad([
      NOTHING,
      async () => {
        throw new Error("the loader crashed");
      },
      async () => {
        throw new Error("the loader crashed again");
      },
    ]);
    const answer = await bench.install();
    expect([whyOf(answer), await everything(bench.files, "/mine")]).toEqual([
      "the loader crashed. Tend took out what it placed, so your folder is as it was. Tend could not load your folder again afterwards: the loader crashed again.",
      before,
    ]);
  });
});

describe("a staging folder Tend cannot take out", () => {
  test("after placing an update's new files, the update is taken out again and the staging folder left behind is named", async () => {
    const held = { on: false };
    const bench = await installedBench(stagingHeld(held));
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    const before = await everything(bench.files, "/mine");
    held.on = true;
    const answer = await bench.plugins.press(pressing, signal);
    const staging = (await bench.files.list("/mine")).filter((path) =>
      path.includes(".tend-staging-"),
    );
    expect([
      whyOf(answer),
      await everything(bench.files, "/mine"),
      await lockNames(bench.files),
      staging.length,
    ]).toEqual([
      `Tend could not take out its staging folder ${staging[0]}: the staging folder is held open. Tend took out what it placed.`,
      before,
      ["Reviewers 0.1.0"],
      1,
    ]);
  });

  test("when the first file is refused before anything is placed, the refusal keeps its words and names the staging folder left behind", async () => {
    const held = { on: false };
    const writing = firstWriteInMine();
    const bench = await installedBench((files) =>
      writing.wrap(stagingHeld(held)(files)),
    );
    bench.newest(SECOND);
    const pressing = await updateLooked(bench);
    held.on = true;
    writing.arm((files) =>
      write(files, "/mine/toolkits/reviewers/extra.ts", "mine"),
    );
    const answer = await bench.plugins.press(pressing, signal);
    const staging = (await bench.files.list("/mine")).filter((path) =>
      path.includes(".tend-staging-"),
    );
    expect([whyOf(answer), await lockNames(bench.files)]).toEqual([
      `${YOURS}. Tend could not take out its staging folder ${staging[0]}: the staging folder is held open.`,
      ["Reviewers 0.1.0"],
    ]);
  });

  test("a folder saved at the staging path after Tend found it free is not Tend's: an update that stages nothing leaves it as written", async () => {
    const asked = { stage: "" };
    const writing = firstWriteInMine();
    const bench = await installedBench((files) => {
      const wrapped = writing.wrap(files);
      return {
        ...wrapped,
        kind: async (path) => {
          if (path.startsWith("/mine/.tend-staging-")) asked.stage = path;
          return wrapped.kind(path);
        },
      };
    });
    bench.newest(THIRD);
    const pressing = await updateLooked(bench);
    writing.arm((files) =>
      write(files, `${asked.stage}/kept.ts`, "personal work"),
    );
    const answer = await bench.plugins.press(pressing, signal);
    expect([
      answer.kind,
      await lockNames(bench.files),
      new TextDecoder().decode(
        await bench.files.read(`${asked.stage}/kept.ts`),
      ),
    ]).toEqual(["done", ["Reviewers 0.3.0"], "personal work"]);
  });
});

describe("a removal pressed after the person changed their copy", () => {
  test("an edit saved after looking at the removal is not deleted; looking again says the edit goes too, and that press removes it", async () => {
    const bench = await installedBench((files) => files);
    const looked = sheetIn(
      await bench.plugins.look({ kind: "remove", name: "Reviewers" }, signal),
    );
    await write(
      bench.files,
      "/mine/toolkits/reviewers/words.ts",
      "export const words = 'mine'",
    );
    const before = await everything(bench.files, "/mine");
    const stale = await bench.plugins.press(looked.press, signal);
    const kept =
      JSON.stringify(await everything(bench.files, "/mine")) ===
      JSON.stringify(before);
    const again = sheetIn(
      await bench.plugins.look({ kind: "remove", name: "Reviewers" }, signal),
    );
    const removed = await bench.plugins.press(again.press, signal);
    expect([
      whyOf(stale),
      kept,
      again.kind === "remove" && again.changed,
      removed.kind,
      await lockNames(bench.files),
    ]).toEqual([
      "Reviewers changed since you looked at it: look at it again before removing it",
      true,
      true,
      "done",
      [],
    ]);
  });
});
