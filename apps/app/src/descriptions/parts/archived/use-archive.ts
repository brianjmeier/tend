import { useCallback, useEffect, useRef, useState } from "react";

import type {
  ArchivedLine,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import type { Data } from "../../../../../../packages/view/src/index";
import { useQuietLine } from "../../../quiet-lines";
import type { ArchivedAnswer, Ask } from "../../acts";

export type Busy =
  | { readonly kind: "restoring" | "deleting"; readonly tendy: TendyId }
  | { readonly kind: "clearing" };

export type Refusal = { readonly name: string; readonly why: string };

export type Cleared = {
  readonly summary: string;
  readonly refused: readonly Refusal[];
};

export type ArchiveSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly why: string }
  | {
      readonly phase: "ready";
      readonly lines: readonly ArchivedLine[];
      readonly busy: Busy | null;
      readonly refusal: string | null;
      readonly cleared: Cleared | null;
    };

export type HeldArchive = {
  readonly surface: ArchiveSurface;
  readonly read: () => void;
  readonly dismiss: () => void;
  readonly restore: (tendy: TendyId, name: string) => void;
  readonly forget: (tendy: TendyId) => void;
  readonly clear: () => void;
};

export const CLEAR_FAILED = "Tend could not clear the archive.";

export const clearedOf = (
  deleted: number,
  refused: readonly Refusal[],
): Cleared => {
  const clauses = [
    ...(deleted === 0 ? [] : [`Deleted ${deleted}`]),
    ...(refused.length === 0
      ? []
      : [`${refused.length} could not be deleted:`]),
  ];
  if (clauses.length === 0) return { summary: "Nothing was deleted.", refused };
  return {
    summary: `${clauses.join("; ")}${refused.length === 0 ? "." : ""}`,
    refused,
  };
};

const newestFirst = (lines: readonly ArchivedLine[]): readonly ArchivedLine[] =>
  [...lines].sort(
    (one, other) => Date.parse(other.endedAt) - Date.parse(one.endedAt),
  );

const settled =
  (refusal: string | null) =>
  (was: ArchiveSurface): ArchiveSurface =>
    was.phase === "ready" ? { ...was, busy: null, refusal } : was;

const refusalOf = (answer: ArchivedAnswer): string | null =>
  answer.kind === "done" ? null : answer.why;

export const useArchive = (
  ask: Ask,
  data: Data,
  open: (tendy: TendyId, name: string) => void,
): HeldArchive => {
  const [surface, setSurface] = useState<ArchiveSurface>({ phase: "loading" });
  const request = useRef(0);
  const asking = useRef(ask);
  asking.current = ask;
  const read = useCallback(() => {
    const stamp = ++request.current;
    void asking.current({ kind: "readArchive" }).then((answer) => {
      if (request.current !== stamp) return;
      if (answer.kind === "refused")
        return setSurface({ phase: "failed", why: answer.why });
      const lines = answer.lines;
      setSurface((was) =>
        was.phase === "ready"
          ? { ...was, lines }
          : { phase: "ready", lines, busy: null, refusal: null, cleared: null },
      );
    });
  }, []);
  useEffect(read, [read, data]);
  useQuietLine(read);
  const act = (
    busy: Busy,
    send: () => Promise<string | null>,
    onDone: () => void,
  ) => {
    if (surface.phase !== "ready" || surface.busy !== null) return;
    setSurface({ ...surface, busy, refusal: null, cleared: null });
    void send().then((refusal) => {
      setSurface(settled(refusal));
      if (refusal !== null) return;
      onDone();
      read();
    });
  };
  const forgotten = (tendy: TendyId): Promise<string | null> =>
    ask({ kind: "forgetTendy", tendy }).then(refusalOf);
  const sweep = async (lines: readonly ArchivedLine[]): Promise<Cleared> => {
    const refused: Refusal[] = [];
    for (const line of newestFirst(lines)) {
      const why = await forgotten(line.id);
      if (why !== null) refused.push({ name: line.name, why });
    }
    return clearedOf(lines.length - refused.length, refused);
  };
  const clear = (): void => {
    if (
      surface.phase !== "ready" ||
      surface.busy !== null ||
      surface.lines.length === 0
    )
      return;
    setSurface({
      ...surface,
      busy: { kind: "clearing" },
      refusal: null,
      cleared: null,
    });
    void sweep(surface.lines).then(
      (cleared) => {
        setSurface((was) =>
          was.phase === "ready" ? { ...was, busy: null, cleared } : was,
        );
        read();
      },
      () => {
        request.current += 1;
        setSurface({ phase: "failed", why: CLEAR_FAILED });
      },
    );
  };
  return {
    surface,
    read,
    dismiss: () => setSurface(settled(null)),
    restore: (tendy, name) =>
      act(
        { kind: "restoring", tendy },
        () => ask({ kind: "restoreTendy", tendy }).then(refusalOf),
        () => open(tendy, name),
      ),
    forget: (tendy) =>
      act(
        { kind: "deleting", tendy },
        () => forgotten(tendy),
        () => {},
      ),
    clear,
  };
};
