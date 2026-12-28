import { useMemo, useState, type ReactNode } from "react";

import type {
  Client,
  Refused,
  Waits,
} from "../../../packages/client/src/index";
import type { Answer, TendyId } from "../../../packages/protocol/src/index";
import type { Data } from "../../../packages/view/src/index";
import { placeWordsOf } from "../../../packages/protocol/src/index";
import {
  homeOutOf,
  outSettling,
  type HomeOut,
  type OutGarden,
  type OutRow,
} from "../../../packages/view/src/set-up";
import type { Every } from "./conversation/transcript";
import { cx, Icon } from "./kit/icons";
import { useReach } from "./kit/offered";
import { pressClass } from "./kit/primitives";
import { TendMark } from "./kit/wordmark";
import {
  machineSignInCalls,
  useMachineSignIn,
  type MachineSignInCalls,
} from "./reach/sign-in";
import { noticeOf } from "./outcome";
import type { Notice } from "./kit/refusal";
import { NO_TENDY_REFS } from "./transcript/tendy-refs";
import { WordsContext, type Words } from "./transcript/markdown";
import { outsideWith, type OutsideSaying } from "./transcript/words-context";
import { SHIPPED_FILLS } from "./shell/shell";
import { linksOf, useMachineLinks } from "./use-machine-links";

type Pressed =
  | { readonly kind: "ready" }
  | { readonly kind: "busy" }
  | { readonly kind: "refused"; readonly why: string };

const READY: Pressed = { kind: "ready" };

function OutGardens({
  gardens,
  onOpen,
}: {
  readonly gardens: readonly OutGarden[];
  readonly onOpen: (tendy: TendyId) => void;
}) {
  return (
    <div className="flex flex-col overflow-hidden rounded-card border border-line bg-card">
      {gardens.map((garden) =>
        garden.stands === "here" ? (
          <button
            key={garden.id}
            type="button"
            data-out-garden={garden.id}
            data-stands="here"
            className="flex min-h-11 items-center gap-[10px] border-b border-line px-3 py-[6px] text-left last:border-b-0 hover:bg-hover"
            onClick={() => onOpen(garden.id)}
          >
            <span className="flex text-muted" aria-hidden="true">
              <Icon name="users" size={14} />
            </span>
            <span className="min-w-0 flex-1 break-words text-ui text-ink">
              {garden.name}
            </span>
            <span className="flex-none text-meta text-muted">
              {garden.role}
            </span>
            <span className="flex text-muted" aria-hidden="true">
              <Icon name="chevron_r" size={14} />
            </span>
          </button>
        ) : (
          <div
            key={garden.id}
            data-out-garden={garden.id}
            data-stands="faint"
            className="flex min-h-11 items-center gap-[10px] border-b border-line px-3 py-[6px] text-faint opacity-60 last:border-b-0"
          >
            <span className="flex" aria-hidden="true">
              <Icon name="users" size={14} />
            </span>
            <span className="min-w-0 flex-1 break-words text-ui">
              {garden.name}
            </span>
            <span className="flex-none text-meta">{garden.role}</span>
          </div>
        ),
      )}
    </div>
  );
}

type RowProps = {
  readonly row: OutRow;
  readonly busy: boolean;
  readonly onRetry: (machine: string) => void;
};

function SigningInRow({
  calls,
  ...props
}: RowProps & { readonly calls: MachineSignInCalls }) {
  const { press, panel, said } = useMachineSignIn(
    calls,
    placeWordsOf(props.row.machine),
  );
  return (
    <div className="border-b border-line last:border-b-0">
      <MachineRow
        {...props}
        words={said ?? props.row.words}
        signIn={press === null ? null : press.onPress}
      />
      {panel === null ? null : (
        <div
          data-machine-sign-in={props.row.machine}
          className="px-3 pb-[6px] text-ui"
        >
          {panel}
        </div>
      )}
    </div>
  );
}

function MachineRow({
  row,
  busy,
  onRetry,
  words,
  signIn,
}: RowProps & {
  readonly words: string;
  readonly signIn: (() => void) | null;
}) {
  return (
    <div
      data-out-row={row.machine}
      data-stage={row.stage.kind}
      className="flex min-h-11 items-center gap-[10px] border-b border-line px-3 py-[6px] last:border-b-0"
    >
      <span className="flex text-muted" aria-hidden="true">
        <Icon name="machine" size={14} />
      </span>
      <p
        className={cx(
          "m-0 min-w-0 flex-1 break-words text-ui",
          row.stage.kind === "failed" ? "text-red" : "text-ink",
        )}
      >
        {words}
      </p>
      {signIn === null ? null : (
        <button
          type="button"
          className={pressClass("primary")}
          disabled={busy}
          onClick={signIn}
        >
          <Icon name="sign-in" size={14} />
          Sign in
        </button>
      )}
      {row.retry === null ? null : (
        <button
          type="button"
          className={pressClass("quiet")}
          disabled={busy}
          onClick={() => onRetry(row.machine)}
        >
          <Icon name="retry" size={14} />
          {row.retry}
        </button>
      )}
    </div>
  );
}

function OutMachineRow({
  client,
  ...props
}: RowProps & { readonly client: Client }) {
  const signsIn = useReach().offered.signInMachines;
  if (props.row.signsIn && signsIn)
    return (
      <SigningInRow
        {...props}
        calls={machineSignInCalls(client.call, props.row.machine)}
      />
    );
  return <MachineRow {...props} words={props.row.words} signIn={null} />;
}

