import type { Output } from "../../../packages/world/src/index";

export type Refused = { readonly kind: "refused"; readonly why: string };

export type Found<T> = { readonly kind: "found"; readonly value: T } | Refused;

export const refused = (why: string): Refused => ({ kind: "refused", why });

export const jsonOf = <T>(output: Output, what: string): Found<T> => {
  try {
    return {
      kind: "found",
      value: JSON.parse(new TextDecoder().decode(output.stdout)) as T,
    };
  } catch {
    return refused(`${what} is not JSON`);
  }
};
