import { KEEPS_NO_SENDS } from "./composer/attachments";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { SETTINGS_TOPICS } from "../../../packages/protocol/src/index";
import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { NO_ALERTS } from "./asks/alerts";
import { Sprite } from "./face/sprite";
import { SproutKey } from "./kit/logo";
import { cx } from "./kit/icons";
import { Press } from "./kit/primitives";
import { memoryNotes } from "../scenes/notes";
import { sceneClient } from "../scenes/client";
import { heldArrivals, type HeldArrivals } from "./phone/arrivals";
import { FirstWindow } from "./first-home";
import { FERN, PLOTMATE } from "../scenes/decide";
import { practice } from "../scenes/hero";
import { partsScene } from "../scenes/parts";
import { NOTHING_MORE, SceneApp, type ScenePorts } from "../scenes/scene-app";
import { SEE } from "../scenes/see";
import { played, type Scene } from "../scenes/timeline";

export type TourPorts = Pick<
  ScenePorts,
  | "clock"
  | "every"
  | "appearance"
  | "leaves"
  | "scroll"
  | "visibility"
  | "screens"
  | "platform"
>;

const guide = [
  {
    words:
      "Hi, I’m Tendy. Let’s try a practice garden. Nothing here changes your Home or sends work to your agents.",
    scene: null,
    ms: 6200,
  },
  {
    words:
      "This is Plotmate, a practice garden inside Home. Its Gardener drew what’s holding up the release. Open a Tendy here or use Jump to find one by name.",
    scene: () => practice(false),
    ms: 9500,
  },
  {
    words:
      "Try an answer and see what Fern does. Nothing leaves this practice garden.",
    scene: () => practice(true),
    ms: 0,
  },
  {
    words:
      "Have a question about the drawing? Open the numbered comment or pick a part and leave your own. I’ll answer right there.",
    scene: () => SEE,
    ms: 11000,
  },
  {
    words:
      "Each Tendy has a role. Watch Moss fix a test and Clover review it. A toolkit gives them tools to use and listeners that can act when something changes.",
    scene: () => partsScene(new Set()),
    ms: 14000,
  },
  {
    words: `Your Home is ready. Tell Tendy what you want to work on. You can revisit this tour in Settings under ${SETTINGS_TOPICS.look}.`,
    scene: null,
    ms: 0,
  },
] as const;

function Example({
  ports,
  make,
  arrivals,
  board,
}: {
  readonly arrivals: HeldArrivals;
  readonly ports: TourPorts;
  readonly make: () => Scene;
  readonly board: RefObject<HTMLDivElement | null>;
}) {
  const started = useRef(false);
  const [sample] = useState(() => {
    const scene = make();
    const clock = manualClock(FIXTURE_NOW);
    return {
      scene,
      clock,
      starts: memoryNotes().notes,
      ...sceneClient(scene, clock, document, () => board.current),
    };
  });
  useEffect(() => {
    const { scene, stage, clock } = sample;
    const start = ports.clock.monotonic() - clock.monotonic();
    if (!started.current) {
      started.current = true;
      arrivals.hand({ kind: "tendy", tendy: PLOTMATE });
      played(scene.steps, stage, clock, ports.leaves.still());
      clock.advance(0);
    }
    return ports.every(50, () =>
      clock.advance(
        Math.max(0, ports.clock.monotonic() - start - clock.monotonic()),
      ),
    );
  }, [sample, arrivals, ports.clock, ports.every, ports.leaves]);
  return (
    <FirstWindow.Provider value="manual">
      <SceneApp
        offered={NOTHING_MORE}
        alerts={NO_ALERTS}
        arrivals={arrivals}
        client={sample.client}
        scene={sample.scene}
        ports={{
          ...ports,
          starts: sample.starts,
          clock: sample.clock,
          appearance: {
            ...ports.appearance,
            choose: async () =>
              "Change appearance in Tend after leaving the tour.",
          },
          outside: {
            open: () => {},
            copy: async () => {},
            file: async () => ({ kind: "desktop" }),
          },
          files: {
            pick: async () => [],
            read: async () => new Uint8Array(),
            kept: KEEPS_NO_SENDS,
          },
        }}
      />
    </FirstWindow.Provider>
  );
}

