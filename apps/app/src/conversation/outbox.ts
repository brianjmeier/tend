import type { Call } from "../../../../packages/client/src/index";
import {
  PIECE_BYTES,
  decodedOr,
  list,
  TendyId,
  UploadId,
  type FileFacts,
  type SayId,
} from "../../../../packages/protocol/src/index";
import { sleep } from "../../../../packages/world/src/index";
import {
  attachedFiles,
  base64Of,
  slotAgain,
  withoutFailed,
  type Attaching,
  type FilePorts,
  type Picked,
  type Slot,
} from "../composer/attachments";
import {
  readKept,
  sendsKey,
  sendsOpenKey,
  writeKept,
  type SendsFrom,
  type Stashes,
} from "../composer/stash";
import { sayBeside } from "../composer/talk";
import {
  added,
  aheadOf,
  canStop,
  canTakeBack,
  changed,
  dropped,
  failureOf,
  goingIn,
  isGoing,
  keepSends,
  keptCount,
  keptKeysIn,
  keptSendsIn,
  keptText,
  readyIn,
  slotted,
  STOPPED_BEFORE_SEND,
  STOPPED_HERE,
  stopClaiming,
  travelling,
  without,
  type Change,
  type Going,
  type Outgoing,
  type Send,
  type Sends,
  type Way,
} from "./outgoing";
import { PIECE_LIMIT } from "../phone/surface";
import { retryIn } from "../retry";
import {
  carry,
  heardOf,
  stopped,
  toHome,
  toTendy,
  type UploadClock,
} from "./upload";

/** What the phone does for messages on their way: it holds a share's files, and keeps Tend awake. */
export type PhonePort = {
  readonly picked: (id: SayId, index: number, facts: FileFacts) => Picked;
  readonly sending: (id: SayId) => void;
  readonly sent: (id: SayId) => Promise<string | null>;
  readonly back: (id: SayId, words: string, files: readonly number[]) => void;
  /** Says what is on its way, again whenever more of it has arrived. */
  readonly going: (going: Going & { readonly pressed: boolean }) => void;
  /** Says nothing is on its way any more, and why something did not go, if anything. */
  readonly done: (failed: string | null) => void;
  readonly onSending: (controls: {
    readonly stop: () => void;
    readonly pause: () => void;
    readonly resume: () => void;
  }) => () => void;
  /** Calls each time the line to the computer is up again, until let go. */
  readonly onBack: (again: () => void) => () => void;
};

export type OutboxPorts = {
  readonly call: Call;
  readonly timers: UploadClock;
  readonly stashes: Stashes;
  readonly from: SendsFrom;
  readonly files: Pick<FilePorts, "read" | "kept">;
  readonly phone: PhonePort | null;
};

export type TakenBack = {
  readonly words: string;
  readonly slots: readonly Slot[];
};

export type Outbox = {
  /** Goes on with what was on its way when the page closed, until stopped. */
  readonly start: () => () => void;
  readonly watch: (changed: () => void) => () => void;
  readonly version: () => number;
  /** Brings back what is kept for one Tendy. */
  readonly open: (tendy: TendyId) => void;
  readonly lane: (tendy: TendyId) => Sends;
  readonly slotNow: (slot: Slot) => Slot;
  /** Starts a file on its way before its message is sent; null once stopped. */
  readonly attach: (tendy: TendyId, slot: Attaching) => Promise<Slot | null>;
  readonly unattach: (tendy: TendyId, slot: Slot) => void;
  readonly send: (tendy: TendyId, send: Outgoing) => void;
  /** Covers send preparation that has not reached the lane yet. */
  readonly untilStop: (tendy: TendyId) => AbortSignal;
  /** Park pending personal messages on this page when the person stops a turn. */
  readonly stop: (tendy: TendyId) => void;
  readonly settle: (tendy: TendyId, change: Change) => void;
  readonly sendNow: (tendy: TendyId, id: SayId) => void;
  readonly retry: (tendy: TendyId, id: SayId) => void;
  readonly sendWithout: (tendy: TendyId, id: SayId) => void;
  /** Gives a message back to the box; null when a share went back to its own place, or when its machine may have it already. */
  readonly takeBack: (tendy: TendyId, id: SayId) => TakenBack | null;
  /** Forgets a message that did not go, whether or not its machine has it. */
  readonly forget: (tendy: TendyId, id: SayId) => void;
};

