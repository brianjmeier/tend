import { createLeaving, SEEN } from "./leaving.js";

// How a page uses this is in docs/tendy-emojis.md.
//
// Tendy changes into its emojis. Every drawing is cut into the same parts, each
// with one outline that matches from drawing to drawing, so a leaf stays a leaf.
// The drawings share a 512-unit square with the ground at 466. ROOM is what the hop and the leaves may use around it.
const SIZE = 512,
  ROOM = 64,
  SPAN = SIZE + 2 * ROOM,
  GROUND = 466;

// Where the canvas goes around a still picture, in widths of that picture.
const FRAMES = {
  standing: { left: -1 / 6, top: -2 / 15, size: 4 / 3 },
  peek: { left: 0.0842, top: -0.1017, size: 0.7975 },
};

// When each part moves, as [start, end] of the whole.
const WHEN = {
  leafL: [0.05, 0.86],
  leafR: [0.09, 0.92],
  head: [0.06, 0.76],
  scarf: [0.06, 0.78],
  handL: [0.08, 0.84],
  handR: [0.1, 0.86],
  eyeL: [0.12, 0.72],
  eyeR: [0.14, 0.74],
  shineL: [0.12, 0.72],
  shineR: [0.14, 0.74],
};
const COME = {
  body: [0.2, 0.74],
  footL: [0.42, 0.88],
  footR: [0.46, 0.92],
  tail: [0.38, 0.96],
  rocket: [0.36, 0.92],
  hat: [0.4, 0.88],
  heart: [0.36, 0.9],
  blushL: [0.5, 0.9],
  blushR: [0.54, 0.94],
  bit1: [0.44, 0.92],
  bit2: [0.48, 0.94],
  bit3: [0.5, 0.97],
  bit4: [0.46, 0.94],
  bit5: [0.52, 0.98],
  water: [0.34, 0.92],
  fire: [0.38, 0.95],
  air: [0.42, 0.96],
  rockL: [0.48, 0.96],
  rockR: [0.52, 0.98],
};
const GO = {
  footL: [0.04, 0.4],
  footR: [0.07, 0.43],
  body: [0.08, 0.6],
  tail: [0.02, 0.5],
};
const LEAVE = [0, 0.46];
// What a thing grows out of, the turn it makes as it grows, and where a flying one starts.
const HOLD = {
  body: { on: ["scarf"] },
  tail: { on: ["scarf"], turn: -0.5 },
  footL: { on: ["scarf"], under: "body" },
  footR: { on: ["scarf"], under: "body" },
  rocket: { on: ["handL"], from: [196, 378], turn: 0.9, spring: 1 },
  heart: { on: ["handL", "handR"], turn: 0, spring: 1 },
  hat: { on: ["head"], turn: 0.7, spring: 1 },
  blushL: { on: ["head"], spring: 1 },
  blushR: { on: ["head"], spring: 1 },
  bit1: { on: ["head"], from: [300, 230], turn: 2.4 },
  bit2: { on: ["head"], from: [290, 220], turn: -2 },
  bit3: { on: ["head"], from: [290, 240], turn: 2.8 },
  bit4: { on: ["head"], from: [330, 230], turn: -2.4 },
  bit5: { on: ["head"], from: [330, 240], turn: -2.8 },
  water: { on: ["handL"], turn: -1.5 },
  fire: { on: ["handR"], turn: 1.5 },
  air: { on: ["scarf"], from: [253, 372], turn: 0.5 },
  rockL: { on: ["handL"], from: [134, 366], turn: 2 },
  rockR: { on: ["handR"], from: [373, 366], turn: -2 },
};

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

// None at either end, all of it halfway.
const half = (x) => 4 * clamp(x, 0, 1) * (1 - clamp(x, 0, 1));

