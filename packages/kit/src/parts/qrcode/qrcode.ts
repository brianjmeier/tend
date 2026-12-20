import { z } from "zod/v4";

import { part, words } from "../../part";
import { SIGNED } from "./qrcode.signature";

export const QrCode = part({
  name: "QrCode",
  description:
    "A text drawn as a code to scan with a phone, named by its label. A text too long for a code says so in its place.",
  props: z.object({ text: words, label: words }),
  controls: {},
  signed: SIGNED,
  sample: {
    text: 'root = Stack("stack", [QrCode("tend://pair?relay=https%3A%2F%2Frelay.example&code=K7Q2-9XMB", "The pairing code, to scan with the phone")])',
    narrow: false,
  },
});
