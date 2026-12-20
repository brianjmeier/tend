import {
  linkHorizontal,
  linkVertical,
  symbol,
  symbolCircle,
  symbolTriangle,
} from "d3-shape";
import { useLayoutEffect, useRef } from "react";

type Point = [number, number];

const connect = (
  canvas: HTMLCanvasElement,
  boxes: readonly HTMLElement[],
): void => {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const [sprig, moss, release, reader] = boxes.map((node) =>
    node.getBoundingClientRect(),
  ) as [DOMRect, DOMRect, DOMRect, DOMRect];
  const density = window.devicePixelRatio;
  canvas.width = Math.round(rect.width * density);
  canvas.height = Math.round(rect.height * density);
  const context = canvas.getContext("2d");
  if (!context) return;
  context.scale(density, density);
  const step = Math.max(2, rect.width / 310);
  context.lineWidth = step;
  context.fillStyle = context.strokeStyle = getComputedStyle(canvas).color;
  context.lineCap = "round";
  const across = linkHorizontal().context(context);
  const down = linkVertical().context(context);
  const stacked = moss.left > sprig.right;
  const y = stacked
    ? reader.bottom - rect.top - reader.height * 0.126
    : release.top - rect.top + release.height / 2;
  const joint: Point = [
    stacked
      ? reader.left - rect.left - reader.width * 0.15
      : rect.width * 0.257,
    y,
  ];
  const fork: Point = [joint[0], reader.top - rect.top - 10];
  const tip: Point = [
    release.left - rect.left - step * 1.25,
    release.top - rect.top + release.height / 2,
  ];
  context.beginPath();
  for (const box of [sprig, moss]) {
    if (stacked) {
      down({
        source: [box.left - rect.left + box.width / 2, box.bottom - rect.top],
        target: fork,
      });
    } else {
      across({
        source: [box.right - rect.left, box.top - rect.top + box.height / 2],
        target: joint,
      });
    }
  }
  if (stacked) down({ source: fork, target: joint });
  const bend: Point = [
    tip[0] - Math.min(rect.width * 0.09, (tip[0] - joint[0]) / 3),
    y,
  ];
  across({ source: joint, target: bend });
  across({ source: bend, target: tip });
  context.stroke();
  context.beginPath();
  context.translate(...joint);
  symbol(symbolCircle, step * step * 12).context(context)();
  context.fill();
  context.beginPath();
  context.translate(tip[0] - joint[0], tip[1] - joint[1]);
  context.rotate(Math.PI / 2);
  symbol(symbolTriangle, step * step * 7).context(context)();
  context.fill();
};

export function Connections() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const board = canvas.parentElement!;
    const boxes = [
      ...board.querySelectorAll<HTMLElement>("[data-task], .peeking"),
    ];
    const redraw = () => connect(canvas, boxes);
    const layout = new ResizeObserver(redraw);
    layout.observe(board);
    boxes.forEach((box) => layout.observe(box));
    const theme = new MutationObserver(redraw);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      layout.disconnect();
      theme.disconnect();
    };
  }, []);
  return <canvas aria-hidden="true" ref={ref} />;
}
