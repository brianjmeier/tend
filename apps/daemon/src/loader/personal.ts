import {
  PLUGINS_LOCK,
  SayId,
  pluginsLockOf,
  type Answer,
  type Call,
  type LockLine,
  type Saying,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { toolkitHelp } from "../../../../packages/protocol/src/toolkit-help";
import { refusal } from "../../../../packages/tend/src/answers";
import { hexOf, type World } from "../../../../packages/world/src/index";
import {
  reminderStated,
  statedSame,
  takenOf,
  type Asks,
  type InName,
  type Stated,
} from "../asks/index";
import { parsePartKey, type PartKey, type Writer } from "../state/index";
import { KEPT, type Code, type LoadReport } from "./index";

const PREFIX = "personal-code-";
const ACTIVE = parsePartKey("code/refusals") as PartKey;
const ASK = "Ask Home";
const isPersonal = (ask: Call): boolean =>
  ask.askedBy === "reminder" && ask.key?.startsWith(PREFIX) === true;

type Options = {
  readonly world: Pick<World, "clock" | "files" | "crypto">;
  readonly code: Code;
  readonly writer: Writer;
  home(): TendyId | null;
  folder(): string | null;
  say(input: Saying): Promise<Answer>;
};

const pluginsIn = async (
  files: World["files"],
  folder: string,
): Promise<readonly LockLine[]> => {
  const path = `${folder}/${PLUGINS_LOCK}`;
  if ((await files.kind(path)).kind !== "file") return [];
  const read = pluginsLockOf(new TextDecoder().decode(await files.read(path)));
  return read.kind === "refused" ? [] : read.value.plugins;
};

const sourceOf = (lines: readonly LockLine[], file: string): string => {
  const [one, other] = lines.filter((line) => line.files.includes(file));
  return other === undefined && one?.source.kind === "git"
    ? `Git, at commit ${one.source.revision}`
    : "";
};

export const personalRefusals = ({
  world,
  code,
  writer,
  home,
  folder,
  say,
}: Options) => {
  let latest: LoadReport | null = null;
  let checked: LoadReport | null = null;
  let owner: TendyId | null = null;
  const notices = async (
    load: LoadReport,
    from: TendyId,
    selected: string | null,
  ): Promise<readonly Stated[]> => {
    const line = load.folders.find(
      (one) => one.folder.kind === "yours" && one.folder.path === selected,
    );
    if (line === undefined) return [];
    const path = line.folder.path;
    const entries =
      line.kind === "current" ? line.refused : [{ name: "", why: line.why }];
    if (entries.length === 0) return [];
    const lines =
      line.kind === "current"
        ? await pluginsIn(world.files, path).catch(() => [])
        : [];
    return Promise.all(
      entries.map(async ({ name, why }): Promise<Stated> => {
        const nested = `${name}/index.ts`;
        const file = load.hash(`${path}/${nested}`) === null ? name : nested;
        const source = sourceOf(lines, file);
        const reason = why
          .replaceAll(path, "your toolkit folder")
          .replace(/\b(?:https?|ssh):\/\/[^\s]+/gi, "the repository");
        const issue = reason.replace(`; ${KEPT}`, "").replace(/\.$/, "");
        const facts = [
          from,
          path,
          file,
          load.hash(`${path}/${file}`),
          source,
          issue,
        ];
        const key =
          PREFIX +
          hexOf(
            await world.crypto.digest(
              new TextEncoder().encode(JSON.stringify(facts)),
            ),
          );
        const target = name || "my toolkit folder";
        const consequence = toolkitHelp({
          kind: "refused",
          name: target,
          reason,
          source,
        });
        const question = `Ask Home to check ${name || "your toolkit folder"}?`;
        const context = name === "" ? reason : `${name} ${reason}`;
        return reminderStated(
          key,
          context,
          [
            {
              question,
              options: [{ label: ASK, consequence, lean: false, whole: null }],
              several: false,
              settings: null,
            },
          ],
          world.clock.now(),
        );
      }),
    );
  };

  const reconcile = async (asks: Asks): Promise<void> => {
    const load = latest;
    const from = home();
    if (load === null || (checked === load && owner === from)) return;
    const selected = folder();
    const current = from === null ? [] : await notices(load, from, selected);
    if (current.length > 0) await code.reread();
    if (latest !== load || home() !== from || folder() !== selected) return;
    const active = current.map((one) => one.key);
    const was = writer.doc().part(ACTIVE);
    const previous = Array.isArray(was) ? was : [];
    const open = asks.open().filter(isPersonal);
    for (const ask of open) {
      if (ask.key !== null && !active.includes(ask.key))
        await asks.stateAs(ask.from, ask.key, () => null, "reminder", "keep");
    }
    if (from !== null)
      for (const one of current) {
        const pending = open.find((ask) => ask.key === one.key);
        const changed =
          pending === undefined
            ? !previous.includes(one.key)
            : !statedSame(pending, one);
        if (changed)
          await asks.stateAs(from, one.key, () => one, "reminder", "keep");
      }
    if (
      active.length !== previous.length ||
      active.some((key, at) => previous[at] !== key)
    ) {
      await writer.commit(
        () => new Map([[ACTIVE, active.length === 0 ? null : active]]),
      );
    }
    checked = load;
    owner = from;
  };

  const reminders = (other: InName): InName => ({
    answering: async (ask, chose) => {
      if (!isPersonal(ask)) return other.answering(ask, chose);
      if (chose.length !== 1 || chose[0]!.labels[0] !== ASK)
        return takenOf(
          refusal("invalid", "Choose Ask Home or dismiss this notice."),
        );
      await code.reread();
      const load = latest;
      const selected = folder();
      const now = load === null ? [] : await notices(load, ask.from, selected);
      const match = now.find((one) => one.key === ask.key);
      if (
        load !== latest ||
        home() !== ask.from ||
        folder() !== selected ||
        match === undefined ||
        !statedSame(ask, match)
      )
        return takenOf(
          refusal(
            "gone",
            "Your toolkit folder changed. Check the current notice before asking Home.",
          ),
        );
      const words = match.questions[0]!.options[0]!.consequence;
      const sent = await say({
        tendy: ask.from,
        words,
        id: SayId.spelled(`help-${ask.id}`),
        goes: "after",
        files: [],
        pointed: [],
      });
      return sent.kind === "refused"
        ? takenOf(sent.refusal)
        : { kind: "spoken" };
    },
    clearing: (ask) => {
      if (!isPersonal(ask)) other.clearing(ask);
    },
    ended: (ask) => {
      if (!isPersonal(ask)) other.ended(ask);
    },
  });

  const loaded = (load: LoadReport): void => {
    latest = load.folders.some(
      (one) => one.folder.kind === "shipped" && one.kind === "refused",
    )
      ? null
      : load;
  };
  return { loaded, reconcile, reminders };
};
