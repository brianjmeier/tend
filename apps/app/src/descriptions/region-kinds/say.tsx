import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";

import {
  SayId,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import { useTouched } from "../../screen/on-screen";
import { GlyphPress } from "../../kit/glyph-press";
import { Tip } from "../../kit/tip";
import { FIELD } from "../../kit/field";
import { cx, Icon } from "../../kit/icons";
import { pressClass } from "../../kit/primitives";
import { usePresses } from "../presses";

type Saying =
  | { readonly kind: "shut"; readonly said: string | null }
  | {
      readonly kind: "open";
      readonly words: string;
      readonly id: SayId;
      readonly refused: string | null;
      readonly sending: boolean;
    };

const SAY = "Say…";

const SHUT: Saying = { kind: "shut", said: null };

const keep = (event: SyntheticEvent) => event.stopPropagation();

type Sayings = {
  readonly of: (tendy: TendyId) => Saying;
  readonly set: (tendy: TendyId, saying: Saying) => void;
};

const Kept = createContext<Sayings | null>(null);

export function SayingsKept({ children }: { readonly children: ReactNode }) {
  const [held, setHeld] = useState<ReadonlyMap<TendyId, Saying>>(new Map());
  const sayings: Sayings = {
    of: (tendy) => held.get(tendy) ?? SHUT,
    set: (tendy, saying) =>
      setHeld((was) => new Map([...was, [tendy, saying]])),
  };
  return <Kept.Provider value={sayings}>{children}</Kept.Provider>;
}

const useSaying = (
  tendy: TendyId,
): readonly [Saying, (saying: Saying) => void] => {
  const sayings = useContext(Kept);
  if (sayings === null)
    throw new Error(
      "A Say… field is drawn outside the page that keeps its words.",
    );
  return [sayings.of(tendy), (saying) => sayings.set(tendy, saying)];
};

function Said({
  words,
  tone,
}: {
  readonly words: string;
  readonly tone: "said" | "refused";
}) {
  return (
    <p
      role="status"
      className={cx(
        "m-0 flex min-w-0 basis-full items-start gap-[6px] text-meta [overflow-wrap:anywhere]",
        tone === "refused" ? "text-red" : "text-muted",
      )}
    >
      <span className="mt-px flex flex-none text-faint">
        <Icon name={tone === "refused" ? "x" : "check"} size={13} />
      </span>
      {words}
    </p>
  );
}

export function SayTo({
  tendy,
  name,
}: {
  readonly tendy: TendyId;
  readonly name: string;
}) {
  const presses = usePresses();
  const mobile = useTouched();
  const [saying, setSaying] = useSaying(tendy);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const focusHere = useRef(false);
  const cancel = () => {
    focusHere.current = true;
    setSaying(SHUT);
  };
  useLayoutEffect(() => {
    if (!focusHere.current) return;
    focusHere.current = false;
    const target = saying.kind === "shut" ? button.current : field.current;
    target?.focus({ preventScroll: true });
  }, [saying.kind]);
  const minted = (): SayId => SayId.spelled(presses.ids.mint());
  const send = async (words: string, id: SayId) => {
    const line = words.trim();
    if (line === "") return;
    setSaying({ kind: "open", words, id, refused: null, sending: true });
    const answer = await presses.ask({
      kind: "sayTo",
      tendy,
      words: line,
      id,
      goes: "now",
    });
    if (answer.kind === "refused")
      return setSaying({
        kind: "open",
        words,
        id,
        refused: answer.why,
        sending: false,
      });
    if (answer.kind === "sent")
      return setSaying({ kind: "shut", said: `Sent to ${name}.` });
    setSaying({ kind: "shut", said: null });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (saying.kind !== "open" || saying.sending) return;
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(saying.words, saying.id);
    }
    if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  };
  const start = () => {
    focusHere.current = true;
    setSaying({
      kind: "open",
      words: "",
      id: minted(),
      refused: null,
      sending: false,
    });
  };
  const tip = `Message ${name}`;
  if (saying.kind === "shut")
    return (
      <>
        <Tip detail={null} keys={null} text={tip}>
          <button
            ref={button}
            type="button"
            data-say={tendy}
            aria-label={mobile ? tip : SAY}
            className="absolute top-2.5 right-2.5 z-[1] inline-flex size-[34px] cursor-pointer items-center justify-center rounded-full border-0 bg-accent-wash text-accent-text hover:bg-selected focus-visible:outline-2 focus-visible:outline-focus active:bg-selected touch:top-3 touch:right-3 touch:size-11"
            onClick={(event) => {
              keep(event);
              start();
            }}
            onKeyDown={keep}
          >
            <Icon name="comment" size={mobile ? 19 : 16} />
          </button>
        </Tip>
        {saying.said === null ? null : <Said words={saying.said} tone="said" />}
      </>
    );
  return (
    <div
      data-say={tendy}
      className="relative z-[1] flex w-full min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 self-stretch"
      onClick={keep}
      onKeyDown={keep}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <GlyphPress
          mark={null}
          glyph="x"
          words={`Cancel message to ${name}`}
          keys={null}
          look="square"
          current={false}
          disabled={saying.sending}
          onPress={cancel}
        />
        <input
          type="text"
          ref={field}
          autoComplete="off"
          aria-label={`Say to ${name}`}
          aria-busy={saying.sending || undefined}
          readOnly={saying.sending}
          placeholder={mobile ? "Message…" : `Say something to ${name}`}
          className={cx(FIELD, "min-w-0 flex-1 basis-40 touch:text-touch")}
          value={saying.words}
          onChange={(event) =>
            setSaying({
              ...saying,
              words: event.currentTarget.value,
              id: minted(),
              refused: null,
            })
          }
          onKeyDown={onKeyDown}
        />
        <Tip detail={null} text={`Send to ${name}`} keys="↵">
          <button
            type="button"
            aria-label={`Send to ${name}`}
            disabled={saying.sending || saying.words.trim() === ""}
            className={cx(
              pressClass("primary"),
              "size-[34px] flex-none justify-center rounded-full p-0 touch:size-11",
            )}
            onClick={() => void send(saying.words, saying.id)}
          >
            <Icon name="send" size={mobile ? 17 : 15} />
          </button>
        </Tip>
      </div>
      {saying.refused === null ? null : (
        <Said words={saying.refused} tone="refused" />
      )}
    </div>
  );
}
