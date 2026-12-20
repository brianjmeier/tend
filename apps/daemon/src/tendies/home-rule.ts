export type Asking = "move" | "follow" | "stop" | "leave" | "told";

export type Stamp = {
  readonly epoch: number;
  readonly by: string;
  readonly generation: number;
};

export type Said =
  | { readonly kind: "holds"; readonly at: Stamp }
  | { readonly kind: "none"; readonly seen: Stamp };

export type Mark =
  | { readonly kind: "rests" }
  | {
      readonly kind: "moving";
      readonly to: string;
      readonly generation: number;
    }
  | {
      readonly kind: "chooses";
      readonly to: string;
      readonly generation: number;
    }
  | { readonly kind: "arriving"; readonly from: string };

export type HomeHere =
  | { readonly kind: "none"; readonly seen: Stamp }
  | {
      readonly kind: "holds";
      readonly at: Stamp;
      readonly seen: Stamp;
      readonly mark: Mark;
    };

export type Homes = { readonly [home: string]: HomeHere };

export type Message =
  | { readonly kind: "take"; readonly home: string; readonly at: Stamp }
  | { readonly kind: "stop"; readonly home: string; readonly at: Stamp }
  | { readonly kind: "hello"; readonly home: string; readonly said: Said };

export type About = { readonly home: string; readonly said: Said };

export type Reply = About;

export type HomeRefusal = "another" | "unread" | "turn";

export type Told =
  | "moved"
  | "waits"
  | "ended"
  | "took"
  | "stopped"
  | "unanswered"
  | "kept"
  | "stays"
  | "notHere"
  | "moving"
  | "chooses"
  | "arriving"
  | "notMoving"
  | "none"
  | HomeRefusal;

export type Carried = "payload" | "none" | "unread" | "another";

export type Facts = { readonly turn: boolean; readonly carried: Carried };

export const FIRST: Stamp = { epoch: 0, by: "", generation: 0 };

export const NONE_HELD: Said = { kind: "none", seen: FIRST };

export type HomeEvent =
  | { readonly kind: "press"; readonly to: string }
  | { readonly kind: "stop" }
  | { readonly kind: "keep" }
  | { readonly kind: "leave" }
  | { readonly kind: "follow"; readonly linked: readonly string[] }
  | {
      readonly kind: "claim";
      readonly home: string;
      readonly copy: Stamp;
      readonly by: string;
    }
  | {
      readonly kind: "received";
      readonly from: string;
      readonly message: Message;
    }
  | {
      readonly kind: "answered";
      readonly to: string;
      readonly asking: Asking;
      readonly message: Message;
      readonly reply: Reply;
    }
  | {
      readonly kind: "refused";
      readonly to: string;
      readonly asking: Asking;
      readonly message: Message;
    }
  | {
      readonly kind: "silent";
      readonly to: string;
      readonly asking: Asking;
      readonly message: Message;
    };

export type Outgoing = {
  readonly to: string;
  readonly asking: Asking;
  readonly message: Message;
};

export type Effect = "took" | "dropped" | "none";

type Turned = {
  readonly here: HomeHere;
  readonly effect: Effect;
  readonly sends: readonly Outgoing[];
  readonly reply: Said | null;
  readonly told: Told;
};

export type Stepped = {
  readonly homes: Homes;
  readonly home: string | null;
  readonly effect: Effect;
  readonly sends: readonly Outgoing[];
  readonly reply: About | null;
  readonly told: Told;
};

type Held = Extract<HomeHere, { readonly kind: "holds" }>;

export const RESTING: Mark = { kind: "rests" };

export const above = (one: Stamp, other: Stamp): boolean => {
  if (one.epoch !== other.epoch) return one.epoch > other.epoch;
  if (one.by !== other.by) return one.by < other.by;
  return one.generation > other.generation;
};

