import type {
  Call,
  Refused,
  Waits,
} from "../../../../packages/client/src/index";
import type {
  Answer,
  Json,
  ListedSetting,
  Setting,
  SettingId,
} from "../../../../packages/protocol/src/index";
import { changeAnswerOf, settingsAnswerOf } from "../answers";
import type { Confirmed } from "../kit/confirm";
import type { Notice } from "../kit/refusal";
import { savedNoticeOf } from "../outcome";
import type { AsksFirst } from "./asked-change";
import type { Edit, Edits } from "./edits";
import {
  useHeld,
  type SecretCalls,
  type SettingsSource,
  type SettingsStore,
} from "./readers";

export type Listing =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly listed: readonly ListedSetting[] }
  | { readonly kind: "refused"; readonly why: string };

export type ReadListing = () => Promise<
  readonly ListedSetting[] | Refused | Waits
>;

export type WriteSetting = (
  id: SettingId,
  value: Json | null,
  was: Json,
) => Promise<Answer | Refused | Waits>;

export type Written =
  | Edit
  | { readonly kind: "confirmed"; readonly edit: Edit; readonly by: Confirmed };

export type SaveResult =
  | { readonly kind: "saved" | "cancelled" }
  | { readonly kind: "notice"; readonly notice: Notice };

export type DeclaredState = {
  readonly listing: Listing;
  readonly again: string | null;
  readonly edits: Edits;
  readonly notes: ReadonlyMap<SettingId, Notice>;
  readonly write: (
    setting: Setting,
    written: Written,
  ) => Promise<Notice | null>;
  readonly save: (setting: Setting, value: Json) => Promise<Notice | null>;
  readonly saveResult: (setting: Setting, value: Json) => Promise<SaveResult>;
  readonly replaceSecret: (setting: Setting, value: string) => Promise<boolean>;
  readonly removeSecret: (setting: Setting, by: Confirmed) => Promise<boolean>;
  readonly refuse: (setting: Setting, why: string) => void;
  readonly unsay: (setting: Setting) => void;
};

export const secretCallsOf = (call: Call): SecretCalls => ({
  keep: async (id, value) =>
    savedNoticeOf(await call("settings.secret", { id, value })),
  remove: async (id) =>
    savedNoticeOf(await call("settings.removeSecret", { id })),
});

export const useDeclared = (
  store: SettingsStore,
  secrets: SecretCalls,
  writeSetting: WriteSetting,
  name: string,
  readListing: ReadListing,
  asks: AsksFirst,
): DeclaredState => {
  const source: SettingsSource = {
    key: `on ${name}`,
    name,
    around: [],
    read: async () => settingsAnswerOf(await readListing()),
    change: async ({ id, value, was }) =>
      changeAnswerOf(await writeSetting(id, value, was)),
  };
  return useHeld(store, source, readListing, secrets, asks);
};

export const only = (
  state: DeclaredState,
  keeps: (listed: ListedSetting) => boolean,
): DeclaredState =>
  state.listing.kind === "read"
    ? {
        ...state,
        listing: { kind: "read", listed: state.listing.listed.filter(keeps) },
      }
    : state;
