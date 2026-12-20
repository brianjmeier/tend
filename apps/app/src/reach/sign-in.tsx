import type { ReactNode } from "react";

import type {
  Client,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import type { SignInOpen } from "../../../../packages/protocol/src/index";
import {
  STANDING_LOOK,
  StandingBanner,
  type BannerPress,
  type StandingTone,
} from "../kit/banner";
import { cx } from "../kit/icons";
import {
  SignInPanel,
  useSignIn,
  type SignInCalls,
  type SignInWhere,
} from "../settings/sign-in";

export type MachineSignInCalls = SignInCalls & {
  readonly underWay: () => Promise<SignInOpen | null | Refused | Waits>;
};

export const machineSignInCalls = (
  call: Client["call"],
  machine: string,
): MachineSignInCalls => ({
  begin: () => call("machines.signIn.begin", { machine }),
  finish: (key, code) =>
    call("machines.signIn.complete", { machine, key, code }),
  status: (key) => call("machines.signIn.status", { machine, key }),
  cancel: (key) => call("machines.signIn.cancel", { machine, key }),
  underWay: () => call("machines.signIn.underWay", { machine }),
});

const SAT_AT: SignInWhere = { kind: "here" };

export type SignInOffer = {
  readonly press: BannerPress | null;
  readonly panel: ReactNode;
  readonly said: string | null;
};

export const useMachineSignIn = (
  calls: MachineSignInCalls,
  name: string,
): SignInOffer => {
  const { signing, begin, finish, cancel } = useSignIn(calls, null, {
    kind: "shared",
    underWay: calls.underWay,
  });
  const resting = signing.kind === "idle" || signing.kind === "refused";
  if (signing.kind === "open" && signing.standing.status.kind === "signedIn")
    return {
      press: null,
      panel: null,
      said: `Signed in. Reconnecting to ${name}…`,
    };
  return {
    said: null,
    press: resting
      ? { label: "Sign in", icon: "sign-in", onPress: () => void begin() }
      : null,
    panel:
      signing.kind === "idle" ? null : (
        <SignInPanel
          shown={name}
          signing={signing}
          where={SAT_AT}
          onFinish={(started, code) => void finish(started, code)}
          onStartOver={() => void begin()}
          onCancel={() => void cancel()}
        />
      ),
  };
};

export const pressesOf = (press: BannerPress | null): readonly BannerPress[] =>
  press === null ? [] : [press];

export function SignInBanner({
  calls,
  name,
  tone,
  busy,
  title,
  redial,
  children,
}: {
  readonly calls: MachineSignInCalls;
  readonly name: string;
  readonly tone: StandingTone;
  readonly busy: boolean;
  readonly title: string | null;
  readonly redial: BannerPress | null;
  readonly children: ReactNode;
}) {
  const { press, panel, said } = useMachineSignIn(calls, name);
  return (
    <>
      <StandingBanner
        tone={said === null ? tone : "warn"}
        busy={busy || said !== null}
        title={title}
        presses={[...pressesOf(press), ...pressesOf(redial)]}
      >
        {said ?? children}
      </StandingBanner>
      {panel === null ? null : (
        <div
          data-machine-sign-in={name}
          className={cx(STANDING_LOOK, "pb-[6px]")}
        >
          {panel}
        </div>
      )}
    </>
  );
}