// A value on its way to another. It leaves with the speed it has, so a press halfway does not jolt.
const rest = (x) => ({ at: 0, for: 0, c: [x, 0, 0, 0, 0, 0], to: x });
const read = (m, t) => {
  if (t >= m.at + m.for) return [m.to, 0];
  const k = Math.max(0, (t - m.at) / m.for),
    c = m.c;
  return [
    c[0] + k * (c[1] + k * (c[2] + k * (c[3] + k * (c[4] + k * c[5])))),
    (c[1] + k * (2 * c[2] + k * (3 * c[3] + k * (4 * c[4] + k * 5 * c[5])))) /
      m.for,
  ];
};
const toward = (m, to, t, [a, b], ms) => {
  const [x, speed] = read(m, t);
  if (x === to && speed === 0) return rest(to);
  const time = (b - a) * ms,
    v = speed * time,
    d = to - x;
  return {
    at: t + a * ms,
    for: time,
    to,
    c: [x, v, 0, 10 * d - 6 * v, -15 * d + 8 * v, 6 * d - 3 * v],
  };
};
// Pressed again on the way, everything sets off at once and together: a share that waits would pull a part off the face.
const AGAIN = [0, 0.8];

// The hop that carries the change: crouch, up, land, settle.
const HOP = [
  [0, 0, 1],
  [0.15, 0, 0.93],
  [0.34, 15, 1.05],
  [0.5, 26, 1.02],
  [0.7, 3, 1.0],
  [0.8, 0, 0.955],
  [0.91, 0, 1.012],
  [1, 0, 1],
];
const hopAt = (k) => {
  if (k <= 0 || k >= 1) return [0, 1, 0];
  const i = HOP.findIndex((p) => p[0] > k),
    g = (n, j) => HOP[clamp(n, 0, HOP.length - 1)][j];
  const mix = (j) => {
    const h = g(i, 0) - g(i - 1, 0),
      u = (k - g(i - 1, 0)) / h;
    const slope = (n) =>
      n <= 0 || n >= HOP.length - 1
        ? 0
        : (g(n + 1, j) - g(n - 1, j)) / (g(n + 1, 0) - g(n - 1, 0));
    const a = g(i - 1, j),
      b = g(i, j),
      ma = slope(i - 1) * h,
      mb = slope(i) * h;
    return [
      (2 * u ** 3 - 3 * u * u + 1) * a +
        (u ** 3 - 2 * u * u + u) * ma +
        (3 * u * u - 2 * u ** 3) * b +
        (u ** 3 - u * u) * mb,
      ((6 * u * u - 6 * u) * a +
        (3 * u * u - 4 * u + 1) * ma +
        (6 * u - 6 * u * u) * b +
        (3 * u * u - 2 * u) * mb) /
        h,
    ];
  };
  const [y, vy] = mix(1);
  return [Math.max(0, y), mix(2)[0], vy];
};

const PLAIN = new Array(24).fill(1);
const PART_V = `#version 300 es
precision highp float;
layout(location=0) in mat4 p; layout(location=4) in mat4 n; layout(location=8) in float rim; layout(location=9) in vec2 via;
uniform float w[8]; uniform float reach[8]; uniform vec3 uv[8]; uniform vec2 atlas; uniform vec4 frame; uniform vec3 flop; uniform vec2 pull; uniform float detour; uniform vec2 lid;
out vec4 u[4];
void main(){
  vec2 at=vec2(0.),edge=vec2(0.);
  for(int i=0;i<4;i++){
    vec4 q=p[i]+n[i]*rim*vec4(reach[2*i],reach[2*i],reach[2*i+1],reach[2*i+1]);
    at+=w[2*i]*q.xy+w[2*i+1]*q.zw; edge+=w[2*i]*(q.xy-p[i].xy)+w[2*i+1]*(q.zw-p[i].zw);
    u[i]=vec4(q.xy*uv[2*i].x+uv[2*i].yz,q.zw*uv[2*i+1].x+uv[2*i+1].yz)/atlas.xyxy;
  }
  at=mix(at,via+edge,detour); at.y=mix(at.y,lid.x,lid.y);
  float far=length(at-flop.xy)/160.; at.y+=flop.z*far*sqrt(far); at+=pull;
  gl_Position=vec4(at*frame.xy+frame.zw,0.,1.);
}`;
const PART_F = `#version 300 es
precision highp float;
in vec4 u[4]; uniform float ink[8]; uniform vec3 hue[8]; uniform sampler2D art; out vec4 o;
void main(){ o=vec4(0.); for(int i=0;i<4;i++) o+=ink[2*i]*vec4(hue[2*i],1.)*texture(art,u[i].xy,-.6)+ink[2*i+1]*vec4(hue[2*i+1],1.)*texture(art,u[i].zw,-.6); }`;
const QUAD_V = `#version 300 es
precision highp float;
uniform vec4 box,tex,frame; uniform vec2 atlas; uniform mat3x2 m; out vec2 u;
void main(){ vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1); u=mix(tex.xy,tex.zw,c)/atlas;
  gl_Position=vec4(m*vec3(mix(box.xy,box.zw,c),1.)*frame.xy+frame.zw,0.,1.); }`;
