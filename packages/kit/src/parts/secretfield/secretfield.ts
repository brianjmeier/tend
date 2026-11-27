import { z } from "zod/v4"

import { Do } from "../../language"
import { namedBy, sets, part, words } from "../../part"
import { SIGNED } from "./secretfield.signature"

export const SecretField = part({
  name: "SecretField",
  description: "A secret to set, such as a key. It says whether one is kept and never shows it back; a new one is typed in a hidden box and handed on when saved.",
  props: z.object({ name: words, kept: z.boolean(), does: Do.ref }),
  controls: { does: sets(namedBy("name"), "secret") },
  signed: SIGNED,
  sample: { text: 'root = Stack("stack", [SecretField("Key for Codex", true, @Do("Keep the new key for Codex the person typed, in place of the old one.")), SecretField("Key for Pi", false, @Do("Keep the key for Pi the person typed."))])', narrow: false },
})