export const sameStamp = (one: Stamp, other: Stamp): boolean =>
  one.epoch === other.epoch &&
  one.by === other.by &&
  one.generation === other.generation;

const sameClaim = (one: Stamp, other: Stamp): boolean =>
  one.epoch === other.epoch && one.by === other.by;

export const highest = (one: Stamp, other: Stamp): Stamp =>
  above(other, one) ? other : one;

export const holdsHome = (here: HomeHere): boolean => here.kind === "holds";

export const heldOf = (homes: Homes): string | null =>
  Object.keys(homes).find((home) => homes[home]!.kind === "holds") ?? null;

export const actsHome = (here: HomeHere): boolean =>
  here.kind === "holds" && here.mark.kind === "rests";

export const saidOf = (here: HomeHere): Said =>
  here.kind === "holds"
    ? { kind: "holds", at: here.at }
    : { kind: "none", seen: here.seen };

export const markAt = (here: Held, generation: number): Stamp => ({
  ...here.at,
  generation,
});

const stampOf = (said: Said): Stamp =>
  said.kind === "holds" ? said.at : said.seen;

const stays = (here: HomeHere, told: Told): Turned => ({
  here,
  effect: "none",
  sends: [],
  reply: null,
  told,
});

const sending = (
  here: HomeHere,
  told: Told,
  sends: readonly Outgoing[],
): Turned => ({ here, effect: "none", sends, reply: null, told });

const raised = (here: Held): HomeHere => {
  const at = markAt(here, here.at.generation + 2);
  return { kind: "holds", at, seen: highest(here.seen, at), mark: RESTING };
};

const heard = (
  here: HomeHere,
  from: string,
  said: Said,
  leaving: boolean,
): Turned => {
  const seen = highest(here.seen, stampOf(said));
  if (here.kind === "none") return stays({ kind: "none", seen }, "none");
  const unchosen =
    here.mark.kind === "chooses" &&
    !leaving &&
    said.kind === "holds" &&
    sameStamp(said.at, markAt(here, here.mark.generation));
  const higher =
    said.kind === "holds"
      ? above(said.at, here.at)
      : above(said.seen, here.seen);
  if (higher && !unchosen)
    return {
      here: { kind: "none", seen },
      effect: "dropped",
      sends: [],
      reply: null,
      told: "moved",
    };
  const settles =
    here.mark.kind === "arriving" &&
    here.mark.from === from &&
    said.kind === "none" &&
    sameStamp(said.seen, here.at);
  return stays({ ...here, seen, mark: settles ? RESTING : here.mark }, "none");
};

const toldOnDrop = (stepped: Turned, to: string, home: string): Turned =>
  stepped.effect === "dropped"
    ? {
        ...stepped,
        sends: [
          {
            to,
            asking: "told",
            message: { kind: "hello", home, said: saidOf(stepped.here) },
          },
        ],
      }
    : stepped;

const movingAt = (here: HomeHere, at: Stamp): here is Held =>
  here.kind === "holds" &&
  here.mark.kind === "moving" &&
  sameStamp(markAt(here, here.mark.generation), at);

const received = (
  here: HomeHere,
  from: string,
  message: Message,
  carried: Carried,
): Turned => {
  if (carried === "another")
    return { ...stays(here, "another"), reply: NONE_HELD };
  if (message.kind === "take" && carried !== "payload")
    return { ...stays(here, "unread"), reply: saidOf(here) };
  if (message.kind === "hello") {
    const after = heard(here, from, message.said, false);
    return { ...after, reply: saidOf(after.here) };
  }
  if (message.kind === "stop") {
    const kept =
      here.kind === "holds" && !above(message.at, here.at)
        ? here
        : { ...here, seen: highest(here.seen, message.at) };
    return { ...stays(kept, "none"), reply: saidOf(kept) };
  }
  if (
    !above(message.at, here.seen) ||
    (here.kind === "holds" && !sameClaim(here.at, message.at))
  )
    return { ...stays(here, "none"), reply: saidOf(here) };
  const taken: HomeHere = {
    kind: "holds",
    at: message.at,
    seen: message.at,
    mark: { kind: "arriving", from },
  };
  return {
    here: taken,
    effect: "took",
    sends: [],
    reply: saidOf(taken),
    told: "none",
  };
};

