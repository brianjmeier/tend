import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { GlyphPress } from "../kit/glyph-press";
import { cx, Icon } from "../kit/icons";
import type { Size } from "../kit/measure";
import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import { FOCUS_RING, Press } from "../kit/primitives";
import { useCover } from "../kit/use-overlay-focus";
import { NoticeOver } from "../talks/notice-over";
import { useScroll, useSizeOf } from "../transcript/scroll";
import {
  CANVAS_IN_PX,
  cameraTransformOf,
  type Camera,
} from "./parts/conversation/camera";
import { useBoardGestures } from "./parts/conversation/gestures";
import { READABLE_SCALE } from "./parts/graph/layout";

const AloneContext = createContext(false);

/** Whether this is drawn over everything, where a press is for the drawing itself and never picks its card. */
export const useAlone = (): boolean => useContext(AloneContext);

const openedAt = (drawing: Size, pane: Size, minimum: number): Camera => {
  const across = (pane.width - 2 * CANVAS_IN_PX) / drawing.width;
  const down = (pane.height - 2 * CANVAS_IN_PX) / drawing.height;
  const scale = Math.min(1, Math.max(minimum, Math.min(across, down)));
  const inset = (room: number, length: number): number =>
    Math.max(CANVAS_IN_PX, (room - length * scale) / 2);
  return {
    scale,
    x: inset(pane.width, drawing.width),
    y: inset(pane.height, drawing.height),
  };
};

/** One drawing over everything, at a size to read, to pinch and move. */
function Alone({
  name,
  drawing,
  frame,
  onClose,
  children,
}: {
  readonly name: string;
  readonly drawing: Size;
  readonly frame: ReactNode;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const scroll = useScroll();
  const cover = useCover("button", onClose);
  const ground = useRef<HTMLDivElement | null>(null);
  const world = useRef<HTMLDivElement | null>(null);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const pane = useSizeOf(element, scroll.size);
  const [moved, moveTo] = useState<Camera | null>(null);
  // A frame takes touches in its own document. Fit the whole design initially,
  // and let the person give those touches to the canvas to move and zoom.
  const [moving, setMoving] = useState(false);
  const camera = moved ?? openedAt(drawing, pane, frame ? 0 : READABLE_SCALE);
  const now = useRef({ camera, pane, open: { x: 0, y: 0, ...pane } });
  now.current = { camera, pane, open: { x: 0, y: 0, ...pane } };
  const { handlers } = useBoardGestures({
    ground,
    world,
    now,
    moveTo,
    pin: null,
  });
  const grounded = useCallback((one: HTMLDivElement | null) => {
    ground.current = one;
    setElement(one);
  }, []);
  return (
    <ModalLayer
      over="window"
      dismiss={onClose}
      {...cover}
      className="fixed inset-0 z-[var(--z-dialog)] flex items-end bg-scrim"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label={name}
        data-alone=""
        className="relative flex h-dvh max-h-full w-full flex-col text-ink floating pb-0!"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex min-w-0 flex-none items-center gap-1 border-b border-line px-2 pb-1">
          <GlyphPress
            glyph="chevron_l"
            words="Back"
            keys={null}
            look="square"
            current={false}
            disabled={false}
            onPress={onClose}
          />
          <h2 className="m-0 min-w-0 flex-1 text-pane-title font-semibold wrap-anywhere">
            {name}
          </h2>
          {frame ? (
            <Press
              kind="quiet"
              icon={moving ? "play" : "grow"}
              onClick={() => setMoving(!moving)}
            >
              {moving ? "Use design" : "Move and zoom"}
            </Press>
          ) : null}
        </header>
        {frame}
        <div
          ref={grounded}
          data-base-ui-swipe-ignore=""
          tabIndex={-1}
          className="relative min-h-0 flex-1 touch-none overflow-clip bg-paper outline-none select-none"
          {...handlers}
        >
          <div
            ref={world}
            data-alone-drawing=""
            inert={moving}
            className={cx(
              "absolute top-0 left-0 origin-top-left will-change-transform",
              moving && "pointer-events-none",
            )}
            style={{
              width: drawing.width,
              height: drawing.height,
              transform: cameraTransformOf(camera),
            }}
          >
            <AloneContext.Provider value={true}>
              {children}
            </AloneContext.Provider>
          </div>
        </div>
        <NoticeOver />
      </ModalPanel>
    </ModalLayer>
  );
}

const AS_WIDE_AS_ITS_CARD = 0;

/** A drawing wider than a phone: whole on its card, too small to press into, and alone once pressed. One with no width of its own takes its card's. */
export function OpensAlone({
  name,
  drawing,
  children,
  frame,
}: {
  readonly name: string;
  readonly drawing: Size;
  readonly children: ReactNode;
  /** A design owns its touches. Its credit and comment pins stay at the person's scale. */
  readonly frame?: {
    readonly credit: ReactNode;
    readonly mark: (preview: ReactNode) => ReactNode;
  };
}) {
  const [room, setRoom] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const { width } = useSizeOf(room, useScroll().place);
  const scale = width > 0 && drawing.width > width ? width / drawing.width : 1;
  const small = scale < READABLE_SCALE;
  const own = drawing.width !== AS_WIDE_AS_ITS_CARD;
  useLayoutEffect(() => {
    if (!small) setOpen(false);
  }, [small]);
  const preview = (
    <div
      inert={small}
      className="relative mx-auto overflow-clip"
      style={
        own
          ? { width: drawing.width * scale, height: drawing.height * scale }
          : undefined
      }
    >
      <div
        data-drawing-scale={scale < 1 ? scale : undefined}
        className={own ? "absolute top-0 left-0 origin-top-left" : ""}
        style={
          own
            ? {
                width: drawing.width,
                height: drawing.height,
                transform: `scale(${scale})`,
              }
            : undefined
        }
      >
        {open ? null : children}
      </div>
    </div>
  );
  return (
    <div
      ref={setRoom}
      data-drawing-room=""
      data-scale={scale}
      className={cx(
        "relative w-full min-w-0 [contain:inline-size]",
        small && "pb-11",
      )}
    >
      {frame ? (
        <div className="mx-auto" style={{ width: drawing.width * scale }}>
          {frame.mark(preview)}
        </div>
      ) : (
        preview
      )}
      {small ? (
        <button
          type="button"
          aria-label={`Open ${name}`}
          aria-haspopup="dialog"
          className={cx(
            "absolute inset-0 flex cursor-pointer items-end justify-end rounded-row border-0 bg-transparent p-0",
            FOCUS_RING,
          )}
          onClick={() => setOpen(true)}
        >
          <span className="flex size-9 items-center justify-center rounded-press border border-line bg-surface text-ink">
            <Icon name="grow" size={18} />
          </span>
        </button>
      ) : null}
      {open ? (
        <Alone
          name={name}
          drawing={drawing}
          frame={frame?.credit}
          onClose={() => setOpen(false)}
        >
          {children}
        </Alone>
      ) : null}
    </div>
  );
}
