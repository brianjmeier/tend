import { message, type MessageOf } from "./message";
import { dict, list, struct, text } from "./decode";
import { subject, type Subject } from "./view";

export type Filter = MessageOf<typeof filter>;
export const filter = message({
  text,
  clauses: dict(text, list(text)),
  options: dict(text, text),
});

export type BoardFilter = { readonly board: Subject; readonly filter: Filter };

export const boardFilter = struct<BoardFilter>({ board: subject, filter });
