import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./markdown.signature";

export const Markdown = part({
  name: "Markdown",
  description:
    "Markdown text drawn as the page draws it: headings, lists, tables, links and code. A Sheet can hold it to show a long page of instructions.",
  props: z.object({ text: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [Markdown("## Run a relay\\n\\nA relay lets the phone reach this daemon from anywhere. #479 added it.\\n\\n1. Pick a machine the phone reaches over HTTPS.\\n2. Start it with `bun run relay --port 8443`.\\n3. Write its address in **The relay\'s address**.\\n\\n```sh\\nbun run relay --port 8443\\n```")])',
    narrow: true,
  },
});
