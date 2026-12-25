import { needsSdkReview } from "../../../../packages/protocol/src/toolkit-help";
import { hereMachineOf } from "../../../../packages/view/src/machines";
import { useLive } from "../descriptions/live";
import { WordsContext } from "../transcript/words-context";
import { AskHome } from "../settings/ask-home";
import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { Clock } from "../../../../packages/world/src/index";
import { StandingBanner } from "../kit/banner";
import { cx, Icon } from "../kit/icons";
import { EmptyState, NAV_GLYPH, Press, pressClass } from "../kit/primitives";
import { glyphPressClass } from "../kit/glyph-press";
import { Tip } from "../kit/tip";
import { Segmented } from "../kit/segmented";
import { Status } from "../kit/status";
import { ROW } from "../settings/row";
import { RowLabel, subLine } from "../settings/row-label";
import {
  buildsShown,
  candidateId,
  downloadedOf,
  isNewer,
  offeredName,
  PHONES_FOLLOW,
  runningName,
  staysWords,
  keptLineOf,
  progressOf,
  updateLineOf,
  updateStatusOf,
  versionWordsOf,
  type Offers,
  type UpdateLine,
  type UpdatePress,
  type UpdateSnapshot,
  type UpdatesPort,
} from "./updates";
import { BehindData } from "./behind-data";
import { StartingNewTend, type Refreshing } from "./refreshing";
import { useBuildStanding } from "./use-build-standing";
import { useUpdateSnapshot } from "./use-update-snapshot";

export { BUILDS_EVERY_MS } from "./use-build-standing";

export type DaemonStanding = "up" | "down";

type Actions = {
  readonly port: UpdatesPort;
  readonly accept: (next: UpdateSnapshot) => void;
  readonly fail: (error: unknown) => void;
};

const workOf = (
  port: UpdatesPort,
  press: UpdatePress,
): Promise<UpdateSnapshot> => {
  switch (press.act) {
    case "install":
      return port.install(press.token);
    case "switchNow":
      return port.switchNow();
    case "retry":
      return port.retry();
    case "cancel":
      return port.cancel();
  }
};

function UpdateActions({
  actions,
  press,
  cancel,
  sidebar,
}: {
  readonly actions: Actions;
  readonly press: UpdatePress | null;
  readonly cancel: boolean;
  readonly sidebar: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const running = useRef(false);
  const run = (action: UpdatePress): void => {
    if (running.current) return;
    running.current = true;
    setPending(true);
    void workOf(actions.port, action)
      .then(actions.accept, actions.fail)
      .finally(() => {
        running.current = false;
        setPending(false);
        setConfirm(false);
      });
  };
  if (!press && !cancel) return null;
  if (confirm && press?.act === "switchNow")
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <span role="alert" className="text-meta text-ink">
          Refreshing now can interrupt work in every garden on this machine.
        </span>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={pending}
            className={pressClass("danger")}
            onClick={() => run(press)}
          >
            <Icon name="retry" size={14} />
            Interrupt and refresh
          </button>
          <button
            type="button"
            disabled={pending}
            className={pressClass("ghost")}
            onClick={() => setConfirm(false)}
          >
            Keep waiting
          </button>
        </div>
      </div>
    );
  return (
    <div
      className={cx(
        "flex flex-wrap items-center gap-1",
        sidebar && "w-full [&>button]:grow [&>button]:justify-center",
      )}
    >
      {press && (
        <button
          type="button"
          className={pressClass("primary")}
          aria-busy={pending}
          disabled={pending}
          onClick={() =>
            press.act === "switchNow" ? setConfirm(true) : run(press)
          }
        >
          <Icon name={press.icon} size={14} />
          {press.label}
        </button>
      )}
      {cancel && (
        <button
          type="button"
          className={pressClass("ghost")}
          disabled={pending}
          onClick={() => run({ act: "cancel", label: "Cancel", icon: "x" })}
        >
          Cancel
        </button>
      )}
    </div>
  );
}

const steps = ["Download", "Install", "Refresh"] as const;

const currentStep = (phase: UpdateSnapshot["phase"]): number | null => {
  switch (phase) {
    case "downloading":
      return 0;
    case "staging":
    case "ready":
      return 1;
    case "staged":
    case "waiting":
    case "installing":
      return 2;
    default:
      return null;
  }
};

