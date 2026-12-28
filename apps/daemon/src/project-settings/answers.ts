import {
  decodeWith,
  isRecord,
  movedSinceRead,
  type Json,
  type Refusal,
} from "../../../../packages/protocol/src/index";
import { serially } from "../scope/serial";
import type { Settings } from "../settings/index";
import { keptCodec, PROJECTS_ANSWERED, type Kept } from "../settings/projects";

/** What the person answered about each project, which they see and take out in Settings. */
export const keptAnswers = (
  settings: () => Pick<Settings, "here" | "add" | "writeAll">,
) => {
  const keptHere = (): readonly Json[] => {
    const value = settings().here(PROJECTS_ANSWERED)?.chosen;
    return Array.isArray(value) ? value : [];
  };

  const keptFor = (project: string): Kept | null =>
    keptHere()
      .flatMap((one) => {
        const kept = decodeWith(keptCodec, one);
        return kept.kind === "decoded" && kept.value.project === project
          ? [kept.value]
          : [];
      })
      .at(-1) ?? null;

  const inTurn = serially();

  /** Keeps one answer for each project, over the one it had. */
  const answer = (
    project: string,
    given: Kept["answer"],
    prints: readonly string[],
  ): Promise<Refusal | null> =>
    inTurn(async () => {
      const was = keptFor(project);
      const known = was?.answer === given ? was.prints : [];
      const added = await settings().add(
        { kind: "machine" },
        PROJECTS_ANSWERED,
        {
          project,
          answer: given,
          prints: [...new Set([...known, ...prints])],
        },
      );
      if (added.kind === "refused") return added.refusal;
      if (was === null) return null;
      const all = keptHere();
      const isOne = (one: Json): boolean =>
        isRecord(one) && one.project === project;
      const last = all.map(isOne).lastIndexOf(true);
      const left = await settings().writeAll(
        { kind: "machine" },
        [
          {
            id: PROJECTS_ANSWERED,
            value: all.filter((one, at) => at === last || !isOne(one)),
            was: all,
          },
        ],
        movedSinceRead,
      );
      return left.kind === "refused" ? left.refusal : null;
    });

  return { keptFor, answer };
};

export type KeptAnswers = ReturnType<typeof keptAnswers>;
