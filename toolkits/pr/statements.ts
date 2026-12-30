const DOLLAR = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;

const IN_NAME = /[\w$\u0080-\uffff]/;

const KEEPS_TEXT =
  /^(?:create type .* as enum|alter type .* value|(?:create|alter) policy)\b/i;

const READ_WHOLE =
  /^(?:create|alter) (?:(?:global|local|temporary|temp|unlogged|foreign) )*(?:table|type)\b/i;

const LONGEST = 10_000;

export const CUT = " … ";

const quotedEnd = (sql: string, from: number, escapes: boolean): number => {
  const quote = sql[from]!;
  let at = from + 1;
  while (at < sql.length) {
    if (escapes && sql[at] === "\\") at += 2;
    else if (sql[at] !== quote) at += 1;
    else if (sql[at + 1] === quote) at += 2;
    else return at + 1;
  }
  return -1;
};

const commentEnd = (sql: string, from: number): number => {
  if (sql.startsWith("--", from)) {
    const end = sql.indexOf("\n", from);
    return end === -1 ? sql.length : end;
  }
  let depth = 0;
  let at = from;
  while (at < sql.length) {
    if (sql.startsWith("/*", at)) {
      depth += 1;
      at += 2;
    } else if (sql.startsWith("*/", at)) {
      depth -= 1;
      at += 2;
      if (depth === 0) return at;
    } else at += 1;
  }
  return -1;
};

type Piece = { readonly end: number; readonly bare: string };

const pieceAt = (sql: string, at: number): Piece | null => {
  if (sql.startsWith("--", at) || sql.startsWith("/*", at))
    return { end: commentEnd(sql, at), bare: " " };
  const one = sql[at]!;
  if (one === "'") {
    const escapes =
      /e/i.test(sql[at - 1] ?? "") && !IN_NAME.test(sql[at - 2] ?? "");
    return { end: quotedEnd(sql, at, escapes), bare: "''" };
  }
  if (one === '"') {
    const end = quotedEnd(sql, at, false);
    return { end, bare: end === -1 ? "" : spelled(sql.slice(at, end)) };
  }
  const opens = one === "$" && !IN_NAME.test(sql[at - 1] ?? "");
  DOLLAR.lastIndex = at;
  const tag = opens ? DOLLAR.exec(sql)?.[0] : null;
  if (tag == null) return null;
  const close = sql.indexOf(tag, at + tag.length);
  return { end: close === -1 ? -1 : close + tag.length, bare: "$$" };
};

const oneLine = (sql: string): string =>
  sql.replace(/[ \t\n\r\f\v]+/g, " ").replace(/^ | $/g, "");

const spelled = (name: string): string =>
  name.replace(/\s{2,}|[^\S ]/g, (gap) => "␣".repeat(gap.length));

const kept = (bare: string, whole: string): string => {
  const said = oneLine(bare);
  if (KEEPS_TEXT.test(said)) return oneLine(whole);
  return READ_WHOLE.test(said) || said.length <= 2 * LONGEST
    ? said
    : `${said.slice(0, LONGEST)}${CUT}${said.slice(-LONGEST)}`;
};

export const statementsIn = (sql: string): readonly string[] | null => {
  const found: string[] = [];
  let bare = "";
  let whole = "";
  let at = 0;
  while (at < sql.length) {
    const piece = pieceAt(sql, at);
    if (piece?.end === -1) return null;
    if (piece !== null) {
      bare += piece.bare;
      whole +=
        sql[at] === '"' || piece.bare === " "
          ? piece.bare
          : sql.slice(at, piece.end);
      at = piece.end;
      continue;
    }
    if (sql[at] === ";") {
      found.push(kept(bare, whole));
      bare = "";
      whole = "";
    } else {
      bare += sql[at];
      whole += sql[at];
    }
    at += 1;
  }
  return [...found, kept(bare, whole)].filter((one) => one !== "");
};
