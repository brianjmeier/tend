import type { SettingId } from "../../../../packages/protocol/src/index";
import type { SecretStore } from "./index";

export const fakeSecretStore = (): SecretStore => {
  const kept = new Map<SettingId, string>();
  return {
    read: async (id) => kept.get(id) ?? null,
    keep: async (id, value) => {
      kept.set(id, value);
    },
    remove: async (id) => {
      kept.delete(id);
    },
  };
};
