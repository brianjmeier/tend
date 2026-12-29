import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useEffect, useMemo, useState } from "react";

import type { Client } from "../../../packages/client/src/index";
import {
  GATE_SAFETY,
  SettingId,
  type Json,
  type Picked,
} from "../../../packages/protocol/src/index";
import {
  linkedWith,
  linkedWithout,
  type LinkStage,
  type PlaceRow,
  type ProgramLine,
  type SetUp,
} from "../../../packages/view/src/set-up";
import type { Data, Tendy } from "../../../packages/view/src/index";
import {
  reviewerLadders,
  SAFETY_QUESTION,
  SAFETY_SAYS,
  SKIPPED_WORDS,
} from "../../../packages/view/src/safety-setup";
import type { Every } from "./conversation/transcript";
import { TendMark } from "./kit/wordmark";
import { LastHeard } from "./kit/heard";
import { cx, Icon } from "./kit/icons";
import { FOCUS_RING, pressClass } from "./kit/primitives";
import { noticeOf, outcomeOf, pickerHostOf, readPicks } from "./outcome";
import {
  FIRST_RUN,
  LADDERS,
  PROGRAMS,
  useSetUp,
  valueIn,
  type LaddersRead,
} from "./use-set-up";
import { ProgramMark } from "./kit/program-mark";
import { ReviewerPick } from "./kit/reviewer-pick";
import type { PickerHost, Picks } from "./kit/route-picker";

export { LINKS_EVERY_MS } from "./use-machine-links";

const MACHINES_LINKED = SettingId.spelled("machines.linked");

type Step = "programs" | "safety";

type Pressed =
  | { readonly kind: "ready" }
  | { readonly kind: "busy" }
  | { readonly kind: "refused"; readonly why: string };

const READY: Pressed = { kind: "ready" };

const refusedOr = (why: string | null): Pressed =>
  why === null ? READY : { kind: "refused", why };

function Stage({ stage }: { readonly stage: LinkStage }) {
  if (stage.kind === "connected")
    return <span className="flex-none text-meta text-muted">connected</span>;
  if (stage.kind === "notConnected")
    return <LastHeard words={stage.heard} className="" />;
  return null;
}

function StageLine({
  row,
  onRetry,
}: {
  readonly row: PlaceRow;
  readonly onRetry: (machine: string) => void;
}) {
  if (row.kind !== "linked") return null;
  if (row.stage.kind === "connecting")
    return (
      <p role="status" className="m-0 px-3 pb-2 pl-[36px] text-meta text-muted">
        {row.stage.words}
      </p>
    );
  if (row.stage.kind !== "failed") return null;
  return (
    <div className="flex flex-col items-start gap-2 px-3 pb-2 pl-[36px]">
      <p className="m-0 text-meta text-red">{row.stage.words}</p>
      <button
        type="button"
        className={pressClass("quiet")}
        onClick={() => onRetry(row.machine)}
      >
        <Icon name="retry" size={14} />
        Try again
      </button>
    </div>
  );
}

