import { list, nullable, refined, struct, text, whole } from "./decode";
import { message, type MessageOf } from "./message";
import { CallId, TendyId } from "./ids";
import { placeable } from "./plugins";

export const SAVE_REVIEW = "saving.review";
export const saveKey = (tendy: TendyId) => `pending-${tendy}`;
export const MAX_SAVE_BYTES = 256 * 1024;

export type SaveEdit = {
  readonly path: string;
  readonly before: string | null;
  readonly after: string;
};
const line = (limit: number) =>
  refined(text, (value) =>
    !/[\p{L}\p{N}]/u.test(value) ||
    /[\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/.test(value) ||
    value.length > limit
      ? `Write one line in plain language, up to ${limit} characters.`
      : null,
  );

export const saveExplanation = refined(
  message({
    title: line(90),
    why: line(240),
    before: line(220),
    after: line(220),
  }),
  ({ before, after }) =>
    before.trim() === after.trim()
      ? "Explain what changes between before and after."
      : null,
);

export type SaveDraft = {
  readonly explanation: MessageOf<typeof saveExplanation>;
  readonly folder: string;
  readonly revision: string;
  readonly edits: readonly SaveEdit[];
};
export type SaveReview = SaveDraft & {
  readonly approval: string;
  readonly machine: string;
};

const edit = struct<SaveEdit>({
  path: text,
  before: nullable(text),
  after: text,
});
const fields = {
  folder: text,
  revision: text,
  explanation: saveExplanation,
  edits: list(edit),
};
export const saveDraft = struct<SaveDraft>(fields);
export const saveReview = struct<SaveReview>({
  ...fields,
  approval: text,
  machine: text,
});

export type SaveAsked = { readonly ask: CallId; readonly version: number };
const asked = { ask: CallId, version: whole };
export const saveAsked = struct<SaveAsked>(asked);
export const saveFrom = struct<SaveAsked & { readonly tendy: TendyId }>({
  ...asked,
  tendy: TendyId,
});
export const saveDecided = struct<
  SaveAsked & { readonly approval: string | null }
>({ ...asked, approval: nullable(text) });

export const savePaths = (paths: readonly string[]): boolean =>
  paths.length > 0 &&
  paths.length <= 64 &&
  new Set(paths.map((path) => path.toLowerCase())).size === paths.length &&
  paths.every(
    (path) =>
      placeable(path) &&
      path.length <= 400 &&
      path
        .split("/")
        .every(
          (part) =>
            /^[a-zA-Z0-9_@-][a-zA-Z0-9_@. -]*$/.test(part) &&
            !part.endsWith(" ") &&
            !part.endsWith(".") &&
            !["node_modules", "target", "dist"].includes(part.toLowerCase()),
        ),
  );
