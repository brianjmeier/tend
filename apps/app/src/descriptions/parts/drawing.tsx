import {
  defineComponent,
  useTriggerAction,
  type ComponentRenderProps,
} from "@openuidev/react-lang";
import {
  createContext,
  useContext,
  useId,
  type ComponentType,
  type ReactNode,
} from "react";
import type { z } from "zod/v4";

import {
  drawsAs,
  heldBy,
  placedIn,
  actOf,
  toldIn,
  withDone,
  withWord,
  type ActionKey,
  type Do,
  type LAYOUTS,
  type Part,
  type Told,
  type Value,
} from "../../../../../packages/kit/src/index";
import { cx } from "../../kit/icons";
import type { Acting } from "../../kit/press-button";
import { Guard, IN_PLACE } from "../could-not-draw";
import { usePresses } from "../presses";
import { useCanvasSeat } from "../selection";
import { useTouched } from "../../screen/on-screen";
import { noRoomBeside } from "./tendy/sizes";
import { MarkedIfAsked } from "../asked-about";

const NOTHING_HERE = "Nothing here.";

export type Does = z.infer<typeof Do.ref>;

export type PropsOf<P extends Part> = z.infer<P["props"]>;

export type { Told };

export type Setting = Told & {
  readonly from: number;
  readonly set: (value: Value) => void;
};

export type Pressing<S extends z.ZodObject> = (action: ActionKey<S>) => Acting;

export type Setter<S extends z.ZodObject> = (action: ActionKey<S>) => Setting;

export type Kept<P extends Part> = {
  readonly props: PropsOf<P>;
  readonly drawn: ReactNode;
  readonly press: Pressing<P["props"]>;
  readonly set: Setter<P["props"]>;
};

export type Given<S extends z.ZodObject> = {
  readonly props: z.infer<S>;
  readonly statement: string | null;
  readonly held: (children: readonly unknown[]) => ReactNode;
  readonly kept: <P extends Part>(
    children: readonly unknown[],
    child: P,
  ) => readonly Kept<P>[];
  readonly press: Pressing<S>;
  readonly set: Setter<S>;
};

const PRESSED = { kind: "pressed" } as const;

type Each = {
  readonly part: Part;
  readonly props: Readonly<Record<string, unknown>>;
  readonly told: Readonly<Record<string, Told>>;
};

type Acts = {
  readonly press: (each: Each, action: string) => Acting;
  readonly set: (each: Each, action: string) => Setting;
};

export const DrawnFrom = createContext<number | null>(null);

const OUTSIDE =
  "a part is drawn only inside a Description, which says which description it is";

const useDrawnFrom = (): number => {
  const from = useContext(DrawnFrom);
  if (from === null) throw new Error(OUTSIDE);
  return from;
};

const fieldOf = (each: Each): string =>
  JSON.stringify(
    Object.entries(each.told).flatMap(([action, { word, sentence }]) =>
      actOf(each.part, each.props, action).kind === "set"
        ? [[word, sentence]]
        : [],
    ),
  );

const toldBy = (
  { props, told }: Each,
  action: string,
): Told & { readonly does: Does } => {
  const { word, sentence } = told[action]!;
  return { word, sentence, does: withWord(props[action] as Does, word) };
};

const useActing = (): Acts => {
  const trigger = useTriggerAction();
  const from = useDrawnFrom();
  const act = (does: Does) => void trigger("", undefined, does);
  return {
    press: (each, action) => {
      const { word, sentence, does } = toldBy(each, action);
      return { word, sentence, act: () => act(withDone(does, PRESSED)) };
    },
    set: (each, action) => {
      const { word, sentence, does } = toldBy(each, action);
      return {
        word,
        sentence,
        from,
        set: (value) => act(withDone(does, { kind: "set", value })),
      };
    },
  };
};

type Guarding = ComponentType<{
  readonly name: string;
  readonly given: readonly unknown[];
  readonly children: ReactNode;
}>;

function InPlace({
  name,
  given,
  children,
}: {
  readonly name: string;
  readonly given: readonly unknown[];
  readonly children: ReactNode;
}) {
  return (
    <Guard name={name} given={given} failing={IN_PLACE}>
      {children}
    </Guard>
  );
}

const HOME_OPENED = { kind: "open", subject: { kind: "home" } } as const;

function WholeWindow({
  given,
  children,
}: {
  readonly name: string;
  readonly given: readonly unknown[];
  readonly children: ReactNode;
}) {
  const { send } = usePresses();
  return (
    <Guard
      name="The window"
      given={given}
      failing={{ kind: "the window", home: () => void send(HOME_OPENED) }}
    >
      {children}
    </Guard>
  );
}

