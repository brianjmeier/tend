import { describe, expect, test } from "bun:test";

import { done } from "tend";
import { garden } from "tend/testing";

describe("a declaration holds no state", () => {
  const evaluate = async (
    again: string,
  ): Promise<{
    readonly toolkit: typeof import("./testing/fixture-toolkit").default;
    readonly role: typeof import("./testing/fixture-role").default;
  }> => ({
    toolkit: (await import(`./testing/fixture-toolkit.ts?${again}`)).default,
    role: (await import(`./testing/fixture-role.ts?${again}`)).default,
  });

  test("a second evaluation of the same declaration is interchangeable with the first for every call", async () => {
    const first = await evaluate("first");
    const second = await evaluate("second");
    expect(first.toolkit).not.toBe(second.toolkit);
    const play = async (loaded: typeof first): Promise<unknown> => {
      const planted = garden({
        toolkits: [loaded.toolkit],
        roles: [loaded.role],
      });
      const tend = planted.wear("builder");
      const answers = [
        await tend.call("databases.lease", {}),
        await tend.call("databases.held", {}),
        await tend.call("databases.release", {}),
      ];
      await tend.call("databases.lease", {});
      const looks = await planted.advance(3_600_000);
      return {
        answers,
        looks,
        acts: await planted.acted(),
        record: planted.record(),
      };
    };
    expect(await play(second)).toEqual(await play(first));
  });

  test("state written through the first evaluation is read through the second, as when the daemon swaps a file's code", async () => {
    const first = await evaluate("before");
    const second = await evaluate("after");
    const planted = garden({ toolkits: [first.toolkit], roles: [first.role] });
    const builder = planted.wear("builder");
    await builder.call("databases.lease", {});
    planted.swap({ kind: "toolkit", toolkit: second.toolkit });
    planted.swap({ kind: "role", role: second.role });
    expect(await builder.call("databases.held", {})).toEqual(
      done("database", "db-1"),
    );
  });
});
