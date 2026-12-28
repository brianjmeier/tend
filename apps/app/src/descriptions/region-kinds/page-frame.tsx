import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

import type { Press } from "../../../../../packages/protocol/src/index";
import {
  presser,
  type PressedOn,
  type PressShown,
} from "../../../../../packages/view/src/index";
import {
  asksOf,
  atOwnWidth,
  fileFraming,
  framesChecked,
  scriptedFraming,
  sizeOf,
  windowNonce,
  wordsFraming,
  type Asked,
  type FramesHere,
  type PageAnswer,
} from "./framing";
import { pageLook } from "./page-look";
import type { Size } from "../../kit/measure";
import { useOnPhone } from "../../screen/on-screen";
import { useScroll } from "../../transcript/scroll";
import { OpensAlone, useAlone } from "../alone";
import { FOCUS_RING, Press as PressButton } from "../../kit/primitives";
import { useTimers } from "../../kit/timers";
import type { TellAnswer } from "../acts";
import { usePresses } from "../presses";
import { PressCard } from "../../kit/press-card";
import {
  fileMarkOf,
  markOf,
  StartNotesContext,
  type PageStart,
  type Scripted,
  type StartNotes,
} from "../starts";
import { useFace } from "../../kit/face";
import { cx } from "../../kit/icons";
import { useCardSeat, useCardSelected } from "../card";
import { Marked } from "../../comments/spots";
import { useWords } from "../../transcript/markdown";
import { OUTSIDE } from "../../transcript/markdown-inline";
import type { ShownBody, ShownFile } from "../../pages/book";
import { useDesignScripts } from "../../kit/offered";

export type FramedBody = Exclude<ShownBody, { readonly kind: "markdown" }>;

export const STOPPED_LAST_TIME =
  "This page's script stopped the app the last time it ran, so it is not running now.";

export const RUN_ANYWAY = "Run it anyway";

export const unkeptWords = (why: string): string =>
  `Tend could not keep a note that this page is starting, so if its script stops the app it runs again when the app opens: ${why}`;

const FRAME = "block min-w-full flex-none border-0";

const WORDS_FRAME = `${FRAME} pointer-events-none`;

const CEILING = 40_000;

const UNMEASURED: Size = { width: 0, height: 160 };

const grownTo = (was: Size | null, read: Size): Size | null => {
  const seen = {
    width: Math.min(Math.ceil(read.width), CEILING),
    height: Math.ceil(read.height),
  };
  if (seen.height <= 0) return was;
  if (was === null) return seen;
  if (seen.width <= was.width && seen.height <= was.height) return was;
  return {
    width: Math.max(was.width, seen.width),
    height: Math.max(was.height, seen.height),
  };
};

const boxOf = (size: Size): CSSProperties => ({
  width: `${size.width}px`,
  height: `${size.height}px`,
});

type Held = {
  readonly html: string;
  readonly size: Size;
  readonly beyond: number;
  readonly most: number;
  readonly rest: Size | null;
  readonly follows: boolean;
};

const grownFrom = (before: Held | null): Size | null => {
  if (before === null) return null;
  return before.follows ? { width: before.size.width, height: 0 } : before.size;
};

const heldAfter = (was: Held | null, html: string, read: Size): Held | null => {
  const before = was !== null && was.html === html ? was : null;
  if (before !== null && before.rest !== null) {
    const rest = grownTo(before.rest, read);
    return rest === before.rest ? was : { ...before, rest };
  }
  const shown = was === null ? UNMEASURED : was.size;
  const most = before === null ? CEILING : before.most;
  const next = grownTo(grownFrom(before), read);
  if (next === null || (before !== null && next === before.size)) return was;
  const beyond = next.height - shown.height;
  if (next.height > most)
    return {
      html,
      size: { width: next.width, height: most },
      beyond,
      most,
      rest: next,
      follows: false,
    };
  if (before !== null && beyond > 0 && beyond === before.beyond)
    return { ...before, rest: next, follows: false };
  return { html, size: next, beyond, most, rest: null, follows: false };
};

const followed = (was: Held | null): Held | null =>
  was === null ? was : { ...was, follows: true };

