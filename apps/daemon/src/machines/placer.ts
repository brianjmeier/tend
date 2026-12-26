import {
  ARCHIVE,
  filesUnder,
  localDaemonArchive,
  MANIFEST,
  PROGRAM,
  RUNTIME,
  type Archive,
} from "../../../pack/src/index";
import type { LinkFault, Pipe } from "../../../../packages/pipe/src/index";
import {
  BuildId,
  decodeWith,
  filledSince,
  flag,
  list,
  nullable,
  candidateIdOf,
  candidateTag,
  megabytes,
  refined,
  struct,
  text,
  versionOfBuild,
  whole,
  type MachineStart,
  type OwnHandOff,
  type PlacingStep,
} from "../../../../packages/protocol/src/index";
import {
  installForHome,
  programPlace,
  type ProgramPlace,
  type System,
} from "../../../../packages/world/src/install";
import {
  shellWord,
  sleep,
  type Files,
  type MachineId,
  type Output,
  type Timers,
} from "../../../../packages/world/src/index";
import type { Entry } from "../diagnostics/index";
import type { Report } from "../scope/task";
import { NOTHING_RUNNING } from "../../../helper/src/stop";
import type { FarFile } from "./far-file";
import type { Reached, Swept } from "./linking";
import { leftWords, OWN_FLAG, type Own, type OwnPacked } from "./own";
import { WORKTREES_FLAG } from "../worktrees/index";
import { archiveFlight } from "./archive-flight";
import { serially } from "../scope/serial";

export const SHIPS_FLAG = "--ships";

export type Ships = {
  readonly nativePeers?: boolean;
  readonly folder: string;
  readonly build: BuildId;
  readonly archives: readonly Archive[];
  readonly from: string | null;
};

export type LocalHostArchive = {
  readonly system: string;
  prepare(expected: string, signal: AbortSignal): Promise<ResolvedArchive>;
};

export type FetchArchive = (
  url: string,
  path: string,
  archive: Archive,
  signal: AbortSignal,
) => Promise<
  | { readonly kind: "verified" }
  | { readonly kind: "refused"; readonly why: string }
>;

export type ReadShips =
  | { readonly kind: "read"; readonly ships: Ships }
  | { readonly kind: "refused"; readonly why: string };

export type PlacerOptions = {
  readonly files: Pick<
    Files,
    "read" | "kind" | "list" | "writeAtomic" | "remove"
  >;
  readonly ships: Ships;
  readonly shell: (alias: string) => Pipe;
  readonly lanes: (far: FarFile) => (alias: string) => Pipe;
  readonly own: Own;
  readonly report: Report;
  readonly log: (entry: Entry) => void;
  readonly clock: Timers;
  readonly local: LocalHostArchive | null;
  readonly cache: string | null;
  readonly fetchArchive: FetchArchive | null;
};

export const PLACED = "placed";

const SYSTEMS: Readonly<
  Record<string, { readonly archive: string; readonly install: System }>
> = {
  "Darwin arm64": { archive: "macos-arm64", install: "macos" },
  "Linux x86_64": { archive: "linux-x64", install: "other" },
  "Linux aarch64": { archive: "linux-arm64", install: "other" },
};

export const ASK = `set -eu
printf '%s\\n' "$HOME"
uname -sm
`;

export const HELD = `set -eu
if [ "$#" -eq 3 ]; then
  bytes=0
  if [ ! -L "$3.tend-handing" ] && [ -f "$3.tend-handing" ]; then bytes=$(wc -c < "$3.tend-handing"); fi
  whole=0
  if [ ! -L "$3" ] && [ -f "$3" ]; then whole=$(wc -c < "$3"); fi
  d=\${3%/*}
  while [ ! -d "$d" ] && [ -n "$d" ]; do d=\${d%/*}; done
  free=$(df -Pk "\${d:-/}" 2>/dev/null | awk 'NR > 1 { for (i = 2; i <= NF; i++) if ($i ~ /%$/) { print $(i - 1); exit } }') || free=
  printf 'partial %d whole %d free %s\\n' "$bytes" "$whole" "\${free:-unsaid}"
fi
if [ -f "$1" ] && [ -f "$2" ]; then cat -- "$2"; fi
`;

const WHOLE = `whole() { [ -f "$f/${PROGRAM}" ] && [ -f "$f/${PLACED}" ] && [ "$(cat -- "$f/${PLACED}")" = "$s" ]; }
`;

