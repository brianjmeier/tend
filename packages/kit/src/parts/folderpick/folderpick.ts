import { z } from "zod/v4";

import { Do } from "../../language";
import { namedBy, part, sets, words } from "../../part";
import { SIGNED } from "./folderpick.signature";

export const TAKES = ["folder", "repository"] as const;

export const FolderPick = part({
  name: "FolderPick",
  description:
    "A folder, or a repository, to choose by its path, under its name, or nothing for none yet. Browse opens the folders of the machine the page is on; the path taken is handed on.",
  props: z.object({
    name: words,
    path: z.string(),
    takes: z.enum(TAKES),
    does: Do.ref,
  }),
  controls: { does: sets(namedBy("name"), "words") },
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [FolderPick("Your folder", "/Users/reed/work/shop", "folder", @Do("Use the folder the person chose as their own folder.")), FolderPick("Repository", "", "repository", @Do("Check the garden\'s code out of the repository the person chose."))])',
    narrow: true,
  },
});
