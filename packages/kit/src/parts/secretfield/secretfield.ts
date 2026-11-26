import { z } from "zod/v4"

import { Do } from "../../do"
import { part, words } from "../../part"
import { SIGNED } from "./secretfield.signature"

export const SecretField = part({
  name: "SecretField",
  description: "A secret to set, such as a key. It says whether one is kept and never shows it back; a new one is typed in a hidden box and handed on when saved.",
  props: z.object({ name: words, kept: z.boolean(), does: Do.ref }),
  holds: "none",
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [SecretField("Key for Codex", true, @Do("codex-key")), SecretField("Key for Pi", false, @Do("pi-key"))])', narrow: false },
})