// What is checked is what is unpacked, even if the file is replaced meanwhile
// or another link that unpacked it first throws it away.
const DIGEST = `exec 4<"$a" 5<"$a"
if command -v sha256sum >/dev/null 2>&1; then h=$(sha256sum <&4); else h=$(shasum -a 256 <&4); fi
h=\${h%% *}
`;

// Two links can unpack one build at the same time, so each unpacks in a
// folder of its own, and the later one leaves a finished place alone.
const UNPACK = `t=$(mktemp -d "$f.unpacking.XXXXXXXX")
trap 'rm -rf -- "$t" "$t".old* "$a"' EXIT
trap 'exit 1' HUP INT TERM
e=$(tar -xzf - -C "$t" <&5 2>&1) || {
  case "$e" in
    *"No space left"*) echo 'its disk is full: free some space there' >&2 ;;
    *) printf '%s\\n' "$e" | head -n 3 >&2 ;;
  esac
  exit 1
}
printf '%s\\n' "$s" > "$t/${PLACED}"
# Your folder can land in the place between the two moves, and the build would
# then be moved inside it: take the build out again and swap once more.
for i in 1 2 3 4; do
  if whole; then exit 0; fi
  if [ -d "$f" ]; then mv -- "$f" "$t.old$i" 2>/dev/null || :; fi
  mv -- "$t" "$f" || :
  if [ -d "$f/\${t##*/}" ]; then mv -- "$f/\${t##*/}" "$t" || :; fi
done
if ! whole; then
  printf 'something else kept writing to %s while Tend was put there\\n' "$f" >&2
  exit 1
fi
`;

/** What the scripts exit with when what they hold is not to be unpacked. */
const NOT_THE_ARCHIVE = 75;

export const PLACE = `set -eu
umask 077
a=$1
s=$2
f=$3
${WHOLE}if whole; then rm -f -- "$a"; exit 0; fi
${DIGEST}if [ "$h" != "$s" ]; then
  rm -f -- "$a"
  printf 'the archive handed to %s has sha256 %s, where the machine you sit at sent %s\\n' "$a" "$h" "$s" >&2
  exit ${NOT_THE_ARCHIVE}
fi
${UNPACK}`;

const SLOW_S = 20;

// Far below what a machine with a way out reaches. What a slower download has
// brought by then is kept, and the upload goes on from there.
const SLOW_BYTES_A_SECOND = 256 * 1024;

export const FETCH = `set -eu
umask 077
s=$2
n=$3
f=$4
p="$1.tend-handing"
${WHOLE}missed() { printf '%s\\n' "$1" >&2; exit ${NOT_THE_ARCHIVE}; }
command -v curl >/dev/null 2>&1 || missed 'it has no curl'
mkdir -p -- "\${1%/*}/"
a=$(mktemp "$1.tend-handing.XXXXXXXX")
trap 'rm -f -- "$a"' EXIT
trap 'exit 1' HUP INT TERM
shift 4
# Not every curl ends a download that turns out longer than it should be, so
# the file may not grow past that either.
capped() { ulimit -c 0; ulimit -f "$((n / 512 + 1))"; exec "$@"; }
for u; do
  c=0
  w=$(capped curl -q -fsSL --proto =https --proto-redir =https --max-redirs 5 --connect-timeout 10 --speed-limit ${SLOW_BYTES_A_SECOND} --speed-time ${SLOW_S} --max-filesize "$n" -o "$a" --url "$u" 2>&1 </dev/null) || c=$?
  if [ "$c" -ne 22 ]; then break; fi
done
case "$c" in 18 | 28 | 56)
  if [ ! -d "$p" ]; then
    kept=0
    if [ ! -L "$p" ] && [ -f "$p" ]; then kept=$(wc -c < "$p"); fi
    if [ "$(wc -c < "$a")" -gt "$kept" ]; then mv -f -- "$a" "$p"; fi
  fi ;;
esac
if [ "$c" -ne 0 ]; then missed "\${w:-its curl ended with $c}"; fi
${DIGEST}if [ "$h" != "$s" ]; then missed "what it downloaded has sha256 $h, and the release lists $s"; fi
${UNPACK}`;

export const HANDED = "handed";