function UpdateSteps({
  snapshot,
  sidebar,
}: {
  readonly snapshot: UpdateSnapshot;
  readonly sidebar: boolean;
}) {
  const current = currentStep(snapshot.phase);
  if (current === null) return null;
  const download = snapshot.phase === "downloading";
  const percent =
    download && snapshot.total && snapshot.downloaded !== null
      ? Math.round((snapshot.downloaded / snapshot.total) * 100)
      : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <ol
        aria-label="Update steps"
        className="m-0 grid list-none grid-cols-3 gap-1 p-0"
      >
        {steps.map((label, index) => (
          <li
            key={label}
            aria-current={index === current ? "step" : undefined}
            className={cx(
              "flex min-w-0 flex-col gap-1 text-fact",
              index === current
                ? "font-semibold text-accent-text"
                : "text-muted",
            )}
          >
            <span
              className={cx(
                "h-1 rounded-full",
                index <= current ? "bg-accent" : "bg-line",
              )}
            />
            <span className="flex items-center justify-center gap-0.5">
              {index < current && <Icon name="check" size={12} />}
              {label}
            </span>
          </li>
        ))}
      </ol>
      {download && (
        <>
          {sidebar && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-meta tabular-nums text-muted">
              <span>
                {snapshot.downloaded === null
                  ? "Downloading…"
                  : downloadedOf(snapshot.downloaded, snapshot.total)}
              </span>
              {percent !== undefined && (
                <span className="font-semibold text-accent-text">
                  {percent}%
                </span>
              )}
            </div>
          )}
          <div
            role="progressbar"
            aria-label="Download progress"
            aria-valuenow={percent}
            className="h-1.5 w-full overflow-hidden rounded-full bg-line"
          >
            <div
              className={cx(
                "h-full rounded-full bg-accent",
                percent === undefined && "motion-safe:animate-pulse",
              )}
              style={{ width: percent === undefined ? "100%" : `${percent}%` }}
            />
          </div>
        </>
      )}
    </div>
  );
}

const helper = (phase: UpdateSnapshot["phase"]): string | null => {
  switch (phase) {
    case "downloading":
      return "Tend downloads and checks the update while you work.";
    case "staging":
      return "Installing and checking the new version…";
    case "staged":
      return "Choose Refresh to restart Tend once active work finishes.";
    case "waiting":
      return "Tend will refresh when the work finishes.";
    case "installing":
      return "Refreshing Tend…";
    default:
      return null;
  }
};

const isCancelable = (snapshot: UpdateSnapshot) =>
  snapshot.phase === "downloading" ||
  (snapshot.phase === "waiting" && snapshot.waiting !== null);

function WhatsNew({ page }: { readonly page: string }) {
  const words = useContext(WordsContext);
  return words === null ? null : (
    <span>
      <Press kind="ghost" icon="external" onClick={() => words.open(page)}>
        See what’s new
      </Press>
    </span>
  );
}

function UpdateControl({
  snapshot,
  actions,
  sidebar,
}: {
  readonly snapshot: UpdateSnapshot;
  readonly actions: Actions;
  readonly sidebar: boolean;
}) {
  const line = updateLineOf(snapshot);
  const press: UpdatePress | null =
    line.kind === "news"
      ? line.press
      : snapshot.phase === "idle"
        ? { label: "Check for updates", act: "retry", icon: "retry" }
        : null;
  const hint = helper(snapshot.phase);
  if (!press && !hint && !isCancelable(snapshot)) return null;
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col gap-2",
        !sidebar && "w-full max-w-[26rem]",
      )}
      onClickCapture={(event) => {
        if (event.detail > 1) event.stopPropagation();
      }}
    >
      {snapshot.page === null ? null : <WhatsNew page={snapshot.page} />}
      <UpdateSteps snapshot={snapshot} sidebar={sidebar} />
      {hint && <p className="m-0 text-meta leading-snug text-muted">{hint}</p>}
      <UpdateActions
        key={`${snapshot.token}:${snapshot.phase}`}
        actions={actions}
        press={press}
        cancel={isCancelable(snapshot)}
        sidebar={sidebar}
      />
    </div>
  );
}

type SidebarRelease = UpdateSnapshot & { readonly version: string };

const hasSidebarRelease = (
  snapshot: UpdateSnapshot | null,
): snapshot is SidebarRelease =>
  snapshot?.version != null &&
  isNewer({ ...snapshot, version: snapshot.version }) &&
  snapshot.phase !== "idle" &&
  snapshot.phase !== "unavailable";

const UNDER_WAY: ReadonlySet<UpdateSnapshot["phase"]> = new Set([
  "checking",
  "downloading",
  "staging",
]);

