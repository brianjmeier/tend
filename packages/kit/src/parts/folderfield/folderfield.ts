import { z } from "zod/v4"

import { Do } from "../../language"
import { part, words } from "../../part"
import { SIGNED } from "./folderfield.signature"

export const FolderField = part({
  name: "FolderField",
  description: "A folder, by its path, or nothing for none yet. Choosing one is the page's own: the press hands it the name the description gave.",
  props: z.object({ name: words, path: z.string(), does: Do.ref }),
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [FolderField("Where code lives on the Mac", "~/work/shop", @Do("Use the folder the person chose as where code lives on the Mac.")), FolderField("Your folder of toolkits", "", @Do("Use the folder the person chose as their folder of toolkits."))])', narrow: true },
})