export const PLACE_OWN = `set -eu
umask 077
a=$1
s=$2
f=$3
n=$4
if command -v sha256sum >/dev/null 2>&1; then h=$(sha256sum < "$a"); else h=$(shasum -a 256 < "$a"); fi
h=\${h%% *}
if [ "$h" != "$s" ]; then
  rm -f -- "$a"
  printf 'the archive handed to %s has sha256 %s, where the machine you sit at sent %s\\n' "$a" "$h" "$s" >&2
  exit 1
fi
mkdir -p -- "$f"
c=
if [ -f "$f/${HANDED}" ]; then c=$(head -n 1 -- "$f/${HANDED}"); fi
for d in "$f"/*; do
  if [ -d "$d" ] && [ "\${d##*/}" != "$c" ]; then rm -rf -- "$d"; fi
done
x=$(mktemp -d "$f/XXXXXXXXXX")
tar -xzf "$a" -C "$x"
printf '%s\\n%s\\n%s\\n' "\${x##*/}" "$s" "$n" > "$f/${HANDED}.next"
mv -- "$f/${HANDED}.next" "$f/${HANDED}"
rm -f -- "$a"
`;

export const UNPLACE_OWN = `set -eu
rm -f -- "$1/${HANDED}"
rm -rf -- "$1"
`;

export const SWEEP = `set -eu
cd -- "$1"
for t in *.tar.gz *.tar.gz.tend-handing *.tar.gz.tend-handing.????????; do
  [ -f "$t" ] && [ ! -L "$t" ] || continue
  if [ "$t" = "$2.tar.gz.tend-handing" ]; then
    rm -f -- "$t"
    continue
  fi
  stage=$t
  case "$t" in
    *.tend-handing.????????)
      case "\${t#*.tend-handing.}" in *[!A-Za-z0-9]*) continue ;; esac
      stage=\${t%.*} ;;
  esac
  if [ "$stage" != "$2.tar.gz.tend-handing" ]; then
    case "$stage" in *[!A-Za-z0-9.+-]*) continue ;; esac
    printf '%s\\n' "$stage" | LC_ALL=C grep -Eq '^(0|[1-9][0-9]*)([.](0|[1-9][0-9]*)){2}[+]([1-9][0-9]*[.][0-9a-f]{8}[.])?[0-9a-f]{12}[.]tar[.]gz([.]tend-handing)?$' || continue
  fi
  # Another Home may still be sending a different build.
  find "./$t" -maxdepth 0 -type f -mmin +30 -delete || [ ! -e "$t" ]
done
for d in */; do
  d=\${d%/}
  [ ! -L "$d" ] || continue
  case "$d" in *.tar.gz.tend-handing*) continue ;; esac
  if [ "$d" != "$2" ] && [ "$d" != '*' ]; then rm -rf -- "$d"; fi
done
`;

export const wordsOf = (words: readonly string[]): string =>
  `set -- ${words.map(shellWord).join(" ")}`;

const scriptOf = (body: string, words: readonly string[]): Uint8Array =>
  new TextEncoder().encode(`${wordsOf(words)}\n${body}`);

const sha256 = refined(text, (value) =>
  /^[0-9a-f]{64}$/.test(value)
    ? null
    : "must be a sha256 in 64 lowercase hex digits",
);

const shipped = struct<{
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}>({ path: text, bytes: whole, sha256 });

const manifestCodec = filledSince(
  { from: null, nativePeers: false },
  struct<{
    readonly build: BuildId;
    readonly nativePeers: boolean;
    readonly files: readonly unknown[];
    readonly archives: readonly Archive[];
    readonly from: string | null;
  }>({
    build: BuildId,
    nativePeers: flag,
    files: list(shipped),
    archives: list(
      struct<Archive>({ system: text, path: text, bytes: whole, sha256 }),
    ),
    from: nullable(text),
  }),
);

const parsed = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
};

export const readShips = (
  folder: string,
  bytes: Uint8Array,
  build: BuildId,
): ReadShips => {
  const read = decodeWith(manifestCodec, parsed(bytes));
  if (read.kind === "refused")
    return {
      kind: "refused",
      why: `${SHIPS_FLAG} ${folder}/${MANIFEST} is not a manifest the build command wrote: ${read.why}`,
    };
  const { value } = read;
  if (value.build !== build)
    return {
      kind: "refused",
      why: `${SHIPS_FLAG} ${folder} holds Tend ${value.build}, and this daemon is ${build}: the machine you sit at puts its own build on other machines`,
    };
  if (value.archives.length === 0)
    return {
      kind: "refused",
      why: `${SHIPS_FLAG} ${folder} holds no archive for any system: build it with bun run build`,
    };
  const ships: Ships = {
    folder,
    build,
    archives: value.archives,
    from: value.from,
    nativePeers: value.nativePeers,
  };
  return { kind: "read", ships };
};

