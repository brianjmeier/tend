import { dict, list, struct, text } from "./decode";
import { subject, type Subject } from "./view";

export type Filter = {
  readonly text: string;
  readonly clauses: Readonly<Record<string, readonly string[]>>;
  readonly options: Readonly<Record<string, string>>;
};

export const filter = struct<Filter>({
  text,
  clauses: dict(text, list(text)),
  options: dict(text, text),
});

export type BoardFilter = { readonly board: Subject; readonly filter: Filter };

export const boardFilter = struct<BoardFilter>({ board: subject, filter });
