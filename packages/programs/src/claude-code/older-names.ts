import type { Clock } from "../../../world/src/index";
import type { Delivery } from "../index";
import type { Handed } from "./project/handing";
import { commandsAnswer, translate } from "./translate";

/** How long a start waits to hear which commands there are, before it goes on without the older names. */
export const NAMES_WITHIN_MS = 5_000;

const FIRST_WORD = /^\S+/;

/** Lets a message start a project's command by the name Claude Code itself gives it, where nothing else goes by that name. */
export const olderNames = (
  said: AsyncIterable<string>,
  renames: Handed["renames"],
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
) => {
  let names: ReadonlySet<string> = new Set();
  const heard = Promise.withResolvers<void>();
  const waited = clock.setTimeout(heard.resolve, NAMES_WITHIN_MS);
  const known = heard.promise.then(() => clock.clearTimeout(waited));

  const lines = async function* (): AsyncGenerator<string> {
    try {
      for await (const line of said) {
        const answer = commandsAnswer(line);
        for (const event of answer ?? translate(line))
          if (event.kind === "commands")
            names = new Set(event.commands.map(({ name }) => `/${name}`));
        if (answer !== null) heard.resolve();
        yield line;
      }
    } finally {
      heard.resolve();
    }
  };

  const spelled = (delivery: Delivery): Delivery => {
    const was = FIRST_WORD.exec(delivery.text)?.[0] ?? "";
    const now = renames.get(was);
    return now === undefined || names.has(was) || !names.has(now)
      ? delivery
      : { ...delivery, text: `${now}${delivery.text.slice(was.length)}` };
  };

  return { lines: lines(), known, spelled };
};
