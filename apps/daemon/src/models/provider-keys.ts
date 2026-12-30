import {
  SettingId,
  credentialOf,
  type AddKeyOn,
  type Answer,
  type ProgramName,
} from "../../../../packages/protocol/src/index";
import type { Adapters } from "../../../../packages/programs/src/adapters";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import {
  keyNameOf,
  CredentialName,
} from "../../../../packages/programs/src/index";
import { refused } from "../../../../packages/tend/src/answers";
import type { SecretStore } from "../settings/index";
import { serially } from "../scope/serial";
import type { Models } from "./index";

const keyNamed = (id: string): CredentialName => {
  const credential = credentialOf({ kind: "key", id });
  return CredentialName.spelled(
    credential.kind === "own" ? "" : credential.name,
  );
};

const secretId = (tag: string) => SettingId.spelled("models." + tag);

export function providerKeys(
  adapters: Adapters,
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
          keyNameOf(account.credential) === tag,
      );
  const add = (input: Omit<AddKeyOn, "machine">): Promise<Answer> =>
    exclusive(async () => {
      const { program } = input;
      const entry = programs().find((e) => e.name === program);
      const keys = entry ? adapters[entry.kind].auth.keys : null;
      if (!entry?.on || keys === null)
        return refused(
          "invalid",
          "Choose a program on this machine that is on and takes API keys.",
        );
      const given = keys.endpoint(input.endpoint);
      if (given.kind === "none") return refused("invalid", given.why);
      const { endpoint } = given;
      const label = input.name.trim();
      if (!label || label.length > 64 || /[\r\n]/.test(label))
        return refused("invalid", "Name this provider in 1 to 64 characters.");
      const key = input.key.trim();
      if (!key || /[\s\0]/.test(key))
        return refused("invalid", "Enter an API key.");
      if (models.accounts().some((one) => one.api?.label === label))
        return refused("invalid", "Choose a different provider name.");
      const name = keyNamed(id());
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
    const { keys } = adapters[entry.kind].auth;
    if (!api || !keys || !entry.on || api.executable !== entry.executable)
      return null;
    const now = keys.endpoint(api.endpoint);
    if (now.kind === "none" || now.endpoint !== api.endpoint) return null;
    const key = await store.read(secretId(name)).catch(() => null);
    return key ? { key, endpoint: api.endpoint } : null;
  };
  return {
    add,
    remove,
    read,
    has: (program: ProgramName, name: string) => !!find(program, name),
    label: (program: ProgramName, id: string) =>
      find(program, keyNamed(id))?.api?.label ?? null,
  };
}