const restShown = (held: Held, rest: Size): Held => {
  const most = held.size.height + CEILING;
  const height = Math.min(rest.height, most);
  return {
    html: held.html,
    size: { width: rest.width, height },
    beyond: height - held.size.height,
    most,
    rest: rest.height > most ? rest : null,
    follows: false,
  };
};

/** Where a page's frame leaves the size it had, so the next one drawn there for the same page starts at it. Null where each frame starts anew. */
export const KeptSizeContext = createContext<RefObject<Held | null> | null>(
  null,
);

type Sized = {
  readonly size: Size;
  readonly box: CSSProperties;
  readonly read: (size: Size) => void;
  readonly rest: (() => void) | null;
  readonly follow: () => void;
};

const useFrameSize = (html: string): Sized => {
  const kept = useContext(KeptSizeContext);
  const [held, setHeld] = useState(() =>
    kept?.current?.html === html ? kept.current : null,
  );
  useLayoutEffect(() => {
    if (kept !== null) kept.current = held;
  }, [held, kept]);
  const read = useCallback(
    (size: Size) => setHeld((was) => heldAfter(was, html, size)),
    [html],
  );
  const waiting = held !== null && held.html === html ? held.rest : null;
  const rest =
    held === null || waiting === null
      ? null
      : () => setHeld(restShown(held, waiting));
  const size = held === null ? UNMEASURED : held.size;
  return {
    size,
    box: boxOf(size),
    read,
    rest,
    follow: () => setHeld(followed),
  };
};

const FOLD_PRESS = `absolute cursor-pointer rounded-row ${FOCUS_RING}`;

type FoldShown = {
  readonly fold: HTMLDetailsElement;
  readonly words: string;
  readonly open: boolean;
  readonly box: CSSProperties;
};

const pressable = (summary: Element, box: DOMRect): boolean => {
  const view = summary.ownerDocument.defaultView;
  if (view === null || box.width <= 0 || box.height <= 0) return false;
  return (
    box.width <= view.innerWidth &&
    box.height <= view.innerHeight &&
    view.getComputedStyle(summary).visibility !== "hidden"
  );
};

const foldsIn = (root: HTMLElement): readonly FoldShown[] =>
  [...root.querySelectorAll("details")].flatMap((fold) => {
    const summary = fold.querySelector(":scope > summary");
    if (
      summary === null ||
      (fold.parentElement?.closest("details:not([open])") ?? null) !== null
    )
      return [];
    const box = summary.getBoundingClientRect();
    if (!pressable(summary, box)) return [];
    return [
      {
        fold,
        words: (summary.textContent ?? "").trim(),
        open: fold.open,
        box: {
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
        },
      },
    ];
  });

const sameFolds = (
  was: readonly FoldShown[],
  next: readonly FoldShown[],
): readonly FoldShown[] =>
  JSON.stringify(was.map(({ fold: _, ...shown }) => shown)) ===
  JSON.stringify(next.map(({ fold: _, ...shown }) => shown))
    ? was
    : next;

function FoldPresses({
  root,
  follow,
}: {
  readonly root: HTMLElement;
  readonly follow: () => void;
}) {
  const scroll = useScroll();
  const [folds, setFolds] = useState<readonly FoldShown[]>(() => foldsIn(root));
  useEffect(() => {
    const seen = (): void => setFolds((was) => sameFolds(was, foldsIn(root)));
    seen();
    root.ownerDocument.addEventListener("toggle", seen, true);
    const stop = scroll.resized(root, seen);
    return () => {
      stop();
      root.ownerDocument.removeEventListener("toggle", seen, true);
    };
  }, [root, scroll]);
  const pressed = (fold: HTMLDetailsElement): void => {
    if (fold.open) follow();
    fold.open = !fold.open;
    setFolds(foldsIn(root));
  };
  return folds.map((one, at) => (
    <button
      key={at}
      type="button"
      aria-expanded={one.open}
      aria-label={one.words}
      className={FOLD_PRESS}
      style={one.box}
      onClick={() => pressed(one.fold)}
    />
  ));
}

