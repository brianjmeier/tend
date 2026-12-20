export type Fields = { readonly [key: string]: unknown };

export const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const fieldsOf = (value: unknown): Fields =>
  isFields(value) ? value : {};

export const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

export const textOf = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

export const filledTextOf = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

export const countOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;

export const numberOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

export const parsed = (line: string): Fields | null => {
  try {
    const value: unknown = JSON.parse(line);
    return isFields(value) ? value : null;
  } catch {
    return null;
  }
};
