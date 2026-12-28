import {
  decodeWith,
  flag,
  list,
  nullable,
  struct,
  text,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { Adapters } from "../../../../packages/programs/src/adapters";
import type { AdapterKind } from "../../../../packages/programs/src/index";
import type {
  KnownProject,
  ProjectPlace,
} from "../../../../packages/programs/src/project-settings";
import type { World } from "../../../../packages/world/src/index";
import { partKey } from "../runtime/stores";
import { singleFlight } from "../scope/serial";
import { USED } from "../settings/projects";
import type { Writer } from "../state/index";
import type { KeptAnswers } from "./answers";

/** What the person had told the programs about their projects when Tend first looked. Only Tend's own answers count after that. */
type Known = {
  readonly projects: readonly KnownProject[];
  /** The projects of which what they held that first time is kept. */
  readonly looked: readonly string[];
};

const knownCodec = struct<Known>({
  projects: list(
    struct<KnownProject>({
      folder: text,
      project: text,
      isTrusted: flag,
      servers: nullable(list(text)),
    }),
  ),
  looked: list(text),
});

const KNOWN = partKey(["projects", "known"]);

export const approves = (one: KnownProject, server: string): boolean =>
  one.servers === null || one.servers.includes(server);

type Options = {
  readonly world: World;
  readonly adapters: Adapters;
  readonly writer: Writer;
  readonly answers: KeptAnswers;
};

export const firstLook = ({ world, adapters, writer, answers }: Options) => {
  const kept = decodeWith(knownCodec, writer.doc().part(KNOWN));
  let known: Known | null = kept.kind === "decoded" ? kept.value : null;

  const keep = async (next: Known): Promise<Known> => {
    known = next;
    await writer.commit(() => new Map([[KNOWN, next as unknown as Json]]));
    return next;
  };

  const looking = singleFlight<"all", Known>();
  const all = (): Promise<Known> =>
    looking.run("all", async () => {
      if (known !== null) return known;
      const found = await Promise.all(
        Object.values(adapters).map((one) => one.knownProjects(world)),
      );
      return keep({ projects: found.flat(), looked: [] });
    });

  const heldIn = async (
    kind: AdapterKind,
    one: KnownProject,
  ): Promise<readonly string[]> => {
    const { brings } = await adapters[kind].readsProject(world, {
      cwd: one.folder,
      account: null,
    });
    if (brings.kind === "none" || brings.shown.kind !== "rows") return [];
    return brings.items
      .filter(({ server }) =>
        server === null ? one.isTrusted : approves(one, server),
      )
      .map(({ print }) => print);
  };

  const keeping = singleFlight<string, void>();

  /** What the person had told a program about this project, with the version it held at the first look kept as agreed. */
  const at = async (
    kind: AdapterKind,
    { project }: ProjectPlace,
  ): Promise<readonly KnownProject[]> => {
    const { projects } = await all();
    const here = projects.filter((one) => one.project === project);
    if (here.length > 0)
      await keeping.run(project, async () => {
        if (known!.looked.includes(project)) return;
        const prints =
          answers.keptFor(project) === null
            ? (await Promise.all(here.map((one) => heldIn(kind, one)))).flat()
            : [];
        const refused =
          prints.length === 0
            ? null
            : await answers.answer(project, USED, prints);
        if (refused === null)
          await keep({ ...known!, looked: [...known!.looked, project] });
      });
    return here;
  };

  return { at };
};
