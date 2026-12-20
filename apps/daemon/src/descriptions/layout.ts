import {
  decodeWith,
  nullable,
  struct,
  text,
  type BoardLayout,
  type Described,
  type Json,
  type LayoutRequest,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  notesOn,
  type Describing,
} from "../../../../packages/tend/src/describe";
import { shownKey } from "../../../../packages/tend/src/shown";
import { thrownWords } from "../../../../packages/world/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";
import type { DescriptionsOptions } from "./index";

// A separate choice keeps the original description intact until the next
// edit. Older descriptions without provenance always stay as written.
const layoutKey = (tendy: TendyId): PartKey => partKey(["board-layout", tendy]);
// A null base means the saved layout is still available for undo.
const following = struct({
  component: text,
  base: nullable(text),
  saved: text,
});
const refused = (why: string): BoardLayout => ({ kind: "refused", why });

type Saved = Extract<Described, { kind: "described" }>;
type Applied = { readonly template: string; readonly shown: Described | null };

export const layouts = (
  { writer, template, place, touched, unread, describer }: DescriptionsOptions,
  savedIn: (doc: Doc, tendy: TendyId) => Described,
) => {
  const applied = new WeakMap<Saved, Applied>();
  const marks = new WeakMap<Saved, string>();
  const markOf = (saved: Saved) => {
    const mark = marks.get(saved);
    if (mark !== undefined) return mark;
    const key = shownKey(saved.text);
    marks.set(saved, key);
    return key;
  };

  const withNotes = (saved: Saved, next: string): Described | null => {
    const cached = applied.get(saved);
    if (cached?.template === next) return cached.shown;
    const shown =
      unread(next).length === 0 ? notesOn(describer, saved.text, next) : null;
    applied.set(saved, { template: next, shown });
    return shown;
  };
  const sourceOf = (doc: Doc, tendy: TendyId, saved: Saved) => {
    const raw = doc.part(layoutKey(tendy));
    if (raw === null) return null;
    const read = decodeWith(following, raw);
    if (read.kind !== "decoded" || read.value.saved !== markOf(saved))
      return null;
    const here = place(tendy);
    return here.kind === "here" &&
      read.value.component === here.starter.template.id
      ? read.value
      : null;
  };
  const shown = (doc: Doc, tendy: TendyId): Described => {
    const saved = savedIn(doc, tendy);
    if (saved.kind === "none") {
      const next = template(tendy);
      return next === null
        ? saved
        : { kind: "described", text: next, kit: describer.kit };
    }
    const source = sourceOf(doc, tendy, saved);
    if (source === null) return saved;
    const next = template(tendy);
    if (next === null || source.base === shownKey(next)) return saved;
    return withNotes(saved, next) ?? saved;
  };
  const written = (
    doc: Doc,
    tendy: TendyId,
    after: Described,
    change: Describing,
  ): readonly [PartKey, Json] => {
    const key = layoutKey(tendy);
    const here = place(tendy);
    const next = template(tendy);
    if (here.kind !== "here" || next === null || after.kind !== "described")
      return [key, null];
    const before = savedIn(doc, tendy);
    const source = before.kind === "none" ? null : sourceOf(doc, tendy, before);
    const follows =
      before.kind === "none" ||
      before.text === next ||
      (source !== null &&
        (source.base === shownKey(next) || withNotes(before, next) !== null));
    if (after.text !== next && (change.kind === "statements" || !follows))
      return [key, null];
    return [
      key,
      {
        component: here.starter.template.id,
        saved: shownKey(after.text),
        base: shownKey(next),
      },
    ];
  };
  const inspect = (doc: Doc, tendy: TendyId): BoardLayout => {
    const here = place(tendy);
    const next = template(tendy);
    if (here.kind !== "here" || next === null)
      return refused("This garden has no toolkit layout available.");
    const component = here.starter.template.id;
    const saved = savedIn(doc, tendy);
    if (saved.kind === "none") return { kind: "current", component };
    const active = sourceOf(doc, tendy, saved);
    if (active?.base === shownKey(next)) return { kind: "current", component };
    if (withNotes(saved, next) === null)
      return refused(
        "The toolkit layout could not be combined with the saved notes. Your board is unchanged.",
      );
    if (active !== null && active.base !== null)
      return { kind: "current", component };
    const kind = active === null ? "saved" : "following";
    return {
      kind,
      component,
      choice: shownKey(JSON.stringify([tendy, component, kind, next, saved])),
    };
  };
  const layout = async ({
    tendy,
    choice,
  }: LayoutRequest): Promise<BoardLayout> => {
    if (choice === null) return inspect(writer.doc(), tendy);
    const result = { changed: false };
    try {
      await writer.commit((doc) => {
        const offer = inspect(doc, tendy);
        const saved = savedIn(doc, tendy);
        if (
          !("choice" in offer) ||
          offer.choice !== choice ||
          saved.kind !== "described"
        )
          return new Map();
        result.changed = true;
        return new Map([
          [
            layoutKey(tendy),
            offer.kind === "saved"
              ? {
                  component: offer.component,
                  saved: markOf(saved),
                  base: null,
                }
              : null,
          ],
        ]);
      });
    } catch (error) {
      return refused(`Could not change this layout. ${thrownWords(error)}`);
    }
    if (!result.changed)
      return refused(
        "The board or its toolkit changed. Check the layout again.",
      );
    touched();
    return inspect(writer.doc(), tendy);
  };
  return { shown, written, layout };
};