const NO_SENDS: Sends = [];

const tendyIds = list(TendyId);

export const shareKey = (id: SayId, index: number): UploadId =>
  UploadId.spelled(`${id}-${index}`);

const shareIndex = (key: string): number =>
  Number(key.slice(key.lastIndexOf("-") + 1));

const onItsWay = ({ travel, way }: Send): boolean =>
  travel.kind === "sending" ||
  travel.kind === "retrying" ||
  (travel.kind === "accepted" && way === "share");

/** The files every window and Home's own window still have on their way. */
const everyKeptKey = (stashes: Stashes): readonly string[] =>
  (["window", "overlay"] as const).flatMap((from) =>
    decodedOr(tendyIds, readKept(stashes(sendsOpenKey(from))), []).flatMap(
      (tendy) => keptKeysIn(stashes(sendsKey(tendy, from))),
    ),
  );

type Lane = {
  attempts: AbortController;
  sends: Sends;
  mine: ReadonlySet<SayId>;
  kept: string;
};

export const outboxOf = ({
  call,
  timers,
  stashes,
  from,
  files,
  phone,
}: OutboxPorts): Outbox => {
  const lanes = new Map<TendyId, Lane>();
  const slots = new Map<string, Slot>();
  const moving = new Map<string, AbortController>();
  const handing = new Map<SayId, AbortSignal>();
  const stopping = new Map<string, AbortController>();
  const watchers = new Set<() => void>();
  const openAt = stashes(sendsOpenKey(from));
  let version = 0;
  let life = new AbortController();
  let sending = new AbortController();
  let pausedByPhone = false;

  const notify = (): void => {
    version += 1;
    for (const seen of [...watchers]) seen();
  };

  const toldOf = new Set<SayId>();
  let session: "paused" | "idle" | { pressed: boolean; key: string | null } =
    "idle";

  const report = (
    event:
      | "start"
      | "change"
      | "press"
      | "pressedRetry"
      | "stop"
      | "pause"
      | "resume",
  ): void => {
    if (phone === null || life.signal.aborted) return;
    if (event === "pause") {
      session = "paused";
      return phone.done(null);
    }
    if (event === "resume" || (event === "start" && session === "idle"))
      session = { pressed: false, key: null };
    const byPress =
      event === "press" || (event === "pressedRetry" && session === "paused");
    if (session === "paused" && !byPress) return;
    const last = typeof session === "object" ? session : null;
    const sends = [...lanes.values()].map((lane) => lane.sends);
    const now = goingIn(sends);
    if (now !== null) {
      const pressed = byPress || last?.pressed === true;
      const key = JSON.stringify({ ...now, pressed });
      if (event !== "stop" && last?.key === key) return;
      session = { pressed, key };
      return phone.going({ ...now.going, pressed });
    }
    if (last === null || stopping.size > 0) return;
    session = "idle";
    const failed = sends.flat().flatMap((send) => {
      const why = failureOf(send);
      const isNews =
        why !== null && why !== STOPPED_HERE && !toldOf.has(send.id);
      return isNews ? [{ id: send.id, why }] : [];
    });
    for (const { id } of failed) toldOf.add(id);
    phone.done(failed[0]?.why ?? null);
  };

  const placeOf = (tendy: TendyId) => stashes(sendsKey(tendy, from));

  const openTendies = (): readonly TendyId[] =>
    decodedOr(tendyIds, readKept(openAt), []);

  /** Lists the Tendy while any window keeps a message for it, not only this one. */
  const noteOpen = (tendy: TendyId): void => {
    const open = openTendies();
    const keeps = keptCount(placeOf(tendy)) > 0;
    if (keeps === open.includes(tendy)) return;
    writeKept(
      openAt,
      keeps ? [...open, tendy] : open.filter((one) => one !== tendy),
    );
  };

  const commit = (tendy: TendyId, lane: Lane, sends: Sends): void => {
    if (sends === lane.sends) return;
    for (const { id } of lane.sends)
      if (!sends.some((send) => send.id === id)) files.kept.release(id);
    lane.sends = sends;
    const text = keptText(sends);
    if (text !== lane.kept) {
      lane.kept = text;
      lane.mine = keepSends(placeOf(tendy), lane.mine, sends);
      noteOpen(tendy);
    }
    notify();
  };

  const laneOf = (tendy: TendyId): Lane => {
    const held = lanes.get(tendy);
    if (held !== undefined) return held;
    const lane: Lane = {
      attempts: new AbortController(),
      sends: NO_SENDS,
      mine: new Set(),
      kept: "[]",
    };
    lanes.set(tendy, lane);
    bringBack(tendy, lane);
    return lane;
  };

  const change = (tendy: TendyId, by: Change): void => {
    const lane = laneOf(tendy);
    commit(tendy, lane, by(lane.sends));
  };

  const find = (tendy: TendyId, id: SayId): Send | null =>
    laneOf(tendy).sends.find((send) => send.id === id) ?? null;

  const carrierOf = (tendy: TendyId, way: Way) =>
    way === "share" ? toHome(call) : toTendy(call, tendy);

  const pickedAgain = (
    way: Way,
    id: SayId,
    key: UploadId,
    facts: FileFacts,
  ): Picked => {
    if (way === "share" && phone !== null)
      return phone.picked(id, shareIndex(key), facts);
    const { name, mimeType, sizeBytes } = facts;
    return {
      name,
      mimeType,
      sizeBytes,
      piece: async (offset, length) => {
        const bytes = await files.kept.read(key, offset, length);
        if (bytes === null) throw new Error("the file is no longer kept");
        return base64Of(bytes);
      },
      blob: null,
    };
  };

  const slotIs = (slot: Slot): void => {
    slots.set(slot.key, slot);
    for (const [tendy, lane] of lanes)
      commit(tendy, lane, slotted(slot)(lane.sends));
    notify();
  };

  const move = async (
    tendy: TendyId,
    way: Way,
    slot: Attaching,
  ): Promise<Slot | null> => {
    const mine = new AbortController();
    stopping.get(slot.key)?.abort();
    moving.get(slot.key)?.abort();
    moving.set(slot.key, mine);
    slotIs(slot);
    const signal = AbortSignal.any([life.signal, mine.signal]);
    const carried = await carry(
      carrierOf(tendy, way),
      timers,
      slot.key,
      slot.picked,
      // A phone's shell reads no more at once, and its relay drops a line that falls too far behind.
      phone === null ? PIECE_BYTES : PIECE_LIMIT,
      (sent) => {
        slotIs({ ...slot, ...sent });
        report("change");
      },
      signal,
    );
    if (signal.aborted || carried.kind === "stopped") return null;
    moving.delete(slot.key);
    const { key, picked } = slot;
    const next: Slot =
      carried.kind === "kept"
        ? { kind: "attached", key, file: carried.file, picked }
        : { kind: "failed", key, picked, why: carried.why };
    slotIs(next);
    pump(tendy);
    return next;
  };

  /** Stops a file on its way and removes what arrived of it. */
  const unsend = (tendy: TendyId, way: Way, key: UploadId): void => {
    moving.get(key)?.abort();
    moving.delete(key);
    slots.delete(key);
    const mine = new AbortController();
    stopping.set(key, mine);
    void stopped(
      carrierOf(tendy, way),
      timers,
      key,
      AbortSignal.any([life.signal, mine.signal]),
    ).then(() => {
      if (stopping.get(key) === mine) stopping.delete(key);
      report("change");
    });
  };

  const drop = (tendy: TendyId, way: Way, key: UploadId): void => {
    unsend(tendy, way, key);
    void files.kept.drop(key);
  };

  /** The phone hears of it once all of them have stopped, and then also what Stop could not reach. */
  const halt = (): void => {
    for (const [tendy, lane] of [...lanes]) {
      for (const send of lane.sends.filter(canStop)) {
        for (const { key, picked } of send.slots)
          if (picked !== null) unsend(tendy, send.way, UploadId.spelled(key));
        change(
          tendy,
          changed(send.id, {
            slots: send.slots.map(slotAgain),
            travel: { kind: "failed", why: STOPPED_HERE },
          }),
        );
      }
      pumpLane(tendy, null);
    }
    report("stop");
  };

  const say = (
    tendy: TendyId,
    { id, way, words, goes, pointed, sight, slots }: Send,
  ) => {
    const carried = attachedFiles(slots).map((file) => file.id);
    if (way === "share")
      return carried.length === 0
        ? call("shares.receive", { id, text: words })
        : call("shares.media", { id, text: words, files: carried });
    return sayBeside(
      call,
      { tendy, words, id, goes, files: carried, pointed },
      sight,
    );
  };

  const settled = ({ slots: sent }: Send): void => {
    for (const { key } of sent) {
      slots.delete(key);
      void files.kept.drop(UploadId.spelled(key));
    }
  };

  const arrived = async (
    tendy: TendyId,
    { id, way }: Send,
    signal: AbortSignal,
  ): Promise<void> => {
    if (way === "talk" || phone === null) return;
    for (let tries = 0; (await phone.sent(id)) !== null; tries += 1) {
      await sleep(timers, retryIn(tries), signal).catch(() => undefined);
      if (signal.aborted) return;
    }
    change(tendy, dropped(id));
  };

  const untilNextTry = async (
    tries: number,
    retry: AbortSignal,
  ): Promise<void> => {
    const back = new AbortController();
    const letGo = phone?.onBack(() => back.abort());
    await sleep(
      timers,
      retryIn(tries),
      AbortSignal.any([retry, back.signal]),
    ).catch(() => undefined);
    letGo?.();
  };

  const handOver = async (
    tendy: TendyId,
    id: SayId,
    byPress: boolean,
  ): Promise<void> => {
    const { signal } = life;
    const before = find(tendy, id);
    if (before === null) return;
    const attempts =
      before.way === "talk" ? laneOf(tendy).attempts.signal : null;
    const retry = AbortSignal.any(
      attempts ? [signal, sending.signal, attempts] : [signal, sending.signal],
    );
    // A refused attempt cannot settle an earlier call whose reply was lost.
    // The persisted handed flag covers retries after reopening or resuming.
    const handed = before.handed;
    change(tendy, changed(id, { travel: { kind: "sending" }, handed: true }));
    for (let tries = 0; ; tries += 1) {
      const send = find(tendy, id);
      if (send === null) return;
      const earlier = handed || tries > 0;
      handing.set(id, retry);
      const heard = await heardOf(timers, say(tendy, send), attempts);
      if (handing.get(id) !== retry) return;
      handing.delete(id);
      if (signal.aborted || find(tendy, id) === null) return;
      if (heard.kind === "passing" && heard.kept !== null)
        return change(
          tendy,
          travelling(id, {
            kind: "waits",
            ...heard.kept,
            seen: false,
            earlier,
          }),
        );
      if (heard.kind === "answer") {
        change(tendy, travelling(id, { kind: "accepted" }));
        settled(send);
        return void arrived(tendy, send, signal);
      }
      if (heard.kind === "refused")
        return change(
          tendy,
          changed(id, {
            travel: { kind: "failed", why: heard.why },
            handed: earlier || !heard.sure,
          }),
        );
      if (retry.aborted && pausedByPhone)
        return change(tendy, travelling(id, { kind: "paused" }));
      if (retry.aborted || aheadOf(laneOf(tendy).sends, id) !== null)
        return change(tendy, travelling(id, { kind: "held" }));
      change(tendy, travelling(id, { kind: "retrying", holdup: heard.holdup }));
      report(byPress ? "pressedRetry" : "change");
      await untilNextTry(tries, retry);
      if (retry.aborted) return;
    }
  };

  const pumpLane = (tendy: TendyId, started: Set<SayId> | null): void => {
    while (!life.signal.aborted) {
      const next = readyIn(laneOf(tendy).sends);
      if (next === null) return;
      started?.add(next.id);
      void handOver(tendy, next.id, started !== null).then(() => pump(tendy));
    }
  };

  const pump = (tendy: TendyId): void => {
    pumpLane(tendy, null);
    report("change");
  };

  const syncUploads = (tendy: TendyId, send: Send): void => {
    if (life.signal.aborted || send.travel.kind !== "held") return;
    for (const slot of send.slots)
      if (slot.kind === "attaching" && !moving.has(slot.key))
        void move(tendy, send.way, slot);
  };

  const pressedSend = (tendy: TendyId, id: SayId): void => {
    const held = find(tendy, id);
    if (held !== null) syncUploads(tendy, held);
    const started = new Set([id]);
    pumpLane(tendy, started);
    const { sends } = laneOf(tendy);
    const active = sends.some(
      (send) => started.has(send.id) && isGoing(sends, send),
    );
    report(active ? "press" : "change");
  };

  const pause = (): void => {
    if (life.signal.aborted) return;
    pausedByPhone = true;
    sending.abort();
    sending = new AbortController();
    for (const [tendy, lane] of lanes) {
      for (const { id, travel, slots } of lane.sends) {
        const uploading =
          travel.kind === "held" &&
          slots.some((one) => one.kind === "attaching");
        if (!uploading && travel.kind !== "retrying") continue;
        for (const slot of slots) {
          moving.get(slot.key)?.abort();
          moving.delete(slot.key);
        }
        change(tendy, travelling(id, { kind: "paused" }));
      }
    }
    report("pause");
  };

  const resume = (): void => {
    if (life.signal.aborted || !pausedByPhone) return;
    pausedByPhone = false;
    for (const [tendy, lane] of lanes) {
      for (const send of lane.sends) {
        if (send.travel.kind !== "paused") continue;
        handing.delete(send.id);
        change(tendy, travelling(send.id, { kind: "held" }));
        syncUploads(tendy, find(tendy, send.id)!);
      }
      pumpLane(tendy, null);
    }
    report("resume");
  };

  const parked = (send: Send): Send => {
    if (
      send.way !== "talk" ||
      send.travel.kind === "accepted" ||
      send.travel.kind === "failed" ||
      send.travel.kind === "waits"
    )
      return send;
    handing.delete(send.id);
    toldOf.add(send.id);
    for (const slot of send.slots) {
      if (slot.kind !== "attaching") continue;
      moving.get(slot.key)?.abort();
      moving.delete(slot.key);
    }
    const why = send.handed
      ? "You pressed Stop while this message was on its way. Check the conversation before retrying."
      : STOPPED_BEFORE_SEND;
    return { ...send, travel: { kind: "failed", why } };
  };

  const bringBack = (tendy: TendyId, lane: Lane): void => {
    const attempts = lane.attempts.signal;
    const back = keptSendsIn(placeOf(tendy), pickedAgain);
    const returned = (sends: Sends): void => {
      if (sends.length === 0) return;
      const fresh = sends.filter(
        (one) => !lane.sends.some((send) => send.id === one.id),
      );
      commit(tendy, lane, [...fresh, ...lane.sends]);
      for (const send of fresh) syncUploads(tendy, send);
      pumpLane(tendy, null);
    };
    for (const send of back) if (send.way === "share") phone?.sending(send.id);
    const failed = back.filter((send) => send.travel.kind === "failed");
    for (const { id } of failed) toldOf.add(id);
    // A stopped draft may still belong to another window. Only its owner can
    // offer Take back, even when there is nothing left to upload.
    const needsClaim = (send: Send) =>
      send.travel.kind === "held" || (send.way === "talk" && !send.handed);
    returned(failed.filter((send) => !needsClaim(send)));
    const own = back.filter(needsClaim);
    if (own.length === 0) return;
    const place = placeOf(tendy);
    const claiming = new Set(own.map((send) => send.id));
    let restore: ((denied: SayId) => void) | undefined;
    const stop = () => {
      restore = stopClaiming(place, claiming);
    };
    attempts.addEventListener("abort", stop, { once: true });
    void Promise.all(
      own.map(async ({ id }) => {
        if (await files.kept.claim(id)) return;
        // Another window owns this message, even if our page has since closed.
        claiming.delete(id);
        restore?.(id);
      }),
    ).then(() => {
      attempts.removeEventListener("abort", stop);
      if (life.signal.aborted) return;
      const mine = claiming;
      // Another window may have changed or removed a send before we got it.
      const current = keptSendsIn(place, pickedAgain).filter((send) =>
        mine.has(send.id),
      );
      returned(attempts.aborted ? current.map(parked) : current);
      for (const id of mine)
        if (!lane.sends.some((send) => send.id === id)) files.kept.release(id);
      report("change");
    });
  };

  return {
    start: () => {
      if (life.signal.aborted) {
        life = new AbortController();
        moving.clear();
        for (const [tendy, lane] of lanes) {
          for (const send of lane.sends) syncUploads(tendy, send);
          commit(
            tendy,
            lane,
            lane.sends.map((send) =>
              onItsWay(send) ? { ...send, travel: { kind: "held" } } : send,
            ),
          );
          pumpLane(tendy, null);
        }
      }
      for (const tendy of openTendies()) laneOf(tendy);
      void files.kept.dropAllBut(new Set(everyKeptKey(stashes)));
      const mine = life;
      const deaf = phone?.onSending({ stop: halt, pause, resume });
      report("start");
      return () => {
        deaf?.();
        mine.abort();
      };
    },
    watch: (seen) => {
      watchers.add(seen);
      return () => watchers.delete(seen);
    },
    version: () => version,
    open: (tendy) => void laneOf(tendy),
    lane: (tendy) => lanes.get(tendy)?.sends ?? NO_SENDS,
    slotNow: (slot) => slots.get(slot.key) ?? slot,
    attach: (tendy, slot) => move(tendy, "talk", slot),
    unattach: (tendy, slot) => drop(tendy, "talk", UploadId.spelled(slot.key)),
    send: (tendy, send) => {
      const now = send.slots.map((slot) => slots.get(slot.key) ?? slot);
      if (send.way === "share") phone?.sending(send.id);
      void files.kept.claim(send.id);
      change(tendy, added({ ...send, slots: now }));
      for (const { key, picked } of now)
        if (picked !== null && picked.blob !== null)
          void files.kept.keep(UploadId.spelled(key), picked.blob);
      pressedSend(tendy, send.id);
    },
    untilStop: (tendy) => laneOf(tendy).attempts.signal,
    stop: (tendy) => {
      // A Stop reply contains words and files, never the ID. A page that
      // missed the queue update must not wake a retry after withdrawal.
      const lane = laneOf(tendy);
      lane.attempts.abort();
      lane.attempts = new AbortController();
      commit(tendy, lane, lane.sends.map(parked));
      pump(tendy);
    },
    settle: (tendy, by) => {
      change(tendy, by);
      pump(tendy);
    },
    sendNow: (tendy, id) => {
      change(tendy, changed(id, { first: true }));
      pressedSend(tendy, id);
    },
    retry: (tendy, id) => {
      const send = find(tendy, id);
      if (send === null) return;
      handing.delete(id);
      toldOf.delete(id);
      const again = send.slots.map(slotAgain);
      change(tendy, changed(id, { slots: again, travel: { kind: "held" } }));
      pressedSend(tendy, id);
    },
    sendWithout: (tendy, id) => {
      const send = find(tendy, id);
      if (send === null) return;
      change(tendy, without(id));
      for (const slot of send.slots)
        if (slot.kind === "failed") drop(tendy, send.way, slot.key);
      pressedSend(tendy, id);
    },
    takeBack: (tendy, id) => {
      const send = find(tendy, id);
      if (send === null || !canTakeBack(send)) return null;
      change(tendy, dropped(id));
      const { way, words } = send;
      for (const slot of send.slots)
        if (way === "share" || slot.kind === "failed")
          drop(tendy, way, UploadId.spelled(slot.key));
      pressedSend(tendy, id);
      if (way === "talk") return { words, slots: withoutFailed(send.slots) };
      phone?.back(
        id,
        words,
        send.slots.map((slot) => shareIndex(slot.key)),
      );
      return null;
    },
    forget: (tendy, id) => {
      const send = find(tendy, id);
      if (send === null) return;
      change(tendy, dropped(id));
      for (const { key, picked } of send.slots)
        if (picked !== null) drop(tendy, send.way, UploadId.spelled(key));
      pump(tendy);
    },
  };
};
