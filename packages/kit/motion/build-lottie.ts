/**
 * Writes leaf-loader.json — the Lottie export of the wind-blown leaf — from
 * the tables in leaf-loader.ts. `bun run packages/kit/motion/build-lottie.ts`.
 *
 * Lottie has one clock per composition, so the gust (156 frames) and the
 * drift (270 frames) cannot each loop on their own inside a 156-frame file.
 * This export lays both out over their least common multiple — 7020 frames
 * (234 s) — repeating the gust 45 times and the drift 26 times, keyframe
 * for keyframe, so a player looping the file plays exactly what the CSS
 * plays: two periods that never phase-lock. No expressions (Glaxnimate,
 * lottie-web, Skottie and dotLottie all read plain keyframes; expression
 * support is uneven).
 *
 * The glyph is lucide's leaf (ISC) in a 24-unit box, stem and blade as two
 * shape layers so the blade can bend on its own, anchored as the CSS
 * anchors them (stem 25 % 90 %, blade 20 % 100 %). The blade's bend is
 * baked into animated path vertices rather than a layer skew, because
 * Glaxnimate's native document has no skew and would drop it. Stroke 1.75,
 * round, a fixed muted grey — Lottie has no `currentColor`; recolour in
 * Glaxnimate or through a player's colour override.
 */

import { writeFileSync } from "node:fs"

import { BEND, DRIFT, DRIFT_FRAMES, EASE_DEFAULT, GUST, GUST_FRAMES, LEAF_FPS, type Ease, type Key } from "./leaf-loader"

/** The glyph's box (lucide's 24) and the room around it: the large gust
 *  carries the blade's tip past the glyph's edge, and a player clips at the
 *  composition, so the composition is 32 with the leaf 4 in from each side. */
const GLYPH = 24
const AIR = 4
const BOX = GLYPH + 2 * AIR
const STEM_ANCHOR: readonly [number, number] = [GLYPH * 0.25, GLYPH * 0.9]
const BLADE_ANCHOR: readonly [number, number] = [GLYPH * 0.2, GLYPH * 1]

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
const lcm = (a: number, b: number): number => (a * b) / gcd(a, b)
/** The length that holds whole cycles of both. */
export const LOTTIE_FRAMES = lcm(GUST_FRAMES, DRIFT_FRAMES)

type Vertex = readonly [number, number]
/** A Lottie bezier path: vertices, with in/out tangents RELATIVE to each. */
type Bezier = { readonly c: boolean; readonly v: Vertex[]; readonly i: Vertex[]; readonly o: Vertex[] }

const rel = (from: Vertex, to: Vertex): Vertex => [Number((to[0] - from[0]).toFixed(3)), Number((to[1] - from[1]).toFixed(3))]

/** lucide's blade, `M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z`,
 *  the arc split into two cubics (centre ≈ (10.98, 13.0), r 7, 170.5°). */
const BLADE: Bezier = (() => {
  const v: Vertex[] = [
    [11, 20],
    [4.006, 13.604],
    [9.8, 6.1],
    [19, 2],
    [21, 10],
  ]
  const outs: Vertex[] = [
    [7.36, 20.01],
    [3.69, 9.98],
    [15.5, 5],
    [20, 4],
    [21, 15.5],
  ]
  const ins: Vertex[] = [
    [16.22, 20],
    [4.32, 17.23],
    [6.21, 6.71],
    [17, 4.48],
    [21, 6.18],
  ]
  return { c: true, v, o: v.map((at, k) => rel(at, outs[k]!)), i: v.map((at, k) => rel(at, ins[k]!)) }
})()

/** lucide's stem, `M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12`. */
const STEM: Bezier = (() => {
  const v: Vertex[] = [
    [2, 21],
    [7.08, 15],
    [13, 12],
  ]
  const outs: Vertex[] = [
    [2, 18],
    [9.5, 14.52],
    [13, 12],
  ]
  const ins: Vertex[] = [
    [2, 21],
    [3.85, 15.64],
    [12, 13],
  ]
  return { c: false, v, o: v.map((at, k) => rel(at, outs[k]!)), i: v.map((at, k) => rel(at, ins[k]!)) }
})()

const easing = (ease: Ease | undefined) => {
  if (ease === "hold") return { h: 1 }
  if (ease === "linear") return { o: { x: [0], y: [0] }, i: { x: [1], y: [1] } }
  const { out, in: arrive } = ease ?? EASE_DEFAULT
  return { o: { x: [out], y: [0] }, i: { x: [Number((1 - arrive).toFixed(2))], y: [1] } }
}

/** One property's keyframes, the cycle repeated end to end over the whole
 *  composition. The last key of a cycle and the first of the next share a
 *  frame and a value, so the join is seamless. */
const repeated = <V,>(keys: readonly Key<V>[], period: number, print: (value: V) => number[]) => {
  const out: Record<string, unknown>[] = []
  for (let cycle = 0; cycle * period < LOTTIE_FRAMES; cycle += 1) {
    for (const [index, key] of keys.entries()) {
      const last = index === keys.length - 1
      if (last && cycle * period + key.frame < LOTTIE_FRAMES) continue
      out.push({ t: cycle * period + key.frame, s: print(key.value), ...easing(last ? "hold" : key.ease) })
    }
  }
  return out
}

