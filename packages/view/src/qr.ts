export type QrCode = {
  readonly version: number;
  readonly size: number;
  readonly mask: number;
  readonly dark: readonly (readonly boolean[])[];
};

export type QrBlocks = {
  readonly ecPerBlock: number;
  readonly groups: readonly (readonly [count: number, data: number])[];
};

export const QR_MOST_VERSION = 10;

export const QR_BLOCKS_M: readonly QrBlocks[] = [
  { ecPerBlock: 10, groups: [[1, 16]] },
  { ecPerBlock: 16, groups: [[1, 28]] },
  { ecPerBlock: 26, groups: [[1, 44]] },
  { ecPerBlock: 18, groups: [[2, 32]] },
  { ecPerBlock: 24, groups: [[2, 43]] },
  { ecPerBlock: 16, groups: [[4, 27]] },
  { ecPerBlock: 18, groups: [[4, 31]] },
  {
    ecPerBlock: 22,
    groups: [
      [2, 38],
      [2, 39],
    ],
  },
  {
    ecPerBlock: 22,
    groups: [
      [3, 36],
      [2, 37],
    ],
  },
  {
    ecPerBlock: 26,
    groups: [
      [4, 43],
      [1, 44],
    ],
  },
];

const ALIGNMENTS: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const LEVEL_M_BITS = 0;

export const qrSizeOf = (version: number): number => 17 + 4 * version;

const blocksOf = (version: number): QrBlocks => QR_BLOCKS_M[version - 1]!;

export const qrDataCodewords = (version: number): number =>
  blocksOf(version).groups.reduce(
    (total, [count, data]) => total + count * data,
    0,
  );

const countBits = (version: number): number => (version < 10 ? 8 : 16);

export const qrByteCapacity = (version: number): number =>
  Math.floor((qrDataCodewords(version) * 8 - 4 - countBits(version)) / 8);

const multiply = (x: number, y: number): number => {
  let z = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> bit) & 1) * x;
  }
  return z & 0xff;
};

const divisorOf = (degree: number): number[] => {
  const result = Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let at = 0; at < degree; at += 1) {
    for (let j = 0; j < degree; j += 1) {
      result[j] = multiply(result[j]!, root);
      if (j + 1 < degree) result[j]! ^= result[j + 1]!;
    }
    root = multiply(root, 0x02);
  }
  return result;
};

export const qrErrorCodewords = (
  data: readonly number[],
  degree: number,
): number[] => {
  const divisor = divisorOf(degree);
  const result = Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ result.shift()!;
    result.push(0);
    divisor.forEach((coefficient, at) => {
      result[at]! ^= multiply(coefficient, factor);
    });
  }
  return result;
};

const bch = (data: number, generator: number, degree: number): number => {
  let rem = data;
  for (let at = 0; at < degree; at += 1)
    rem = (rem << 1) ^ ((rem >>> (degree - 1)) * generator);
  return rem & ((1 << degree) - 1);
};

export const qrFormatBits = (mask: number): number => {
  const data = (LEVEL_M_BITS << 3) | mask;
  return ((data << 10) | bch(data, 0x537, 10)) ^ 0x5412;
};

export const qrVersionBits = (version: number): number =>
  (version << 12) | bch(version, 0x1f25, 12);

const bitOf = (value: number, at: number): boolean =>
  ((value >>> at) & 1) !== 0;

type Grid = {
  readonly size: number;
  readonly dark: boolean[][];
  readonly fixed: boolean[][];
};

const gridOf = (size: number): Grid => ({
  size,
  dark: Array.from({ length: size }, () => Array<boolean>(size).fill(false)),
  fixed: Array.from({ length: size }, () => Array<boolean>(size).fill(false)),
});

const fix = (grid: Grid, x: number, y: number, dark: boolean): void => {
  grid.dark[y]![x] = dark;
  grid.fixed[y]![x] = true;
};

const finder = (grid: Grid, cx: number, cy: number): void => {
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const x = cx + dx;
      const y = cy + dy;
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < grid.size && y >= 0 && y < grid.size)
        fix(grid, x, y, ring !== 2 && ring !== 4);
    }
  }
};

