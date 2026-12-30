import { message, variants, type MessageOf } from "./message";
import { json, list, nullable, struct, text, whole } from "./decode";
import { hand } from "./answer";
import { SayId, TendyId } from "./ids";
import { fileFacts } from "./files";
import { mailAbout } from "./comments";
import { row, called, toolInput, transcriptPage } from "./transcript";

export type OpenItem = MessageOf<typeof openItem>;
export const openItem = variants({
  message: { item: text, words: text },
  thinking: { item: text, words: text },
  tool: { item: text, tool: text, called, input: toolInput, output: text },
});

export type Grown = MessageOf<typeof grown>;
export const grown = variants({
  words: { text },
  input: { input: json },
  output: { text },
  replaced: { text },
  called: { called },
});

export const grownInto = (open: OpenItem, grown: Grown): OpenItem => {
  if (open.kind !== "tool" && grown.kind === "words")
    return { ...open, words: open.words + grown.text };
  if (open.kind !== "tool") return open;
  if (grown.kind === "input")
    return { ...open, input: { kind: "said", input: grown.input } };
  if (grown.kind === "output")
    return { ...open, output: open.output + grown.text };
  if (grown.kind === "replaced") return { ...open, output: grown.text };
  if (grown.kind === "called") return { ...open, called: grown.called };
  return open;
};

export type SayWaits = MessageOf<typeof sayWaits>;
export const sayWaits = variants({
  queued: {},
  steering: {},
  held: { waitsFor: text },
  fyi: {},
});

export type QueuedSay = MessageOf<typeof queuedSay>;
export const queuedSay = message({
  id: SayId,
  from: hand,
  words: text,
  about: mailAbout,
  files: list(fileFacts),
  pointed: list(text),
  waits: sayWaits,
});

const PARKED = "parked-";

export const parkedSayId = (id: SayId): SayId =>
  SayId.spelled(`${PARKED}${id}`);

export const isParkedSay = ({ id }: QueuedSay): boolean =>
  id.startsWith(PARKED);

export type LiveChange = MessageOf<typeof liveChange>;
export const liveChange = variants({
  row: { row },
  opened: { open: openItem },
  grew: { item: text, grown },
  closed: { item: text },
  interrupted: {},
  queued: { queued: list(queuedSay) },
});

export type LiveLine = MessageOf<typeof liveLine>;
export const liveLine = variants({
  stand: {
    epoch: text,
    n: whole,
    page: transcriptPage,
    open: list(openItem),
    queued: list(queuedSay),
  },
  change: { n: whole, change: liveChange },
});

export type Since = { readonly epoch: string; readonly n: number };

export const since = struct<Since>({ epoch: text, n: whole });

export type LiveAsk = { readonly tendy: TendyId; readonly since: Since | null };

export const liveAsk = struct<LiveAsk>({
  tendy: TendyId,
  since: nullable(since),
});

export const liveLines = list(liveLine);

export const LIVE_PREVIEW_BYTES = 8 * 1024;