const drawnWith = <S extends z.ZodObject, const N extends string>(
  part: Part<S, N>,
  Draw: ComponentType<Given<S>>,
  Guarding: Guarding,
) => {
  function Drawn({
    props,
    renderNode,
    statement,
  }: Pick<ComponentRenderProps<z.infer<S>>, "props" | "renderNode"> & {
    readonly statement: string | null;
  }) {
    const acts = useActing();
    const own = props as Readonly<Record<string, unknown>>;
    const told = toldIn(part, own);
    if (told === null) return null;
    const here: Each = { part, props: own, told };
    const keeps = (child: unknown): boolean =>
      heldBy(part.holds, child) && drawsAs(child);
    const held = (children: readonly unknown[]): ReactNode => {
      const shown = children.filter(keeps);
      return shown.length > 0 ? renderNode(shown) : null;
    };
    const kept = <P extends Part>(
      children: readonly unknown[],
      child: P,
    ): readonly Kept<P>[] =>
      children.flatMap((one) => {
        const placed = placedIn(one);
        const childTold =
          placed === null ||
          placed.part !== child.name ||
          !heldBy(part.holds, one)
            ? null
            : toldIn(child, placed.props);
        if (placed === null || childTold === null) return [];
        const there: Each = {
          part: child,
          props: placed.props,
          told: childTold,
        };
        return [
          {
            props: placed.props as PropsOf<P>,
            drawn: renderNode([one]),
            press: (action: string) => acts.press(there, action),
            set: (action: string) => acts.set(there, action),
          },
        ];
      });
    return (
      <Draw
        key={fieldOf(here)}
        props={props}
        statement={statement}
        held={held}
        kept={kept}
        press={(action) => acts.press(here, action)}
        set={(action) => acts.set(here, action)}
      />
    );
  }
  return {
    ...defineComponent({
      name: part.name,
      description: part.description,
      props: part.props,
      component: ({ props, renderNode, statementId }) => (
        <Guarding name={part.name} given={[props]}>
          <MarkedIfAsked statement={statementId ?? null}>
            <Drawn
              props={props}
              renderNode={renderNode}
              statement={statementId ?? null}
            />
          </MarkedIfAsked>
        </Guarding>
      ),
    }),
    name: part.name,
  };
};

export const drawn = <S extends z.ZodObject, const N extends string>(
  part: Part<S, N>,
  Draw: ComponentType<Given<S>>,
) => drawnWith(part, Draw, InPlace);

export const drawnFrame = <S extends z.ZodObject, const N extends string>(
  part: Part<S, N>,
  Draw: ComponentType<Given<S>>,
) => drawnWith(part, Draw, WholeWindow);

export const LAID_OUT: Readonly<Record<(typeof LAYOUTS)[number], string>> = {
  stack: "flex min-w-0 flex-col gap-3",
  row: "flex min-w-0 flex-wrap items-start gap-2",
  cards:
    "grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] items-start gap-3 [&>:is([data-wide],:has([data-wide]))]:col-span-full",
};

const InAColumn = createContext(false);

export function InColumn({ children }: { readonly children: ReactNode }) {
  return <InAColumn.Provider value={true}>{children}</InAColumn.Provider>;
}

export const useInColumn = (): boolean => useContext(InAColumn);

export const useDrawnIn = (): "card" | "page" =>
  useInColumn() ? "card" : "page";

const InAFrame = createContext(false);

export type FrameLook = { readonly framed: string; readonly flat: string };

export const HELD_FRAME: FrameLook = {
  framed:
    "flex min-w-0 flex-col gap-2.5 rounded-card border border-line bg-paper p-3",
  flat: "flex min-w-0 flex-col gap-2.5",
};

export function Framed({ children }: { readonly children: ReactNode }) {
  return <InAFrame.Provider value={true}>{children}</InAFrame.Provider>;
}

export const useFrameLook = (look: FrameLook): string =>
  useContext(InAFrame) ? look.flat : look.framed;

export type SizedBy = "its room" | "what it holds";

export const READING_WIDE_IN_ITS_ROOM =
  "[contain-intrinsic-inline-size:var(--container-reading)]";

export const useSizedBy = (): SizedBy => {
  const seat = useCanvasSeat();
  const mobile = useTouched();
  return seat === null || mobile || noRoomBeside(seat.room)
    ? "its room"
    : "what it holds";
};

export function Named({
  name,
  level,
  children,
  className,
}: {
  readonly name: string;
  readonly level: "h3" | "h4";
  readonly children: ReactNode;
  readonly className: string;
}) {
  const id = useId();
  const Heading = level;
  return (
    <section aria-labelledby={id} className={className}>
      <Heading
        id={id}
        className={cx(
          "m-0 text-ink",
          level === "h3"
            ? "text-pane-title font-semibold"
            : "text-row-title font-semibold",
        )}
      >
        {name}
      </Heading>
      {children}
    </section>
  );
}

export function PageHead({
  title,
  sub,
  children,
}: {
  readonly title: string;
  readonly sub: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="relative flex min-h-[50px] flex-none flex-wrap items-center gap-[10px] border-b border-line pl-5 pr-3"
      data-page-header=""
    >
      <div className="max-w-full">
        <div
          data-page-title=""
          className="text-pane-title font-semibold text-ink break-words"
        >
          {title}
        </div>
        <div className="whitespace-nowrap text-meta text-muted">{sub}</div>
      </div>
      <span className="flex-1" />
      {children}
    </div>
  );
}

export function Nothing() {
  return <p className="m-0 text-meta text-muted">{NOTHING_HERE}</p>;
}