function PlaceStep({
  shown,
  onChoose,
  onPress,
  onLetGo,
  onRetry,
  pressed,
}: {
  readonly shown: Extract<SetUp, { readonly kind: "place" }>;
  readonly onChoose: (machine: string) => void;
  readonly onPress: () => void;
  readonly onLetGo: (machine: string) => void;
  readonly onRetry: (machine: string) => void;
  readonly pressed: Pressed;
}) {
  const { press } = shown;
  return (
    <>
      <RadioGroup
        value={shown.chosen}
        onValueChange={(next) => onChoose(next as string)}
        aria-labelledby="first-page-question"
        className="flex flex-col overflow-hidden rounded-card border border-line bg-card"
      >
        {shown.rows.map((row) => (
          <div
            key={row.machine}
            data-place={row.kind}
            className={cx(
              "flex flex-col border-b border-line last:border-b-0",
              shown.chosen === row.machine ? "bg-selected" : "",
            )}
          >
            <div className="flex items-center">
              <Radio.Root
                value={row.machine}
                aria-label={row.label}
                className={cx(
                  "flex h-10 min-w-0 flex-1 cursor-pointer items-center gap-[10px] border-0 bg-transparent px-3 text-left text-ui text-ink enabled:hover:bg-hover data-checked:hover:bg-transparent",
                  FOCUS_RING,
                )}
              >
                <span className="flex text-muted" aria-hidden="true">
                  <Icon name="machine" size={14} />
                </span>
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                {row.kind === "linked" ? <Stage stage={row.stage} /> : null}
                {row.kind === "host" ? (
                  <span className="flex-none text-meta text-faint">
                    ssh host
                  </span>
                ) : null}
                <span className="flex w-[14px] text-ink" aria-hidden="true">
                  {shown.chosen === row.machine ? (
                    <Icon name="check" size={14} />
                  ) : null}
                </span>
              </Radio.Root>
              {row.kind === "linked" ? (
                <button
                  type="button"
                  aria-label={`Let go of ${row.machine}`}
                  title={`Let go of ${row.machine}`}
                  className={cx(pressClass("ghost"), "mr-2")}
                  onClick={() => onLetGo(row.machine)}
                >
                  <Icon name="x" size={14} />
                  Let go
                </button>
              ) : null}
            </div>
            <StageLine row={row} onRetry={onRetry} />
          </div>
        ))}
      </RadioGroup>
      {shown.hostsNotes.length === 0 ? null : (
        <div data-hosts-notes="" className="flex flex-col gap-1">
          {shown.hostsNotes.map((words) => (
            <p key={words} className="m-0 text-meta text-muted">
              {words}
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          className={pressClass("primary")}
          disabled={pressed.kind === "busy" || press.kind === "wait"}
          onClick={onPress}
        >
          <Icon
            name={press.kind === "connect" ? "machine" : "sprout"}
            size={14}
          />
          {press.words}
        </button>
        {pressed.kind === "refused" ? (
          <p role="alert" className="m-0 text-meta text-red">
            {pressed.why}
          </p>
        ) : null}
      </div>
    </>
  );
}

function ProgramRow({
  line,
  onAdd,
  busy,
}: {
  readonly line: ProgramLine;
  readonly onAdd: (line: ProgramLine) => void;
  readonly busy: boolean;
}) {
  return (
    <div
      data-program={line.key}
      className="flex min-h-11 items-center gap-[10px] border-b border-line px-3 py-[6px] last:border-b-0"
    >
      <span className="flex text-ink">
        <ProgramMark kind={line.adapter} size={14} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="whitespace-normal break-words text-ui text-ink">
          {line.name} <span className="text-muted">on {line.where}</span>
        </span>
        <span className="whitespace-normal break-words font-mono text-meta text-muted">
          {line.path}
        </span>
      </span>
      {line.added ? (
        <span className="inline-flex flex-none items-center gap-[4px] text-meta text-muted">
          <Icon name="check" size={12} />
          Added
        </span>
      ) : (
        <button
          type="button"
          aria-label={`Add ${line.name} on ${line.where}`}
          className={pressClass("quiet")}
          disabled={busy}
          onClick={() => onAdd(line)}
        >
          <Icon name="plus" size={14} />
          Add
        </button>
      )}
    </div>
  );
}

function ProgramsStep({
  shown,
  onAdd,
  onNext,
  pressed,
}: {
  readonly shown: Extract<SetUp, { readonly kind: "programs" }>;
  readonly onAdd: (line: ProgramLine) => void;
  readonly onNext: () => void;
  readonly pressed: Pressed;
}) {
  return (
    <>
      {shown.lines.length === 0 ? null : (
        <div className="flex flex-col overflow-hidden rounded-card border border-line bg-card">
          {shown.lines.map((line) => (
            <ProgramRow
              key={line.key}
              line={line}
              onAdd={onAdd}
              busy={pressed.kind === "busy"}
            />
          ))}
        </div>
      )}
      {shown.reading ? (
        <p role="status" className="m-0 text-meta text-muted">
          Looking for programs.
        </p>
      ) : null}
      {shown.notes.map((words) => (
        <p key={words} className="m-0 text-meta text-muted">
          {words}
        </p>
      ))}
      <p className="m-0 text-meta text-muted">{shown.later}</p>
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          className={pressClass("primary")}
          onClick={onNext}
        >
          <Icon name="chevron_r" size={14} />
          Go on to Safety
        </button>
        {pressed.kind === "refused" ? (
          <p role="alert" className="m-0 text-meta text-red">
            {pressed.why}
          </p>
        ) : null}
      </div>
    </>
  );
}

function SafetyStep({
  picks,
  host,
  ladders,
  pressed,
  onSetUp,
  onSkip,
  onBack,
}: {
  readonly picks: Picks;
  readonly host: PickerHost;
  readonly ladders: LaddersRead;
  readonly pressed: Pressed;
  readonly onSetUp: (picked: Picked, ladders: Json) => void;
  readonly onSkip: () => void;
  readonly onBack: () => void;
}) {
  const [chosen, setChosen] = useState<Picked | null>(null);
  const reading = ladders.kind === "reading";
  const busy = pressed.kind === "busy";
  return (
    <>
      <p className="m-0 text-ui text-ink">{SAFETY_SAYS}</p>
      <div className="flex flex-col gap-3 rounded-card border border-line bg-card px-3 py-3">
        {chosen === null ? null : (
          <span className="text-meta text-muted">The reviewer runs on</span>
        )}
        <ReviewerPick
          picks={picks}
          host={host}
          chosen={chosen}
          onChoose={setChosen}
        />
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className={pressClass("primary")}
            disabled={busy || chosen === null || reading}
            onClick={() =>
              chosen !== null && ladders.kind === "read"
                ? onSetUp(chosen, ladders.ladders)
                : undefined
            }
          >
            <Icon name="check" size={14} />
            Set up Safety
          </button>
          {reading && chosen !== null ? (
            <p className="m-0 text-meta text-muted">Reading what Home keeps.</p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-col items-start gap-2">
        <p className="m-0 text-meta text-muted">{SKIPPED_WORDS}</p>
        <button
          type="button"
          className={pressClass("quiet")}
          disabled={busy}
          onClick={onSkip}
        >
          <Icon name="chevron_r" size={14} />
          Skip Safety
        </button>
      </div>
      <div className="flex flex-col items-start gap-2">
        <button
          type="button"
          className={pressClass("ghost")}
          disabled={busy}
          onClick={onBack}
        >
          <Icon name="chevron_l" size={14} />
          Back to programs
        </button>
        {pressed.kind === "refused" ? (
          <p role="alert" className="m-0 text-meta text-red">
            {pressed.why}
          </p>
        ) : null}
      </div>
    </>
  );
}

const usePicksOn = (client: Client, home: Tendy | null, step: Step): Picks => {
  const [picks, setPicks] = useState<Picks>({ kind: "reading" });
  const id = home?.id ?? null;
  const machine = home?.machine ?? null;
  useEffect(() => {
    if (id === null || machine === null || step !== "safety") return;
    let live = true;
    void readPicks(client.call, { kind: "garden", garden: id, machine }).then(
      (read) => {
        if (live) setPicks(read);
      },
    );
    return () => {
      live = false;
    };
  }, [client, id, machine, step]);
  return picks;
};

export function FirstPage({
  client,
  data,
  now,
  every,
  onOpen,
}: {
  readonly client: Client;
  readonly data: Data;
  readonly now: number;
  readonly every: Every;
  readonly onOpen: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [pressed, setPressed] = useState<Pressed>(READY);
  const [step, setStep] = useState<Step>("programs");
  const { shown, ladders, readLinks, readListed } = useSetUp(
    client,
    data,
    now,
    every,
    chosen,
  );
  const home = shown.kind === "programs" ? shown.home : null;
  const homeId = home?.id ?? null;
  const picks = usePicksOn(client, home, step);
  const picker = useMemo(() => pickerHostOf(client.call), [client]);
  const onSafety = shown.kind === "programs" && step === "safety";

  const linkedNow = async (
    change: (linked: Json) => Json,
  ): Promise<string | null> => {
    const listedHere = outcomeOf(await client.call("settings.listHere", {}));
    if (listedHere.kind !== "answer") return listedHere.why;
    const why = noticeOf(
      await client.call("settings.writeHere", {
        id: MACHINES_LINKED,
        path: [],
        value: change(valueIn(listedHere.answer, MACHINES_LINKED)),
      }),
    );
    await readLinks();
    return why;
  };

  const acted = async (act: () => Promise<string | null>): Promise<void> => {
    setPressed({ kind: "busy" });
    setPressed(refusedOr(await act()));
  };

  const press = (): void => {
    if (shown.kind !== "place") return;
    const { press: chosenPress } = shown;
    if (chosenPress.kind === "connect")
      void acted(() =>
        linkedNow((linked) => linkedWith(linked, chosenPress.host)),
      );
    if (chosenPress.kind === "start")
      void acted(async () =>
        noticeOf(
          await client.call("tendies.startHome", {
            machine: chosenPress.machine,
          }),
        ),
      );
  };

  const letGo = (machine: string): void => {
    if (chosen === machine) setChosen(null);
    void acted(() => linkedNow((linked) => linkedWithout(linked, machine)));
  };

  const retry = (machine: string): void => {
    void acted(async () => {
      const why = noticeOf(
        await client.call("machines.press", { machine, verb: "restart" }),
      );
      await readLinks();
      return why;
    });
  };

  const add = (line: ProgramLine): void => {
    if (homeId === null) return;
    void acted(async () => {
      const why =
        line.programs === null
          ? null
          : noticeOf(
              await client.call("settings.write", {
                tendy: homeId,
                id: PROGRAMS,
                path: [],
                value: line.programs,
              }),
            );
      const laddered =
        why !== null || line.ladders === null
          ? why
          : noticeOf(
              await client.call("settings.write", {
                tendy: homeId,
                id: LADDERS,
                path: [],
                value: line.ladders,
              }),
            );
      await readListed();
      return laddered;
    });
  };

  const safetyWritten = (
    writes: readonly (readonly [SettingId, Json])[],
  ): void => {
    if (homeId === null) return;
    void acted(async () => {
      for (const [id, value] of writes) {
        const why = noticeOf(
          await client.call("settings.write", {
            tendy: homeId,
            id,
            path: [],
            value,
            ...(id === GATE_SAFETY && value === "yolo"
              ? { firstRun: true }
              : {}),
          }),
        );
        if (why !== null) return why;
      }
      onOpen();
      return null;
    });
  };

  return (
    <div
      className="flex min-h-full items-center justify-center bg-paper py-10 text-ink"
      data-app=""
      data-first-page={onSafety ? "safety" : shown.kind}
    >
      <section
        aria-labelledby="first-page-question"
        className="flex w-full max-w-[460px] flex-col gap-4 px-6"
      >
        <div className="-ml-2 self-start text-accent-text">
          <TendMark />
        </div>
        <h1
          id="first-page-question"
          className="m-0 text-page-heading font-semibold"
        >
          {onSafety ? SAFETY_QUESTION : shown.question}
        </h1>
        {shown.kind === "place" ? (
          <PlaceStep
            shown={shown}
            pressed={pressed}
            onChoose={(machine) => {
              setChosen(machine);
              setPressed(READY);
            }}
            onPress={press}
            onLetGo={letGo}
            onRetry={retry}
          />
        ) : null}
        {shown.kind === "programs" && !onSafety ? (
          <ProgramsStep
            shown={shown}
            pressed={pressed}
            onAdd={add}
            onNext={() => {
              setPressed(READY);
              setStep("safety");
            }}
          />
        ) : null}
        {onSafety ? (
          <SafetyStep
            picks={picks}
            host={picker}
            ladders={ladders}
            pressed={pressed}
            onSetUp={(picked, kept) =>
              safetyWritten([
                [LADDERS, reviewerLadders(kept, picked)],
                [GATE_SAFETY, "reviewing"],
                [FIRST_RUN, "answered"],
              ])
            }
            onSkip={() =>
              safetyWritten([
                [GATE_SAFETY, "yolo"],
                [FIRST_RUN, "answered"],
              ])
            }
            onBack={() => {
              setPressed(READY);
              setStep("programs");
            }}
          />
        ) : null}
      </section>
    </div>
  );
}
