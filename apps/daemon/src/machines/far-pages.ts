import {
  pageFileWhole,
  pageFilePiece,
  PROCEDURES,
  type Decoder,
  type PageAsked,
  type PageFile,
  type PageFileAsked,
  type PageFilePiece,
  type PageRead,
  type ProcedureName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { FAR_READ_MS } from "../../../../packages/tend/src/far";
import type { DrawnPage } from "../../../../packages/view/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import type { PageFiles } from "../draws/files";
import { phonePageOf } from "../phone/pages";
import type { Report } from "../scope/task";
import { answered } from "../serve/answers";
import type { Read } from "../serve/index";
import { forwarded, readOf } from "./forwarded";
import type { RouteOptions } from "./route";

export const FAR_PAGES_BYTES = 64 * 1024 * 1024;

// Nobody waits for a page read ahead, so it never crowds what the person asks for over the same link.
const PIECES_TOGETHER = 1;

/** Unreached is asked again once its machine lists again; refused is left to whoever opens the page. */
export type FarAsked<A> =
  | { readonly kind: "answered"; readonly answer: A }
  | { readonly kind: "unreached" }
  | { readonly kind: "refused" };

export type AsksPages = {
  on(tendy: TendyId): MachineId | null;
  page(asked: PageAsked, signal: AbortSignal): Promise<FarAsked<PageRead>>;
  piece(
    asked: PageFileAsked,
    signal: AbortSignal,
  ): Promise<FarAsked<PageFilePiece>>;
};

type Stopped = Exclude<FarAsked<never>, { readonly kind: "answered" }>;

export type FarPagesOptions = {
  readonly files: Pick<
    PageFiles,
    "holds" | "keep" | "piece" | "forget" | "sweep"
  >;
  readonly pages: () => readonly DrawnPage[];
  readonly ask: AsksPages;
  readonly report: Report;
  readonly own: (
    what: string,
    work: (signal: AbortSignal) => Promise<void>,
  ) => void;
};

export type FarPages = {
  /** The pages other machines list may have changed. */
  heard(): void;
  read(name: ProcedureName, input: unknown): Promise<Read<unknown> | null>;
};

/** Asks as the person would by opening the page, over the link to the machine its Tendy runs on. */
export const asksItsMachine = ({
  host,
  link,
  clock,
  ids,
}: Pick<RouteOptions, "host" | "link" | "clock" | "ids">): AsksPages => {
  const on = (tendy: TendyId): MachineId | null => {
    const at = host(tendy);
    return at.kind === "away" ? at.machine : null;
  };
  const asking =
    <I extends PageAsked, A>(name: ProcedureName, answer: Decoder<A>) =>
    async (asked: I, signal: AbortSignal): Promise<FarAsked<A>> => {
      const machine = on(asked.tendy);
      if (machine === null) return { kind: "refused" };
      const sent = await forwarded(
        link(machine),
        machine,
        ids.mint(),
        name,
        asked,
        { kind: "person" },
        signal,
        readOf(answer),
        { clock, limitMs: FAR_READ_MS },
      );
      if (sent.kind === "refused")
        return {
          kind: sent.refusal.kind.kind === "machine" ? "unreached" : "refused",
        };
      return sent.value.kind === "read"
        ? { kind: "answered", answer: sent.value.answer }
        : { kind: "refused" };
    };
  return {
    on,
    page: asking("boards.page", PROCEDURES["boards.page"].answer),
    piece: asking("boards.pageFile", pageFilePiece),
  };
};

const keyOf = ({ tendy, page }: Pick<DrawnPage, "tendy" | "page">): string =>
  `${tendy}\u0000${page}`;

const sizeOf = ({ body }: PageRead): number => {
  if (body.kind === "file") return body.bytes;
  return body.kind === "markdown" ? body.markdown.length : body.html.length;
};

/** What a page last came to: its words, or null when its machine or the room left here refused it. */
type Settled = { readonly revision: number; readonly read: PageRead | null };

/** Reads each page another machine lists before anyone opens it, so opening one never waits for the link. */
export const farPages = ({
  files,
  pages,
  ask,
  report,
  own,
}: FarPagesOptions): FarPages => {
  const held = new Map<string, Settled>();
  const filed = new Set<string>();
  // What an earlier run filed is let go by the first pass, even when no machine lists a page any more.
  let passed = false;
  let taking = false;
  let again = false;

  const settledAs = (one: DrawnPage): Settled | null => {
    const was = held.get(keyOf(one));
    return was !== undefined && was.revision >= one.revision ? was : null;
  };

  const reads = (): readonly PageRead[] =>
    [...held.values()].flatMap(({ read }) => (read === null ? [] : [read]));

  const fileKept = async (
    { tendy, page }: DrawnPage,
    { hash, bytes }: PageFile,
    signal: AbortSignal,
  ): Promise<"kept" | Stopped["kind"]> => {
    filed.add(hash);
    if (await files.holds(hash)) return "kept";
    const read = await pageFileWhole<Stopped>(
      bytes,
      async (at) => {
        const piece = await ask.piece({ tendy, page, hash, at }, signal);
        return piece.kind === "answered"
          ? {
              kind: "piece",
              bytes: Buffer.from(piece.answer.data, "base64"),
              total: piece.answer.total,
            }
          : { kind: "stopped", stopped: piece };
      },
      PIECES_TOGETHER,
    );
    if (read.kind === "stopped") return read.stopped.kind;
    return read.kind === "whole" && (await files.keep(hash, read.bytes))
      ? "kept"
      : "refused";
  };

  const take = async (
    one: DrawnPage,
    signal: AbortSignal,
  ): Promise<Settled | "unreached"> => {
    const { tendy, page, revision } = one;
    const nothing: Settled = { revision, read: null };
    const asked = await ask.page({ tendy, page }, signal);
    if (asked.kind === "unreached") return "unreached";
    if (asked.kind === "refused") return nothing;
    const read = asked.answer;
    held.delete(keyOf(one));
    const inUse = reads().reduce((sum, was) => sum + sizeOf(was), 0);
    if (inUse + sizeOf(read) > FAR_PAGES_BYTES) return nothing;
    const settled: Settled = { revision: read.revision, read };
    if (read.body.kind !== "file") return settled;
    const kept = await fileKept(one, read.body, signal);
    if (kept === "kept") return settled;
    return kept === "refused" ? nothing : "unreached";
  };

  const dropUnlisted = (listed: readonly DrawnPage[]): boolean => {
    const named = new Set(listed.map(keyOf));
    const gone = [...held.keys()].filter((key) => !named.has(key));
    gone.forEach((key) => held.delete(key));
    return gone.length > 0;
  };

  // A file kept before a restart is named by no page until its machine is read again, so until then only what this run filed is let go.
  const letGo = async (listed: readonly DrawnPage[]): Promise<void> => {
    const named = new Set(
      reads().flatMap(({ body }) => (body.kind === "file" ? [body.hash] : [])),
    );
    const gone = [...filed].filter((hash) => !named.has(hash));
    gone.forEach((hash) => filed.delete(hash));
    if (listed.every((one) => held.has(keyOf(one)))) await files.sweep(named);
    else await Promise.all(gone.map((hash) => files.forget(hash)));
  };

  const takeAll = async (signal: AbortSignal): Promise<void> => {
    do {
      again = false;
      const listed = pages();
      const silent = new Set<MachineId | null>();
      dropUnlisted(listed);
      for (const one of listed) {
        const machine = ask.on(one.tendy);
        if (settledAs(one) !== null || silent.has(machine)) continue;
        const taken = await take(one, signal).catch(
          (error: unknown): Settled => {
            if (!signal.aborted)
              report(`reading the page ${one.page} ahead`, error);
            return { revision: one.revision, read: null };
          },
        );
        if (signal.aborted) return;
        if (taken === "unreached") silent.add(machine);
        else held.set(keyOf(one), taken);
      }
      await letGo(listed);
    } while (again && !signal.aborted);
  };

  const heard = (): void => {
    if (taking) {
      again = true;
      return;
    }
    const listed = pages();
    const dropped = dropUnlisted(listed);
    if (passed && !dropped && listed.every((one) => settledAs(one) !== null))
      return;
    passed = true;
    taking = true;
    own("reading the pages other machines list", (signal) =>
      takeAll(signal).finally(() => {
        taking = false;
      }),
    );
  };

  const heldFor = (input: PageAsked): PageRead | null => {
    const listed = pages().find((one) => keyOf(one) === keyOf(input));
    return listed === undefined ? null : (settledAs(listed)?.read ?? null);
  };

  const pieceOf = async (
    input: PageFileAsked,
  ): Promise<Read<unknown> | null> => {
    const body = heldFor(input)?.body;
    if (body?.kind !== "file" || body.hash !== input.hash) return null;
    const piece = await files.piece(input.hash, input.at);
    return piece.kind === "piece" ? answered(piece.piece) : null;
  };

  return {
    heard,
    read: async (name, input) => {
      if (name === "boards.pageFile") return pieceOf(input as PageFileAsked);
      if (name !== "boards.page" && name !== "boards.phonePage") return null;
      const read = heldFor(input as PageAsked);
      if (read === null) return null;
      return answered(name === "boards.page" ? read : phonePageOf(read));
    },
  };
};
