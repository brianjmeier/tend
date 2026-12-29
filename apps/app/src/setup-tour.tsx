import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { Client } from "../../../packages/client/src/index";
import {
  GARDENER,
  GATE_SAFETY,
  REPOSITORY,
  startedBy,
  type TendyId,
} from "../../../packages/protocol/src/index";
import {
  ASKED_IN_SETUP,
  notAllowedOf,
  SENSES,
  type Allowed,
} from "../../../packages/protocol/src/overlay";
import type { Data, Tendy } from "../../../packages/view/src/index";
import { machineWords } from "../../../packages/view/src/machines";
import {
  SAFETY_QUESTION,
  SAFETY_SAYS,
  SKIPPED_WORDS,
} from "../../../packages/view/src/safety-setup";
import { nameOf } from "../../../packages/world/src/index";
import { TOPICS, TOPICS_REGION } from "../../../toolkits/garden/topics";
import { asked, FAILED } from "./asked";
import { FolderPicker, foldersOfGarden } from "./kit/folder-picker";
import { Loader } from "./kit/loader";
import { Press } from "./kit/primitives";
import { noticeOf, outcomeOf } from "./outcome";
import { allowSteps } from "./overlay/senses";

type At =
  | { readonly kind: "home" }
  | { readonly kind: "project"; readonly refused: string | null }
  | {
      readonly kind: "starting";
      readonly folder: string;
      readonly started: TendyId | null;
      readonly unkept: string | null;
    }
  | { readonly kind: "later" }
  | { readonly kind: "safety"; readonly refused: string | null }
  | { readonly kind: "checked"; readonly on: boolean }
  | { readonly kind: "senses"; readonly refused: string | null }
  | { readonly kind: "sensed"; readonly allowed: Allowed | null }
  | { readonly kind: "list"; readonly refused: string | null }
  | { readonly kind: "yours"; readonly kept: boolean };

type Asked =
  | { readonly kind: "allowed"; readonly allowed: Allowed }
  | { readonly kind: "refused"; readonly why: string };

export const SENSES_ASKED =
  'macOS asks you once to let Tend use the Microphone, Speech Recognition, Screen Recording and Accessibility, so I hear "hey Tendy" and see the apps you allow me.';

export const SENSES_KEPT_OFF =
  "Listening and watching stay off until you turn them on in Settings.";

export const SENSES_SKIPPED =
  "macOS asks for them the first time you talk to me or have me watch the apps you allow me.";

type Started =
  | { readonly kind: "started"; readonly tendy: TendyId }
  | { readonly kind: "refused"; readonly why: string };

type Place = {
  readonly at: At;
  readonly move: (to: At) => void;
  readonly busy: { current: boolean };
};

const PlaceContext = createContext<Place | null>(null);

export function SetupTourPlace({ children }: { readonly children: ReactNode }) {
  const [at, move] = useState<At>({ kind: "home" });
  const busy = useRef(false);
  const place = useMemo(() => ({ at, move, busy }), [at]);
  return (
    <PlaceContext.Provider value={place}>{children}</PlaceContext.Provider>
  );
}

const linesOf = (at: At, grown: string | null): readonly string[] => {
  if (at.kind === "home")
    return ["This is Home, my garden.", "Every Tendy has one."];
  if (at.kind === "project")
    return ["A bit empty in here.", "What are you working on?"];
  if (at.kind === "starting")
    return grown === null
      ? [`${nameOf(at.folder)}!`, "It gets its own Tendy."]
      : [`Ta-da, ${grown}!`, "It lives in my garden.", "It has its own, too."];
  if (at.kind === "later")
    return ["No rush.", "New Tendy starts one whenever you like."];
  if (at.kind === "safety")
    return ["Some commands break things.", "I'd never. Still."];
  if (at.kind === "checked")
    return at.on
      ? ["Checking my work? Fine.", "Nothing to hide."]
      : ["No Safety.", "I like the trust!"];
  if (at.kind === "senses")
    return ["I can see and hear, too.", "If macOS lets me."];
  if (at.kind === "sensed") {
    if (at.allowed === null)
      return ["Eyes shut, ears off.", "Ask me any time."];
    return notAllowedOf(at.allowed, ASKED_IN_SETUP).length === 0
      ? ["macOS said yes.", "I'm all eyes and ears."]
      : ["macOS said no to some.", "That's fine."];
  }
  if (at.kind === "list")
    return [
      "Setup's done!",
      "There's more to ask me.",
      "Keep the list on my board?",
    ];
  return at.kept
    ? ["Your turn!", "The list is on my board.", "Or tell me what to grow."]
    : ["Your turn!", "Ask me, or tell me what to grow."];
};

