import { run, textOf } from "./program";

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
  await textOf([
    ...["security", "set-key-partition-list"],
    ...["-S", "apple-tool:,apple:,codesign:", "-s", "-k", password, keychain],
  ]);
  await run(["security", "list-keychains", "-d", "user", "-s", keychain]);
};
