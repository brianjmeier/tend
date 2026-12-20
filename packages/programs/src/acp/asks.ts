import type { Fields } from "../fields";
import { askedId, nothingToPick, type AskAnswer, type Asked } from "../index";

export type Raised<S> = { readonly asked: Asked; readonly spelling: S };

export type SpelledReply =
  | { readonly kind: "reply"; readonly rpc: unknown; readonly result: Fields }
  | { readonly kind: "refuse"; readonly rpc: unknown; readonly why: string }
  | { readonly kind: "invalid"; readonly why: string };

export type Spellings<S> = {
  fromPermission(id: unknown, params: Fields): Raised<S> | null;
  fromRequest(id: unknown, method: string, params: Fields): Raised<S> | null;
  unshown(id: unknown, method: string): Raised<S>;
  reply(spelling: S, answer: AskAnswer): SpelledReply;
  cancel(spelling: S): SpelledReply;
};

export type Unshown = {
  readonly kind: "unshown";
  readonly rpc: unknown;
  readonly method: string;
};

const unshownTitle = (who: string, method: string): string =>
  `${who} raised "${method}", which Tend cannot show. Dismiss it here; ${who} hears that you declined.`;

const declinedUnshown = (method: string): string =>
  `The person declined ${method}, which Tend could not show them.`;

export const unshownRaised = (
  who: string,
  id: unknown,
  method: string,
): Raised<Unshown> => ({
  asked: nothingToPick(askedId(String(id)), unshownTitle(who, method)),
  spelling: { kind: "unshown", rpc: id, method },
});

export const refusedUnshown = (spelling: Unshown): SpelledReply => ({
  kind: "refuse",
  rpc: spelling.rpc,
  why: declinedUnshown(spelling.method),
});

export const onlyUnshown = (who: string): Spellings<Unshown> => ({
  fromPermission: () => null,
  fromRequest: () => null,
  unshown: (id, method) => unshownRaised(who, id, method),
  reply: refusedUnshown,
  cancel: refusedUnshown,
});
