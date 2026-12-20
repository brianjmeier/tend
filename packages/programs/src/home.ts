import { isRecord, type ProgramName } from "../../protocol/src/index";
import { FileError, nameOf, type World } from "../../world/src/index";
import {
  sharedTakes,
  type Credential,
  type CredentialName,
  type HomeKind,
  type LaunchRefusal,
  type Merged,
} from "./index";

export type Home = {
  readonly variable: string;
  readonly path: string;
  readonly primary: string;
  readonly named: boolean;
};

export type Prepared =
  | { readonly kind: "home"; readonly home: Home }
  | { readonly kind: "none" }
  | LaunchRefusal;

const listed = async (
  world: Pick<World, "files">,
  path: string,
): Promise<readonly string[]> => {
  try {
    return await world.files.list(path);
  } catch (error) {
    if (error instanceof FileError) return [];
    throw error;
  }
};

type Files = World["files"];

const linked = async (
  files: Files,
  target: string,
  at: string,
  now: number,
): Promise<void> => {
  const found = await files.kind(at);
  if (found.kind === "symlink" && found.to === target) return;
  if (found.kind === "symlink") await files.remove(at);
  else if (found.kind !== "missing")
    await files.rename(at, `${at}.set-aside-${now}`);
  await files.symlink(target, at);
};

const movedIn = async (
  files: Files,
  from: string,
  to: string,
): Promise<void> => {
  await files.createDirAll(to);
  for (const entry of await files.list(from)) {
    const target = `${to}/${nameOf(entry)}`;
    const found = await files.kind(entry);
    if (found.kind === "folder") await movedIn(files, entry, target);
    else if (
      found.kind === "file" &&
      (await files.kind(target)).kind === "missing"
    )
      await files.writePrivate(target, await files.read(entry));
  }
};

const keptOnce = async (
  files: Files,
  home: string,
  primary: string,
  name: string,
  now: number,
): Promise<void> => {
  const target = `${primary}/${name}`;
  const own = `${home}/${name}`;
  await files.createDirAll(target);
  if ((await files.kind(own)).kind === "folder")
    await movedIn(files, own, target);
  await linked(files, target, own, now);
};

type Held =
  | { readonly kind: "held"; readonly value: Record<string, unknown> | null }
  | { readonly kind: "unread"; readonly why: string };

export const objectAt = async (files: Files, path: string): Promise<Held> => {
  if ((await files.kind(path)).kind === "missing")
    return { kind: "held", value: null };
  const unread: Held = {
    kind: "unread",
    why: `${path} does not hold a JSON object`,
  };
  try {
    const parsed: unknown = JSON.parse(
      new TextDecoder().decode(await files.read(path)),
    );
    return isRecord(parsed) ? { kind: "held", value: parsed } : unread;
  } catch (error) {
    if (error instanceof SyntaxError) return unread;
    throw error;
  }
};

const mergedIn = async (
  files: Files,
  merged: Merged,
  from: string,
  home: string,
): Promise<string | null> => {
  const primary = await objectAt(files, `${from}/${merged.file}`);
  if (primary.kind === "unread") return primary.why;
  const carried = merged.keys.flatMap((key) => {
    const values = primary.value?.[key];
    return isRecord(values) ? [[key, values] as const] : [];
  });
  if (carried.length === 0) return null;
  const path = `${home}/${merged.file}`;
  const own = await objectAt(files, path);
  if (own.kind === "unread") return own.why;
  const recordAt = (key: string): Record<string, unknown> => {
    const values = own.value?.[key];
    return isRecord(values) ? values : {};
  };
  const next = {
    ...own.value,
    ...Object.fromEntries(
      carried.map(([key, values]) => [key, { ...recordAt(key), ...values }]),
    ),
  };
  if (JSON.stringify(next) !== JSON.stringify(own.value))
    await files.writePrivate(
      path,
      new TextEncoder().encode(JSON.stringify(next, null, 2)),
    );
  return null;
};

export const accountHome = (
  homes: string,
  program: ProgramName,
  name: CredentialName,
): string => `${homes}/${program}/${name}`;

export type Personal = {
  readonly primary: string;
  readonly top: string;
  readonly named: boolean;
};

export const personalHome = (
  kind: HomeKind,
  env: World["env"],
): Personal | null => {
  const declared = env.var(kind.variable);
  if (declared !== null && declared.startsWith("/"))
    return { primary: declared, top: declared, named: true };
  const personal = env.var("HOME");
  return personal === null
    ? null
    : { primary: `${personal}/${kind.under}`, top: personal, named: false };
};

export const prepareHome = async (
  kind: HomeKind,
  program: ProgramName,
  credential: Credential,
  homes: string,
  world: Pick<World, "files" | "env" | "clock">,
): Promise<Prepared> => {
  if (credential.kind !== "home") return { kind: "none" };
  const path = accountHome(homes, program, credential.name);
  const person = personalHome(kind, world.env);
  if (person === null) {
    return {
      kind: "missing",
      why: `the primary home is not set: the environment carries neither an absolute ${kind.variable} nor HOME`,
    };
  }
  const { primary, top, named } = person;
  try {
    await world.files.createDirAll(path);
    for (const name of kind.threads)
      await keptOnce(world.files, path, primary, name, world.clock.now());
    const held = new Set((await world.files.list(path)).map(nameOf));
    const shared = (await listed(world, primary)).filter(
      (entry) =>
        !held.has(nameOf(entry)) && sharedTakes(kind.unshared, nameOf(entry)),
    );
    for (const entry of shared)
      await world.files.symlink(entry, `${path}/${nameOf(entry)}`);
    const unread =
      kind.merged === null
        ? null
        : await mergedIn(world.files, kind.merged, top, path);
    if (unread !== null) return { kind: "invalid", why: unread };
  } catch (error) {
    if (error instanceof FileError)
      return {
        kind: "missing",
        why: `the account home ${path} could not be made: ${error.message}`,
      };
    throw error;
  }
  return {
    kind: "home",
    home: { variable: kind.variable, path, primary, named },
  };
};