const animated = (keys: Record<string, unknown>[]) => ({ a: 1, k: keys })
const still = (value: number | number[]) => ({ a: 0, k: value })

/**
 * The blade's bend as GEOMETRY. CSS bends the blade with `skewX(θ) scaleX(s)`
 * about its anchor; Glaxnimate's native document has no skew property, so a
 * Lottie layer skew survives an import only as nothing (Codex's check: f17
 * with and without `sk` rendered byte-identical). The same bend expressed
 * on the path itself — every vertex and tangent moved by the transform,
 * about the same anchor — is a plain animated path, which every editor and
 * player keeps. x' = ax + s·(x − ax) + tan θ·(y − ay); y' = y.
 */
const bent = (path: Bezier, { skew, scaleX }: { readonly skew: number; readonly scaleX: number }, [ax, ay]: readonly [number, number]): Bezier => {
  const shear = Math.tan((skew * Math.PI) / 180)
  const point = ([x, y]: Vertex): Vertex => [Number((ax + scaleX * (x - ax) + shear * (y - ay)).toFixed(3)), y]
  const tangent = ([dx, dy]: Vertex): Vertex => [Number((scaleX * dx + shear * dy).toFixed(3)), dy]
  return { c: path.c, v: path.v.map(point), i: path.i.map(tangent), o: path.o.map(tangent) }
}

/** An animated path property: one bezier per keyframe. */
const animatedPath = (keys: Record<string, unknown>[]) => ({ a: 1 as const, k: keys })

const shapeLayer = (name: string, index: number, parent: number | undefined, path: Bezier | { readonly a: 1; readonly k: Record<string, unknown>[] }, transform: Record<string, unknown>) => ({
  ddd: 0,
  ind: index,
  ty: 4,
  nm: name,
  ...(parent === undefined ? {} : { parent }),
  sr: 1,
  ks: transform,
  ao: 0,
  shapes: [
    {
      ty: "gr",
      nm: name,
      it: [
        { ty: "sh", nm: `${name} path`, ks: "a" in path ? path : still(path as unknown as number[]), d: 1 },
        { ty: "st", nm: "stroke", c: still([0.416, 0.416, 0.447, 1]), o: still(100), w: still(1.75), lc: 2, lj: 2 },
        { ty: "tr", p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100), sk: still(0), sa: still(0) },
      ],
    },
  ],
  ip: 0,
  op: LOTTIE_FRAMES,
  st: 0,
  bm: 0,
})

export const buildLottie = () => ({
  v: "5.7.4",
  nm: "tend-leaf-loader",
  ddd: 0,
  fr: LEAF_FPS,
  ip: 0,
  op: LOTTIE_FRAMES,
  w: BOX,
  h: BOX,
  assets: [],
  layers: [
    /* 1 — the drift: a null the whole leaf hangs from, seated AIR in from
       the composition's edge. */
    {
      ddd: 0,
      ind: 1,
      ty: 3,
      nm: "drift",
      sr: 1,
      ks: {
        o: still(100),
        r: still(0),
        p: animated(repeated(DRIFT, DRIFT_FRAMES, ({ x, y }) => [AIR + x, AIR + y, 0])),
        a: still([0, 0, 0]),
        s: still([100, 100, 100]),
      },
      ao: 0,
      ip: 0,
      op: LOTTIE_FRAMES,
      st: 0,
      bm: 0,
    },
    /* 2 — the stem, turning about 25 % 90 %, under the drift. */
    shapeLayer("stem", 2, 1, STEM, {
      o: still(100),
      r: animated(repeated(GUST, GUST_FRAMES, (deg) => [deg])),
      p: still([...STEM_ANCHOR, 0]),
      a: still([...STEM_ANCHOR, 0]),
      s: still([100, 100, 100]),
    }),
    /* 3 — the blade, bending about 20 % 100 %, under the stem: the bend is
       the path's own keyframes (see `bent`), the layer transform still. */
    shapeLayer(
      "blade",
      3,
      2,
      animatedPath(repeated(BEND, GUST_FRAMES, (bend) => [bent(BLADE, bend, BLADE_ANCHOR)] as unknown as number[])),
      {
        o: still(100),
        r: still(0),
        p: still([...BLADE_ANCHOR, 0]),
        a: still([...BLADE_ANCHOR, 0]),
        s: still([100, 100, 100]),
      },
    ),
  ],
  markers: [
    { tm: 0, cm: "gust: one large (+14°) then one small (+8°) per 156 frames; drift: 270 frames", dr: GUST_FRAMES },
    { tm: 14, cm: "large gust", dr: 0 },
    { tm: 94, cm: "small gust", dr: 0 },
    { tm: 131, cm: "rest", dr: 25 },
  ],
})

if (import.meta.main) {
  const out = new URL("./leaf-loader.json", import.meta.url)
  writeFileSync(out, `${JSON.stringify(buildLottie())}\n`)
  console.log(`${out.pathname}: ${LOTTIE_FRAMES} frames at ${LEAF_FPS} fps (${LOTTIE_FRAMES / LEAF_FPS} s), gust × ${LOTTIE_FRAMES / GUST_FRAMES}, drift × ${LOTTIE_FRAMES / DRIFT_FRAMES}`)
}