const sha256Of = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

export const packedHere = async (
  files: Pick<Files, "list" | "kind" | "read">,
  daemon: string,
  code: string,
  runtime?: string,
): Promise<{ readonly bytes: Uint8Array; readonly sha256: string }> => {
  // A caller can name any source directory. Peers always run from ./code.
  const base = code.replace(/\/+$/, "");
  const codeFiles = (await filesUnder(files, code, () => true)).map((path) =>
    path.slice(base.length + 1),
  );
  const bytes = await localDaemonArchive(
    files,
    daemon,
    PROGRAM,
    base,
    codeFiles,
    runtime ? { path: runtime, name: RUNTIME } : undefined,
  );
  return { bytes, sha256: sha256Of(bytes) };
};

const decoder = new TextDecoder();

const faultWords = (machine: MachineId, fault: LinkFault): string => {
  if (fault.kind === "signed-out")
    return `${machine} is signed out: sign in to it again`;
  if (fault.kind === "refused") return fault.why;
  return `${machine} could not be reached`;
};

const said = (output: Output): string => decoder.decode(output.stderr).trim();

const ranOk = (output: Output): boolean =>
  output.exit.kind === "code" && output.exit.code === 0;

type Asked =
  | { readonly kind: "asked"; readonly home: string; readonly system: string }
  | { readonly kind: "refused"; readonly why: string };

type Placed = { readonly place: ProgramPlace; readonly far: FarFile };

export type ResolvedArchive =
  | {
      readonly kind: "file";
      readonly path: string;
      readonly bytes: number;
      readonly sha256: string;
    }
  | {
      readonly kind: "resolved";
      readonly bytes: Uint8Array;
      readonly sha256: string;
    }
  | { readonly kind: "refused"; readonly why: string };

type Refusal = { readonly kind: "refused"; readonly why: string };

/** How one try at putting Tend there ended. A stopped one goes on by itself. */
type Tried =
  | { readonly kind: "placed" }
  | { readonly kind: "stopped"; readonly downloading: boolean }
  | Refusal;

const GOES_ON_AFTER_MS = [5_000, 15_000, 30_000, 60_000, 60_000, 60_000];

// The archive, and what it unpacks to beside it.
const ROOM_FOR_ONE_BYTE = 3.5;

const handedTo = (place: ProgramPlace): string => `${place.folder}${ARCHIVE}`;

const ownPlace = (place: ProgramPlace): string => `${place.folder}/own`;

/** This build's helper, or that of a build it has not taken the place of yet. */
const anyHelper = ({ program, root }: ProgramPlace): readonly string[] => [
  "/bin/sh",
  "-c",
  `p=$1; r=$2; shift 2
for p in "$p" "$r"/*/${PROGRAM}; do
  case "$p" in "$r"/*.unpacking.*) continue ;; esac
  if [ -x "$p" ]; then exec "$p" "$@"; fi
done
echo ${NOTHING_RUNNING}`,
  "tend-helper",
  program,
  root,
  "helper",
];

const shaHanded = (said: string): string => said.split("\n")[1] ?? "";

type Where =
  | {
      readonly kind: "where";
      readonly home: string;
      readonly install: System;
      readonly archive: Archive;
    }
  | { readonly kind: "refused"; readonly why: string };

const refusal = (
  why: string,
): { readonly kind: "refused"; readonly why: string } => ({
  kind: "refused",
  why,
});

/** A candidate that was released has the same files on its release's page. */
const releasedCopyOf = (from: string, build: string): string | null => {
  const cut = candidateIdOf(build);
  const page = cut === null ? null : `/${candidateTag(cut.commit)}`;
  return page !== null && from.endsWith(page)
    ? `${from.slice(0, -page.length)}/v${versionOfBuild(build)}`
    : null;
};

type Pages =
  | { readonly kind: "none" }
  | { readonly kind: "pages"; readonly urls: readonly string[] }
  | { readonly kind: "refused"; readonly why: string };

