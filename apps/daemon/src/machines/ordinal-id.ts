/** Wire identifiers use JavaScript's stable code-unit order, never locale collation. */
export const compareOrdinalIds = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0
