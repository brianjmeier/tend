import type { UpdateManifest } from "../../../packages/protocol/src/index";
import {
  folderOf,
  nameOf,
  outputWords,
  succeeded,
  type Files,
  type Processes,
} from "../../../packages/world/src/index";
import { minisignPublicKey, verifyMinisign } from "./minisign";
import { Refusal, type Pairs, type Releaser } from "./run";

/** The update a window downloads: one signed archive of the app, and the manifest that offers it. */

export const MANIFEST_NAME = "latest.json";

export const STAGE = ".cache/tend/publish";

export const SIGNING_VARIABLES = [
  "TAURI_SIGNING_PRIVATE_KEY",
  "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
] as const;

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

export const updaterAsset = (version: string): string =>
  `Tend-${version}-macos-arm64.app.tar.gz`;

export const isSigning = (name: string): boolean =>
  SIGNING_VARIABLES.some((one) => one === name);

export const signingIn = (env: Pairs): Pairs | null => {
  const named = new Map(env);
  const key = named.get(SIGNING_VARIABLES[0]);
  const password = named.get(SIGNING_VARIABLES[1]);
  if (
    key === undefined ||
    key === "" ||
    password === undefined ||
    password === ""
  )
    return null;
  return [
    [SIGNING_VARIABLES[0], key],
    [SIGNING_VARIABLES[1], password],
  ];
};

export type Artifact = { readonly tarball: string; readonly signature: string };

export const artifactOf = async (
  {
    files,
    processes,
  }: { readonly files: Files; readonly processes: Processes },
  releaser: Releaser,
  app: string,
  version: string,
  signing: Pairs,
  publicKey: string,
): Promise<Artifact> => {
  const { repo, tools } = releaser;
  const ran = (program: string, args: readonly string[], env: Pairs) =>
    processes.run(
      { program, args, cwd: repo, env, stdin: new Uint8Array() },
      null,
    );
  const stage = `${repo}/${STAGE}/${version}`;
  await files.remove(stage);
  await files.createDirAll(stage);
  const name = nameOf(app);
  const tarball = `${stage}/${updaterAsset(version)}`;
  const packed = await ran(
    tools.tar,
    ["-czf", tarball, ...tools.tarFlags, "-C", folderOf(app), name],
    releaser.env,
  );
  if (!succeeded(packed))
    throw new Refusal(`${name} could not be packed: ${outputWords(packed)}`);
  const signed = await ran(
    releaser.bun,
    [tools.tauri, "signer", "sign", tarball],
    [...releaser.env, ...signing],
  );
  if (!succeeded(signed))
    throw new Refusal(`${tarball} was not signed: ${outputWords(signed)}`);
  const tarballs = (await files.list(stage)).filter((path) =>
    path.endsWith(".app.tar.gz"),
  );
  if (tarballs.length !== 1)
    throw new Refusal(
      `Expected one .app.tar.gz in ${stage}; found ${tarballs.length}`,
    );
  const signature = await files.read(`${tarball}.sig`).then(
    (bytes) => new TextDecoder().decode(bytes).trim(),
    () => "",
  );
  if (signature === "")
    throw new Refusal(
      `${tarball}.sig is missing; the build signed no update artifact`,
    );
  const key = minisignPublicKey(publicKey);
  if (
    key === null ||
    !verifyMinisign(await files.read(tarball), signature, key)
  )
    throw new Refusal(
      "The archive does not verify against the production updater key.",
    );
  return { tarball, signature };
};

export const placed = async (
  files: Files,
  folder: string,
  artifact: Artifact,
  manifest: UpdateManifest,
): Promise<void> => {
  const asset = nameOf(artifact.tarball);
  await files.createDirAll(folder);
  await files.writeAtomic(
    `${folder}/${asset}`,
    await files.read(artifact.tarball),
  );
  await files.writeAtomic(
    `${folder}/${asset}.sig`,
    encoded(`${artifact.signature}\n`),
  );
  await files.writeAtomic(
    `${folder}/${MANIFEST_NAME}`,
    encoded(`${JSON.stringify(manifest, null, 2)}\n`),
  );
};
