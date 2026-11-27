import { z } from "zod/v4"

import { holdsOnly, part, words } from "../../part"
import { Press } from "../press/press"
import { SIGNED } from "./sourcemark.signature"

export const SourceMark = part({
  name: "SourceMark",
  description: "Where a value comes from, in words, and beside it at most one Press that sends the value back to where it would come from otherwise.",
  props: z.object({ from: words, children: holdsOnly(Press) }),
  controls: {},
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [SourceMark("chosen here", [Press("Use the default", "undo", @Do("Use the default theme again, in place of the one chosen here."))]), SourceMark("from Home", [Press("Use what is above", "undo", @Do("Use the theme Home has, in place of this garden\'s own."))]), SourceMark("default", [])])', narrow: true },
})
