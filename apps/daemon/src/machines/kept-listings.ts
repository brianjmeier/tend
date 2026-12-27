import {
  ask,
  type Call,
  decodeWith,
  isRecord,
  json,
  list,
  struct,
  text,
  union,
  type Decoder,
  type Json,
} from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import { expiredChoices } from "../stored/choices";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Doc, PartKey, Writer } from "../state/index";
import { rowsOf, sameOrder } from "./listing-changes";

type Sections = { readonly [section: string]: Json };

type Parts = Map<PartKey, Json | null>;

type Head = { readonly machine: string; readonly listed: Json };

type Section =
  | { readonly kind: "one"; readonly value: Json }
  | { readonly kind: "rows"; readonly order: readonly string[] };

const headPart = struct<Head>({ machine: text, listed: json });

const sectionPart = union<Section>({
  one: { value: json },
  rows: { order: list(text) },
});

const KEPT = ["machines", "kept"];

// Before a listing was kept by its rows, it was one part, here.
const WHOLE = ["machines", "listed"];

const headOf = (machine: string): PartKey => partKey([...KEPT, machine]);

const wholeOf = (machine: string): PartKey => partKey([...WHOLE, machine]);

// Like the dotted row keys this is private to the stored copy. It cannot
// add a section to a listing or change the revision the whole listing reached.
const receiptOf = (machine: string): PartKey =>
  partKey([...KEPT, machine, "home.receipt"]);

const sectionOf = (machine: string, section: string): PartKey =>
  partKey([...KEPT, machine, section]);

// Forgetting a Tendy removes every part that has its id as a step of the key, so a row's step names its section too.
const rowOf = (machine: string, section: string, row: string): PartKey =>
  partKey([...KEPT, machine, `${section}.${row}`]);

const partsUnder = (doc: Doc, path: readonly string[]): readonly PartKey[] => {
  const prefix = `${partKey(path)}/`;
  return doc.keys().filter((key) => key.startsWith(prefix));
};

const sectionIn = (doc: Doc, machine: string, name: string): Json => {
  const read = decodeWith(sectionPart, doc.part(sectionOf(machine, name)));
  if (read.kind === "refused") return null;
  return read.value.kind === "one"
    ? read.value.value
    : read.value.order.map((row) => doc.part(rowOf(machine, name, row)));
};

const callsOf = (raw: Json): readonly Call[] => {
  const read = decodeWith(list(ask), raw);
  return read.kind === "decoded" ? read.value : [];
};

const callsOn = (doc: Doc, machine: string) => {
  const whole = doc.part(wholeOf(machine));
  return callsOf(
    isRecord(whole) ? (whole.asks ?? null) : sectionIn(doc, machine, "asks"),
  );
};

// A map name is local to the machine that assembled its questions.
export const listedQuestionsIn = (doc: Doc): readonly (readonly Call[])[] =>
  [...partsUnder(doc, KEPT), ...partsUnder(doc, WHOLE)].flatMap((key) => {
    if (key.split("/").length !== 3) return [];
    const head = doc.part(key);
    return isRecord(head) && typeof head.machine === "string"
      ? [callsOn(doc, head.machine)]
      : [];
  });

const listingAt = (doc: Doc, head: PartKey): Json => {
  const read = decodeWith(headPart, doc.part(head));
  if (read.kind === "refused") return null;
  const { machine, listed } = read.value;
  const names = partsUnder(doc, [...KEPT, machine])
    .map((key) => key.slice(head.length + 1))
    .filter((step) => !step.includes("."));
  return {
    machine,
    listed,
    ...Object.fromEntries(
      names.map((name) => [name, sectionIn(doc, machine, name)]),
    ),
  };
};

const same = (was: Json | undefined, now: Json): boolean =>
  was === now || JSON.stringify(was) === JSON.stringify(now);

const untouched = (was: Json | undefined, now: Json): boolean =>
  was === now ||
  (Array.isArray(was) &&
    Array.isArray(now) &&
    was.length === now.length &&
    now.every((row, at) => row === was[at]));

const NO_ROWS: ReadonlyMap<string, Json> = new Map();

const sectionChanged = (
  machine: string,
  name: string,
  was: Json | undefined,
  now: Json,
): Parts => {
  const parts: Parts = new Map();
  if (untouched(was, now)) return parts;
  const before = was === undefined ? null : rowsOf(was);
  const rows = rowsOf(now);
  for (const row of (before ?? NO_ROWS).keys())
    if (rows?.has(row) !== true) parts.set(rowOf(machine, name, row), null);
  if (rows === null) {
    if (!same(was, now))
      parts.set(sectionOf(machine, name), { kind: "one", value: now });
    return parts;
  }
  for (const [row, value] of rows)
    if (!same(before?.get(row), value))
      parts.set(rowOf(machine, name, row), value);
  if (before === null || !sameOrder(before, rows))
    parts.set(sectionOf(machine, name), {
      kind: "rows",
      order: [...rows.keys()],
    });
  return parts;
};