function OutRows({
  client,
  data,
  out,
  now,
  every,
  onSettings,
  onSetUp,
  onOpen,
}: {
  readonly client: Client;
  readonly data: Data;
  readonly out: HomeOut;
  readonly now: number;
  readonly every: Every;
  readonly onSettings: () => void;
  readonly onSetUp: () => void;
  readonly onOpen: (tendy: TendyId) => void;
}) {
  const readLinks = useMemo(() => linksOf(client.call), [client]);
  const links = useMachineLinks(
    readLinks,
    every,
    JSON.stringify(data.machines),
    (heard) => outSettling(out, data, heard, now),
  );
  const [pressed, setPressed] = useState<Pressed>(READY);
  const shown = homeOutOf(out, data, links.seen, now);
  const pressing = async (
    call: () => Promise<Answer | Refused | Waits>,
  ): Promise<void> => {
    setPressed({ kind: "busy" });
    const why = noticeOf(await call());
    await links.read();
    setPressed(why === null ? READY : { kind: "refused", why });
  };
  const retry = (machine: string): Promise<void> =>
    pressing(() => client.call("machines.press", { machine, verb: "restart" }));
  const moveHere = (): Promise<void> =>
    pressing(() => client.call("tendies.claimHome", {}));
  return (
    <div
      className="flex min-h-full items-center justify-center bg-paper py-10 text-ink"
      data-app=""
      data-home-out={out.kind}
      data-new-home={shown.again === null ? "waits" : "offered"}
      data-move-here={shown.move === null ? "none" : "offered"}
    >
      <section
        aria-labelledby="home-out-title"
        className="flex w-full max-w-[460px] flex-col gap-4 px-6"
      >
        <div className="-ml-2 self-start text-accent-text">
          <TendMark />
        </div>
        <h1 id="home-out-title" className="m-0 text-page-heading font-semibold">
          {shown.title}
        </h1>
        {shown.none === null ? null : (
          <div className="flex min-h-11 items-center gap-[10px] rounded-card border border-line bg-card px-3 py-[6px]">
            <span className="flex text-muted" aria-hidden="true">
              <Icon name="machine" size={14} />
            </span>
            <p className="m-0 min-w-0 flex-1 break-words text-ui text-ink">
              {shown.none}
            </p>
          </div>
        )}
        {shown.rows.length === 0 ? null : (
          <div className="flex flex-col overflow-hidden rounded-card border border-line bg-card">
            {shown.rows.map((row) => (
              <OutMachineRow
                key={row.machine}
                client={client}
                row={row}
                busy={pressed.kind === "busy"}
                onRetry={(machine) => void retry(machine)}
              />
            ))}
          </div>
        )}
        {shown.gardens.length === 0 ? null : (
          <OutGardens gardens={shown.gardens} onOpen={onOpen} />
        )}
        {shown.move === null ? null : (
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              className={pressClass("primary")}
              disabled={pressed.kind === "busy"}
              onClick={() => void moveHere()}
            >
              <Icon name="home" size={14} />
              {shown.move}
            </button>
          </div>
        )}
        {pressed.kind === "refused" ? (
          <p role="alert" className="m-0 text-meta text-red">
            {pressed.why}
          </p>
        ) : null}
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className={pressClass("quiet")}
            onClick={onSettings}
          >
            <Icon name="settings" size={14} />
            {shown.settings}
          </button>
        </div>
        {shown.again === null ? null : (
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              className={pressClass("primary")}
              onClick={onSetUp}
            >
              <Icon name="sprout" size={14} />
              {shown.again}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

type Shows = "rows" | "settings";

type OutScreenProps = {
  readonly client: Client;
  readonly data: Data;
  readonly out: HomeOut;
  readonly now: number;
  readonly every: Every;
  readonly settings: ReactNode;
  readonly outside: OutsideSaying;
  readonly onSetUp: () => void;
  readonly onOpen: (tendy: TendyId) => void;
};

export function HomeOutScreen({ outside, ...props }: OutScreenProps) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const words: Words = {
    ...outsideWith(outside, setNotice),
    notice: setNotice,
    tendies: NO_TENDY_REFS,
    machine: null,
  };
  return (
    <WordsContext.Provider value={words}>
      {notice === null ? null : (
        <p
          role="status"
          data-out-notice={notice.tone}
          className={cx(
            "m-0 px-6 pt-4 text-meta",
            notice.tone === "error" ? "text-red" : "text-muted",
          )}
        >
          {notice.words}
        </p>
      )}
      <OutScreen {...props} />
    </WordsContext.Provider>
  );
}

function OutScreen({
  client,
  data,
  out,
  now,
  every,
  settings,
  onSetUp,
  onOpen,
}: Omit<OutScreenProps, "outside">) {
  const [shows, setShows] = useState<Shows>("rows");
  if (shows === "settings")
    return (
      <div
        className="flex h-full min-h-dvh flex-col bg-paper text-ink"
        data-app=""
        data-home-out="settings"
      >
        <div className="px-5 pt-4">
          <button
            type="button"
            className={pressClass("ghost")}
            onClick={() => setShows("rows")}
          >
            <Icon name="chevron_l" size={14} />
            Back
          </button>
        </div>
        <div className={cx("flex min-h-0 flex-1 flex-col", SHIPPED_FILLS)}>
          {settings}
        </div>
      </div>
    );
  return (
    <OutRows
      client={client}
      data={data}
      out={out}
      now={now}
      every={every}
      onSettings={() => setShows("settings")}
      onSetUp={onSetUp}
      onOpen={onOpen}
    />
  );
}