const leftAt = (here: HomeHere, message: Message): here is Held =>
  here.kind === "holds" &&
  here.mark.kind !== "rests" &&
  here.mark.kind !== "arriving" &&
  message.kind === "hello" &&
  message.said.kind === "holds" &&
  sameStamp(message.said.at, here.at);

const stopAnswered = (
  here: Held,
  to: string,
  at: Stamp,
  reply: Said,
): Turned | null => {
  if (reply.kind === "holds" && sameClaim(reply.at, at) && !above(at, reply.at))
    return stays(
      { ...here, mark: { kind: "chooses", to, generation: at.generation } },
      "took",
    );
  return reply.kind === "holds" &&
    !sameClaim(reply.at, at) &&
    above(reply.at, at)
    ? null
    : stays(raised(here), "stopped");
};

const answered = (
  here: HomeHere,
  to: string,
  asking: Asking,
  message: Message,
  reply: Said,
): Turned => {
  const stopped =
    message.kind === "stop" && movingAt(here, message.at)
      ? stopAnswered(here, to, message.at, reply)
      : null;
  if (stopped !== null) return stopped;
  const after = toldOnDrop(
    heard(here, to, reply, asking === "leave"),
    to,
    message.home,
  );
  if (after.effect === "dropped") return after;
  if (asking === "leave")
    return leftAt(after.here, message)
      ? stays(raised(after.here), "stays")
      : { ...after, told: "stays" };
  if (message.kind !== "take" || !movingAt(after.here, message.at))
    return after;
  return stays(raised(after.here), "ended");
};

const refused = (here: HomeHere, asking: Asking, message: Message): Turned => {
  if (message.kind === "take" && movingAt(here, message.at))
    return stays(raised(here), "ended");
  return stays(
    here,
    asking === "stop" || asking === "leave" ? "unanswered" : "none",
  );
};

const silent = (asking: Asking, here: HomeHere): Turned => {
  if (asking === "move") return stays(here, "waits");
  if (asking === "stop" || asking === "leave") return stays(here, "unanswered");
  return stays(here, "none");
};

const notMoving = (here: HomeHere): Told =>
  here.kind === "none" ? "notHere" : "notMoving";

const pressed = (
  here: HomeHere,
  home: string,
  to: string,
  turn: boolean,
): Turned => {
  if (here.kind === "none") return stays(here, "notHere");
  if (here.mark.kind !== "rests") return stays(here, here.mark.kind);
  if (turn) return stays(here, "turn");
  const at = markAt(here, here.at.generation + 1);
  return sending(
    {
      ...here,
      seen: highest(here.seen, at),
      mark: { kind: "moving", to, generation: at.generation },
    },
    "none",
    [{ to, asking: "move", message: { kind: "take", home, at } }],
  );
};

const asked = (
  here: HomeHere,
  home: string,
  event: "stop" | "keep" | "leave",
): Turned => {
  if (
    here.kind === "none" ||
    (here.mark.kind !== "moving" && here.mark.kind !== "chooses")
  )
    return stays(here, notMoving(here));
  const { to } = here.mark;
  const at = markAt(here, here.mark.generation);
  if (event === "stop" && here.mark.kind === "chooses")
    return stays(here, "chooses");
  if (event === "stop")
    return sending(here, "none", [
      { to, asking: "stop", message: { kind: "stop", home, at } },
    ]);
  if (event === "leave")
    return sending(here, "none", [
      {
        to,
        asking: "leave",
        message: { kind: "hello", home, said: saidOf(here) },
      },
    ]);
  const kept = raised(here);
  return sending(kept, "kept", [
    {
      to,
      asking: "told",
      message: { kind: "hello", home, said: saidOf(kept) },
    },
  ]);
};