export function SetupTour({
  client,
  data,
  home,
  asksSenses,
  onYours,
  onAsk,
}: {
  readonly client: Client;
  readonly data: Data;
  readonly home: Tendy;
  readonly asksSenses: boolean;
  readonly onYours: () => void;
  readonly onAsk: (words: string) => void;
}) {
  const place = useContext(PlaceContext);
  if (place === null)
    throw new Error("The setup tour's place is kept above Home's talk.");
  const { at, move: setAt, busy } = place;
  const [picking, setPicking] = useState(false);
  const grown =
    at.kind === "starting" && at.started !== null
      ? (data.tendies.find((one) => one.id === at.started)?.name ?? null)
      : null;

  const once = (act: () => Promise<void>): void => {
    if (busy.current) return;
    busy.current = true;
    void act().finally(() => {
      busy.current = false;
    });
  };

  const start = (folder: string): void =>
    once(async () => {
      setAt({ kind: "starting", folder, started: null, unkept: null });
      const started = await asked(
        () =>
          client.call("tendies.start", {
            role: GARDENER,
            parent: home.id,
            name: null,
            brief: "",
            machine: home.machine,
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          }),
        (called): Started => {
          const why = noticeOf(called);
          if (why !== null) return { kind: "refused", why };
          const outcome = outcomeOf(called);
          const tendy =
            outcome.kind === "answer" ? startedBy(outcome.answer) : null;
          return tendy === null
            ? {
                kind: "refused",
                why: "Tend could not confirm the new Tendy. Check the sidebar before trying again.",
              }
            : { kind: "started", tendy };
        },
        (why): Started => ({
          kind: "refused",
          why: `${FAILED}: ${why}. A Tendy may still have started: check the sidebar before trying again.`,
        }),
      );
      if (started.kind === "refused")
        return setAt({ kind: "project", refused: started.why });
      const unkept = await asked(
        () =>
          client.call("settings.write", {
            tendy: started.tendy,
            id: REPOSITORY,
            path: [],
            value: folder,
          }),
        noticeOf,
        (why) => `${FAILED}: ${why}`,
      );
      setAt({ kind: "starting", folder, started: started.tendy, unkept });
    });

  const check = (on: boolean): void =>
    once(async () => {
      const refused = await asked(
        () =>
          client.call("settings.write", {
            tendy: home.id,
            id: GATE_SAFETY,
            path: [],
            value: on ? "reviewing" : "yolo",
            ...(!on ? { firstRun: true } : {}),
          }),
        noticeOf,
        (why) => `Safety was not changed: ${FAILED}: ${why}`,
      );
      setAt(
        refused === null
          ? { kind: "checked", on }
          : { kind: "safety", refused },
      );
    });

  const sense = (): void =>
    once(async () => {
      const answer = await asked(
        () => client.call("overlay.allow", { senses: SENSES }),
        (called): Asked => {
          const outcome = outcomeOf(called);
          return outcome.kind === "answer"
            ? { kind: "allowed", allowed: outcome.answer }
            : { kind: "refused", why: outcome.why };
        },
        (why): Asked => ({ kind: "refused", why: `${FAILED}: ${why}` }),
      );
      setAt(
        answer.kind === "allowed"
          ? { kind: "sensed", allowed: answer.allowed }
          : { kind: "senses", refused: answer.why },
      );
    });

  const listNext: At = { kind: "list", refused: null };

  const yours = (kept: boolean): void => {
    setAt({ kind: "yours", kept });
    onYours();
  };

  const unlessBusy = (act: () => void) => (): void => {
    if (!busy.current) act();
  };

  const keep = (): void =>
    once(async () => {
      const board = { kind: "tendy", tendy: home.id } as const;
      const refused = await asked(
        async () => {
          const proposed = outcomeOf(
            await client.call("boards.propose", {
              board,
              edit: { kind: "add", region: TOPICS_REGION },
            }),
          );
          if (proposed.kind !== "answer") return proposed.why;
          if (proposed.answer.kind === "refused")
            return proposed.answer.reasons.join(" ");
          const kept = outcomeOf(
            await client.call("boards.keep", {
              board,
              proposal: proposed.answer.proposal,
            }),
          );
          if (kept.kind !== "answer") return kept.why;
          return kept.answer.kind === "refused"
            ? kept.answer.reasons.join(" ")
            : null;
        },
        (why) => why,
        (why) => `The list was not kept: ${FAILED}: ${why}`,
      );
      if (refused === null) return yours(true);
      setAt({ kind: "list", refused });
    });

  const reply = (words: string, to: At): ReactNode => (
    <Press kind="primary" icon="right" onClick={() => setAt(to)}>
      {words}
    </Press>
  );

  const presses = (): ReactNode => {
    if (at.kind === "home")
      return reply("Nice garden!", { kind: "project", refused: null });
    if (at.kind === "project")
      return (
        <>
          <Press kind="primary" icon="folder" onClick={() => setPicking(true)}>
            Let me show you
          </Press>
          <Press
            kind="quiet"
            icon="clock"
            onClick={() => setAt({ kind: "later" })}
          >
            Nothing yet
          </Press>
        </>
      );
    if (at.kind === "starting") {
      if (at.started === null) return null;
      return reply(grown === null ? "Got it" : `Hi, ${grown}!`, {
        kind: "safety",
        refused: null,
      });
    }
    if (at.kind === "later")
      return reply("Got it", { kind: "safety", refused: null });
    if (at.kind === "safety")
      return (
        <>
          <Press kind="primary" icon="check" onClick={() => check(true)}>
            Yes, check them
          </Press>
          <Press kind="quiet" icon="x" onClick={() => check(false)}>
            No, I trust you
          </Press>
        </>
      );
    if (at.kind === "checked")
      return reply(
        at.on ? "Good!" : "Don't break anything",
        asksSenses ? { kind: "senses", refused: null } : listNext,
      );
    if (at.kind === "senses")
      return (
        <>
          <Press kind="primary" icon="check" onClick={sense}>
            Yes, ask macOS
          </Press>
          <Press
            kind="quiet"
            icon="x"
            onClick={unlessBusy(() => setAt({ kind: "sensed", allowed: null }))}
          >
            Not now
          </Press>
        </>
      );
    if (at.kind === "sensed") return reply("Got it", listNext);
    if (at.kind === "list")
      return (
        <>
          <Press kind="primary" icon="pin" onClick={keep}>
            Yes, keep it
          </Press>
          <Press kind="quiet" icon="x" onClick={unlessBusy(() => yours(false))}>
            No need
          </Press>
        </>
      );
    if (at.kept) return null;
    return TOPICS.map((topic) => (
      <Press
        key={topic.asks}
        kind="quiet"
        icon="comment"
        onClick={() => onAsk(topic.asks)}
      >
        {topic.asks}
      </Press>
    ));
  };

  const unkept =
    at.kind === "starting" && at.unkept !== null
      ? `Its repository was not kept: ${at.unkept}. Choose it on ${grown ?? "the new Tendy"}'s board.`
      : null;
  const refused =
    at.kind === "project" ||
    at.kind === "safety" ||
    at.kind === "senses" ||
    at.kind === "list"
      ? at.refused
      : unkept;
  const notAllowed =
    at.kind === "sensed" && at.allowed !== null
      ? notAllowedOf(at.allowed, ASKED_IN_SETUP)
      : [];
  const pressed = presses();

  return (
    <div
      data-setup-tour={at.kind}
      className="min-h-0 overflow-y-auto px-5 pt-5"
    >
      <h2 className="m-0 font-hand text-[30px] leading-tight font-semibold text-ink">
        {linesOf(at, grown).map((line, index) => (
          <span key={line} className="block text-balance">
            {index === 0 ? line : ` ${line}`}
          </span>
        ))}
      </h2>
      {at.kind === "project" ? (
        <p className="mt-2 mb-0 text-body text-muted">
          Pick its folder and I start a Tendy for it, in my garden.
        </p>
      ) : null}
      {at.kind === "safety" ? (
        <>
          <p className="mt-3 mb-0 text-body font-medium">{SAFETY_QUESTION}</p>
          <p className="mt-1 mb-0 text-body text-muted">{SAFETY_SAYS}</p>
        </>
      ) : null}
      {at.kind === "list" ? (
        <p className="mt-2 mb-0 text-body text-muted">
          Questions about boards, roles, toolkits and more. Each has an Ask
          press that I answer.
        </p>
      ) : null}
      {at.kind === "checked" && !at.on ? (
        <p className="mt-2 mb-0 text-body text-muted">{SKIPPED_WORDS}</p>
      ) : null}
      {at.kind === "senses" ? (
        <p className="mt-2 mb-0 text-body text-muted">{SENSES_ASKED}</p>
      ) : null}
      {at.kind === "sensed" && at.allowed === null ? (
        <p className="mt-2 mb-0 text-body text-muted">{SENSES_SKIPPED}</p>
      ) : null}
      {at.kind === "sensed" && at.allowed !== null ? (
        <p className="mt-2 mb-0 text-body text-muted">
          {notAllowed.length === 0
            ? SENSES_KEPT_OFF
            : `Not allowed: ${notAllowed.join(", ")}. ${allowSteps(notAllowed)} ${SENSES_KEPT_OFF}`}
        </p>
      ) : null}
      {at.kind === "starting" && at.started === null ? (
        <p
          role="status"
          className="mt-3 mb-0 flex items-center gap-2 text-body text-muted"
        >
          <Loader />
          <span>Starting a Tendy for {nameOf(at.folder)}…</span>
        </p>
      ) : null}
      {refused === null ? null : (
        <p
          role="alert"
          className="mt-3 mb-0 whitespace-pre-wrap text-body text-red"
        >
          {refused}
        </p>
      )}
      {pressed === null ? null : (
        <div
          className="mt-4 flex flex-wrap gap-2"
          onClickCapture={(event) =>
            event.detail > 1 ? event.stopPropagation() : undefined
          }
        >
          {pressed}
        </div>
      )}
      {picking ? (
        <FolderPicker
          title="The project's folder"
          value={null}
          takes="repository"
          place={foldersOfGarden(
            client.call,
            home.id,
            machineWords(home.machine),
          )}
          onTake={(folder) => {
            setPicking(false);
            start(folder);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </div>
  );
}