export type KeptListings<Listing> = {
  last(): ReadonlyMap<MachineId, Listing>;
  receipt(machine: MachineId): Json | null;
  save(
    machine: MachineId,
    listing: Listing,
    receipt: Json | null,
  ): Promise<"changed" | "same">;
  forget(machines: readonly MachineId[]): Promise<void>;
};

export const keptListings = <Listing extends { readonly listed: unknown }>(
  writer: Pick<Writer, "doc" | "commit">,
  decoder: Decoder<Listing>,
  report: Report,
): KeptListings<Listing> => {
  const saved = new Map<MachineId, Sections>();

  const cleared = (doc: Doc, machine: MachineId): Parts =>
    new Map(
      [
        headOf(machine),
        wholeOf(machine),
        ...partsUnder(doc, [...KEPT, machine]),
      ]
        .filter((key) => doc.part(key) !== null)
        .map((key) => [key, null]),
    );

  // A listing told again with another count alone is the same listing.
  const changedIn = (
    doc: Doc,
    machine: MachineId,
    now: Sections,
    receipt: Json | null,
  ): Parts => {
    const was = saved.get(machine);
    const parts: Parts = was === undefined ? cleared(doc, machine) : new Map();
    const { listed, ...sections } = now;
    for (const [name, value] of Object.entries(sections))
      for (const [key, part] of sectionChanged(
        machine,
        name,
        was?.[name],
        value,
      ))
        parts.set(key, part);
    if (!untouched(was?.asks, now.asks ?? null)) {
      for (const [key] of expiredChoices(
        doc,
        callsOn(doc, machine),
        callsOf(now.asks ?? null),
      ))
        parts.set(key, null);
    }
    const key = receiptOf(machine);
    if (parts.has(key) || doc.part(key) !== receipt) parts.set(key, receipt);
    if (parts.size > 0)
      parts.set(headOf(machine), { machine, listed: listed ?? null });
    return parts;
  };

  const last = (): ReadonlyMap<MachineId, Listing> => {
    const doc = writer.doc();
    const read = new Map<MachineId, Listing>();
    const unread: PartKey[] = [];
    const take = (key: PartKey, kept: Json, parts: readonly PartKey[]) => {
      const { machine, ...listing } = isRecord(kept) ? kept : {};
      const found = decodeWith(decoder, listing);
      if (typeof machine === "string" && found.kind === "decoded") {
        read.set(machine as MachineId, found.value);
        return;
      }
      report(
        `the last listing kept at ${key} does not read, so it is cleared`,
        new Error(found.kind === "refused" ? found.why : "it names no machine"),
      );
      unread.push(...parts);
    };
    const kept = partsUnder(doc, KEPT);
    const heads = new Set(
      kept.map(
        (key) =>
          key
            .split("/")
            .slice(0, KEPT.length + 1)
            .join("/") as PartKey,
      ),
    );
    for (const head of heads)
      take(
        head,
        listingAt(doc, head),
        kept.filter((key) => key === head || key.startsWith(`${head}/`)),
      );
    // This release removes a listing kept whole once it saves its own, so one found here was written later and is the one to show.
    for (const key of partsUnder(doc, WHOLE)) take(key, doc.part(key), [key]);
    if (unread.length > 0)
      void writer
        .commit(() => new Map(unread.map((key) => [key, null])))
        .catch((error: unknown) =>
          report(
            "the listings kept in a shape this daemon does not read were not cleared",
            error,
          ),
        );
    return read;
  };

  return {
    last,
    receipt: (machine) => writer.doc().part(receiptOf(machine)),
    save: async (machine, listing, receipt) => {
      const now = listing as unknown as Sections;
      let changed = false;
      try {
        // Compared as it is saved, so a listing that lands while another is being saved is compared with that one.
        await writer.commit((doc) => {
          const parts = changedIn(doc, machine, now, receipt);
          changed = parts.size > 0;
          saved.set(machine, now);
          return parts;
        });
      } catch (error) {
        saved.delete(machine);
        throw error;
      }
      return changed ? "changed" : "same";
    },
    forget: async (machines) => {
      await writer.commit((doc) => {
        machines.forEach((one) => saved.delete(one));
        return new Map(
          machines.flatMap((one) => [
            ...cleared(doc, one),
            ...expiredChoices(doc, callsOn(doc, one), []),
          ]),
        );
      });
    },
  };
};
