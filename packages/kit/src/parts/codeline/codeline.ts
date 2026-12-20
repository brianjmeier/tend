import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./codeline.signature";

export const CodeLine = part({
  name: "CodeLine",
  description:
    "A line of code shown whole, and a press under its word that copies it to the clipboard. Copying is the page's own; its Tendy is told nothing.",
  props: z.object({ code: words, word: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [CodeLine("bun run relay --port 8443 --public https://relay.example", "Copy the line"), CodeLine("bun run rollback:local", "Copy it")])',
    narrow: true,
  },
});