const alignment = (grid: Grid, cx: number, cy: number): void => {
  for (let dy = -2; dy <= 2; dy += 1)
    for (let dx = -2; dx <= 2; dx += 1)
      fix(grid, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
};

const drawFormat = (grid: Grid, mask: number): void => {
  const bits = qrFormatBits(mask);
  const { size } = grid;
  for (let at = 0; at <= 5; at += 1) fix(grid, 8, at, bitOf(bits, at));
  fix(grid, 8, 7, bitOf(bits, 6));
  fix(grid, 8, 8, bitOf(bits, 7));
  fix(grid, 7, 8, bitOf(bits, 8));
  for (let at = 9; at < 15; at += 1) fix(grid, 14 - at, 8, bitOf(bits, at));
  for (let at = 0; at < 8; at += 1)
    fix(grid, size - 1 - at, 8, bitOf(bits, at));
  for (let at = 8; at < 15; at += 1)
    fix(grid, 8, size - 15 + at, bitOf(bits, at));
  fix(grid, 8, size - 8, true);
};

const drawVersion = (grid: Grid, version: number): void => {
  if (version < 7) return;
  const bits = qrVersionBits(version);
  for (let at = 0; at < 18; at += 1) {
    const a = grid.size - 11 + (at % 3);
    const b = Math.floor(at / 3);
    fix(grid, a, b, bitOf(bits, at));
    fix(grid, b, a, bitOf(bits, at));
  }
};

export const qrFunctionGrid = (version: number): Grid => {
  const grid = gridOf(qrSizeOf(version));
  const { size } = grid;
  for (let at = 0; at < size; at += 1) {
    fix(grid, 6, at, at % 2 === 0);
    fix(grid, at, 6, at % 2 === 0);
  }
  finder(grid, 3, 3);
  finder(grid, size - 4, 3);
  finder(grid, 3, size - 4);
  const centers = ALIGNMENTS[version - 1]!;
  const last = centers.length - 1;
  centers.forEach((x, i) =>
    centers.forEach((y, j) => {
      if (!(
        (i === 0 && j === 0) ||
        (i === 0 && j === last) ||
        (i === last && j === 0)
      ))
        alignment(grid, x, y);
    }),
  );
  drawFormat(grid, 0);
  drawVersion(grid, version);
  return grid;
};

export const qrDataPath = (
  grid: Pick<Grid, "size" | "fixed">,
): readonly (readonly [number, number])[] => {
  const path: [number, number][] = [];
  const { size } = grid;
  for (let right = size - 1; right >= 1; right -= 2) {
    const column = right <= 6 ? right - 1 : right;
    for (let vert = 0; vert < size; vert += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = column - j;
        const upward = ((column + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!grid.fixed[y]![x]) path.push([x, y]);
      }
    }
  }
  return path;
};

export const qrMasked = (mask: number, x: number, y: number): boolean => {
  if (mask === 0) return (x + y) % 2 === 0;
  if (mask === 1) return y % 2 === 0;
  if (mask === 2) return x % 3 === 0;
  if (mask === 3) return (x + y) % 3 === 0;
  if (mask === 4) return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
  if (mask === 5) return ((x * y) % 2) + ((x * y) % 3) === 0;
  if (mask === 6) return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
  return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
};

const dataCodewords = (bytes: Uint8Array, version: number): number[] => {
  const bits: number[] = [];
  const push = (value: number, length: number): void => {
    for (let at = length - 1; at >= 0; at -= 1) bits.push((value >>> at) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  bytes.forEach((byte) => push(byte, 8));
  const room = qrDataCodewords(version) * 8;
  push(0, Math.min(4, room - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  const words: number[] = [];
  for (let at = 0; at < bits.length; at += 8)
    words.push(
      bits.slice(at, at + 8).reduce((byte, bit) => (byte << 1) | bit, 0),
    );
  for (let pad = 0; words.length < qrDataCodewords(version); pad += 1)
    words.push(pad % 2 === 0 ? 0xec : 0x11);
  return words;
};

export const qrInterleaved = (
  data: readonly number[],
  version: number,
): number[] => {
  const { ecPerBlock, groups } = blocksOf(version);
  const blocks: number[][] = [];
  let at = 0;
  for (const [count, size] of groups) {
    for (let one = 0; one < count; one += 1) {
      blocks.push(data.slice(at, at + size));
      at += size;
    }
  }
  const errors = blocks.map((block) => qrErrorCodewords(block, ecPerBlock));
  const longest = Math.max(...blocks.map((block) => block.length));
  const out: number[] = [];
  for (let i = 0; i < longest; i += 1) {
    blocks.forEach((block) => {
      if (i < block.length) out.push(block[i]!);
    });
  }
  for (let i = 0; i < ecPerBlock; i += 1)
    errors.forEach((error) => out.push(error[i]!));
  return out;
};

const RUN = 3;
const BLOCK = 3;
const FINDER_LIKE = 40;
const BALANCE = 10;
const LIKE_FINDER: readonly (readonly boolean[])[] = [
  [true, false, true, true, true, false, true, false, false, false, false],
  [false, false, false, false, true, false, true, true, true, false, true],
];

const lineScore = (line: readonly boolean[]): number => {
  let score = 0;
  let run = 1;
  for (let at = 1; at <= line.length; at += 1) {
    if (at < line.length && line[at] === line[at - 1]) run += 1;
    else {
      if (run >= 5) score += RUN + run - 5;
      run = 1;
    }
  }
  for (let at = 0; at + 11 <= line.length; at += 1) {
    if (
      LIKE_FINDER.some((pattern) =>
        pattern.every((dark, offset) => line[at + offset] === dark),
      )
    )
      score += FINDER_LIKE;
  }
  return score;
};

export const qrPenalty = (dark: readonly (readonly boolean[])[]): number => {
  const size = dark.length;
  let score = 0;
  for (let y = 0; y < size; y += 1) score += lineScore(dark[y]!);
  for (let x = 0; x < size; x += 1)
    score += lineScore(dark.map((row) => row[x]!));
  for (let y = 0; y + 1 < size; y += 1) {
    for (let x = 0; x + 1 < size; x += 1) {
      const one = dark[y]![x];
      if (
        one === dark[y]![x + 1] &&
        one === dark[y + 1]![x] &&
        one === dark[y + 1]![x + 1]
      )
        score += BLOCK;
    }
  }
  const darkCount = dark.reduce(
    (total, row) => total + row.filter(Boolean).length,
    0,
  );
  const total = size * size;
  return (
    score +
    (Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1) * BALANCE
  );
};

const placed = (
  version: number,
  codewords: readonly number[],
  mask: number,
): boolean[][] => {
  const grid = qrFunctionGrid(version);
  drawFormat(grid, mask);
  const path = qrDataPath(grid);
  path.forEach(([x, y], at) => {
    const byte = codewords[at >>> 3];
    const bit = byte === undefined ? false : bitOf(byte, 7 - (at & 7));
    grid.dark[y]![x] = bit !== qrMasked(mask, x, y);
  });
  return grid.dark;
};

export const qrVersionFor = (length: number): number | null => {
  for (let version = 1; version <= QR_MOST_VERSION; version += 1)
    if (qrByteCapacity(version) >= length) return version;
  return null;
};

export const QR_QUIET_ZONE = 4;

export const qrSideOf = (qr: QrCode): number => qr.size + QR_QUIET_ZONE * 2;

export const qrPathOf = (qr: QrCode): string =>
  qr.dark
    .flatMap((row, y) =>
      row.flatMap((dark, x) =>
        dark ? [`M${x + QR_QUIET_ZONE} ${y + QR_QUIET_ZONE}h1v1h-1z`] : [],
      ),
    )
    .join("");

export const qrCodeOf = (text: string): QrCode | null => {
  const bytes = new TextEncoder().encode(text);
  const version = qrVersionFor(bytes.length);
  if (version === null) return null;
  const codewords = qrInterleaved(dataCodewords(bytes, version), version);
  let best: QrCode | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask += 1) {
    const dark = placed(version, codewords, mask);
    const score = qrPenalty(dark);
    if (score < bestScore) {
      best = { version, size: qrSizeOf(version), mask, dark };
      bestScore = score;
    }
  }
  return best;
};