const usePageLook = (): string => {
  const face = useFace();
  return useMemo(() => {
    const style = window.getComputedStyle(document.documentElement);
    return pageLook(face, (token) => style.getPropertyValue(token).trim());
  }, [face]);
};

function Rest({
  name,
  rest,
}: {
  readonly name: string;
  readonly rest: (() => void) | null;
}) {
  if (rest === null) return null;
  return (
    <PressButton kind="quiet" icon="down" onClick={rest}>
      {`Show the rest of ${name}`}
    </PressButton>
  );
}

export const NO_NONCE =
  "This page's scripts do not run here: this window gives Tend no nonce to run them under, so it shows the page's words only.";

const NO_TELLS =
  "This page was drawn without words to send its Tendy, so nothing was sent.";

export const TELL_PENDING =
  "The page's last words to its Tendy are still on their way, so these were not sent: send the next once tend.tell has answered.";

export const NOTHING_ASKED = "No press asked for yet.";

const ASKED = "The page asks you to press. Only your own click here runs it.";

export const ASKS_AREA =
  "flex h-32 flex-none flex-col gap-2 overflow-y-auto border-t border-line px-2 py-2";

const labelsWords = (presses: readonly Press[]): string =>
  presses.length === 0
    ? "no press for it to ask for"
    : `the presses ${presses.map((press) => `"${press.label}"`).join(", ")}`;

const notDeclared = (label: string, presses: readonly Press[]): string =>
  `The page asked for a press "${label}", and it was drawn with ${labelsWords(presses)}: nothing was shown.`;

type Told = { readonly kind: "none" } | TellAnswer;

const refusalOf = (told: Told): string | null =>
  told.kind === "refused" ? told.why : null;

function ToldLine({
  told,
  tendyName,
}: {
  readonly told: Told;
  readonly tendyName: string;
}) {
  switch (told.kind) {
    case "none":
      return null;
    case "sent":
      return (
        <p
          data-page-told=""
          className="m-0 text-meta text-muted"
        >{`The page sent ${tendyName}, marked as written by its script: “${told.words}”`}</p>
      );
    case "waiting":
      return (
        <p
          data-page-told=""
          className="m-0 text-meta text-muted"
        >{`The page's words wait for ${told.waitsFor}, and reach ${tendyName} then, marked as written by its script: “${told.words}”`}</p>
      );
    case "refused":
      return (
        <p
          role="alert"
          data-page-told-refused=""
          className="m-0 text-meta text-red"
        >
          {told.why}
        </p>
      );
  }
}

function AskedLine({
  declared,
  asked,
}: {
  readonly declared: number;
  readonly asked: number;
}) {
  if (declared === 0) return null;
  return (
    <p className="m-0 text-meta text-muted">
      {asked === 0 ? NOTHING_ASKED : ASKED}
    </p>
  );
}

function AsksArea({ children }: { readonly children: ReactNode }) {
  return (
    <div data-page-asks="" className={ASKS_AREA}>
      {children}
    </div>
  );
}

const useStartNotes = (): StartNotes => {
  const notes = useContext(StartNotesContext);
  if (notes === null)
    throw new Error(
      "A scripted page's start notes are kept through the store handed in at the app's root.",
    );
  return notes;
};

type Shown = {
  readonly title: string;
  readonly name: string;
  readonly body: Scripted;
  readonly nonce: string;
  readonly on: PressedOn;
  readonly tendyName: string;
};

type Noted =
  | { readonly kind: "unwritten" }
  | { readonly kind: "written" }
  | { readonly kind: "unkept"; readonly why: string };

const useStarted = (
  start: PageStart,
): { readonly noted: Noted; readonly loaded: () => void } => {
  const [noted, setNoted] = useState<Noted>({ kind: "unwritten" });
  const settling = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const shown = { still: true };
    void start.starting().then((written) => {
      if (shown.still)
        setNoted(
          written.kind === "written"
            ? written
            : { kind: "unkept", why: written.why },
        );
    });
    return () => {
      shown.still = false;
      settling.current?.();
      settling.current = null;
      start.ended();
    };
  }, [start]);
  const loaded = (): void => {
    if (settling.current === null) settling.current = start.settle();
  };
  return { noted, loaded };
};

