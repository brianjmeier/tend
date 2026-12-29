import {
  SettingId,
  type AddKeyOn,
  type Answer,
  type ProgramName,
} from "../../../../packages/protocol/src/index";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import { CredentialName } from "../../../../packages/programs/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import type { SecretStore } from "../settings/index";
import { serially } from "../scope/serial";
import type { Models } from "./index";

const originOf = (input: string): string | null => {
  if (!input.trim()) return "https://api.anthropic.com";
  try {
    const url = new URL(input);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname === "/"
    )
      return url.origin;
  } catch {}
  return null;
};
const secretId = (tag: string) => SettingId.spelled("models." + tag);

// Secret material stays on the connected machine. The opaque tag survives
// renaming and cannot be reassigned when a connection is deleted and re-added.
export function providerKeys(
  store: SecretStore,
  models: Pick<Models, "accounts" | "addAccount" | "removeAccount">,
  programs: () => readonly ProgramEntry[],
  id: () => string,
) {
  const exclusive = serially();
  const find = (program: ProgramName, tag: string) =>
    models
      .accounts()
      .find(
        ({ account, api }) =>
          api &&
          account.program === program &&
          account.credential.kind === "tag" &&
          account.credential.name === tag,
      );
  const add = (input: Omit<AddKeyOn, "machine">): Promise<Answer> =>
    exclusive(async () => {
      const { program } = input;
      const entry = programs().find((e) => e.name === program);
      if (!entry || entry.kind !== "claude-code" || !entry.on)
        return refused(
          "invalid",
          "Choose an enabled Claude Code provider on this machine.",
        );
      const endpoint = originOf(input.endpoint);
      if (!endpoint)
        return refused(
          "invalid",
          "Enter an HTTPS origin with no path, credentials, query or fragment.",
        );
      const label = input.name.trim();
      if (!label || label.length > 64 || /[\r\n]/.test(label))
        return refused("invalid", "Name this provider in 1 to 64 characters.");
      const key = input.key.trim();
      if (!key || /[\s\0]/.test(key))
        return refused("invalid", "Enter an API key.");
      if (models.accounts().some((one) => one.api?.label === label))
        return refused("invalid", "Choose a different provider name.");
      const name = CredentialName.spelled("api." + id());
      const secret = secretId(name);
      try {
        await store.keep(secret, key);
      } catch {
        return refused(
          "invalid",
          "Could not save the API key in this machine’s secret store.",
        );
      }
      let saved = false;
      try {
        const result = await models.addAccount(
          program,
          { kind: "tag", name },
          { label, endpoint, executable: entry.executable },
        );
        saved = result.kind === "done";
        return result;
      } finally {
        if (!saved) await store.remove(secret);
      }
    });
  const remove = (program: ProgramName, tag: string): Promise<Answer> =>
    exclusive(async () => {
      const held = find(program, tag);
      if (!held)
        return refused("invalid", "That API provider no longer exists.");
      try {
        await store.remove(secretId(tag));
      } catch {
        return refused(
          "invalid",
          "Could not remove this provider’s key from the machine.",
        );
      }
      return models.removeAccount(held.account);
    });
  const read = async (entry: ProgramEntry, name: CredentialName) => {
    const api = find(entry.name, name)?.api;
    if (
      !api ||
      entry.kind !== "claude-code" ||
      api.executable !== entry.executable ||
      !entry.on ||
      originOf(api.endpoint) !== api.endpoint
    )
      return null;
    const key = await store.read(secretId(name)).catch(() => null);
    return key ? { key, endpoint: api.endpoint } : null;
  };
  return {
    add,
    remove,
    read,
    has: (program: ProgramName, name: string) => !!find(program, name),
    label: (program: ProgramName, tag: string) =>
      find(program, tag)?.api?.label ?? null,
  };
}
