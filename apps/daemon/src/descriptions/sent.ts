import {
  ABOUT_NOTHING,
  type Answer,
  type CardsSent,
  type Hand,
  type Mailing,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { doneAll, refused } from "../../../../packages/tend/src/answers";
import { sentCardsWords } from "../../../../packages/tend/src/describe";
import { notOnRoster } from "../../../../packages/tend/src/holding";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import { SENT_BY_ITS_TENDY } from "../../../../packages/tend/src/tend";
import type { Descriptions } from "./index";

export type SentOptions = {
  readonly get: (tendy: TendyId) => RosterEntry | null;
  /** Why this Tendy may not write on that board now, or null when it may. */
  readonly refusing: (by: TendyId, to: TendyId) => Answer | null;
  readonly take: Descriptions["take"];
  readonly mail: (by: Hand, letter: Mailing) => Promise<Answer>;
};

/** Puts cards another Tendy sent on a board here, then mails their new owner why. */
export const takesSentCards =
  ({ get, refusing, take, mail }: SentOptions) =>
  async (by: Hand, { to, words, cards }: CardsSent): Promise<Answer> => {
    if (by.kind !== "tendy") return refused("denied", SENT_BY_ITS_TENDY);
    const sender = get(by.tendy);
    if (sender === null) return refused("denied", notOnRoster(by.tendy));
    const from = sender.name;
    const taken = await take(to, { by: by.tendy, from }, cards, () =>
      refusing(by.tendy, to),
    );
    if (taken.kind === "refused") return taken.answer;
    const mailed = await mail(by, {
      to,
      from,
      body: sentCardsWords(from, words, taken.cards),
      key: null,
      about: ABOUT_NOTHING,
    });
    return mailed.kind === "refused"
      ? doneAll({
          landed: taken.cards.map((card) => card.name),
          work: `The cards are on ${get(to)?.name ?? to}'s board, but the mail that says why was not delivered (${mailed.refusal.why}): send it with messages.mail`,
        })
      : mailed;
  };
