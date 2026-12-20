import type { Pose } from "../../../../packages/view/src/index";
import { playedAs, placeOf, POSE_SHEET, SHEETS } from "./sprite";
import { POSES, SHEET } from "./sprite-poses";

export type HostPlays = "asleep" | "stirring" | "roused" | Pose;

type Waking = Extract<HostPlays, "stirring" | "roused">;
type Beat = readonly [cell: number, ms: number];

const SCALE = 2.25;
const WIDTH = SHEET.cellWidth * SCALE;
const HEIGHT = SHEET.cellHeight * SCALE;
const FRAME = 1000 / 30;
const ASLEEP = 13;
const STANDS = 112;
const ARM_ARRIVES = 130;
const WAVES = 146;

const run = (from: number, to: number): readonly Beat[] =>
  Array.from({ length: Math.abs(to - from) + 1 }, (_, step): Beat => [
    from + Math.sign(to - from) * step,
    FRAME,
  ]);

const STIRS: readonly Beat[] = [
  [14, 67],
  [15, 400],
  [14, 600],
];
const OPENS: readonly Beat[] = [
  [15, 200],
  [14, 100],
  [15, 133],
  ...run(16, 27),
  [0, 400],
];
const SAYS_HI: readonly Beat[] = [
  [STANDS, 433],
  ...run(113, 145),
  [WAVES, 200],
  ...run(145, 132),
  [131, 67],
  ...run(132, 145),
  [WAVES, FRAME],
];

const WAKES: Readonly<Record<Waking, readonly Beat[]>> = {
  stirring: [...STIRS, ...OPENS, ...SAYS_HI],
  roused: [...OPENS, ...SAYS_HI],
};

const until = (beats: readonly Beat[], cell: number): number =>
  Math.round(
    beats
      .slice(
        0,
        beats.findIndex(([at]) => at === cell),
      )
      .reduce((sum, [, ms]) => sum + ms, 0),
  );

const wakeRules = (waking: Waking): readonly string[] => {
  const beats = WAKES[waking];
  const { keyframes, cycle } = playedAs(
    `tendy-${waking}`,
    beats.map(([cell]) => cell),
    beats.map(([, ms]) => ms),
    true,
  );
  return [
    keyframes,
    `[data-host="${waking}"] [data-host-cells] { animation: tendy-${waking} ${Math.round(cycle)}ms step-end 1 forwards; }`,
    `[data-host="${waking}"] [data-host-body] { animation: tendy-hop var(--duration-hop) var(--ease-out) ${until(beats, STANDS)}ms 1; }`,
    `[data-host="${waking}"] [data-clock] { animation: tendy-clock ${until(beats, ARM_ARRIVES)}ms linear 1; }`,
  ];
};

const HOST_SHEET = [
  `@keyframes tendy-clock { from { opacity: 0; } to { opacity: 0; } }`,
  `@keyframes tendy-breath { from { transform: scaleY(1); } to { transform: scaleY(1.022); } }`,
  `@keyframes tendy-hop { 45% { transform: translateY(-7%); } }`,
  `@keyframes tendy-z { 0% { opacity: 0; transform: translate(0, 0) scale(0.6); } 18% { opacity: 1; } 100% { opacity: 0; transform: translate(20px, -46px) scale(1.15); } }`,
  `[data-host="asleep"] [data-host-body] { animation: tendy-breath var(--duration-breath) var(--ease-breeze) infinite alternate; }`,
  `[data-host="asleep"] [data-clock] { animation: tendy-clock var(--duration-nap) linear 1; }`,
  `[data-z] i { animation: tendy-z var(--duration-z) var(--ease-out) infinite; }`,
  `[data-z] i:nth-child(2) { animation-delay: calc(var(--duration-z) / 3); }`,
  `[data-z] i:nth-child(3) { animation-delay: calc(var(--duration-z) * 2 / 3); }`,
  ...wakeRules("stirring"),
  ...wakeRules("roused"),
  `@media (prefers-reduced-motion: reduce) {`,
  `  [data-host] [data-host-body], [data-host] [data-host-cells] { animation: none; }`,
  `  [data-host="asleep"] [data-clock] { animation-duration: var(--duration-nap-still); }`,
  `  [data-host="stirring"] [data-clock], [data-host="roused"] [data-clock] { animation-duration: 1ms; }`,
  `  [data-z] i { animation: none; opacity: 1; }`,
  `  [data-z] i:nth-child(2) { transform: translate(9px, -18px) scale(0.85); }`,
  `  [data-z] i:nth-child(3) { transform: translate(18px, -36px); }`,
  `}`,
].join("\n");

const isPose = (plays: HostPlays): plays is Pose => plays in POSES;

const restsOn = (plays: HostPlays): number => {
  if (isPose(plays)) return POSES[plays].cells[POSES[plays].still]!;
  return plays === "asleep" ? ASLEEP : WAVES;
};

export function HostSprite({
  plays,
  onClock,
}: {
  readonly plays: HostPlays;
  readonly onClock: () => void;
}) {
  const pose = isPose(plays) ? plays : null;
  return (
    <span
      aria-hidden="true"
      data-sprite="home"
      data-host={pose === null ? plays : "awake"}
      className="relative inline-block flex-none"
      style={{ width: WIDTH, height: HEIGHT }}
    >
      <span
        data-host-body=""
        className="block overflow-hidden"
        style={{ width: WIDTH, height: HEIGHT, transformOrigin: "50% 90.6%" }}
      >
        <span
          data-host-cells=""
          data-plays={pose ?? undefined}
          className="block bg-no-repeat"
          style={{
            width: SHEET.cellWidth,
            height: SHEET.cellHeight,
            transform: `scale(${SCALE})`,
            transformOrigin: "0 0",
            backgroundImage: `url("${SHEETS.home.sheet}")`,
            backgroundSize: `${SHEET.columns * SHEET.cellWidth}px ${SHEET.rows * SHEET.cellHeight}px`,
            backgroundPosition: placeOf(restsOn(plays)),
          }}
        />
      </span>
      {plays === "asleep" ? (
        <span
          data-z=""
          className="pointer-events-none absolute top-[20%] left-[78%] font-hand text-[24px] leading-none font-bold text-home-mark"
        >
          <i className="absolute not-italic opacity-0">z</i>
          <i className="absolute not-italic opacity-0">z</i>
          <i className="absolute not-italic opacity-0">z</i>
        </span>
      ) : null}
      {pose === null ? (
        <i
          key={plays}
          data-clock=""
          className="absolute size-px opacity-0"
          onAnimationEnd={onClock}
        />
      ) : null}
      <style href="tendy-poses" precedence="default">
        {POSE_SHEET}
      </style>
      <style href="tendy-host" precedence="default">
        {HOST_SHEET}
      </style>
    </span>
  );
}
