import {
  createContext,
  useContext,
  useId,
  type ButtonHTMLAttributes,
  type ClassAttributes,
  type HTMLAttributes,
  type ReactElement,
} from "react";

import type { Told } from "../../../../packages/kit/src/index";
import { KeyHint } from "../shell/key-hint";
import { cardKeyPrinted, cardKeyShortcut, type CardKey } from "../shell/keys";
import { Icon, type IconName } from "./icons";
import { Loader } from "./loader";
import { TipAt } from "./tip";
import { labelledPress, SIDE_PRESS } from "./primitives";

export type PressShape = "words" | "glyph";

export const PressShapeContext = createContext<PressShape>("words");

export const usePressShape = (): PressShape => useContext(PressShapeContext);

export type PressLook = "plain" | "row" | "primary" | "ghost";

const LOOKS: Readonly<Record<PressLook, string>> = {
  plain: labelledPress("quiet"),
  row: SIDE_PRESS,
  primary: labelledPress("primary"),
  ghost: labelledPress("ghost"),
};

type Native = Pick<ClassAttributes<HTMLButtonElement>, "ref"> &
  Pick<
    ButtonHTMLAttributes<HTMLButtonElement>,
    | "title"
    | "aria-label"
    | "aria-describedby"
    | "aria-busy"
    | "aria-current"
    | "disabled"
    | "autoFocus"
    | "onBlur"
    | "onKeyDown"
    | "onClick"
    | "children"
  >;

export function Sentence({
  told,
  children,
}: {
  readonly told: Told;
  readonly children: (describedBy: string) => ReactElement;
}) {
  const id = useId();
  return (
    <>
      <TipAt detail={null} keys={null} text={told.sentence} side="top">
        {children(id)}
      </TipAt>
      <span id={id} hidden>
        {told.sentence}
      </span>
    </>
  );
}

export type Acting = Told & { readonly act: () => void };

export type Pressed =
  | { readonly word: string; readonly onPress: () => void }
  | { readonly tells: Acting }
  | { readonly submits: Told }
  | { readonly opens: string };

type Resolved = {
  readonly word: string;
  readonly type: "button" | "submit";
  readonly onClick: (() => void) | undefined;
  readonly told: Told | null;
};

const resolved = (pressed: Pressed): Resolved => {
  if ("tells" in pressed)
    return {
      word: pressed.tells.word,
      type: "button",
      onClick: pressed.tells.act,
      told: pressed.tells,
    };
  if ("submits" in pressed)
    return {
      word: pressed.submits.word,
      type: "submit",
      onClick: undefined,
      told: pressed.submits,
    };
  if ("opens" in pressed)
    return {
      word: pressed.opens,
      type: "button",
      onClick: undefined,
      told: null,
    };
  return {
    word: pressed.word,
    type: "button",
    onClick: pressed.onPress,
    told: null,
  };
};

const describedBy = (
  ...ids: readonly (string | undefined)[]
): string | undefined => {
  const named = ids.filter((id) => id !== undefined);
  return named.length === 0 ? undefined : named.join(" ");
};

const OWN: ReadonlySet<string> = new Set([
  "look",
  "glyph",
  "word",
  "onPress",
  "tells",
  "submits",
  "opens",
  "pressedBy",
  "children",
]);

const ownedBySomeoneElse = (given: object): HTMLAttributes<HTMLButtonElement> =>
  Object.fromEntries(Object.entries(given).filter(([key]) => !OWN.has(key)));

export function PressButton(
  given: {
    readonly look: PressLook;
    readonly glyph: IconName | "busy";
    readonly pressedBy?: CardKey | undefined;
  } & Pressed &
    Native,
) {
  const { look, glyph, pressedBy, children } = given;
  const { word, type, onClick, told } = resolved(given);
  const button = (described: string | undefined) => (
    <button
      {...ownedBySomeoneElse(given)}
      {...(pressedBy === undefined
        ? {}
        : {
            "data-pressed-by": pressedBy,
            "aria-keyshortcuts": cardKeyShortcut(pressedBy),
          })}
      ref={given.ref}
      type={type}
      className={LOOKS[look]}
      onClick={onClick ?? given.onClick}
      aria-describedby={describedBy(given["aria-describedby"], described)}
    >
      <span data-press-icon="" className="flex flex-none">
        {glyph === "busy" ? <Loader /> : <Icon name={glyph} size={14} />}
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{word}</span>
      {pressedBy === undefined ? null : (
        <KeyHint keys={cardKeyPrinted(pressedBy)} />
      )}
      {children}
    </button>
  );
  return told === null ? (
    button(undefined)
  ) : (
    <Sentence told={told}>{button}</Sentence>
  );
}
