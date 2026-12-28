import {
  decodeWith,
  eitherShape,
  empty,
  flag,
  isRecord,
  list,
  nullable,
  refined,
  shaped,
  struct,
  text,
  union,
  whole,
  words,
  type Decoder,
} from "../../../../packages/protocol/src/decode";
import {
  fileFacts,
  SHARED_BYTES,
  type FileFacts,
} from "../../../../packages/protocol/src/files";
import {
  SHARED_FILES_LIMIT,
  SHARED_TEXT_LIMIT,
} from "../../../../packages/protocol/src/procedures";
import { TendyId } from "../../../../packages/protocol/src/ids";
import {
  DEVICE_NAME_BOUND,
  deviceNameRefusal,
  isPairingPlace,
} from "../../../../packages/protocol/src/phone";
import {
  phoneSight,
  spokenOnPhone,
  type Errand,
  type PhoneSight,
} from "../../../../packages/protocol/src/phone-agent";
import { thrownWords } from "../../../../packages/world/src/index";
import type { PhonePort } from "../conversation/outbox";
import type { Shell } from "../shell-bridge";
import type { OutsideSaying } from "../transcript/words-context";

export const PHONE_SURFACE = "phone_surface";

export const SHARE_MOST = SHARED_TEXT_LIMIT;

export const TICKET_LETTERS = 208;

export type PlatformKind = "android" | "ios";

export type PushState =
  | { readonly kind: "off" }
  | { readonly kind: "pending" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "denied" }
  | { readonly kind: "fcm"; readonly token: string }
  | { readonly kind: "apns"; readonly token: string };

export type Pin = { readonly id: TendyId; readonly name: string };

type SharedText = { readonly id: string; readonly text: string };

export type Share =
  SharedText | (SharedText & { readonly files: readonly FileFacts[] });

export type Piece = {
  readonly id: string;
  readonly index: number;
  readonly offset: number;
  readonly length: number;
};

export const PIECE_LIMIT = 256 * 1024;

export type TalkTo = "home" | "pinned";

export type Talk = {
  readonly id: string;
  readonly words: string;
  readonly at: number;
  readonly to: TalkTo;
  /** The text of the app the person called the assistant over, as the phone read it. */
  readonly offered: PhoneSight | null;
  /** Whether the person pressed Include for it on the card, for this one message. */
  readonly included: boolean;
};

export type AssistantState = "unavailable" | "off" | "on";

export type SurfaceRead = {
  readonly platform: PlatformKind;
  readonly push: PushState;
  readonly pin: Pin | null;
  readonly bubble: boolean;
  readonly open: string | null;
  readonly share: Share | null;
  readonly talk: Talk | null;
  readonly assistant: AssistantState;
  readonly update: boolean;
};

export type SurfaceAsk =
  | { readonly kind: "ack"; readonly id: string }
  | { readonly kind: "pin"; readonly id: TendyId; readonly name: string }
  | { readonly kind: "bubble"; readonly on: boolean }
  | { readonly kind: "push"; readonly on: boolean }
  | { readonly kind: "talked"; readonly id: string }
  | { readonly kind: "assistant" }
  | { readonly kind: "errand"; readonly errand: Errand }
  | { readonly kind: "open"; readonly href: string }
  | { readonly kind: "stopNearby" }
  | { readonly kind: "clear" }
  /** Something is on its way: Tend is to stay awake for it, also off the screen. Said again, more of it has arrived, or Stop could not reach it. */
  | {
      readonly kind: "sending";
      readonly what: string;
      readonly percent: number | null;
      /** Whether the person pressed for it, or it goes on by itself since Tend was opened. */
      readonly pressed: boolean;
    }
  /** Nothing is any more; failed says why something did not go, if anything. */
  | { readonly kind: "sent"; readonly failed: string | null }
  | { readonly kind: "update"; readonly page: string };

export type Asked =
  | { readonly kind: "done" }
  | { readonly kind: "refused"; readonly why: string };

export type NearbyComputer = {
  readonly name: string;
  readonly relay: string;
  readonly route: string;
  readonly seal: string;
  readonly code: boolean;
};

export type Nearby =
  | {
      readonly kind: "searching";
      readonly computers: readonly NearbyComputer[];
    }
  | { readonly kind: "denied" };

export type Surface = {
  readonly piece: (request: Piece) => Promise<string>;
  readonly read: () => Promise<SurfaceRead | null>;
  readonly nearby: () => Promise<Nearby | null>;
  readonly ask: (ask: SurfaceAsk) => Promise<Asked>;
  readonly onSending: PhonePort["onSending"];
};

export const STOP_SENDING = "tend-stop-sending";

