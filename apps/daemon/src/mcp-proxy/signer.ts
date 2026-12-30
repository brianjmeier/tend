import {
  MCP_SIGN_IN_QUESTION,
  keepsSecretsPrivate,
  type SignInStatus,
} from "../../../../packages/protocol/src/index";
import type { Handed, Signer } from "../secrets/sign-in";
import type { McpProxy } from "./index";

const HANDED: Handed = { kind: "handed" };

const failed = (why: string): SignInStatus => ({
  kind: "failed",
  why,
  said: [],
});

export const mcpServerSigner = (
  proxy: Pick<
    McpProxy,
    | "names"
    | "beginSignIn"
    | "completeSignIn"
    | "signInWaits"
    | "whenLetGo"
    | "endSignIn"
  >,
): Signer => {
  const settling = new Map<
    string,
    { readonly server: string; readonly settle: (status: SignInStatus) => void }
  >();
  const settle = (key: string, status: SignInStatus): void => {
    settling.get(key)?.settle(status);
    settling.delete(key);
  };
  return {
    called: "MCP server",
    refusal: (_named, why) => why,
    names: () => proxy.names(),
    begin: async (_slot, name) => {
      const begun = await proxy.beginSignIn(name);
      if (begun.kind === "refused") return begun;
      const { key, url } = begun.value;
      if (!keepsSecretsPrivate(url)) {
        proxy.endSignIn(key);
        return {
          kind: "refused",
          why: `The MCP server "${name}" gave a sign-in address Tend does not open.`,
        };
      }
      const settled = Promise.withResolvers<SignInStatus>();
      settling.set(key, { server: name, settle: settled.resolve });
      proxy.whenLetGo(key, (why) => settle(key, failed(why)));
      return {
        kind: "begun",
        key,
        settled: settled.promise,
        shown: `the MCP server ${name}`,
        step: { kind: "page", url, question: MCP_SIGN_IN_QUESTION },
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
      const held = settling.get(key);
      if (held === undefined) return;
      settle(
        key,
        failed(
          `The sign-in to the MCP server "${held.server}" stopped before it finished.`,
        ),
      );
    },
  };
};
