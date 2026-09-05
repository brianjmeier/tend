/** Joins the class names that are set; false/undefined/null fall away. */
export const cx = (
  ...parts: ReadonlyArray<string | false | null | undefined>
): string => parts.filter(Boolean).join(" ")