const QUAD_F = `#version 300 es
precision highp float;
in vec2 u; uniform float alpha; uniform sampler2D art; out vec4 o; void main(){ o=texture(art,u,-.6)*alpha; }`;

const centre = (ring) =>
  ring.reduce(
    (s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length],
    [0, 0],
  );

function painter(canvas, RIG, image) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
  });
  if (!gl) throw new Error("Tendy's morphs need WebGL 2.");
  const program = (v, f) => {
    const p = gl.createProgram();
    for (const [kind, text] of [
      [gl.VERTEX_SHADER, v],
      [gl.FRAGMENT_SHADER, f],
    ]) {
      const s = gl.createShader(kind);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    const at = {},
      count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const n = gl.getActiveUniform(p, i).name.replace("[0]", "");
      at[n] = gl.getUniformLocation(p, n);
    }
    return { p, at };
  };
  const part = program(PART_V, PART_F),
    quad = program(QUAD_V, QUAD_F);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 2);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const bare = gl.createVertexArray(),
    meshes = {};
  for (const name in RIG.parts) {
    const { pos, tri, via } = RIG.parts[name],
      n = pos[0][0].length,
      data = [],
      index = [];
    const out = pos.map(([ring]) =>
      ring.map((_, i) => {
        const a = ring[(i + n - 1) % n],
          b = ring[(i + 1) % n],
          x = b[1] - a[1],
          y = a[0] - b[0],
          l = Math.hypot(x, y) || 1;
        return [x / l, y / l];
      }),
    );
    // The outline, the points inside it, and a rim just outside for the soft edge.
    const vertex = (at, i, rim) => {
      for (const p of pos) data.push(...p[at][i]);
      data.push(0, 0);
      for (const o of out) data.push(...(at === 0 ? o[i] : [0, 0]));
      data.push(0, 0, rim, ...(via ? via[at][i] : [0, 0]));
    };
    const inner = pos[0][1].length;
    for (let i = 0; i < n; i++) vertex(0, i, 0);
    for (let i = 0; i < inner; i++) vertex(1, i, 0);
    for (let i = 0; i < n; i++) vertex(0, i, 1);
    const band = (from) => {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        index.push(i, from + i, j, j, from + i, from + j);
      }
    };
    if (tri) index.push(...tri);
    else band(n);
    band(n + inner);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      new Uint16Array(index),
      gl.STATIC_DRAW,
    );
    for (let i = 0; i < 10; i++) {
      gl.enableVertexAttribArray(i);
      const [size, from] = i < 8 ? [4, i * 16] : i === 8 ? [1, 128] : [2, 132];
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 140, from);
    }
    meshes[name] = {
      vao,
      count: index.length,
      uv: new Float32Array([...RIG.parts[name].uv.flat(), 0, 0, 0]),
      reach: new Float32Array([
        ...RIG.poses.map((p) =>
          name.startsWith("eye") && p === "avatar" ? 15 : 1.6,
        ),
        0,
      ]),
    };
  }
  let frame;
  const drawQuad = ({ box, tex }, m, alpha) => {
    gl.useProgram(quad.p);
    gl.bindVertexArray(bare);
    gl.uniform4fv(quad.at.box, box);
    gl.uniform4fv(quad.at.tex, tex);
    gl.uniform4fv(quad.at.frame, frame);
    gl.uniform2fv(quad.at.atlas, RIG.size);
    gl.uniformMatrix3x2fv(quad.at.m, false, m);
    gl.uniform1f(quad.at.alpha, alpha);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
  const SAME = [1, 0, 0, 1, 0, 0];
  return {
    lost: () => gl.isContextLost(),
    begin(px, [y, sy]) {
      if (canvas.height !== px) canvas.width = canvas.height = px;
      gl.viewport(0, 0, px, px);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // Squash about the ground, keeping the volume.
      const k = 2 / SPAN,
        sx = 1 / Math.sqrt(sy);
      frame = [
        k * sx,
        -k * sy,
        (256 - 256 * sx + ROOM) * k - 1,
        1 - (GROUND - GROUND * sy + ROOM - y) * k,
      ];
    },
    part(name, w, ink, { flop, pull, detour, lid, hue }) {
      const m = meshes[name];
      gl.useProgram(part.p);
      gl.bindVertexArray(m.vao);
      gl.uniform1fv(part.at.w, [...w, 0]);
      gl.uniform1fv(part.at.ink, [...ink, 0]);
      gl.uniform1fv(part.at.reach, m.reach);
      gl.uniform3fv(part.at.uv, m.uv);
      gl.uniform2fv(part.at.atlas, RIG.size);
      gl.uniform4fv(part.at.frame, frame);
      gl.uniform3fv(part.at.flop, flop);
      gl.uniform2fv(part.at.pull, pull);
      gl.uniform1f(part.at.detour, detour);
      gl.uniform3fv(part.at.hue, hue);
      gl.uniform2fv(part.at.lid, lid);
      gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0);
    },
    prop: (name, m) => drawQuad(RIG.props[name], m, 1),
    // Mix what is painted with whole drawings, exactly.
    settle(weights) {
      const left = 1 - weights.reduce((a, b) => a + b, 0);
      gl.blendFunc(gl.ZERO, gl.CONSTANT_ALPHA);
      gl.blendColor(0, 0, 0, Math.max(0, left));
      drawQuad({ box: [-999, -999, 1999, 1999], tex: [0, 0, 1, 1] }, SAME, 0);
      gl.blendFunc(gl.ONE, gl.ONE);
      weights.forEach((a, i) => a > 0 && drawQuad(RIG.rest[i], SAME, a));
    },
  };
}