const pagesOf = ({ from, build }: Ships, archive: Archive): Pages => {
  if (from === null) return { kind: "none" };
  if (!from.startsWith("https://") || archive.path !== archive.system + ARCHIVE)
    return refusal("Expected an HTTPS release and a platform archive name");
  const released = releasedCopyOf(from, build);
  return {
    kind: "pages",
    urls: [from, ...(released === null ? [] : [released])].map(
      (page) => `${page}/${archive.path}`,
    ),
  };
};

export const placer = ({
  files,
  ships,
  shell,
  lanes,
  own,
  report,
  log,
  clock,
  local,
  cache,
  fetchArchive,
}: PlacerOptions) => {
  const downloads = archiveFlight<ResolvedArchive>();

  // This build never sends what an earlier one downloaded. Its own builds for this platform stay under local.
  const olderDropped = async (): Promise<void> => {
    if (cache === null || (await files.kind(cache)).kind !== "folder") return;
    for (const folder of await files.list(cache))
      if (![`${cache}/${ships.build}`, `${cache}/local`].includes(folder))
        await files.remove(folder);
  };

  return (machine: MachineId, alias: string): Reached => {
    const sh = shell(alias);
    let placed: Placed | null = null;
    let opens: Pipe | null = null;
    const inTurn = serially();
    let handOff: OwnHandOff = { kind: "clear" };
    let nothingThere = false;

    const ran = async (
      script: Uint8Array,
      signal: AbortSignal,
    ): Promise<
      | { readonly kind: "ran"; readonly output: Output }
      | (Refusal & { readonly stopped: boolean })
    > => {
      const answer = await sh.run(machine, script, signal);
      return answer.kind === "ran"
        ? answer
        : {
            ...refusal(faultWords(machine, answer)),
            stopped: answer.kind === "unreachable",
          };
    };

    const asked = async (signal: AbortSignal): Promise<Asked> => {
      const answer = await ran(new TextEncoder().encode(ASK), signal);
      if (answer.kind === "refused") return answer;
      if (!ranOk(answer.output))
        return refusal(
          `${machine} did not say where its home folder is: ${said(answer.output)}`,
        );
      const [home = "", system = ""] = decoder
        .decode(answer.output.stdout)
        .split("\n");
      if (!home.startsWith("/"))
        return refusal(
          `${machine} did not say where its home folder is: it said ${JSON.stringify(home)}`,
        );
      return { kind: "asked", home: home.replace(/\/+$/, "") || "/", system };
    };

    const note = (reason: string, words: string): void =>
      log({ kind: "link", reason, subject: machine, words });

    const unranOf = (unran: Refusal & { readonly stopped: boolean }): Tried =>
      unran.stopped
        ? { kind: "stopped", downloading: false }
        : refusal(unran.why);

    const unpackedThere = async (
      script: Uint8Array,
      signal: AbortSignal,
    ): Promise<Tried | { readonly kind: "missed"; readonly why: string }> => {
      const ended = await ran(script, signal);
      if (ended.kind === "refused") return unranOf(ended);
      const { output } = ended;
      if (ranOk(output)) return { kind: "placed" };
      return output.exit.kind === "code" && output.exit.code === NOT_THE_ARCHIVE
        ? { kind: "missed", why: said(output) }
        : refusal(`Tend could not be put on ${machine}: ${said(output)}`);
    };

    const heldThere = async (
      place: ProgramPlace,
      signal: AbortSignal,
    ): Promise<
      | {
          readonly kind: "held";
          readonly placed: string;
          readonly partial: number;
          readonly whole: number;
          readonly free: number | null;
        }
      | (Refusal & { readonly stopped: boolean })
    > => {
      const held = await ran(
        scriptOf(HELD, [
          place.program,
          `${place.folder}/${PLACED}`,
          handedTo(place),
        ]),
        signal,
      );
      if (held.kind === "refused") return held;
      const status = ranOk(held.output)
        ? decoder.decode(held.output.stdout)
        : "";
      const read = /^partial (\d+) whole (\d+) free (\d+|unsaid)\n/.exec(
        status,
      );
      return {
        kind: "held",
        placed: status.slice(read?.[0].length ?? 0).trim(),
        partial: Number(read?.[1] ?? 0),
        whole: Number(read?.[2] ?? 0),
        free:
          read === null || read[3] === "unsaid" ? null : Number(read[3]) * 1024,
      };
    };

    const put = async (
      place: ProgramPlace,
      archive: Archive,
      step: (step: PlacingStep) => void,
      signal: AbortSignal,
    ): Promise<string | null> => {
      let fetches = true;
      let arrived = 0;
      let bytes = archive.bytes;

      const tried = async (): Promise<Tried> => {
        const held = await heldThere(place, signal);
        if (held.kind === "refused") return unranOf(held);
        // The local source can change without a new release manifest.
        const packed =
          local?.system === archive.system
            ? await local.prepare(archive.sha256, signal)
            : null;
        if (packed?.kind === "refused") return packed;
        const wanted = packed?.sha256 ?? archive.sha256;
        if (held.placed !== "" && held.placed === wanted)
          return { kind: "placed" };
        const placeArchive = (): ReturnType<typeof unpackedThere> =>
          unpackedThere(
            scriptOf(PLACE, [handedTo(place), wanted, place.folder]),
            signal,
          );
        if (held.whole > 0) {
          const unpacked = await placeArchive();
          // One that is not this build was thrown away there.
          return unpacked.kind === "missed" ? tried() : unpacked;
        }
        const all = Math.ceil(archive.bytes * ROOM_FOR_ONE_BYTE);
        const room = all - Math.min(held.partial, archive.bytes);
        if (held.free !== null && held.free < room)
          return refusal(
            `${machine} has ${megabytes(held.free)} MB free, and putting Tend there needs ${megabytes(room)} MB: free some space on ${machine}`,
          );
        let { partial } = held;
        const pages = pagesOf(ships, archive);
        // A download is written beside what an upload left, never over it.
        const fits = held.free === null || held.free >= all;
        if (
          fetches &&
          fits &&
          pages.kind === "pages" &&
          wanted === archive.sha256
        ) {
          step({ kind: "fetching" });
          const fetched = await unpackedThere(
            scriptOf(FETCH, [
              handedTo(place),
              archive.sha256,
              String(archive.bytes),
              place.folder,
              ...pages.urls,
            ]),
            signal,
          );
          if (fetched.kind === "stopped")
            return { kind: "stopped", downloading: true };
          if (fetched.kind !== "missed") return fetched;
          fetches = false;
          note(
            "sent from here",
            `${machine} did not download Tend itself, so the machine you sit at sends it: ${fetched.why}`,
          );
          step({ kind: "preparing" });
          const kept = await heldThere(place, signal);
          if (kept.kind === "refused") return unranOf(kept);
          partial = kept.partial;
        }
        const resolved = packed ?? (await resolveArchive(archive, signal));
        if (resolved.kind === "refused") return resolved;
        signal.throwIfAborted();
        bytes =
          resolved.kind === "file" ? resolved.bytes : resolved.bytes.length;
        const resumeAt = partial <= bytes ? partial : 0;
        const heard = (there: number): void => {
          arrived = there;
          step({ kind: "sending", arrived, bytes });
        };
        heard(resumeAt);
        const handed =
          resolved.kind === "file" && sh.handFile
            ? await sh.handFile(
                machine,
                { ...resolved, resumeAt },
                handedTo(place),
                heard,
                signal,
              )
            : await sh.hand(
                machine,
                resolved.kind === "file"
                  ? await files.read(resolved.path)
                  : resolved.bytes,
                handedTo(place),
                signal,
              );
        if (handed.kind === "unreachable")
          return { kind: "stopped", downloading: false };
        if (handed.kind !== "handed")
          return refusal(faultWords(machine, handed));
        const unpacked = await placeArchive();
        if (unpacked.kind !== "missed") return unpacked;
        // What was there already was wrong, and is gone now: send it whole.
        return resumeAt > 0
          ? tried()
          : refusal(`Tend could not be put on ${machine}: ${unpacked.why}`);
      };

      let most = 0;
      let waits = 0;
      for (;;) {
        const ended = await tried();
        if (ended.kind === "placed") return null;
        if (ended.kind === "refused") return ended.why;
        if (arrived > most) {
          most = arrived;
          waits = 0;
        }
        const { downloading } = ended;
        const goesOn = most > 0 && !downloading;
        const there = `${megabytes(most)} of ${megabytes(bytes)} MB of Tend are there`;
        const wait = GOES_ON_AFTER_MS[waits];
        if (wait === undefined)
          return `the link to ${machine} keeps stopping${downloading ? " while it downloads Tend" : ""}${goesOn ? `: ${there}, and Tend goes on from there on its next try` : ""}`;
        waits += 1;
        note(
          "stopped on the way",
          `the link to ${machine} stopped${downloading ? " while it was downloading Tend" : ""}${goesOn ? `: ${there}, going on` : ", trying again"} in ${wait / 1000} s`,
        );
        step(
          goesOn
            ? { kind: "resuming", arrived: most, bytes }
            : { kind: "waiting", downloading },
        );
        await sleep(clock, wait, signal);
      }
    };

    const resolveArchive = async (
      archive: Archive,
      signal: AbortSignal,
    ): Promise<ResolvedArchive> => {
      const onDisk = `${ships.folder}/${archive.path}`;
      if ((await files.kind(onDisk)).kind === "file") {
        return {
          kind: "file",
          path: onDisk,
          bytes: archive.bytes,
          sha256: archive.sha256,
        };
      }
      const pages = pagesOf(ships, archive);
      if (pages.kind !== "none" && fetchArchive !== null && cache !== null) {
        if (pages.kind === "refused") return pages;
        const path = `${cache}/${ships.build}/${archive.path}`;
        return downloads(path, signal, async (stop) => {
          let refused: ResolvedArchive | null = null;
          for (const url of pages.urls) {
            try {
              const result = await fetchArchive(url, path, archive, stop);
              if (result.kind !== "refused")
                return {
                  kind: "file",
                  path,
                  bytes: archive.bytes,
                  sha256: archive.sha256,
                };
              refused ??= result;
            } catch (error) {
              refused ??= refusal(
                `Could not prepare ${archive.path}: ${String(error)}`,
              );
            }
            if (stop.aborted) break;
          }
          return refused!;
        });
      }
      return refusal(
        `${onDisk} is not on this machine and ${ships.folder}/${MANIFEST} names no release address to download ${archive.path} from`,
      );
    };

    const handedThere = async (
      place: ProgramPlace,
      signal: AbortSignal,
    ): Promise<
      | { readonly kind: "read"; readonly sha256: string }
      | { readonly kind: "refused"; readonly why: string }
    > => {
      const held = await ran(
        scriptOf(HELD, [place.program, `${ownPlace(place)}/${HANDED}`]),
        signal,
      );
      if (held.kind === "refused") return held;
      return {
        kind: "read",
        sha256: ranOk(held.output)
          ? shaHanded(decoder.decode(held.output.stdout))
          : "",
      };
    };

    const takenOff = async (
      place: ProgramPlace,
      signal: AbortSignal,
    ): Promise<string | null> => {
      if (nothingThere) return null;
      const there = await handedThere(place, signal);
      if (there.kind === "refused") return there.why;
      const taken =
        there.sha256 === ""
          ? null
          : await ran(scriptOf(UNPLACE_OWN, [ownPlace(place)]), signal);
      if (taken?.kind === "refused") return taken.why;
      if (taken !== null && !ranOk(taken.output)) return said(taken.output);
      nothingThere = true;
      return null;
    };

    const takeOwn = async (
      place: ProgramPlace,
      signal: AbortSignal,
    ): Promise<string | null> => {
      const why = await takenOff(place, signal);
      return why === null
        ? null
        : `your folder could not be taken off ${machine}: ${why}`;
    };

    const given = async (
      place: ProgramPlace,
      packed: Extract<OwnPacked, { readonly kind: "packed" }>,
      signal: AbortSignal,
    ): Promise<string | null> => {
      nothingThere = false;
      const there = await handedThere(place, signal);
      if (there.kind === "refused") return there.why;
      if (there.sha256 === packed.sha256) return null;
      const ownAt = `${place.folder}/own-${packed.sha256}${ARCHIVE}`;
      const handed = await sh.hand(machine, packed.bytes, ownAt, signal);
      if (handed.kind !== "handed") return faultWords(machine, handed);
      const unpacked = await ran(
        scriptOf(PLACE_OWN, [
          ownAt,
          packed.sha256,
          ownPlace(place),
          packed.folder,
        ]),
        signal,
      );
      if (unpacked.kind === "refused") return unpacked.why;
      return ranOk(unpacked.output) ? null : said(unpacked.output);
    };

    const giveOwn = async (
      place: ProgramPlace,
      packed: Extract<OwnPacked, { readonly kind: "packed" }>,
      signal: AbortSignal,
    ): Promise<string | null> => {
      const why = await given(place, packed, signal);
      return why === null
        ? null
        : `your folder ${packed.folder} could not be put on ${machine}: ${why}`;
    };

    const ownPut = async (
      place: ProgramPlace,
      signal: AbortSignal,
    ): Promise<string | null> => {
      const packed = await own(signal);
      if (packed.kind === "none") return takeOwn(place, signal);
      if (packed.kind === "refused") return packed.why;
      if (packed.left.length > 0)
        report(
          `your folder was put on ${machine} without what it links to outside itself`,
          new Error(leftWords(packed)),
        );
      return giveOwn(place, packed, signal);
    };

    const putOwn = (
      place: ProgramPlace,
      signal: AbortSignal,
    ): Promise<string | null> =>
      inTurn(async () => {
        const why = await ownPut(place, signal);
        handOff = why === null ? { kind: "clear" } : { kind: "failed", why };
        if (why !== null && !signal.aborted)
          report(`your folder was not put on ${machine}`, new Error(why));
        return why;
      });

    const where = async (signal: AbortSignal): Promise<Where> => {
      const told = await asked(signal);
      if (told.kind === "refused") return told;
      const system = SYSTEMS[told.system];
      const archive =
        system === undefined
          ? undefined
          : ships.archives.find((one) => one.system === system.archive);
      if (system === undefined || archive === undefined)
        return refusal(
          `${machine} runs ${told.system}, and the machine you sit at has Tend for ${ships.archives.map((one) => one.system).join(", ")} only`,
        );
      return {
        kind: "where",
        home: told.home,
        install: system.install,
        archive,
      };
    };

    return {
      pipe: {
        open: (to, lane, signal) =>
          opens === null
            ? Promise.resolve({ kind: "unreachable" })
            : opens.open(to, lane, signal),
        run: (to, script, signal) => sh.run(to, script, signal),
        hand: (to, bytes, path, signal) => sh.hand(to, bytes, path, signal),
      },
      otherBuild: "replaced",
      ready: async (doing: (start: MachineStart) => void, signal) => {
        const found = await where(signal);
        if (found.kind === "refused") return refusal(found.why);
        const { archive } = found;
        const install = installForHome(found.home, found.install);
        if (install.kind === "refused") return install;
        const place = programPlace(found.home, ships.build);
        const step = (step: PlacingStep): void =>
          doing({ kind: "placing", build: ships.build, step });
        step({ kind: "preparing" });
        const why = await put(place, archive, step, signal);
        if (why !== null) return refusal(why);
        nothingThere = false;
        await putOwn(place, signal);
        const far: FarFile = {
          helper: [place.program, "helper"],
          daemon: [
            place.program,
            "--under",
            install.install.dataDir,
            WORKTREES_FLAG,
            install.install.worktrees,
            "--code",
            place.code,
            OWN_FLAG,
            ownPlace(place),
          ],
          log: place.log,
          socket: install.install.linkSocket,
        };
        placed = { place, far };
        opens = lanes(far)(alias);
        return {
          kind: "ready",
          far: { helper: far.helper, daemon: far.daemon, log: far.log },
        };
      },
      stopping: async (signal) => {
        const found = await where(signal);
        if (found.kind === "refused") return found;
        const install = installForHome(found.home, found.install);
        if (install.kind === "refused") return install;
        return {
          kind: "ready",
          stopper: {
            helper: anyHelper(programPlace(found.home, ships.build)),
            state: `${install.install.dataDir}/state`,
          },
        };
      },
      linked: async (signal): Promise<Swept> => {
        if (placed === null)
          return refusal(
            `Tend was not put on ${machine} from the machine you sit at yet, so nothing there is removed`,
          );
        const swept = await ran(
          scriptOf(SWEEP, [placed.place.root, ships.build]),
          signal,
        );
        if (swept.kind === "refused") return swept;
        await olderDropped().catch((error: unknown) =>
          report("removing the builds of earlier Tends failed", error),
        );
        return ranOk(swept.output)
          ? { kind: "done" }
          : refusal(
              `the builds the machine you sit at no longer runs could not be removed from ${machine}: ${said(swept.output)}`,
            );
      },
      handOwn: async (signal): Promise<Swept> => {
        if (placed === null) return { kind: "done" };
        const why = await putOwn(placed.place, signal);
        return why === null ? { kind: "done" } : refusal(why);
      },
      ownHandOff: () => handOff,
    };
  };
};