/** Holds a frame's room while the note that its page is starting is written, so the board stands still. */
function OnceNoted({
  noted,
  look,
  box,
  children,
}: {
  readonly noted: Noted;
  readonly look: string;
  readonly box: CSSProperties | undefined;
  readonly children: ReactNode;
}) {
  return noted.kind === "unwritten" ? (
    <div data-frame-room="" className={look} style={box} />
  ) : (
    children
  );
}

function ScriptedFrame({
  title,
  name,
  body,
  nonce,
  on,
  tendyName,
  start,
}: Shown & { readonly start: PageStart }) {
  const { ask } = usePresses();
  const asking = useRef(ask);
  useLayoutEffect(() => {
    asking.current = ask;
  });
  const frame = useRef<HTMLIFrameElement>(null);
  const { noted, loaded } = useStarted(start);
  const [asked, setAsked] = useState<readonly number[]>([]);
  const [told, setTold] = useState<Told>({ kind: "none" });
  const telling = useRef(false);
  const face = useFace();
  const look = usePageLook();
  const framing = useMemo(
    () => scriptedFraming(body.html, nonce, new window.DOMParser(), face, look),
    [body.html, nonce, face, look],
  );
  const { box, read, rest } = useFrameSize(body.html);
  const shown: readonly PressShown[] = useMemo(() => {
    const showing = presser("open");
    return body.presses.map(showing);
  }, [body.presses]);

  useEffect(() => {
    const answered = (to: Window, id: number, refused: string | null): void => {
      const answer: PageAnswer = { kind: "answer", id, refused };
      to.postMessage(answer, "*");
    };
    const pressAsked = (label: string): string | null => {
      const at = body.presses.findIndex((press) => press.label === label);
      if (at === -1) return notDeclared(label, body.presses);
      setAsked((was) => (was.includes(at) ? was : [...was, at]));
      return null;
    };
    const tellAsked = async (words: string): Promise<string | null> => {
      if (!body.tells) return NO_TELLS;
      if (telling.current) return TELL_PENDING;
      telling.current = true;
      const outcome = await asking
        .current({ kind: "tellBoard", on, words })
        .finally(() => (telling.current = false));
      setTold(outcome);
      return refusalOf(outcome);
    };
    const handled = async (one: Asked): Promise<string | null> =>
      one.kind === "press" ? pressAsked(one.label) : tellAsked(one.words);
    const heard = (event: MessageEvent): void => {
      const from = frame.current?.contentWindow ?? null;
      if (from === null || event.source !== from) return;
      const size = sizeOf(event.data);
      if (size !== null) return read(size);
      const asks = asksOf(event.data);
      if (asks === null) return;
      void handled(asks.asked).then((refused) =>
        answered(from, asks.id, refused),
      );
    };
    window.addEventListener("message", heard);
    return () => window.removeEventListener("message", heard);
  }, [body, on.board, on.region, read]);

  const reaches = body.presses.length > 0 || body.tells;
  const cards = asked.flatMap((at) => {
    const press = shown[at];
    return press === undefined
      ? []
      : [<PressCard key={at} press={press} on={on} />];
  });
  return (
    <>
      {noted.kind === "unkept" ? (
        <p role="alert" className="m-0 py-1 text-meta text-amber">
          {unkeptWords(noted.why)}
        </p>
      ) : null}
      <div className="relative flex-none">
        <OnceNoted noted={noted} look={FRAME} box={box}>
          <Marked>
            <iframe
              ref={frame}
              title={title}
              sandbox={framing.sandbox}
              srcDoc={framing.srcdoc}
              onLoad={loaded}
              data-scripted=""
              className={FRAME}
              style={box}
            />
          </Marked>
        </OnceNoted>
      </div>
      <Rest name={name} rest={rest} />
      {reaches ? (
        <AsksArea>
          <AskedLine declared={body.presses.length} asked={asked.length} />
          {cards}
          <ToldLine told={told} tendyName={tendyName} />
        </AsksArea>
      ) : null}
    </>
  );
}