export default function Tour({
  ports,
  onReturn,
}: {
  readonly ports: TourPorts;
  readonly onReturn: () => void;
}) {
  const [step, go] = useState(0);
  const [auto, run] = useState(() => !ports.leaves.still());
  const [arrivals] = useState(heldArrivals);
  const board = useRef<HTMLDivElement>(null);
  const instructions = useRef<HTMLElement>(null);
  useLayoutEffect(
    () => instructions.current?.focus({ preventScroll: true }),
    [step],
  );
  const [waiting, point] = useState(false);
  useEffect(() => {
    const root = board.current;
    if (step !== 2 || root === null) return;
    const refresh = () =>
      point(root.querySelector('[data-need="you"]') !== null);
    const observer = new MutationObserver(refresh);
    observer.observe(root, { childList: true, subtree: true });
    refresh();
    return () => {
      observer.disconnect();
      point(false);
    };
  }, [step]);
  const current = guide[step];
  const delay = current?.ms;
  useEffect(() => {
    if (!auto || !delay) return;
    const timer = ports.clock.setTimeout(() => go(step + 1), delay);
    return () => ports.clock.clearTimeout(timer);
  }, [auto, delay, ports.clock, step]);
  if (!current) return null;
  const find = () => arrivals.hand({ kind: "question", tendy: FERN });
  const stop = () => run(false);
  const shortcut = (event: KeyboardEvent<HTMLElement>) => {
    if (
      step !== 2 ||
      !waiting ||
      event.key !== "t" ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing
    )
      return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    event.preventDefault();
    event.stopPropagation();
    find();
  };
  return (
    <div
      data-tour={step}
      className="flex h-full min-h-0 flex-col justify-center bg-paper text-ink"
    >
      {current.scene && (
        <div
          key={step}
          ref={board}
          className="min-h-0 flex-1 overflow-y-auto [&>[data-window]]:h-full [&>[data-window]]:min-h-[620px]"
          onPointerDownCapture={stop}
          onKeyDownCapture={stop}
        >
          <Example
            arrivals={arrivals}
            make={current.scene}
            ports={ports}
            board={board}
          />
        </div>
      )}
      <section
        ref={instructions}
        onKeyDown={shortcut}
        tabIndex={-1}
        aria-label="Practice garden"
        className={cx(
          "overflow-y-auto px-3 py-3 pb-[max(12px,var(--safe-area-inset-bottom,env(safe-area-inset-bottom)))] outline-none",
          current.scene && "max-h-[50%]",
        )}
      >
        <div className="mx-auto flex max-w-[680px] items-start justify-center gap-2">
          <Sprite
            palette="home"
            pose={step === 0 ? "quiet" : "presenting"}
            size={current.scene ? "garden" : "big"}
            ahead={ports.leaves.still() ? null : 0}
          />
          <div
            className={cx(
              "min-w-0 rounded-card border border-line bg-card p-3",
              !current.scene && "sm:p-5",
            )}
          >
            <p
              aria-live="polite"
              className={
                step === 0
                  ? "m-0 max-w-[30ch] text-[clamp(20px,2.3vw,32px)] font-semibold leading-[1.2] tracking-tight"
                  : "m-0 max-w-[54ch] text-body leading-relaxed"
              }
            >
              {step === 2 && waiting ? (
                <>
                  Fern needs your call. Press <SproutKey said="T" /> or choose
                  Find Fern to see the question.
                </>
              ) : (
                current.words
              )}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1 text-ui">
              {step > 0 && (
                <Press kind="quiet" icon="left" onClick={() => go(step - 1)}>
                  Back
                </Press>
              )}
              <span className="px-1 text-meta text-muted">
                {step + 1} / {guide.length}
              </span>
              {delay !== 0 && (
                <Press
                  kind="quiet"
                  icon={auto ? "square" : "play"}
                  onClick={() => run(!auto)}
                >
                  {auto ? "Pause" : "Auto"}
                </Press>
              )}
              {step === 2 && waiting && (
                <Press kind="primary" icon="sprout" onClick={find}>
                  Find Fern
                </Press>
              )}
              {step < guide.length - 1 && (
                <Press kind="ghost" icon="x" onClick={onReturn}>
                  Skip the tour
                </Press>
              )}
              {step === guide.length - 1 ? (
                <Press kind="primary" icon="left" onClick={onReturn}>
                  Return to Tend
                </Press>
              ) : (
                <Press
                  kind={step === 2 ? "quiet" : "primary"}
                  icon="right"
                  onClick={() => go(step + 1)}
                >
                  Next
                </Press>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
