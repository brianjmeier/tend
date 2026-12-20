import { fieldsOf, parsed, textOf } from "./fields";
import { WindowName, providerReason, type ModelRefusal } from "./index";

export type SpentSign = { readonly status: number; readonly says: string };

export type SpentSigns = () => readonly SpentSign[];

const BUDGET = WindowName.spelled("budget");

const holdsStatus = (error: string, status: number): boolean =>
  new RegExp(`(?<![\\d.])${status}(?![\\d.])`).test(error);

const signed = (sign: SpentSign, error: string): boolean =>
  holdsStatus(error, sign.status) &&
  error.toLowerCase().includes(sign.says.toLowerCase());

const providerMessage = (error: string): string => {
  const at = error.indexOf("{");
  const body = at < 0 ? null : parsed(error.slice(at));
  const message =
    body === null
      ? null
      : (textOf(fieldsOf(body.error).message) ?? textOf(body.message));
  return message ?? error.replace(/^\d{3}:?\s*/, "");
};

export const spentBy = (
  signs: readonly SpentSign[],
  error: string,
): ModelRefusal | null =>
  signs.some((sign) => signed(sign, error))
    ? {
        kind: "spent",
        window: BUDGET,
        resets: null,
        reason: providerReason(providerMessage(error)),
      }
    : null;

export const NO_SIGNS: SpentSigns = () => [];
