import {
  json,
  list,
  nullable,
  struct,
  text,
  union,
  whole,
  type Json,
} from "./decode";
import { hand, type Hand } from "./answer";
import { SayId, TendyId } from "./ids";
import { fileFacts, type FileFacts } from "./files";
import { mailAbout, type MailAbout } from "./comments";
import {
  row,
  called,
  toolInput,
  transcriptPage,
  type Row,
  type Called,
  type ToolInput,
  type TranscriptPage,
} from "./transcript";

export type OpenItem =
  | { readonly kind: "message"; readonly item: string; readonly words: string }
  | { readonly kind: "thinking"; readonly item: string; readonly words: string }
  | {
      readonly kind: "tool";
      readonly item: string;
      readonly tool: string;
      readonly called: Called;
      readonly input: ToolInput;
      readonly output: string;
    };

export const openItem = union<OpenItem>({
  message: { item: text, words: text },
  thinking: { item: text, words: text },
  tool: { item: text, tool: text, called, input: toolInput, output: text },
});

export type Grown =
  | { readonly kind: "words"; readonly text: string }
  | { readonly kind: "input"; readonly input: Json }
  | { readonly kind: "output"; readonly text: string }
  | { readonly kind: "replaced"; readonly text: string }
  | { readonly kind: "called"; readonly called: Called };

export const grown = union<Grown>({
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

export type SayWaits =
  | { readonly kind: "queued" }
  | { readonly kind: "steering" }
  | { readonly kind: "held"; readonly waitsFor: string }
  | { readonly kind: "fyi" };

export const sayWaits = union<SayWaits>({
  queued: {},
  steering: {},
  held: { waitsFor: text },
  fyi: {},
});

export type QueuedSay = {
  readonly id: SayId;
  readonly from: Hand;
  readonly words: string;
  readonly about: MailAbout;
  readonly files: readonly FileFacts[];
  readonly pointed: readonly string[];
  readonly waits: SayWaits;
};

export const queuedSay = struct<QueuedSay>({
  id: SayId,
  from: hand,
  words: text,
  about: mailAbout,
  files: list(fileFacts),
  pointed: list(text),
  waits: sayWaits,
});

export type LiveChange =
  | { readonly kind: "row"; readonly row: Row }
  | { readonly kind: "opened"; readonly open: OpenItem }
  | { readonly kind: "grew"; readonly item: string; readonly grown: Grown }
  | { readonly kind: "closed"; readonly item: string }
  | { readonly kind: "interrupted" }
  | { readonly kind: "queued"; readonly queued: readonly QueuedSay[] };

export const liveChange = union<LiveChange>({
  row: { row },
  opened: { open: openItem },
  grew: { item: text, grown },
  closed: { item: text },
  interrupted: {},
  queued: { queued: list(queuedSay) },
});

export type LiveLine =
  | {
      readonly kind: "stand";
      readonly epoch: string;
      readonly n: number;
      readonly page: TranscriptPage;
      readonly open: readonly OpenItem[];
      readonly queued: readonly QueuedSay[];
    }
  | {
      readonly kind: "change";
      readonly n: number;
      readonly change: LiveChange;
    };

export const liveLine = union<LiveLine>({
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
