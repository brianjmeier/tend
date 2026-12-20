import { useEffect, useState } from "react";

import type { Refused, Waits } from "../../../../packages/client/src/index";
import type {
  SignInOpen,
  SignInStanding,
  SignInStarted,
} from "../../../../packages/protocol/src/index";
import { FIELD } from "../kit/field";
import { cx, Icon } from "../kit/icons";
import { Press, pressClass } from "../kit/primitives";
import { useEvery } from "../kit/timers";
import { outcomeOf } from "../outcome";
import { OutsideLink } from "../transcript/outside-link";
import { Note } from "./note";

const SIGN_IN_POLL_MS = 2_000;

const CODE_LABEL = "Code from the sign-in page";

export type SignInWhere =
  { readonly kind: "here" } | { readonly kind: "away"; readonly name: string };

export type Signing =
  | { readonly kind: "idle" }
  | { readonly kind: "starting" }
  | { readonly kind: "refused"; readonly why: string }
  | {
      readonly kind: "open";
      readonly started: SignInStarted;
      readonly standing: SignInStanding;
    };

const IDLE: Signing = { kind: "idle" };

const live = (signing: Signing): string | null =>
  signing.kind === "open" &&
  (signing.standing.status.kind === "waiting" ||
    signing.standing.status.kind === "checking")
    ? signing.started.key
    : null;

const openOn = (
  now: Signing,
  key: string,
): now is Extract<Signing, { readonly kind: "open" }> =>
  now.kind === "open" && now.started.key === key;

const later = (now: Signing, key: string, standing: SignInStanding): Signing =>
  openOn(now, key) && standing.step > now.standing.step
    ? { ...now, standing }
    : now;

const failedOn = (now: Signing, key: string, why: string): Signing =>
  openOn(now, key)
    ? {
        ...now,
        standing: {
          step: now.standing.step + 1,
          status: { kind: "failed", why, said: [] },
        },
      }
    : now;

export type SignInCalls = {
  readonly begin: () => Promise<SignInStarted | Refused | Waits>;
  readonly finish: (
    key: string,
    code: string,
  ) => Promise<SignInStanding | Refused | Waits>;
  readonly status: (key: string) => Promise<SignInStanding | Refused | Waits>;
  readonly cancel: (key: string) => Promise<SignInStanding | Refused | Waits>;
};

export type { SignInOpen };

export type SignInFollows =
  | { readonly kind: "own"; readonly signedIn: () => Promise<void> }
  | {
      readonly kind: "shared";
      readonly underWay: () => Promise<SignInOpen | null | Refused | Waits>;
    };

const openOf = (open: SignInOpen): Signing => ({
  kind: "open",
  started: open.started,
  standing: open.standing,
});

const heldBy = (now: Signing, open: SignInOpen | null): Signing => {
  if (open === null)
    return now.kind === "open" && now.standing.status.kind === "signedIn"
      ? IDLE
      : now;
  return openOn(now, open.started.key)
    ? later(now, open.started.key, open.standing)
    : openOf(open);
};

export const useSignIn = (
  calls: SignInCalls,
  underWay: SignInOpen | null,
  follows: SignInFollows,
) => {
  const every = useEvery();
  const [signing, setSigning] = useState<Signing>(
    underWay === null ? IDLE : openOf(underWay),
  );
  const heard = async (
    key: string,
    called: SignInStanding | Refused | Waits,
  ): Promise<void> => {
    const outcome = outcomeOf(called);
    if (outcome.kind !== "answer")
      return setSigning((now) => failedOn(now, key, outcome.why));
    setSigning((now) => later(now, key, outcome.answer));
    if (outcome.answer.status.kind !== "signedIn" || follows.kind !== "own")
      return;
    await follows.signedIn();
    setSigning((now) => (openOn(now, key) ? IDLE : now));
  };
  const begin = async (): Promise<void> => {
    setSigning({ kind: "starting" });
    const outcome = outcomeOf(await calls.begin());
    setSigning(
      outcome.kind === "answer"
        ? {
            kind: "open",
            started: outcome.answer,
            standing: { step: 0, status: { kind: "waiting" } },
          }
        : { kind: "refused", why: outcome.why },
    );
  };
  const finish = async (
    started: SignInStarted,
    code: string,
  ): Promise<void> => {
    setSigning((now) =>
      openOn(now, started.key)
        ? {
            ...now,
            standing: {
              step: now.standing.step,
              status: { kind: "checking", startOver: false },
            },
          }
        : now,
    );
    await heard(started.key, await calls.finish(started.key, code));
  };
  const cancel = async (): Promise<void> => {
    const key = live(signing);
    setSigning(IDLE);
    if (key === null) return;
    const outcome = outcomeOf(await calls.cancel(key));
    if (outcome.kind !== "answer")
      setSigning((now) =>
        now.kind === "idle" ? { kind: "refused", why: outcome.why } : now,
      );
  };
  const watched = live(signing);
  const read = (key: string): void => {
    void calls.status(key).then((called) => heard(key, called));
  };
  const followed = async (
    underWayNow: () => Promise<SignInOpen | null | Refused | Waits>,
  ): Promise<void> => {
    const outcome = outcomeOf(await underWayNow());
    if (outcome.kind !== "answer") return;
    setSigning((now) => heldBy(now, outcome.answer));
    if (outcome.answer === null && watched !== null) read(watched);
  };
  useEffect(() => {
    if (follows.kind === "shared") {
      const tick = (): void => void followed(follows.underWay);
      tick();
      return every(SIGN_IN_POLL_MS, tick);
    }
    if (watched === null) return;
    return every(SIGN_IN_POLL_MS, () => read(watched));
  }, [watched, every, follows.kind]);
  return { signing, begin, finish, cancel };
};

