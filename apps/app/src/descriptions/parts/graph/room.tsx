import { useState, type ReactNode } from "react";

import { useScroll, useSizeOf } from "../../../transcript/scroll";
import { useOnPhone } from "../../../screen/on-screen";
import { OpensAlone } from "../../alone";
import { useCanvasScale, useCanvasSeat } from "../../selection";
import { zoomed } from "../conversation/camera";
import { useSizedBy } from "../drawing";
import { cx } from "../../../kit/icons";
import { PressButton } from "../../../kit/press-button";
import { READABLE_SCALE, type Size } from "./layout";

// A phone's card may be this much taller than it is wide before a drawing on it lies down.
const PHONE_CARD_TALL = 1.5;

export const useDrawingRoom = () => {
  const onPhone = useOnPhone();
  const seat = useCanvasSeat();
  const [element, measure] = useState<HTMLDivElement | null>(null);
  const { width } = useSizeOf(element, useScroll().place);
  const natural = useSizedBy() === "what it holds";
  if (onPhone)
    return {
      kind: "alone",
      size: { width, height: width * PHONE_CARD_TALL },
      measure,
    } as const;
  if (seat === null)
    return { kind: "page", size: { width, height: 0 }, measure } as const;
  if (natural) return { kind: "wide", size: seat.room, measure: null } as const;
  const zoom = (scale: number | "fit") => {
    if (element !== null) seat.zoomDrawing(element, scale);
  };
  return {
    kind: "compact",
    zoom,
    size: {
      width: width > 0 ? width : seat.room.width,
      height: seat.room.height,
    },
    measure,
  } as const;
};

type Room = ReturnType<typeof useDrawingRoom>;

const WIDTH = {
  wide: "w-max",
  compact: "w-full min-w-0 [contain:inline-size]",
  alone: "w-full min-w-0",
  page: "w-full min-w-0 overflow-x-auto",
} as const;

const scaleOf = (room: Room, drawing: Size, scale: number): number => {
  if (room.kind === "page") return scale;
  if (
    room.kind === "wide" ||
    room.size.width <= 0 ||
    drawing.width <= room.size.width
  )
    return 1;
  return room.size.width / drawing.width;
};

function EnlargeDrawingPress({
  shown,
  zoom,
}: {
  readonly shown: number;
  readonly zoom: (scale: number | "fit") => void;
}) {
  const seat = useCanvasSeat();
  useCanvasScale();
  const scale = seat?.scale ?? 1;
  const target = zoomed(1 / shown);
  const enlarged = scale >= 0.99 * target;
  const label = target < 1 / shown ? "Enlarge drawing" : "View full size";
  return (
    <div className="flex justify-center">
      <PressButton
        look="plain"
        glyph={enlarged ? "fit" : "grow"}
        word={enlarged ? "Fit to board" : label}
        onPress={() => zoom(enlarged ? "fit" : target)}
      />
    </div>
  );
}

export function DrawingRoom({
  name,
  room,
  marks,
  look,
  drawing,
  scale,
  children,
}: {
  readonly name: string;
  readonly room: Room;
  readonly marks: Readonly<Record<`data-${string}`, string>>;
  readonly look: string;
  readonly drawing: Size;
  readonly scale: number;
  readonly children: ReactNode;
}) {
  if (room.kind === "alone")
    return (
      <div ref={room.measure} {...marks} className={cx(WIDTH.alone, look)}>
        <OpensAlone name={name} drawing={drawing}>
          {children}
        </OpensAlone>
      </div>
    );
  const shown = scaleOf(room, drawing, scale);
  const content = (
    <div
      ref={room.measure}
      {...marks}
      data-drawing-room=""
      data-scale={shown}
      className={WIDTH[room.kind]}
    >
      <div
        className={
          room.kind === "compact"
            ? "relative mx-auto overflow-clip"
            : "relative"
        }
        style={{ width: drawing.width * shown, height: drawing.height * shown }}
      >
        <div
          data-drawing-scale={shown < 1 ? shown : undefined}
          className="absolute left-0 top-0 origin-top-left"
          style={{
            width: drawing.width,
            height: drawing.height,
            transform: `scale(${shown})`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
  const framed = look === "" ? content : <div className={look}>{content}</div>;
  if (room.kind !== "compact" || shown >= READABLE_SCALE) return framed;
  return (
    <>
      {framed}
      <EnlargeDrawingPress shown={shown} zoom={room.zoom} />
    </>
  );
}
