import { expect, test } from "bun:test";
import { dataLinesOf } from "./compose-harness";

test("a split UTF-8 character survives and complete lines arrive before a truncated final line is refused", async () => {
  const bytes = new TextEncoder().encode("·\nnext\nunfinished");
  const lines = dataLinesOf(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 1));
        controller.enqueue(bytes.slice(1));
        controller.close();
      },
    }),
  );
  try {
    expect(await lines.next()).toBe("·");
    expect(await lines.next()).toBe("next");
    await expect(lines.next()).rejects.toThrow("data stream ended");
  } finally {
    await lines.close();
  }
});
