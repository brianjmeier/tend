import { useEffect, useState } from "react";

import { capture } from "../kit/pointer";
import { COMMENT_KEY, ownsLetters } from "../shell/keys";
import { SelectionPress } from "../transcript/quote";
import { selectedSpot } from "./frame-words";
import type { SpotOn } from "./spots";

type Caret = { readonly node: Node; readonly offset: number };

const pointIn = (frame: HTMLIFrameElement, event: PointerEvent) => {
  const box = frame.getBoundingClientRect();
  const x = ((event.clientX - box.left) * frame.offsetWidth) / box.width;
  const y = ((event.clientY - box.top) * frame.offsetHeight) / box.height;
  return { x, y };
};

const caretAt = (
  doc: Document,
  { x, y }: { readonly x: number; readonly y: number },
): Caret | null => {
  if (typeof doc.caretPositionFromPoint === "function") {
    const found = doc.caretPositionFromPoint(x, y);
    return found === null
      ? null
      : { node: found.offsetNode, offset: found.offset };
  }
  const range = doc.caretRangeFromPoint?.(x, y);
  if (!range) return null;
  return { node: range.startContainer, offset: range.startOffset };
};

export function FrameSelection({
  drawing,
  onAim,
}: {
  readonly drawing: HTMLElement;
  readonly onAim: (spot: SpotOn) => void;
}) {
  const [range, pick] = useState<Range | null>(null);
  const frame = drawing.querySelector<HTMLIFrameElement>(
    "iframe:not([data-scripted])",
  );
  const pane = drawing.closest<HTMLElement>("[data-conversation]");
  useEffect(() => {
    if (frame === null || pane === null) return;
    let drag: { readonly pointer: number; readonly from: Caret } | null = null;
    let selected: Range | null = null;
    const clear = (): void => {
      if (selected === null) return;
      frame.contentDocument?.getSelection()?.removeAllRanges();
      selected = null;
      pick(null);
    };
    const start = (event: PointerEvent): void => {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-quote-press]") !== null
      )
        return;
      clear();
      if (
        event.target !== drawing ||
        event.button !== 0 ||
        event.pointerType === "touch"
      )
        return;
      const doc = frame.contentDocument;
      if (doc === null) return;
      const point = pointIn(frame, event);
      const from = caretAt(doc, point);
      if (from === null || from.node.nodeType !== Node.TEXT_NODE) return;
      const line = doc.createRange();
      line.selectNodeContents(from.node);
      const { x, y } = point;
      if (
        ![...line.getClientRects()].some(
          (box) =>
            x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
        )
      )
        return;
      event.stopPropagation();
      capture(drawing, event.pointerId);
      drag = { pointer: event.pointerId, from };
    };
    const move = (event: PointerEvent): void => {
      if (drag === null || drag.pointer !== event.pointerId) return;
      const doc = frame.contentDocument;
      if (doc === null) return;
      const end = caretAt(doc, pointIn(frame, event));
      const selection = doc.getSelection();
      if (end === null || !selection || !drag.from.node.isConnected) return;
      selection.setBaseAndExtent(
        drag.from.node,
        drag.from.offset,
        end.node,
        end.offset,
      );
      selected =
        selection.toString().trim() === ""
          ? null
          : selection.getRangeAt(0).cloneRange();
    };
    const finish = (event: PointerEvent): void => {
      if (drag?.pointer !== event.pointerId) return;
      drag = null;
      if (event.type === "pointercancel") return clear();
      pick(selected);
    };
    const clicked = (event: MouseEvent): void => {
      if (selected === null || event.target !== drawing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const doc = drawing.ownerDocument;
    doc.addEventListener("pointerdown", start, true);
    drawing.addEventListener("pointermove", move);
    drawing.addEventListener("pointerup", finish);
    drawing.addEventListener("pointercancel", finish);
    drawing.addEventListener("click", clicked, true);
    return () => {
      doc.removeEventListener("pointerdown", start, true);
      drawing.removeEventListener("pointermove", move);
      drawing.removeEventListener("pointerup", finish);
      drawing.removeEventListener("pointercancel", finish);
      drawing.removeEventListener("click", clicked, true);
      clear();
    };
  }, [drawing, frame, pane]);
  const comment = (): void => {
    if (frame === null || range === null) return;
    onAim(
      selectedSpot(range.toString(), range.getBoundingClientRect(), {
        width: frame.offsetWidth,
        height: frame.offsetHeight,
      }),
    );
    frame.contentDocument?.getSelection()?.removeAllRanges();
    pick(null);
  };
  useEffect(() => {
    if (range === null) return;
    const key = (event: KeyboardEvent): void => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        ownsLetters(event.target)
      )
        return;
      if (event.key === "Escape") {
        frame?.contentDocument?.getSelection()?.removeAllRanges();
        pick(null);
      }
      if (event.key.toUpperCase() !== COMMENT_KEY) return;
      event.preventDefault();
      comment();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [range, onAim]);
  if (pane === null || range === null) return null;
  return <SelectionPress pane={pane} over={range} onComment={comment} />;
}
