/** Stopped-service file custody for first phone activation of an inert managed
 * installation. A pre-existing phone publication is never claimed as ours. */

export const managedPhoneFilesCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly action: "prepare" | "restore"
  readonly gateway: string
  readonly relay: string
  readonly credential: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => {
  if (!/^\/[A-Za-z0-9_./-]{1,1023}$/.test(input.stateDirectory) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid) ||
      input.gateway.length > 1024 * 1024 || input.relay.length > 4096 ||
      input.credential.length > 4096) {
    throw new Error("The managed phone file custody was refused.")
  }
  return {
    argv: [input.runtimePath, "--eval", String.raw`
const { lstat, open, readFile, unlink } = await import("node:fs/promises");
const [root, uidText, action] = process.argv.slice(-3);
const uid = Number(uidText);
const refuse = () => { throw new Error("The managed phone file custody was refused.") };
const exact = (value, names) => value && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
const reader = Bun.stdin.stream().getReader(); let size = 0; const chunks = [];
for (;;) { const { value, done } = await reader.read(); if (done) break;
  size += value.length; if (size > 1056768) refuse(); chunks.push(value); }
const expected = JSON.parse(Buffer.concat(chunks).toString("utf8"));
if (!exact(expected, ["gateway", "relay", "credential"]) ||
    typeof expected.gateway !== "string" || typeof expected.relay !== "string" ||
    typeof expected.credential !== "string") refuse();
const directory = await lstat(root);
if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== uid ||
    (directory.mode & 511) !== 448) refuse();
const paths = ["gateway.json", "relay.url", "machine-endpoint-v1.json"].map(name => root + "/" + name);
const observed = [];
for (let index = 0; index < paths.length; index++) {
  let stat; try { stat = await lstat(paths[index]) } catch (error) {
    if (error.code !== "ENOENT") throw error; observed.push(undefined); continue;
  }
  if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== uid ||
      (stat.mode & 511) !== 384 || stat.nlink !== 1 || stat.size > 1048576) refuse();
  const handle = await open(paths[index], "r"); let bytes;
  try { const opened = await handle.stat();
    if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size ||
        opened.mtimeMs !== stat.mtimeMs || opened.ctimeMs !== stat.ctimeMs) refuse();
    bytes = await handle.readFile();
    const after = await handle.stat();
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) refuse();
  } finally { await handle.close(); }
  observed.push({ stat, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) });
}
if (action === "prepare") {
  if (observed.some(value => value !== undefined)) refuse();
  process.stdout.write("managed-phone-inert-v1\n");
} else if (action === "restore") {
  const values = [expected.gateway, expected.relay, expected.credential];
  for (let index = 0; index < observed.length; index++) {
    const entry = observed[index]; if (entry === undefined) continue;
    if (index !== 0 && entry.text !== values[index]) refuse();
    if (index === 0 && entry.text !== expected.gateway) {
      const published = JSON.parse(entry.text);
      const wanted = JSON.parse(expected.gateway);
      if (!exact(published, ["enabled", "port", "devices", "grantRevision", "seal"]) ||
          JSON.stringify({ enabled: published.enabled, port: published.port,
            devices: published.devices, grantRevision: published.grantRevision }) !== JSON.stringify(wanted)) refuse();
      const seal = published.seal;
      if (!exact(seal, ["privateJwk", "publicJwk"]) ||
          seal.privateJwk.x !== seal.publicJwk.x || seal.privateJwk.y !== seal.publicJwk.y ||
          "d" in seal.publicJwk) refuse();
      await crypto.subtle.importKey("jwk", seal.privateJwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
      await crypto.subtle.importKey("jwk", seal.publicJwk, { name: "ECDH", namedCurve: "P-256" }, false, []);
    }
  }
  // The service is stopped by the caller. Retire the carrier credential first.
  for (const index of [2, 1, 0]) {
    const entry = observed[index]; if (entry === undefined) continue;
    const now = await lstat(paths[index]);
    if (now.dev !== entry.stat.dev || now.ino !== entry.stat.ino || now.size !== entry.stat.size ||
        now.mtimeMs !== entry.stat.mtimeMs || now.ctimeMs !== entry.stat.ctimeMs) refuse();
    await unlink(paths[index]);
  }
  const directoryHandle = await open(root, "r");
  try { await directoryHandle.sync() } finally { await directoryHandle.close() }
  process.stdout.write("managed-phone-inert-v1\n");
} else refuse();
`, input.stateDirectory, input.ownerUid, input.action],
    stdin: JSON.stringify({ gateway: input.gateway, relay: input.relay, credential: input.credential }),
  }
}
