import {
  letterFromWords,
  type Address,
  type Kept,
  type KeptName,
  type LetterFrom,
  type TendyId,
  type WaitingCall,
} from "../../protocol/src/index";
import { HOME_NAME, homeOf, shownNameOf, type Data } from "./index";

type Named = { readonly to: string; readonly from: string };

export const settingWords = (to: string): string => `A setting for ${to}`;

const WORDS: { readonly [N in KeptName]: (named: Named) => string } = {
  "settings.write": ({ to }) => settingWords(to),
  "boards.propose": ({ to }) => `A change proposed to ${to}'s board`,
  "boards.drop": ({ to }) => `A proposal dropped from ${to}'s board`,
  "boards.keep": ({ to }) => `A proposal kept on ${to}'s board`,
  "tendies.begin": ({ to }) => `Begin ${to}`,
  "tendies.card": ({ to }) => `A card for ${to}`,
  "tendies.takeCards": ({ to, from }) => `Cards from ${from} to ${to}`,
  "tendies.end": ({ to }) => `End ${to}`,
  "tendies.say": ({ to }) => `Words to ${to}`,
  "overlay.say": ({ to }) => `Words to ${to}`,
  "phone.say": ({ to }) => `Words to ${to}`,
  "tendies.takeRole": ({ to }) => `A new role for ${to}`,
  "tendies.rename": ({ to }) => `Rename ${to}`,
  "tendies.move": ({ to }) => `Ask to move ${to} to another garden`,
  "tendies.answerMove": ({ to }) => `Answer the move asked of ${to}`,
  "tendies.order": ({ to }) => `Place ${to} among the Tendies beside it`,
  "tendies.snooze": ({ to }) => `Snooze or wake ${to}`,
  "tendies.pin": ({ to }) => `Pin ${to} to a fallback pool`,
  "tendies.unpin": ({ to }) => `Unpin ${to}`,
  "asks.answer": ({ to }) => `An answer to ${to}'s ask`,
  "asks.dismiss": ({ to }) => `Clearing ${to}'s ask`,
  "comments.send": ({ to }) => `Comments to ${to}`,
  "comments.reply": ({ to }) => `A reply on a comment to ${to}`,
  "comments.resolve": ({ to }) => `Resolve or reopen a comment to ${to}`,
  "comments.delete": ({ to }) => `Delete a comment to ${to}`,
  "comments.clear": ({ to }) => `Clear the resolved comments to ${to}`,
  "mail.deliver": ({ to, from }) => `Mail from ${from} to ${to}`,
};

const A_TENDY = "a Tendy";

export const isWaiting = (call: WaitingCall): boolean => call.refused === null;

export const isAboutTendy = (call: WaitingCall, tendy: TendyId): boolean =>
  call.about.kind === "tendy" && call.about.tendy === tendy;

/** Whether a begin of this draft waits for a link, which the line about its waiting calls says. */
export const beginWaits = (
  data: Pick<Data, "waiting">,
  tendy: TendyId,
): boolean =>
  data.waiting.some(
    (call) =>
      call.procedure === "tendies.begin" &&
      isWaiting(call) &&
      isAboutTendy(call, tendy),
  );

export const isAboutKept = (
  call: WaitingCall,
  what: Kept,
  id: string,
): boolean =>
  call.about.kind === "kept" &&
  call.about.what === what &&
  call.about.id === id;

export const tendyOfCall = (data: Data, call: WaitingCall): TendyId | null => {
  const about: Address = call.about;
  if (about.kind === "tendy") return about.tendy;
  if (about.kind !== "kept") return null;
  if (about.what === "ask")
    return data.asks.find((ask) => ask.id === about.id)?.from ?? null;
  if (about.what === "thread")
    return data.threads.find((thread) => thread.id === about.id)?.tendy ?? null;
  return null;
};

export const nameIn = (data: Data, tendy: TendyId): string => {
  if (homeOf(data)?.id === tendy) return HOME_NAME;
  const named = data.tendies.find((each) => each.id === tendy);
  return named === undefined ? A_TENDY : shownNameOf(data, named);
};

const toOf = (data: Data, call: WaitingCall): string => {
  if (call.about.kind === "daemon") return HOME_NAME;
  const tendy = tendyOfCall(data, call);
  return tendy === null ? A_TENDY : nameIn(data, tendy);
};

const fromOf = (data: Data, from: LetterFrom): string =>
  letterFromWords(from, {
    person: "you",
    tendy: (tendy) => nameIn(data, tendy),
  });

export const waitingWords = (data: Data, call: WaitingCall): string =>
  WORDS[call.procedure]({
    to: toOf(data, call),
    from: fromOf(data, call.from),
  });

export const procedureWords = (procedure: KeptName, to: string): string =>
  WORDS[procedure]({ to, from: "you" });

export const waitsWords = (what: string, machine: string): string =>
  `${what} waits for the link to ${machine}`;
