import type { ReactNode } from "react";

import type {
  Acts,
  CallKind,
  CallOf,
  CallView,
} from "../../../../packages/view/src/index";
import type { HeldDrawing } from "./answering";
import { AskCard } from "./ask-card";
import { CallRow } from "./call-row";
import { LookBody, useLooking } from "./look";
import { TroubleCard } from "./trouble-card";

export function LookCard({ call: look, onAct, opens }: CardProps<"look">) {
  const looking = useLooking(look, onAct);
  return (
    <CallRow
      view={look}
      why={looking.why}
      framed={looking.seen === null}
      stop
      keys={looking.keys}
    >
      <LookBody
        look={look}
        looking={looking}
        sharedLink={false}
        opens={opens}
        onAct={onAct}
      />
    </CallRow>
  );
}

export type CardProps<K extends CallKind> = {
  readonly call: CallOf<K>;
  readonly onAct: Acts;
  readonly opens: boolean;
  readonly rows: HeldDrawing | null;
};

const Asked = <K extends "answer" | "secret">({
  call,
  onAct,
  opens,
  rows,
}: CardProps<K>) => (
  <AskCard ask={call} onAct={onAct} opens={opens} rows={rows} />
);

const CALL_CARDS: {
  readonly [K in CallKind]: (props: CardProps<K>) => ReactNode;
} = {
  answer: Asked,
  secret: Asked,
  look: LookCard,
  trouble: ({ call }) => <TroubleCard trouble={call} />,
};

export function CallCard(
  props: Omit<CardProps<CallKind>, "call"> & { readonly call: CallView },
) {
  const Card = CALL_CARDS[props.call.wants.kind] as (props: {
    readonly call: CallView;
    readonly onAct: Acts;
    readonly opens: boolean;
    readonly rows: HeldDrawing | null;
  }) => ReactNode;
  return <Card {...props} />;
}
