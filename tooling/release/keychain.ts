import { run, textOf } from "./program";

/** Load one signing identity into a keychain of its own, which only Apple's signing tools may use. */
export const identityInto = async (
  keychain: string,
  identity: { readonly file: string; readonly password: string },
): Promise<void> => {
  const password = await textOf(["openssl", "rand", "-hex", "32"]);
  await run(["security", "create-keychain", "-p", password, keychain]);
  await run(["security", "set-keychain-settings", "-lut", "7200", keychain]);
  await run(["security", "unlock-keychain", "-p", password, keychain]);
  await run([
    ...["security", "import", identity.file, "-k", keychain],
    ...["-P", identity.password, "-T", "/usr/bin/codesign"],
  ]);
  // It lists what the keychain holds, which is nobody's business in a log.
  await textOf([
    ...["security", "set-key-partition-list"],
    ...["-S", "apple-tool:,apple:,codesign:", "-s", "-k", password, keychain],
  ]);
  await run(["security", "list-keychains", "-d", "user", "-s", keychain]);
};