export const NO_SURFACE: Surface = {
  piece: async () => {
    throw new Error("The share isn't available.");
  },
  read: async () => null,
  nearby: async () => null,
  ask: async () => ({
    kind: "refused",
    why: "this phone's app has no native surfaces",
  }),
  onSending: () => () => {},
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const shareId = refined(text, (id) =>
  UUID.test(id) ? null : "a share's id is a UUID",
);

const shareText = refined(text, (said) =>
  said.trim() !== "" && said.length <= SHARE_MOST
    ? null
    : `a share holds 1 to ${SHARE_MOST} characters`,
);

const textOnly = struct({ id: shareId, text: shareText });

const isField = (value: string): boolean =>
  value.trim() !== "" && value.length <= 255 && !/[\0\r\n]/.test(value);

const mediaFile = refined(fileFacts, (file) =>
  file.sizeBytes > 0 && isField(file.name) && isField(file.mimeType)
    ? null
    : "an attachment needs a name, type and size",
);

const withMedia = struct({
  id: shareId,
  text: refined(text, (caption) =>
    caption.length <= SHARE_MOST ? null : "the caption is too long",
  ),
  files: refined(list(mediaFile), (files) =>
    files.length >= 1 &&
    files.length <= SHARED_FILES_LIMIT &&
    files.reduce((sum, file) => sum + file.sizeBytes, 0) <= SHARED_BYTES
      ? null
      : "share 1 to 8 files up to 64 MiB in all",
  ),
});

const share: Decoder<Share> = shaped(
  eitherShape([withMedia, textOnly]),
  (value, at, refuse) =>
    (isRecord(value) && "files" in value ? withMedia : textOnly).decode(
      value,
      at,
      refuse,
    ),
);

const push: Decoder<PushState> = union<PushState>({
  off: {},
  pending: {},
  unavailable: {},
  denied: {},
  fcm: { token: text },
  apns: { token: text },
});

const surfaceRead: Decoder<SurfaceRead> = struct<SurfaceRead>({
  platform: words<PlatformKind>(["android", "ios"]),
  push,
  pin: nullable(struct<Pin>({ id: TendyId, name: text })),
  bubble: flag,
  open: nullable(text),
  share: nullable(share),
  talk: nullable(
    struct<Talk>({
      id: shareId,
      words: spokenOnPhone,
      at: whole,
      to: words<TalkTo>(["home", "pinned"]),
      offered: nullable(phoneSight),
      included: flag,
    }),
  ),
  assistant: words<AssistantState>(["unavailable", "off", "on"]),
  update: flag,
});

const nearbySaid: Decoder<Nearby> = union<Nearby>({
  searching: {
    computers: list(
      struct<NearbyComputer>({
        name: text,
        relay: text,
        route: text,
        seal: text,
        code: flag,
      }),
    ),
  },
  denied: {},
});

const isComputerName = (name: string): boolean =>
  name.trim() !== "" &&
  name.length <= DEVICE_NAME_BOUND &&
  deviceNameRefusal(name) === null;

const samePlace = (one: NearbyComputer, other: NearbyComputer): boolean =>
  one.seal === other.seal &&
  one.relay === other.relay &&
  one.route === other.route;

const pairable = (
  computers: readonly NearbyComputer[],
): readonly NearbyComputer[] => {
  const valid = computers.filter(
    (one) => isComputerName(one.name) && isPairingPlace(one),
  );
  return valid.filter(
    (one, at) => valid.findIndex((other) => samePlace(one, other)) === at,
  );
};

const asked = (said: unknown): Asked => {
  const read = decodeWith(empty, said);
  return read.kind === "decoded"
    ? { kind: "done" }
    : { kind: "refused", why: `the phone's app answered ${read.why}` };
};

export const shellSurface = (
  shell: Shell,
  page: Pick<EventTarget, "addEventListener" | "removeEventListener">,
): Surface => ({
  onSending: ({ stop, pause, resume }) => {
    page.addEventListener(STOP_SENDING, stop);
    page.addEventListener("tend-pause-sending", pause);
    page.addEventListener("tend-resume-sending", resume);
    return () => {
      page.removeEventListener(STOP_SENDING, stop);
      page.removeEventListener("tend-pause-sending", pause);
      page.removeEventListener("tend-resume-sending", resume);
    };
  },
  piece: async (request) => {
    const said = await shell.invoke(PHONE_SURFACE, {
      request: { kind: "piece", ...request },
    });
    const read = decodeWith(struct({ data: text }), said);
    if (
      read.kind !== "decoded" ||
      read.value.data.length !== 4 * Math.ceil(request.length / 3)
    )
      throw new Error("The phone could not read the attachment.");
    return read.value.data;
  },
  read: () =>
    shell.invoke(PHONE_SURFACE, { request: { kind: "read" } }).then(
      (said) => {
        const read = decodeWith(surfaceRead, said);
        return read.kind === "decoded" ? read.value : null;
      },
      () => null,
    ),
  nearby: async () => {
    const said = await shell.invoke(PHONE_SURFACE, {
      request: { kind: "nearby" },
    });
    const read = decodeWith(nearbySaid, said);
    if (read.kind !== "decoded")
      throw new Error(`the phone's app answered ${read.why}`);
    return read.value.kind === "searching"
      ? { kind: "searching", computers: pairable(read.value.computers) }
      : read.value;
  },
  ask: (ask) =>
    shell
      .invoke(PHONE_SURFACE, { request: ask })
      .then(asked, (error: unknown): Asked => ({
        kind: "refused",
        why: thrownWords(error),
      })),
});

export const opensOn =
  (surface: Pick<Surface, "ask">): OutsideSaying["open"] =>
  (href, refused) =>
    void surface
      .ask({ kind: "open", href })
      .then((asked) =>
        asked.kind === "refused" ? refused(asked.why) : undefined,
      );

export type Opened =
  | { readonly kind: "pinned" }
  | { readonly kind: "ask"; readonly ticket: string }
  | { readonly kind: "none" };

const TICKET = new RegExp(`^[A-Za-z0-9_-]{${TICKET_LETTERS}}$`);

export const openedOf = (link: string | null): Opened => {
  if (link === "tend://pinned") return { kind: "pinned" };
  const asked =
    link === null ? null : /^tend:\/\/ask\?ticket=([^&#]*)$/.exec(link);
  const ticket = asked?.[1];
  return ticket !== undefined && TICKET.test(ticket)
    ? { kind: "ask", ticket }
    : { kind: "none" };
};
