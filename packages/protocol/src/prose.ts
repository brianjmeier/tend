const joinedWith =
  (last: string) =>
  (each: readonly string[]): string =>
    each.length < 2
      ? each.join("")
      : `${each.slice(0, -1).join(", ")} ${last} ${each.at(-1)}`;

export const andJoined = joinedWith("and");

export const orJoined = joinedWith("or");