// `io` gives frame(callback), called with the milliseconds since the last one, calm() for reduced motion, and density().
export function createMorph({ canvas, rig, image, io }) {
  const POSES = rig.poses;
  canvas.className = "morph";
  canvas.hidden = true;
  canvas.setAttribute("aria-hidden", "true");
  let paint = painter(canvas, rig, image);
  const CENTRE = {},
    ROOT = {},
    shape = {},
    ink = {},
    there = {};
  for (const k in rig.parts) {
    CENTRE[k] = rig.parts[k].pos.map(([ring]) => centre(ring));
    ROOT[k] = rig.parts[k].pos.map(([ring]) => ring[0]);
  }
  let t = 0,
    ms = 760,
    pose = null,
    still = null,
    home = null,
    running = false,
    fresh = false,
    lost = false,
    px = 0,
    hops = [],
    calm = null,
    waiting = [];

  const settleAt = (name) => {
    pose = name;
    hops = [];
    calm = null;
    for (const k in rig.parts) {
      shape[k] = POSES.map((p) => rest(+(p === name)));
      ink[k] = POSES.map((p) => rest(+(p === name)));
    }
    for (const k in rig.props)
      there[k] = rest(+(POSES[rig.props[k].pose] === name));
  };
  const dissolve = () => {
    const k = clamp((t - calm.at) / 160, 0, 1);
    return POSES.map((p, i) => calm.from[i] * (1 - k) + (p === pose) * k);
  };
  const draw = () => {
    if (calm) {
      paint.begin(px, [0, 1]);
      paint.settle(dissolve());
      return t < calm.at + 160;
    }
    const hop = hops.reduce(
      ([y, s, v], h) => {
        const [a, b, c] = hopAt((t - h.at) / h.ms);
        return [y + a * h.by, s + (b - 1) * h.by, v + c * h.by];
      },
      [0, 1, 0],
    );
    paint.begin(px, hop);
    const w = {},
      tint = {},
      here = {},
      off = POSES.map(() => 0);
    const far = (i, x) => (off[i] = Math.max(off[i], Math.abs(x)));
    for (const k in shape) {
      w[k] = shape[k].map((m) => read(m, t)[0]);
      const c = ink[k].map((m) => Math.max(0, read(m, t)[0])),
        sum = c.reduce((a, b) => a + b, 0);
      tint[k] = c.map((x) => x / sum);
      POSES.forEach((_, i) => {
        far(i, 1 - w[k][i]);
        far(i, 1 - tint[k][i]);
      });
    }
    for (const k in there) {
      here[k] = read(there[k], t)[0];
      POSES.forEach((_, i) => far(i, here[k] - (rig.props[k].pose === i)));
    }
    // The waving hand comes down beside the face instead of across it.
    const wave = half(w.handL[POSES.indexOf("standing")]),
      beside = centre(rig.parts.handL.via[0]);
    const at = (k, points) => {
      const c = points.reduce(
        (s, p, i) => [s[0] + w[k][i] * p[0], s[1] + w[k][i] * p[1]],
        [0, 0],
      );
      return k === "handL" ? c.map((x, i) => x + (beside[i] - x) * wave) : c;
    };
    // Dark eyes light up through blue, never through grey. Stars are bright already.
    const dawn = (share) => {
      const lit = POSES.indexOf("avatar"),
        k = share[lit],
        bright = share[POSES.indexOf("wow")] / Math.max(1 - k, 0.001);
      return PLAIN.map((_, i) => {
        if (Math.floor(i / 3) !== lit) return 1;
        const [from, to] = [
          [0.6, 1],
          [0.25, 0.85],
          [0, 0.5],
        ][i % 3];
        const seen = smooth(from, to, k);
        return seen + (1 - seen) * Math.min(1, bright);
      });
    };
    const move = (k) => {
      const g = here[k],
        h = HOLD[k],
        { pivot, pose: own } = rig.props[k],
        u = g - 1;
      let sx = h.spring ? 1 + 2.3 * u ** 3 + 1.3 * u * u : g,
        sy = sx,
        shift = [0, 0];
      for (const on of h.on) {
        const c = at(on, CENTRE[on]);
        shift = [
          shift[0] + (c[0] - CENTRE[on][own][0]) / h.on.length,
          shift[1] + (c[1] - CENTRE[on][own][1]) / h.on.length,
        ];
      }
      const a = (h.turn ?? 0) * (1 - g),
        from = h.from ?? pivot;
      let to = [
        from[0] + (pivot[0] - from[0]) * g + shift[0],
        from[1] + (pivot[1] - from[1]) * g + shift[1],
      ];
      if (k === "body") sx = 0.8 + 0.2 * g;
      if (h.under) {
        const b = rig.props[h.under].pivot,
          bg = here[h.under];
        to = [
          b[0] + (pivot[0] - b[0]) * (0.8 + 0.2 * bg) + shift[0],
          b[1] + (pivot[1] - b[1]) * bg + shift[1],
        ];
      }
      const c = Math.cos(a),
        n = Math.sin(a),
        M = [c * sx, n * sx, -n * sy, c * sy];
      return [
        ...M,
        to[0] - M[0] * pivot[0] - M[2] * pivot[1],
        to[1] - M[1] * pivot[0] - M[3] * pivot[1],
      ];
    };
    for (const k of rig.order) {
      if (k in shape) {
        const flop = k.startsWith("leaf")
          ? [...at(k, ROOT[k]), clamp(hop[2] * 0.16, -26, 26)]
          : [0, 0, 0];
        // Standing or peeking, this hand is far from the scarf. Bring it in on the way.
        const out = POSES.reduce(
          (sum, p, n) => sum + (p === "standing" || p === "peek" ? w[k][n] : 0),
          0,
        );
        const alone = k === "handR" ? 4 * out * (1 - out) : 0;
        // Star eyes close to change.
        const stars = half(w[k][POSES.indexOf("wow")]);
        paint.part(k, w[k], tint[k], {
          flop,
          pull: [-46 * alone, -26 * alone],
          detour: k === "handL" ? wave : 0,
          hue: k.startsWith("eye") ? dawn(tint[k]) : PLAIN,
          lid: /^(eye|shine)/.test(k)
            ? [
                at(
                  k.replace("shine", "eye"),
                  CENTRE[k.replace("shine", "eye")],
                )[1],
                0.9 * stars,
              ]
            : [0, 0],
        });
      } else if (here[k] > 0.012) paint.prop(k, move(k));
    }
    // Next to a pose the parts give way to the drawing itself.
    const whole = off.map((x) => 1 - smooth(0.0005, 0.012, x));
    if (whole.some((x) => x > 0)) paint.settle(whole);
    return off[POSES.indexOf(pose)] > 0 || hops.some((h) => t < h.at + h.ms);
  };
  const measure = () => {
    px = Math.min(
      1400,
      Math.round(canvas.getBoundingClientRect().width * io.density()),
    );
  };
  const fit = () => {
    if (still === null) return;
    const { left, top, size } = FRAMES[home] ?? FRAMES.standing,
      wide = still.offsetWidth;
    Object.assign(canvas.style, {
      position: "absolute",
      pointerEvents: "none",
      left: `${still.offsetLeft + left * wide}px`,
      top: `${still.offsetTop + top * wide}px`,
      width: `${size * wide}px`,
      height: `${size * wide}px`,
      zIndex: still.ownerDocument.defaultView.getComputedStyle(still).zIndex,
    });
    measure();
    draw();
  };
  const stand = () => {
    if (still) still.style.visibility = "";
    canvas.hidden = true;
    canvas.remove();
    running = false;
    still = null;
    settleAt(home);
    waiting.splice(0).forEach((f) => f());
  };
  const tick = (passed) => {
    if (!running) return;
    // The first frame has nothing to count from, and a stalled page does not skip ahead.
    t += fresh ? 16 : Math.min(passed, 120);
    fresh = false;
    if (draw()) io.frame(tick);
    else if (pose === home) stand();
    else {
      running = false;
      settleAt(pose);
    }
  };
  const morphTo = (name, over = 760) => {
    if (!POSES.includes(name)) throw new Error(`Tendy has no pose "${name}".`);
    if (still === null || name === pose) return;
    measure();
    ms = over;
    if (io.calm()) {
      const from = calm ? dissolve() : POSES.map((p) => +(p === pose));
      calm = { at: t, from };
    } else {
      const again = running && calm === null;
      for (const k in shape) {
        const [a, b] = again ? AGAIN : WHEN[k],
          mid = again
            ? AGAIN
            : /^(eye|shine)/.test(k)
              ? [0.28, 0.52]
              : [a + (b - a) * 0.12, b - (b - a) * 0.2];
        shape[k] = shape[k].map((m, i) =>
          toward(m, +(POSES[i] === name), t, [a, b], ms),
        );
        ink[k] = ink[k].map((m, i) =>
          toward(m, +(POSES[i] === name), t, mid, ms),
        );
      }
      for (const k in there) {
        const to = +(POSES[rig.props[k].pose] === name);
        there[k] = toward(
          there[k],
          to,
          t,
          again ? AGAIN : to ? COME[k] : (GO[k] ?? LEAVE),
          ms,
        );
      }
      hops = hops.filter((h) => t < h.at + h.ms);
      hops.push({ at: t, ms, by: hops.length ? 0.4 : 1 });
    }
    pose = name;
    if (!running) {
      running = fresh = true;
      draw();
      io.frame(tick);
    }
  };
  // The browser may drop the graphics at any time, and may give them back.
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    stand();
    io.lost();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    paint = painter(canvas, rig, image);
    lost = false;
  });
  return {
    canvas,
    morphTo,
    stand,
    get pose() {
      return pose;
    },
    get worn() {
      return still;
    },
    get ready() {
      return !lost && !paint.lost();
    },
    // Take the place of a still picture on the page that shows the pose `as`.
    wear(picture, as) {
      if (still === picture) return;
      if (still) stand();
      home = as;
      settleAt(as);
      still = picture;
      picture.after(canvas);
      canvas.hidden = false;
      fit();
      still.style.visibility = "hidden";
    },
    fit,
    // Kept only when the picture is back, whatever happens on the way.
    home(over) {
      if (still === null) return Promise.resolve();
      const back = new Promise((done) => waiting.push(done));
      morphTo(home, over);
      return back;
    },
  };
}

