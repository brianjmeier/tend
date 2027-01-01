import type { TendyId } from "../../../../packages/protocol/src/index";
import {
  alertsCalling,
  alertsKnown,
} from "../../../../packages/view/src/calls";
import { distinctMaps } from "../../../../packages/view/src/asks";
import type { Data } from "../../../../packages/view/src/index";

type Notify = (from: TendyId, needed: () => boolean) => Promise<void>;

export const localAlerts = () => {
  let previous: Data | null = null;
  let notify: Notify | null = null;
  return {
    whenAway: (send: Notify) => {
      notify = send;
      return () => {
        notify = null;
      };
    },
    read: (data: Data) => {
      const before = previous;
      previous = data;
      const send = notify;
      if (before === null || send === null) return;
      const known = new Set(alertsKnown(before));
      const fresh = alertsCalling(data).filter((one) => !known.has(one.key));
      for (const { key, from } of distinctMaps(fresh, (one) => one.card)) {
        const needed = () =>
          notify === send &&
          previous !== null &&
          alertsCalling(previous).some((one) => one.key === key);
        void send(from, needed).catch(() => {});
      }
    },
  };
};