const linkAt = (
  frame: HTMLIFrameElement,
  root: HTMLElement,
  event: MouseEvent,
): HTMLAnchorElement | null => {
  const box = frame.getBoundingClientRect();
  if (
    event.clientX < box.left ||
    event.clientX >= box.right ||
    event.clientY < box.top ||
    event.clientY >= box.bottom
  )
    return null;
  const scale = box.width / frame.offsetWidth;
  return (
    root.ownerDocument
      .elementFromPoint(
        (event.clientX - box.left) / scale,
        (event.clientY - box.top) / scale,
      )
      ?.closest<HTMLAnchorElement>("a[href]") ?? null
  );
};

const outsideLinkAt = (
  frame: HTMLIFrameElement,
  root: HTMLElement,
  event: MouseEvent,
): string | null => {
  const link = linkAt(frame, root, event);
  // As written, and as read: on Android a link within the page reads as a web address of Tend's own.
  return link !== null &&
    [link.getAttribute("href")!.trim(), link.href].every((href) =>
      OUTSIDE.test(href),
    )
    ? link.href
    : null;
};

function FrameLinks({
  frame,
  root,
}: {
  readonly frame: HTMLIFrameElement;
  readonly root: HTMLElement;
}) {
  const { open } = useWords();
  const alone = useAlone();
  const follows = useCardSelected() || alone;
  useEffect(() => {
    const holder = frame.parentElement;
    if (!follows || holder === null) return;
    let hasOpened = false;
    const pressed = (event: MouseEvent): void => {
      // The rest of a double tap opens nothing again; one whose first tap only picked the card still opens.
      if (event.detail > 1 && hasOpened) return;
      const href =
        event.target === holder ? outsideLinkAt(frame, root, event) : null;
      hasOpened = href !== null;
      if (href !== null) open(href);
    };
    const pointed = (event: PointerEvent): void => {
      holder.style.cursor =
        event.target === holder && outsideLinkAt(frame, root, event) !== null
          ? "pointer"
          : "";
    };
    holder.addEventListener("click", pressed);
    holder.addEventListener("pointermove", pointed);
    return () => {
      holder.removeEventListener("click", pressed);
      holder.removeEventListener("pointermove", pointed);
      holder.style.cursor = "";
    };
  }, [frame, root, open, follows]);
  return null;
}

function WordsFrame({
  title,
  name,
  html,
}: {
  readonly title: string;
  readonly name: string;
  readonly html: string;
}) {
  const face = useFace();
  const look = usePageLook();
  const words = useMemo(
    () => wordsFraming(html, face, look),
    [html, face, look],
  );
  const scroll = useScroll();
  const { size, box, read, rest, follow } = useFrameSize(html);
  const onPhone = useOnPhone();
  const [loaded, setLoaded] = useState<{
    readonly html: string;
    readonly frame: HTMLIFrameElement;
    readonly root: HTMLElement;
  } | null>(null);
  const root = loaded !== null && loaded.html === html ? loaded.root : null;
  useEffect(() => {
    if (root === null) return;
    const measured = (): void => {
      const size = scroll.size(root);
      read({
        width: root.scrollWidth > root.clientWidth ? root.scrollWidth : 0,
        height: size.height,
      });
    };
    measured();
    return scroll.resized(root, measured);
  }, [root, scroll, read]);
  const offer = useCardSeat()?.offerWords ?? null;
  useEffect(() => {
    if (offer === null || root === null) return;
    const text = root.ownerDocument.body.innerText;
    offer(text.trim() === "" ? null : text);
    return () => offer(null);
  }, [offer, root]);
  const load = (frame: HTMLIFrameElement): void => {
    const document = frame.contentDocument;
    if (document !== null) atOwnWidth(document);
    // Its folds are as written again, so it may stand shorter than it was kept.
    follow();
    setLoaded(
      document === null
        ? null
        : { html, frame, root: document.documentElement },
    );
  };
  const page = (
    <div className="relative flex-none">
      <Marked>
        <iframe
          title={title}
          sandbox={words.sandbox}
          srcDoc={words.srcdoc}
          onLoad={(event) => load(event.currentTarget)}
          tabIndex={-1}
          className={WORDS_FRAME}
          style={box}
        />
      </Marked>
      {root === null ? null : <FoldPresses root={root} follow={follow} />}
      {loaded === null || root === null ? null : (
        <FrameLinks frame={loaded.frame} root={root} />
      )}
    </div>
  );
  return (
    <>
      {onPhone ? (
        <OpensAlone name={name} drawing={size}>
          {page}
        </OpensAlone>
      ) : (
        page
      )}
      <Rest name={name} rest={rest} />
    </>
  );
}