export const COSTUMES = ["shipit", "party", "avatar", "wow", "love"];

// How long a press takes to change Tendy. The rest of SEEN shows the costume whole.
export const CHANGE = 440;

// `world` is what Tendy takes from the page: frame(callback), later(done, ms)
// which returns what stops it, now() in milliseconds, calm() for reduced motion,
// density(), and the window as `page`. `leaving` is the page's own, when it has
// one to hold a link with before Tendy is there.
export function createTendy({
  canvas,
  rig,
  image,
  world,
  leaving = createLeaving(world),
}) {
  let turn = 0,
    changedAt = 0,
    undress = () => {},
    broken = false;
  const morph = createMorph({
    canvas,
    rig,
    image,
    io: {
      frame: (next) =>
        world.frame((passed) => {
          try {
            next(passed);
          } catch {
            fail();
          }
        }),
      calm: world.calm,
      density: world.density,
      lost: () => leaving.follow(),
    },
  });
  const stand = () => {
    undress();
    if (morph.worn) morph.stand();
  };
  const fail = () => {
    broken = true;
    try {
      stand();
    } finally {
      leaving.follow();
    }
  };
  const trying = (act) => {
    try {
      return act();
    } catch {
      fail();
      return false;
    }
  };
  const home = async (ms = 320) => {
    undress();
    await trying(() => morph.home(ms));
  };
  const next = (view) => {
    if (broken || view === null || !morph.ready) return false;
    return trying(() => {
      morph.wear(view.picture, view.pose);
      morph.morphTo(COSTUMES[turn++ % COSTUMES.length], CHANGE);
      changedAt = world.now();
      undress();
      undress = world.later(() => home(760), 7000);
      return !world.calm();
    });
  };
  world.page.addEventListener("resize", () => trying(() => morph.fit()));
  // The browser may keep the page for the Back button: keep it at rest.
  world.page.addEventListener("pagehide", () => {
    leaving.drop();
    stand();
  });
  return {
    next,
    home,
    stand,
    get worn() {
      return morph.worn;
    },
    get holding() {
      return leaving.holding;
    },
    // `changed`: Tendy did so just before, so the link waits for what is left of it.
    press: (event, link, view, { changed = false } = {}) =>
      leaving.press(
        event,
        link,
        () => (changed ? morph.worn !== null && !world.calm() : next(view)),
        changed ? Math.max(0, SEEN - (world.now() - changedAt)) : SEEN,
      ),
  };
}

export async function loadTendy(leaving) {
  const [rig, image] = await Promise.all([
    fetch(new URL("morph.json", import.meta.url)).then((r) => {
      if (!r.ok) throw new Error(`morph.json: ${r.status}`);
      return r.json();
    }),
    new Promise((yes, no) => {
      const art = new Image();
      art.onload = () => yes(art);
      art.onerror = no;
      art.src = new URL("morph.webp", import.meta.url).href;
    }),
  ]);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let last = 0;
  return createTendy({
    canvas: document.createElement("canvas"),
    rig,
    image,
    leaving,
    world: {
      frame: (next) =>
        requestAnimationFrame((at) => {
          const passed = at - last;
          last = at;
          next(passed);
        }),
      later: (done, ms) => {
        const id = setTimeout(done, ms);
        return () => clearTimeout(id);
      },
      now: () => performance.now(),
      calm: () => reduced.matches,
      density: () => devicePixelRatio,
      page: window,
    },
  });
}
