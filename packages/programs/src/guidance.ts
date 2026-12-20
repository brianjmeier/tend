export type Guidance = { readonly items: readonly string[] };

export const renderGuidance = (guidance: Guidance, toolsAt: string): string =>
  [...guidance.items, `Tend's tools are at ${toolsAt}.`].join("\n\n") + "\n";