function GuardedFrame(shown: Shown) {
  const notes = useStartNotes();
  const timers = useTimers();
  const [start] = useState(() =>
    notes.start(timers, shown.on, markOf(shown.body)),
  );
  const [running, setRunning] = useState(() => !start.stoppedLastTime());
  if (running) return <ScriptedFrame {...shown} start={start} />;
  return (
    <>
      <div
        data-page-stopped=""
        className="flex flex-wrap items-center gap-2 py-1"
      >
        <p className="m-0 text-meta text-amber">{STOPPED_LAST_TIME}</p>
        <PressButton kind="quiet" icon="play" onClick={() => setRunning(true)}>
          {RUN_ANYWAY}
        </PressButton>
      </div>
      <WordsFrame
        title={shown.title}
        name={shown.name}
        html={shown.body.html}
      />
    </>
  );
}

export const designBy = (tendyName: string): string => `Design by ${tendyName}`;

type FileShown = {
  readonly title: string;
  readonly name: string;
  readonly body: ShownFile;
  readonly tendyName: string;
};

const saidLine = (said: string): ReactNode => (
  <p className="m-0 text-meta text-amber">{said}</p>
);

/** Mounting the frame alone or back on its card starts a new document. Each
 * start must write its own note before the browser can run any script. */
function FileRunning({
  start,
  unkept,
  look,
  box,
  children,
}: {
  readonly start: PageStart;
  readonly unkept: (why: string | null) => void;
  readonly look: string;
  readonly box: CSSProperties | undefined;
  readonly children: (loaded: () => void) => ReactNode;
}) {
  const { noted, loaded } = useStarted(start);
  useLayoutEffect(() => {
    unkept(noted.kind === "unkept" ? noted.why : null);
  }, [noted, unkept]);
  return (
    <OnceNoted noted={noted} look={look} box={box}>
      {children(loaded)}
    </OnceNoted>
  );
}

function FileMat({
  title,
  name,
  body,
  tendyName,
  runs,
  above,
}: FileShown & {
  readonly runs: { readonly nonce: string; readonly start: PageStart } | null;
  readonly above: ReactNode;
}) {
  const onPhone = useOnPhone();
  const alone = useAlone();
  const [unkept, setUnkept] = useState<string | null>(null);
  const nonce = runs?.nonce ?? null;
  const framing = useMemo(
    () => fileFraming(body.html, nonce, new window.DOMParser()),
    [body.html, nonce],
  );
  const credit = (
    <>
      <p className="m-0 flex flex-none flex-wrap items-baseline gap-x-2 bg-ink px-3 py-1.5 text-meta text-surface wrap-anywhere">
        <span className="font-semibold">{designBy(tendyName)}</span>
        <span className="font-mono">{body.name}</span>
      </p>
      {above === null ? null : <div className="px-3 pt-2">{above}</div>}
      {unkept === null ? null : (
        <p role="alert" className="m-0 px-3 pt-2 text-meta text-amber">
          {unkeptWords(unkept)}
        </p>
      )}
    </>
  );
  const look = cx(
    "block border-0 bg-surface",
    alone ? "min-h-0 w-full flex-1" : "flex-none",
  );
  const box = alone ? undefined : boxOf(body);
  const frame = (onLoad?: () => void) => (
    <iframe
      title={title}
      sandbox={framing.sandbox}
      srcDoc={framing.srcdoc}
      onLoad={onLoad}
      data-scripted=""
      className={look}
      style={box}
    />
  );
  const page =
    runs === null ? (
      frame()
    ) : (
      <FileRunning start={runs.start} unkept={setUnkept} look={look} box={box}>
        {frame}
      </FileRunning>
    );
  if (alone)
    return (
      <div data-page-file={body.name} className="flex min-h-0 flex-1 flex-col">
        {credit}
        {page}
      </div>
    );
  return (
    <div
      data-page-file={body.name}
      className="flex flex-none flex-col overflow-hidden rounded-card border border-line-strong bg-paper-deep"
    >
      {credit}
      <div className="relative flex-none p-3">
        {onPhone ? (
          <OpensAlone
            name={name}
            drawing={body}
            frame={{ credit, mark: (preview) => <Marked>{preview}</Marked> }}
          >
            {page}
          </OpensAlone>
        ) : (
          <Marked>{page}</Marked>
        )}
      </div>
    </div>
  );
}

