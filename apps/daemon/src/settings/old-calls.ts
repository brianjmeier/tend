/** What a call is named now that a role, a Tendy or a kept value may still name as it was. */
export const RENAMED_TOOLKITS = [
  {
    from: "review-loop",
    to: "build-and-land",
    was: "Review loop",
    now: "Build and land",
  },
] as const;

const renamedCall = (name: string): string | null => {
  for (const one of RENAMED_TOOLKITS)
    for (const between of [".", "_"])
      if (name.startsWith(`${one.from}${between}`))
        return `${one.to}${name.slice(one.from.length)}`;
  return null;
};

// Tools a release took away, by the name a role or a call may still have.
const GONE_TOOLS: Readonly<Record<string, string>> = {
  "computer.screen": "computer.windows and computer.look",
  "computer.move": "computer.windows and computer.look",
};

export const unknownCallWords = (name: string, words: string): string => {
  if (Object.hasOwn(GONE_TOOLS, name))
    return `${words}: use ${GONE_TOOLS[name]} in its place`;
  const now = renamedCall(name);
  if (now === null) return words;
  const was = RENAMED_TOOLKITS.find((one) => now.startsWith(one.to))!;
  return `${words}: ${was.from} is now ${was.to}, so call ${now}`;
};
