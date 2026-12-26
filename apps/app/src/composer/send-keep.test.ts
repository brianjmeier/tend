import { expect, test } from "bun:test";

import { UploadId } from "../../../../packages/protocol/src/index";
import { sendKeepIn } from "./send-keep";

test("a browser that cannot keep a file is not asked again for each of its pieces", async () => {
  let opened = 0;
  const said: string[] = [];
  const keep = sendKeepIn(
    {
      open: () => {
        opened += 1;
        throw new Error("the disk is full");
      },
    } as unknown as IDBFactory,
    {} as LockManager,
    (why) => said.push(why),
  );
  await keep.keep(
    UploadId.spelled("film"),
    new Blob([new Uint8Array(3_000_000)]),
  );
  expect([opened, said.length]).toEqual([1, 1]);
});