function SidebarUpdate({
  snapshot,
  actions,
  failure,
}: {
  readonly snapshot: SidebarRelease;
  readonly actions: Actions;
  readonly failure: string | null;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const line = updateLineOf(snapshot);
  const problem =
    failure !== null ||
    (snapshot.message !== null && snapshot.phase === "staged") ||
    snapshot.phase === "failed" ||
    snapshot.phase === "ready" ||
    snapshot.phase === "incomplete";
  const label = problem
    ? "Update needs attention"
    : updateStatusOf(snapshot).words;
  const dismiss = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !panel.current?.contains(target) &&
        !trigger.current?.contains(target)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    panel.current?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);

  let detail: string | null = null;
  if (snapshot.phase === "checking") detail = progressOf(snapshot);
  else if (snapshot.phase === "waiting" && snapshot.waiting === null)
    detail = "Checking for active work…";
  else if (snapshot.phase === "staged")
    detail = [
      snapshot.staged.untested ? "Untested build" : "",
      snapshot.message,
    ]
      .filter(Boolean)
      .join(". ");
  else if (line.kind === "news" && (snapshot.phase === "waiting" || problem))
    detail = line.words;

  return (
    <>
      <Tip detail={null} text={`Updates · ${label}`} keys={null}>
        <button
          ref={trigger}
          data-update-trigger=""
          type="button"
          aria-label="Updates"
          aria-description={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          data-popup-open={open ? "" : undefined}
          className={cx(glyphPressClass("cell"), "relative")}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="relative inline-flex">
            <Icon name="download" size={NAV_GLYPH} />
            {problem || !UNDER_WAY.has(snapshot.phase) ? (
              <span
                data-update-dot=""
                className={cx(
                  "absolute -right-1 -top-1 size-2 rounded-full ring-2 ring-chrome",
                  problem ? "bg-red" : "bg-accent",
                )}
              />
            ) : null}
          </span>
        </button>
      </Tip>
      {open && (
        <div
          id={id}
          ref={panel}
          role="dialog"
          tabIndex={-1}
          aria-label="Tend updates"
          data-update-slot=""
          className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-[min(60dvh,24rem)] overflow-y-auto rounded-card border border-line bg-card p-3 text-ink shadow-pop outline-none"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              dismiss();
            }
          }}
        >
          <div className="mb-2 flex items-center gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-wash text-accent-text">
              <Icon name="sprout" size={16} />
            </span>
            <div className="min-w-0 flex-1 break-words">
              <div className="text-ui font-semibold">
                {offeredName(snapshot)}
              </div>
              <div className="text-meta text-muted">
                Running {runningName(snapshot)}
              </div>
            </div>
            <button
              type="button"
              className={glyphPressClass("quiet")}
              aria-label="Close updates"
              onClick={dismiss}
            >
              <Icon name="x" size={15} />
            </button>
          </div>
          <div
            role="status"
            aria-label="Update"
            className="flex min-w-0 flex-col gap-2 text-meta [overflow-wrap:anywhere]"
          >
            {detail && (
              <span className={problem ? "text-red" : "text-muted"}>
                {detail}
              </span>
            )}
            {failure && (
              <span role="alert" className="text-red">
                {failure}
              </span>
            )}
            <UpdateControl snapshot={snapshot} actions={actions} sidebar />
          </div>
        </div>
      )}
    </>
  );
}

export function UpdateSlot({
  port,
  daemon,
}: {
  readonly port: UpdatesPort;
  readonly daemon: DaemonStanding;
}) {
  const current = useUpdateSnapshot(port);
  if (daemon === "up") {
    const { snapshot, failure, accept, fail } = current;
    if (!hasSidebarRelease(snapshot)) return null;
    return (
      <SidebarUpdate
        snapshot={snapshot}
        actions={{ port, accept, fail }}
        failure={failure}
      />
    );
  }
  const kept = current.snapshot && keptLineOf(current.snapshot);
  if (kept === null && current.failure === null) return null;
  return (
    <div
      role="status"
      aria-label="Update"
      data-update-slot=""
      className="px-4 text-meta text-muted"
    >
      {kept?.words}
      {current.failure && <span role="alert">{current.failure}</span>}
    </div>
  );
}

const newsOf = (line: UpdateLine | null): string | null =>
  line === null || line.kind === "running" ? null : line.words;

function SdkHelp() {
  const { data } = useLive();
  const machine = hereMachineOf(data);
  if (machine === null) return null;
  return (
    <AskHome
      machine={machine}
      handed={false}
      topic={{ kind: "upgrade", name: "", source: "", reason: "" }}
    />
  );
}

const OFFERS = [
  { value: "released", label: "Released versions" },
  { value: "candidates", label: "Candidates too" },
] as const satisfies readonly {
  readonly value: Offers;
  readonly label: string;
}[];

function CopyCandidate({
  id,
  copy,
}: {
  readonly id: string;
  readonly copy: (text: string) => Promise<void>;
}) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <>
      <Press
        kind="ghost"
        icon="copy"
        onClick={() => {
          copy(id).then(
            () => setSaid("Copied."),
            () => setSaid("The clipboard refused."),
          );
        }}
      >
        Copy {id}
      </Press>
      {said === null ? null : (
        <span role="status" className="text-meta text-muted">
          {said}
        </span>
      )}
    </>
  );
}

