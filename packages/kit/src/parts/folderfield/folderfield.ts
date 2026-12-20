import { z } from "zod/v4";

import { Do } from "../../language";
import { part, shown, words } from "../../part";
import { SIGNED } from "./folderfield.signature";

export const FolderField = part({
  name: "FolderField",
  description:
    "A folder, by its path, or nothing for none yet. Choosing one is the page's own: the press hands it the name the description gave.",
  props: z.object({ name: words, path: z.string(), does: Do.ref }),
  controls: { does: shown("Choose a folder") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [FolderField("Where code lives on this machine", "~/work/shop", @Do("Use the folder the person chose as where code lives on this machine.")), FolderField("Your folder of toolkits", "", @Do("Use the folder the person chose as their folder of toolkits."))])',
    narrow: true,
  },
});
