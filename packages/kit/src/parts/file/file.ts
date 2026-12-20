import { z } from "zod/v4";

import { Do } from "../../language";
import { part, shown, words } from "../../part";
import { SIGNED } from "./file.signature";

export const FilePart = part({
  name: "File",
  description:
    "A file by its path, its size and a line about it, with Look and Keep a copy as presses.",
  props: z.object({
    path: words,
    size: words,
    says: words,
    look: Do.ref,
    keep: Do.ref,
  }),
  controls: { look: shown("Look"), keep: shown("Keep a copy") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [File("migrations/0412_tax_lines.sql", "42 lines", "The new table. Nothing runs it yet.", @Do("Show the person migrations/0412_tax_lines.sql in full."), @Do("Save a copy of migrations/0412_tax_lines.sql to the person’s Downloads folder."))])',
    narrow: true,
  },
});