function GuardedFile({
  on,
  nonce,
  ...shown
}: FileShown & { readonly on: PressedOn; readonly nonce: string }) {
  const notes = useStartNotes();
  const timers = useTimers();
  const [start] = useState(() =>
    notes.start(timers, on, fileMarkOf(shown.body.hash)),
  );
  const [running, setRunning] = useState(() => !start.stoppedLastTime());
  if (running)
    return <FileMat {...shown} runs={{ nonce, start }} above={null} />;
  return (
    <FileMat
      {...shown}
      runs={null}
      above={
        <div data-page-stopped="" className="flex flex-wrap items-center gap-2">
          {saidLine(STOPPED_LAST_TIME)}
          <PressButton
            kind="quiet"
            icon="play"
            onClick={() => setRunning(true)}
          >
            {RUN_ANYWAY}
          </PressButton>
        </div>
      }
    />
  );
}

const useFramesHere = (nonce: string | null): FramesHere | "asking" => {
  const timers = useTimers();
  const [here, setHere] = useState<FramesHere | "asking">("asking");
  useEffect(() => {
    if (nonce === null) return;
    let live = true;
    const asked = (): void => {
      void framesChecked(window, nonce, new window.DOMParser(), timers).then(
        (found) => {
          if (!live) return;
          setHere(found);
          if (found === "silent") asked();
        },
      );
    };
    asked();
    return () => {
      live = false;
    };
  }, [nonce, timers]);
  return nonce === null ? "open" : here;
};

function FileFrame({
  on,
  nonce,
  ...shown
}: FileShown & { readonly on: PressedOn; readonly nonce: string | null }) {
  const scripts = useDesignScripts();
  const frames = useFramesHere(scripts.kind === "checked" ? nonce : null);
  const runs =
    scripts.kind === "run" ||
    (scripts.kind === "checked" && frames === "sealed");
  if (!runs)
    return (
      <FileMat
        {...shown}
        runs={null}
        above={
          scripts.kind === "held" ||
          (scripts.kind === "checked" && frames === "open")
            ? saidLine(scripts.said)
            : null
        }
      />
    );
  if (nonce === null)
    return <FileMat {...shown} runs={null} above={saidLine(NO_NONCE)} />;
  return (
    <GuardedFile
      key={fileMarkOf(shown.body.hash)}
      {...shown}
      on={on}
      nonce={nonce}
    />
  );
}

export function PageFrame({
  title,
  name,
  body,
  on,
  tendyName,
}: {
  readonly title: string;
  readonly name: string;
  readonly body: FramedBody;
  readonly on: PressedOn;
  readonly tendyName: string;
}) {
  const nonce = windowNonce(document);
  if (body.kind === "file")
    return (
      <FileFrame
        title={title}
        name={name}
        body={body}
        tendyName={tendyName}
        on={on}
        nonce={nonce}
      />
    );
  if (body.kind === "scripted" && nonce !== null)
    return (
      <GuardedFrame
        key={markOf(body)}
        title={title}
        name={name}
        body={body}
        nonce={nonce}
        on={on}
        tendyName={tendyName}
      />
    );
  return (
    <>
      {body.kind === "scripted" ? (
        <p className="m-0 py-1 text-meta text-amber">{NO_NONCE}</p>
      ) : null}
      <WordsFrame title={title} name={name} html={body.html} />
    </>
  );
}
