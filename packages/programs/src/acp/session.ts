import { fieldsOf, filledTextOf, type Fields } from "../fields";
import type { LaunchRefusal } from "../index";
import { missing } from "../launch-refusals";
import type { Answered } from "../rpc";

export const CLIENT = { name: "tend", version: "0.1.0" };

export type Opened =
  { readonly kind: "opened"; readonly conversation: string } | LaunchRefusal;

export type Got =
  | { readonly kind: "got"; readonly result: Fields }
  | { readonly kind: "refused"; readonly why: string }
  | LaunchRefusal;

export const got = (who: string, doing: string, answered: Answered): Got => {
  if (answered.kind === "gone")
    return missing(`${who} ended before it would ${doing}`);
  if (answered.kind === "error") return { kind: "refused", why: answered.why };
  return { kind: "got", result: answered.result };
};

export const versionOf = (initialized: Fields): string | null =>
  filledTextOf(fieldsOf(initialized.agentInfo).version);
