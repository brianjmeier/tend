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
const layoutKeys = new Map<TendyId, PartKey>();
const layoutKey = (tendy: TendyId): PartKey => {
  let key = layoutKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["board-layout", tendy]);
    if (layoutKeys.size > 4096) layoutKeys.clear();
    layoutKeys.set(tendy, key);
  }
  return key;
};
// A null base means the saved layout is still available for undo.
const following = struct({
  component: text,
  base: nullable(text),
  saved: text,
});
const refused = (why: string): BoardLayout => ({ kind: "refused", why });

type Saved = Extract<Described, { kind: "described" }>;
type Applied = { readonly template: string; readonly shown: Described | null };
type Installed = { readonly component: string; readonly next: string };

export const layouts = (
  { writer, template, place, touched, unread, describer }: DescriptionsOptions,
  savedIn: (doc: Doc, tendy: TendyId) => Described,
) => {
  const applied = new WeakMap<Saved, Applied>();
  const marks = new WeakMap<Saved, string>();
  const templateDescribed = new Map<string, Saved>();
  const describedFromTemplate = (text: string): Saved => {
    let cached = templateDescribed.get(text);
    if (cached === undefined) {
      cached = { kind: "described", text, kit: describer.kit };
      if (templateDescribed.size > 512) templateDescribed.clear();
      templateDescribed.set(text, cached);
    }
    return cached;
  };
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
  const installed = (tendy: TendyId): Installed | null => {
    const here = place(tendy);
    const next = template(tendy);
    return here.kind === "here" && next !== null
      ? { component: here.starter.template.id, next }
      : null;
  };
  const sourceOf = (
    doc: Doc,
    tendy: TendyId,
    saved: Saved,
    component: string,
  ) => {
    const raw = doc.part(layoutKey(tendy));
    if (raw === null) return null;
    const read = decodeWith(following, raw);
    return read.kind === "decoded" &&
      read.value.saved === markOf(saved) &&
      read.value.component === component
      ? read.value
      : null;
  };
  const shown = (doc: Doc, tendy: TendyId): Described => {
    const saved = savedIn(doc, tendy);
    if (saved.kind === "none") {
      const next = template(tendy);
      return next === null ? saved : describedFromTemplate(next);
    }
    if (doc.part(layoutKey(tendy)) === null) return saved;
    const at = installed(tendy);
    if (at === null) return saved;
    const source = sourceOf(doc, tendy, saved, at.component);
    if (source === null || source.base === shownKey(at.next)) return saved;
    return withNotes(saved, at.next) ?? saved;
  };
  const written = (
    doc: Doc,
    tendy: TendyId,
    after: Described,
    change: Describing,
  ): readonly [PartKey, Json] => {
    const key = layoutKey(tendy);
    const at = installed(tendy);
    if (at === null || after.kind !== "described") return [key, null];
    const { component, next } = at;
    const before = savedIn(doc, tendy);
    const source =
      before.kind === "none" ? null : sourceOf(doc, tendy, before, component);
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
        component,
        saved: shownKey(after.text),
        base: shownKey(next),
      },
    ];
  };
  const inspect = (doc: Doc, tendy: TendyId): BoardLayout => {
    const at = installed(tendy);
    if (at === null)
      return refused("This garden has no toolkit layout available.");
    const { component, next } = at;
    const saved = savedIn(doc, tendy);
    if (saved.kind === "none") return { kind: "current", component };
    const active = sourceOf(doc, tendy, saved, component);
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
