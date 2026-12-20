export const inStack = (...parts: readonly string[]): string =>
  `root = Stack("stack", [${parts.join(", ")}])`;