function PageLink({ url }: { readonly url: string }) {
  return (
    <div>
      <OutsideLink
        href={url}
        className={cx(pressClass("quiet"), "no-underline")}
      >
        <Icon name="external" size={14} />
        Open the sign-in page
      </OutsideLink>
    </div>
  );
}

function CodeEntry({
  onFinish,
  onCancel,
}: {
  readonly onFinish: (code: string) => void;
  readonly onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  const finish = (): void => {
    const given = code.trim();
    if (given !== "") onFinish(given);
  };
  return (
    <>
      <p className="m-0 text-meta text-muted">
        Paste the code the page gives you here.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          aria-label={CODE_LABEL}
          autoComplete="off"
          autoFocus
          placeholder={CODE_LABEL}
          value={code}
          className={cx(
            FIELD,
            "w-[250px] max-w-full font-mono text-fact placeholder:font-sans placeholder:text-ui placeholder:text-faint",
          )}
          onChange={(event) => setCode(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing)
              finish();
            if (event.key === "Escape") onCancel();
          }}
        />
        <Press kind="primary" icon="check" onClick={finish}>
          Finish signing in
        </Press>
        <CancelPress onCancel={onCancel} />
      </div>
    </>
  );
}

function CancelPress({ onCancel }: { readonly onCancel: () => void }) {
  return (
    <Press kind="ghost" icon="x" onClick={onCancel}>
      Cancel
    </Press>
  );
}

function StartOver({ onStartOver }: { readonly onStartOver: () => void }) {
  return (
    <Press kind="quiet" icon="retry" onClick={onStartOver}>
      Start over
    </Press>
  );
}

function Printed({ said }: { readonly said: readonly string[] }) {
  if (said.length === 0) return null;
  return (
    <div>
      <p className="m-0 text-meta text-muted">It printed:</p>
      {said.map((line, at) => (
        <p
          key={at}
          className="m-0 font-mono text-meta text-ink [overflow-wrap:anywhere]"
        >
          {line}
        </p>
      ))}
    </div>
  );
}

function FinishThere({
  shown,
  name,
  said,
  onCancel,
}: {
  readonly shown: string;
  readonly name: string;
  readonly said: readonly string[];
  readonly onCancel: () => void;
}) {
  const where = `${shown} offers its sign-in page only on ${name} itself, so this sign-in must be finished on ${name}.`;
  return (
    <>
      <p className="m-0 text-meta text-muted">
        {said.length === 0 ? where : `${where} It printed:`}
      </p>
      {said.map((line, at) => (
        <p
          key={at}
          className="m-0 font-mono text-meta text-ink [overflow-wrap:anywhere]"
        >
          {line}
        </p>
      ))}
      <div>
        <CancelPress onCancel={onCancel} />
      </div>
    </>
  );
}

function Waiting({
  shown,
  started,
  where,
  onFinish,
  onCancel,
}: {
  readonly shown: string;
  readonly started: SignInStarted;
  readonly where: SignInWhere;
  readonly onFinish: (code: string) => void;
  readonly onCancel: () => void;
}) {
  if (started.page.kind === "onItsMachine" && where.kind === "away")
    return (
      <FinishThere
        shown={shown}
        name={where.name}
        said={started.page.said}
        onCancel={onCancel}
      />
    );
  return (
    <>
      <PageLink url={started.page.url} />
      {started.code.kind === "asked" ? (
        <CodeEntry onFinish={onFinish} onCancel={onCancel} />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="m-0 text-meta text-muted">
            Enter the code{" "}
            <span className="font-mono text-ink">{started.code.code}</span> on
            that page; this row reads signed in once you have.
          </p>
          <CancelPress onCancel={onCancel} />
        </div>
      )}
    </>
  );
}

export function SignInPanel({
  shown,
  signing,
  where,
  onFinish,
  onStartOver,
  onCancel,
}: {
  readonly shown: string;
  readonly signing: Signing;
  readonly where: SignInWhere;
  readonly onFinish: (started: SignInStarted, code: string) => void;
  readonly onStartOver: () => void;
  readonly onCancel: () => void;
}) {
  if (signing.kind === "idle") return null;
  if (signing.kind === "refused")
    return <Note notice={{ words: signing.why, tone: "error" }} />;
  if (signing.kind === "starting")
    return (
      <p role="status" className="m-0 py-1 text-meta text-muted">
        Starting the sign-in…
      </p>
    );
  const { started } = signing;
  const { status } = signing.standing;
  return (
    <div data-account-sign-in="" className="flex flex-col gap-2 py-1">
      {status.kind === "waiting" ? (
        <Waiting
          shown={shown}
          started={started}
          where={where}
          onFinish={(code) => onFinish(started, code)}
          onCancel={onCancel}
        />
      ) : null}
      {status.kind === "checking" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="m-0 text-meta text-muted">
            Checking the code…
          </p>
          {status.startOver ? <StartOver onStartOver={onStartOver} /> : null}
          <CancelPress onCancel={onCancel} />
        </div>
      ) : null}
      {status.kind === "failed" ? (
        <>
          <Note notice={{ words: status.why, tone: "error" }} />
          <Printed said={status.said} />
          <div className="flex flex-wrap items-center gap-2">
            <StartOver onStartOver={onStartOver} />
            <CancelPress onCancel={onCancel} />
          </div>
        </>
      ) : null}
    </div>
  );
}

export function SignInPress({ onPress }: { readonly onPress: () => void }) {
  return (
    <Press kind="quiet" icon="key" onClick={onPress}>
      Sign in
    </Press>
  );
}
