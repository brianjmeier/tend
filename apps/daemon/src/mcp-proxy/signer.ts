import {
  opensAsSignIn,
  type SignInStatus,
} from "../../../../packages/protocol/src/index";
import type { Handed, Signer } from "../secrets/sign-in";
import type { McpProxy } from "./index";

export const LANDED_QUESTION =
  "The full address your browser landed on after you approved, even if that page did not load";

const HANDED: Handed = { kind: "handed" };

const failed = (why: string): SignInStatus => ({
  kind: "failed",
  why,
  said: [],
});

export const mcpServerSigner = (
  proxy: Pick<
    McpProxy,
    "names" | "beginSignIn" | "completeSignIn" | "signInWaits" | "endSignIn"
  >,
): Signer => {
  const settling = new Map<string, (status: SignInStatus) => void>();
  const settle = (key: string, status: SignInStatus): void => {
    settling.get(key)?.(status);
    settling.delete(key);
  };
  return {
    called: "MCP server",
    names: () => proxy.names(),
    begin: async (_tendy, name) => {
      const begun = await proxy.beginSignIn(name);
      if (begun.kind === "refused") return begun;
      const { key, url } = begun.value;
      if (!opensAsSignIn(url)) {
        proxy.endSignIn(key);
        return {
          kind: "refused",
          why: "it gave a sign-in address Tend does not open",
        };
      }
      const settled = Promise.withResolvers<SignInStatus>();
      settling.set(key, settled.resolve);
      return {
        kind: "begun",
        key,
        url,
        settled: settled.promise,
        shown: `the MCP server ${name}`,
        question: LANDED_QUESTION,
      };
    },
    complete: async (key, landing) => {
      const done = await proxy.completeSignIn(key, landing);
      if (done.kind === "answered") {
        settle(key, { kind: "signedIn" });
        return HANDED;
      }
      if (proxy.signInWaits(key)) return done;
      settle(key, failed(done.why));
      return HANDED;
    },
    cancel: async (key) => {
      proxy.endSignIn(key);
      settle(key, failed("The sign-in stopped before it finished."));
    },
  };
};