const followed = (
  here: HomeHere,
  home: string,
  linked: readonly string[],
): Turned => {
  if (here.kind === "none" || here.mark.kind === "chooses")
    return stays(here, "none");
  const hello = (to: string): Outgoing => ({
    to,
    asking: "follow",
    message: { kind: "hello", home, said: saidOf(here) },
  });
  if (here.mark.kind === "moving")
    return sending(here, "none", [
      {
        to: here.mark.to,
        asking: "follow",
        message: { kind: "take", home, at: markAt(here, here.mark.generation) },
      },
    ]);
  if (here.mark.kind === "arriving")
    return sending(here, "none", [hello(here.mark.from)]);
  return sending(here, "none", linked.map(hello));
};

const claimed = (here: HomeHere, copy: Stamp, by: string): Turned => {
  if (here.kind === "holds") return stays(here, "none");
  const at = {
    epoch: Math.max(copy.epoch, here.seen.epoch) + 1,
    by,
    generation: copy.generation,
  };
  return {
    here: { kind: "holds", at, seen: at, mark: RESTING },
    effect: "took",
    sends: [],
    reply: null,
    told: "none",
  };
};

const turned = (
  here: HomeHere,
  home: string,
  event: HomeEvent,
  facts: Facts,
): Turned => {
  if (event.kind === "press") return pressed(here, home, event.to, facts.turn);
  if (event.kind === "stop" || event.kind === "keep" || event.kind === "leave")
    return asked(here, home, event.kind);
  if (event.kind === "follow") return followed(here, home, event.linked);
  if (event.kind === "claim") return claimed(here, event.copy, event.by);
  if (event.kind === "received")
    return received(here, event.from, event.message, facts.carried);
  if (event.kind === "answered" && event.reply.home === home)
    return answered(
      here,
      event.to,
      event.asking,
      event.message,
      event.reply.said,
    );
  if (event.kind === "answered" || event.kind === "refused")
    return refused(here, event.asking, event.message);
  return silent(event.asking, here);
};

const aboutOf = (event: HomeEvent, held: string | null): string | null => {
  if (event.kind === "claim") return event.home;
  return event.kind === "received" ||
    event.kind === "answered" ||
    event.kind === "refused" ||
    event.kind === "silent"
    ? event.message.home
    : held;
};

const untouched = (
  homes: Homes,
  home: string | null,
  told: Told,
  reply: About | null,
): Stepped => ({ homes, home, effect: "none", sends: [], reply, told });

export const stepHome = (
  homes: Homes,
  event: HomeEvent,
  facts: Facts,
): Stepped => {
  const held = heldOf(homes);
  const home = aboutOf(event, held);
  if (home === null)
    return untouched(
      homes,
      null,
      event.kind === "follow" ? "none" : "notHere",
      null,
    );
  const here = homes[home] ?? null;
  const taking =
    (event.kind === "received" && event.message.kind === "take") ||
    event.kind === "claim";
  const stopping = event.kind === "received" && event.message.kind === "stop";
  if (taking && held !== null && held !== home)
    return untouched(homes, home, "another", {
      home,
      said: here === null ? NONE_HELD : saidOf(here),
    });
  if (here === null && !taking && !stopping)
    return untouched(
      homes,
      home,
      "none",
      event.kind === "received" ? { home, said: NONE_HELD } : null,
    );
  const one = turned(here ?? { kind: "none", seen: FIRST }, home, event, facts);
  const kept =
    here === null && one.effect !== "took" && !stopping
      ? homes
      : { ...homes, [home]: one.here };
  return {
    homes: kept,
    home,
    effect: one.effect,
    sends: one.sends,
    reply: one.reply === null ? null : { home, said: one.reply },
    told: one.told,
  };
};
