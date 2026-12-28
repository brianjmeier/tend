import { useEffect, useRef, useState } from "react";

import type { Call } from "../../../../packages/client/src/index";
import { SayId } from "../../../../packages/protocol/src/index";
import type { Clock } from "../../../../packages/world/src/index";
import type { Arrival } from "../kit/offered";
import { outcomeOf } from "../outcome";
import { BottomSheet, SheetPresses } from "./native";
import { useSheet } from "./sheets";
import type { PhoneSight } from "../../../../packages/protocol/src/index";
import type { Asked, Pin, SurfaceAsk, Talk } from "./surface";

export const TALK_FRESH_MS = 5 * 60_000;

export const TALK_STALE =
  "You said this a while ago, and it has not been sent yet.";

export const TALK_KEPT =
  "This was sent, but the phone could not clear it. Try again to clear it.";

export const TALK_WAITS = "Goes to your computer once it answers.";

type Sending =
  | { readonly kind: "resting" }
  | { readonly kind: "sending" }
  | { readonly kind: "asks"; readonly why: string; readonly sent: boolean };

const RESTING: Sending = { kind: "resting" };

/** What of the screen goes with the words: only what the person pressed Include for. */
export const sightSent = (talk: Talk): PhoneSight | null =>
  talk.included ? talk.offered : null;

// Words with the screen beside them always go to Home, which is who reads a screen.
const receiverOf = (talk: Talk, pin: Pin | null): Pin | null =>
  talk.to === "pinned" && sightSent(talk) === null ? pin : null;

const deliver = async (
  call: Call,
  talk: Talk,
  pin: Pin | null,
): Promise<string | null> => {
  const id = SayId.spelled(talk.id);
  const outcome = outcomeOf(
    pin === null
      ? await call("phone.say", {
          id,
          words: talk.words,
          seen: sightSent(talk),
        })
      : await call("tendies.say", {
          tendy: pin.id,
          words: talk.words,
          id,
          goes: "now",
          files: [],
          pointed: [],
        }),
  );
  if (outcome.kind === "refused") return outcome.why;
  return outcome.kind === "answer" && outcome.answer.kind === "refused"
    ? outcome.answer.refusal.why
    : null;
};

export function Talking({
  talk,
  pin,
  up,
  call,
  clock,
  ask,
  sent,
}: {
  readonly talk: Talk | null;
  readonly pin: Pin | null;
  readonly up: boolean;
  readonly call: Call;
  readonly clock: Pick<Clock, "now">;
  readonly ask: (ask: SurfaceAsk) => Promise<Asked>;
  readonly sent: (arrival: Arrival) => void;
}) {
  const [sending, setSending] = useState<Sending>(RESTING);
  const busy = useRef(false);
  const delivered = useRef<string | null>(null);
  const now = useRef({ talk, up });
  now.current = { talk, up };
  // Where the person saw these words go as they said them or pressed Send, whatever is pinned by the time they are sent.
  const goes = useRef<{ readonly id: string; readonly to: Pin | null } | null>(
    null,
  );
  if (talk !== null && goes.current?.id !== talk.id)
    goes.current = { id: talk.id, to: receiverOf(talk, pin) };

  const clear = async (id: string): Promise<void> => {
    const cleared = await ask({ kind: "talked", id });
    setSending(
      cleared.kind === "done"
        ? RESTING
        : { kind: "asks", why: TALK_KEPT, sent: true },
    );
  };

  const take = (one: Talk | null): void => {
    if (one === null) return setSending(RESTING);
    if (clock.now() - one.at > TALK_FRESH_MS)
      return setSending({ kind: "asks", why: TALK_STALE, sent: false });
    if (now.current.up) void send(one);
  };

  /** Goes on with what was said while this one was still on its way. */
  const over = (one: Talk): void => {
    busy.current = false;
    const next = now.current.talk;
    if (next !== null && next.id !== one.id) take(next);
  };

  const send = async (one: Talk): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setSending({ kind: "sending" });
    const to = goes.current!.to;
    try {
      if (delivered.current !== one.id) {
        const why = await deliver(call, one, to);
        if (why !== null) {
          // A line that dropped sends it again by itself: the same id lands once.
          return setSending(
            now.current.up ? { kind: "asks", why, sent: false } : RESTING,
          );
        }
        delivered.current = one.id;
        sent(to === null ? { kind: "home" } : { kind: "tendy", tendy: to.id });
      }
      await clear(one.id);
    } finally {
      over(one);
    }
  };

  const discard = async (one: Talk): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    try {
      await clear(one.id);
    } finally {
      over(one);
    }
  };

  const id = talk?.id ?? null;
  useEffect(() => {
    take(talk);
  }, [id, up]);

  const inFront = useSheet("talk", talk !== null && sending.kind === "asks");
  if (talk === null) return null;
  const sight = sightSent(talk);
  if (sending.kind === "asks" && !inFront) return null;
  if (sending.kind !== "asks")
    return (
      <p
        role="status"
        data-phone-talk-waits=""
        className="pointer-events-none fixed inset-x-4 top-[max(var(--safe-area-inset-top),16px)] z-40 m-0 flex flex-col gap-1 rounded-card border border-line-strong px-4 py-3 text-ui text-ink floating"
      >
        <span className="line-clamp-3 wrap-anywhere">{talk.words}</span>
        <span className="text-meta text-muted">
          {up ? "Sending…" : TALK_WAITS}
        </span>
      </p>
    );
  return (
    <BottomSheet title="What you said" onDismiss={null}>
      <p className="m-0 max-h-40 overflow-y-auto text-ui wrap-anywhere">
        {talk.words}
      </p>
      {sight === null ? null : (
        <p className="m-0 text-meta text-muted">
          With what {sight.app} showed.
        </p>
      )}
      <p role="alert" className="m-0 text-ui wrap-anywhere">
        {sending.why}
      </p>
      <SheetPresses
        presses={[
          {
            key: "send",
            label: sending.sent ? "Clear" : "Send",
            icon: sending.sent ? "check" : "send",
            kind: "primary",
            onPress: () => {
              goes.current = { id: talk.id, to: receiverOf(talk, pin) };
              void send(talk);
            },
          },
          ...(sending.sent
            ? []
            : [
                {
                  key: "discard",
                  label: "Discard",
                  icon: "x" as const,
                  kind: "quiet" as const,
                  onPress: () => void discard(talk),
                },
              ]),
        ]}
      />
    </BottomSheet>
  );
}
