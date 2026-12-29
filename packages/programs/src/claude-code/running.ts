import type { Clock, Ids, Piped } from "../../../world/src/index";
import { answeredWith, book } from "../asking";
import type {
  Delivered,
  Delivery,
  Interrupt,
  Launched,
  ProgramEvent,
  Running,
  TakenBack,
} from "../index";
import { controlOf, spelled, type Spelling } from "./asks";
import type { Commands } from "./commands";
import { compactFrame, interruptFrame, promptFrame } from "./frames";
import type { Fields } from "../fields";
import { lineWriter } from "../lines";
import { MODELS_WITHIN_MS } from "../models";
import { eventQueue } from "../queue";
import type { SpentSigns } from "../spent";
import {
  beginsAnswer,
  commandsAnswer,
  commandsAsked,
  following,
  isInit,
  isResult,
  lifecycle,
  messageReplayed,
  stopAnswer,
} from "./translate";

const STOP_PREFIX = "tend-stop-";

const READS_WITHIN_MS = 60_000;

export const runningOver = (
  piped: Pick<Piped, "group" | "input">,
  said: AsyncIterable<string>,
  agents: Fields,
  launched: Launched,
  spent: SpentSigns,
  commandsNow: () => Promise<Commands>,
  clock: Pick<Clock, "setTimeout" | "clearTimeout">,
  ids: Ids,
  signal: AbortSignal,
): Running => {
  const queue = eventQueue([{ kind: "launched", launched }]);
  const stops = new Map<string, (interrupt: Interrupt) => void>();
  const asks = book<Spelling>();
  let gone = false;
  let busy = false;
  /** Whether one of its turns runs. A run is busy from its first turn until none waits. */
  let open = false;
  /** What it was handed and has not said that it read, by the id each was sent with. */
  const handed = new Map<string, Delivery["mode"]>();
  const awaitingStart = new Set<string>();
  let stopping = false;
  let compacting = false;
  let requests = 0;
  let reading: unknown = null;

  // system.init can precede the initialize reply with the descriptions.
  // Hold only that list. A program that ignores initialize can still name
  // its commands on the first turn or at the same deadline as model discovery
  // (which asks Claude Code for the same initialize response).
  let commands: "waiting" | "fallback" | "known" = "waiting";
  type List = Extract<ProgramEvent, { kind: "commands" }>;
  let pending: { names: List; timer: unknown } | null = null;
  const settleCommands = (next: "fallback" | "known") => {
    commands = next;
    if (!pending) return;
    clock.clearTimeout(pending.timer);
    if (next === "fallback") queue.push(pending.names);
    pending = null;
  };
  const fallback = () => {
    if (commands === "waiting") settleCommands("fallback");
  };
  const listed = (event: List, source: "init" | "answer" | "changed") => {
    if (source !== "changed" && commands === "known") return;
    if (source !== "init") settleCommands("known");
    if (commands !== "waiting") return queue.push(event);
    if (pending) pending.names = event;
    else
      pending = {
        names: event,
        timer: clock.setTimeout(fallback, MODELS_WITHIN_MS),
      };
  };
  const push = (event: ProgramEvent): void => {
    if (
      event.kind === "turn-started" ||
      event.kind === "own-turn-started" ||
      event.kind === "turn-ended" ||
      event.kind === "compacting"
    )
      fallback();
    queue.push(event);
  };

  const settle = (request: string, interrupt: Interrupt): void => {
    stops.get(request)?.(interrupt);
    stops.delete(request);
  };

  const send = lineWriter(piped.input);

  const follow = following(spent);

  const takenBack = (because: TakenBack): void => {
    for (const event of asks.backAll(because)) push(event);
  };

  const controlled = (line: string): void => {
    const control = controlOf(line);
    if (control.kind === "asked")
      push(asks.raise(control.asked, control.spelling));
    if (control.kind === "back")
      for (const event of asks.back(control.id, "program")) push(event);
    if (control.kind === "refuse") void send(control.frame);
  };

  const runEnded = (): readonly ProgramEvent[] => {
    awaitingStart.clear();
    busy = false;
    stopping = false;
    compacting = false;
    takenBack("turn-ended");
    return [{ kind: "turn-ended" }];
  };

  const replayed = (line: string): readonly ProgramEvent[] => {
    const id = messageReplayed(line) ?? "";
    const mode = handed.get(id);
    handed.delete(id);
    if (mode === undefined) return [];
    open = true;
    return [{ kind: mode === "steer" ? "steered-in" : "turn-started" }];
  };

  const ofItself = (): void => {
    open = true;
    busy = true;
    push({ kind: "own-turn-started" });
  };

  const ended = (): readonly ProgramEvent[] => {
    if (!open) return [];
    open = false;
    return handed.size === 0 ? runEnded() : [{ kind: "goes-on" }];
  };

  const lived = (line: string): void => {
    const message = lifecycle(line);
    if (message === null) return;
    const ours = awaitingStart.delete(message.id);
    if (message.state === "started") {
      if (!ours && !open) ofItself();
      return;
    }
    if (!handed.delete(message.id)) return;
    if (open || handed.size > 0) return;
    for (const event of runEnded()) push(event);
  };

  const steered = (
    event: ProgramEvent,
    line: string,
  ): readonly ProgramEvent[] => {
    if (event.kind === "turn-started") return replayed(line);
    if (event.kind === "turn-ended") return ended();
    if (event.kind === "compaction-failed" && compacting && !stopping) {
      open = true;
      return [{ kind: "turn-started" }, event];
    }
    return [event];
  };

  const answered = (line: string): void => {
    const answer = stopAnswer(line);
    if (answer !== null) settle(answer.request, answer.interrupt);
  };

  const backgroundOver = (): void => {
    for (const event of follow.background.unconfirmed())
      for (const one of event.kind === "turn-ended" ? ended() : [event])
        push(one);
  };

  const unawaited = (): void => {
    if (reading !== null) clock.clearTimeout(reading);
    reading = null;
  };

  const awaitTheTurn = (): void => {
    if (!follow.background.waitsForATurn()) return unawaited();
    reading ??= clock.setTimeout(() => {
      reading = null;
      backgroundOver();
    }, READS_WITHIN_MS);
  };

  const heard = (line: string): void => {
    answered(line);
    controlled(line);
    if (!open && (beginsAnswer(line) || (handed.size > 0 && isResult(line)))) {
      if ([...handed.keys()].some((id) => !awaitingStart.has(id))) open = true;
      else ofItself();
    }
    const answer = commandsAnswer(line);
    if (answer?.length === 0) fallback();
    for (const event of [...(answer ?? []), ...follow(line)]) {
      if (event.kind === "commands") {
        listed(event, answer ? "answer" : isInit(line) ? "init" : "changed");
        continue;
      }
      for (const one of steered(event, line)) push(one);
    }
    lived(line);
    awaitTheTurn();
  };

  const readAll = async (): Promise<void> => {
    for await (const line of said) heard(line);
  };

  const finish = async (): Promise<void> => {
    await readAll().catch(() => null);
    fallback();
    gone = true;
    busy = false;
    unawaited();
    for (const request of [...stops.keys()])
      settle(request, { kind: "nothing-running" });
    takenBack("exited");
    const exit = await piped.group.wait();
    signal.removeEventListener("abort", end);
    push({ kind: "exited", code: exit.kind === "code" ? exit.code : null });
    queue.end();
  };

  const end = (): void => {
    settleCommands("known");
    void piped.input.close().catch(() => null);
    void piped.group.kill();
  };

  if (signal.aborted) end();
  else signal.addEventListener("abort", end, { once: true });
  void finish();
  void send(commandsAsked(agents)).then((sent) => {
    if (!sent) fallback();
  });

  const hand = async (
    mode: Delivery["mode"],
    id: string,
    frame: string,
  ): Promise<Delivered> => {
    awaitingStart.add(id);
    handed.set(id, mode);
    if (await send(frame)) return { kind: "taken" };
    handed.delete(id);
    awaitingStart.delete(id);
    return { kind: "gone" };
  };

  const steer = async (delivery: Delivery): Promise<Delivered> => {
    if (!busy || stopping || compacting) return { kind: "busy" };
    const id = ids.mint();
    const framed = promptFrame(delivery, id);
    if (framed.kind === "refused") return framed;
    return hand("steer", id, framed.frame);
  };

  return {
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone", beforeSend: true };
      if (delivery.mode === "steer") return steer(delivery);
      if (delivery.mode !== "prompt")
        return { kind: "unsupported", mode: delivery.mode };
      if (busy) return { kind: "busy" };
      const id = ids.mint();
      const framed = promptFrame(delivery, id);
      if (framed.kind === "refused") return framed;
      busy = true;
      const answer = await hand("prompt", id, framed.frame);
      if (answer.kind === "gone") busy = false;
      return answer;
    },
    events: () => queue.events(),
    stop: (): Promise<Interrupt> => {
      if (gone || !busy) return Promise.resolve({ kind: "nothing-running" });
      takenBack("stopped");
      stopping = true;
      requests += 1;
      const request = `${STOP_PREFIX}${requests}`;
      const answered = new Promise<Interrupt>((resolve) => {
        stops.set(request, resolve);
      });
      void send(interruptFrame(request)).then((sent) => {
        if (!sent)
          settle(request, {
            kind: "refused",
            why: "Claude Code's input is closed",
          });
      });
      return answered;
    },
    compact: async (keep): Promise<Delivered> => {
      if (gone) return { kind: "gone" };
      if (busy) return { kind: "busy" };
      busy = true;
      compacting = true;
      const id = ids.mint();
      const answer = await hand("prompt", id, compactFrame(keep, id));
      if (answer.kind === "gone") {
        busy = false;
        compacting = false;
      }
      return answer;
    },
    recheckBackground: async () => {
      const { background } = follow;
      const before = background.starts();
      if (gone || background.heardSinceAsked()) return;
      if ((await commandsNow()) !== "gone") return;
      if (!gone && background.starts() === before) backgroundOver();
    },
    answer: (id, answer) =>
      answeredWith("Claude Code", asks, id, answer, spelled, async (frames) => {
        const sent = await Promise.all(frames.map(send));
        return !gone && sent.every((one) => one);
      }),
  };
};