function OffersChoice({
  snapshot,
  actions,
  phones,
}: {
  readonly snapshot: UpdateSnapshot;
  readonly actions: Actions;
  readonly phones: boolean;
}) {
  const stays = staysWords(snapshot);
  return (
    <div data-update-offers="" className={cx(ROW, "flex-wrap")}>
      <RowLabel
        label="Versions Tend offers on this computer"
        sub={
          stays ??
          (snapshot.offers === "released"
            ? null
            : `Candidates are new builds still being tested.${phones ? ` ${PHONES_FOLLOW}` : ""}`)
        }
      />
      <Segmented
        label="Versions Tend offers on this computer"
        value={snapshot.offers}
        options={OFFERS}
        onChange={(offers) => {
          void actions.port.choose(offers).then(actions.accept, actions.fail);
        }}
      />
    </div>
  );
}

export function UpdateSettings({
  port,
  machines,
  phones,
  copy,
}: {
  readonly port: UpdatesPort;
  readonly machines: string | null;
  readonly phones: boolean;
  readonly copy: (text: string) => Promise<void>;
}) {
  const { snapshot, failure, accept, fail, reconnect } =
    useUpdateSnapshot(port);
  const line = snapshot === null ? null : updateLineOf(snapshot);
  const kept = snapshot === null ? null : keptLineOf(snapshot);
  const progress = snapshot === null ? null : progressOf(snapshot);
  const id = snapshot === null ? null : candidateId(snapshot);
  const detail =
    snapshot?.phase === "unavailable"
      ? (snapshot.message ?? "Updates are unavailable for this build.")
      : snapshot?.phase === "idle"
        ? snapshot.message
        : newsOf(line);
  return (
    <section aria-label="Updates" className="text-ui text-ink">
      <div data-update-row="" className={cx(ROW, "flex-wrap")}>
        <RowLabel
          label={snapshot === null ? "…" : versionWordsOf(snapshot)}
          sub={subLine([detail, progress, machines])}
        />
        {snapshot === null ? null : (
          <Status
            tone={updateStatusOf(snapshot).tone}
            words={updateStatusOf(snapshot).words}
          />
        )}
        {id === null ? null : <CopyCandidate id={id} copy={copy} />}
        {snapshot?.phase === "ready" && needsSdkReview(snapshot.message) ? (
          <SdkHelp />
        ) : null}
        {snapshot && (
          <UpdateControl
            snapshot={snapshot}
            actions={{ port, accept, fail }}
            sidebar={false}
          />
        )}
        {!snapshot && failure && (
          <button
            type="button"
            className={pressClass("primary")}
            onClick={reconnect}
          >
            <Icon name="retry" size={14} />
            Retry
          </button>
        )}
      </div>
      {snapshot === null || snapshot.phase === "unavailable" ? null : (
        <OffersChoice
          snapshot={snapshot}
          actions={{ port, accept, fail }}
          phones={phones}
        />
      )}
      {kept === null || snapshot === null || snapshot.kept === null ? null : (
        <div
          data-update-kept=""
          className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 row-inset"
        >
          <span className="min-w-0 flex-1 break-words">{kept.words}</span>
        </div>
      )}
      {failure === null ? null : (
        <p role="alert" className="my-2 break-words">
          {failure}
        </p>
      )}
    </section>
  );
}

export function BuildsGate({
  port,
  clock,
  again,
  refreshing,
  reached,
  children,
}: {
  readonly port: UpdatesPort;
  readonly clock: Clock;
  readonly again: number;
  readonly refreshing: Refreshing;
  readonly reached: boolean;
  readonly children: ReactNode;
}) {
  const standing = useBuildStanding(port.builds, clock, again);
  const [refused, setRefused] = useState<string | null>(null);
  if (refreshing.kind === "starting" && (standing.kind !== "same" || !reached))
    return <StartingNewTend refreshing={refreshing} />;
  if (standing.kind === "behind")
    return (
      <BehindData port={port} window={standing.window} data={standing.data} />
    );
  if (standing.kind !== "differ") return children;
  const shown = buildsShown(standing.window, standing.daemon);
  const restarting = (): void => {
    setRefused(null);
    void port
      .restart()
      .catch((error: unknown) =>
        setRefused(
          `The window could not restart: ${error instanceof Error ? error.message : String(error)}.`,
        ),
      );
  };
  return (
    <div
      className="flex h-full flex-col bg-paper text-ink"
      data-app=""
      data-builds-differ=""
    >
      <StandingBanner
        tone="lost"
        busy={false}
        title={null}
        presses={
          shown.restarts
            ? [{ label: "Restart", icon: "retry", onPress: restarting }]
            : []
        }
      >
        {refused === null ? shown.words : `${shown.words} ${refused}`}
      </StandingBanner>
      <div className="flex flex-1 items-center justify-center">
        <EmptyState icon="sprout">
          The garden opens once this app and the daemon run the same build.
        </EmptyState>
      </div>
    </div>
  );
}
