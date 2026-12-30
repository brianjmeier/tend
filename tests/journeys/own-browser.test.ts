import { expect, test } from "bun:test";
import { openOwnView } from "../../packages/world/src/real";

for (const platform of ["darwin", "linux"]) {
  test(`on ${platform}, opening a board and a journey leaves the person's Chrome alone`, () => {
    const personal = { url: "inbox" };
    class Browser {
      readonly page: { url: string };
      readonly store: Bun.WebView.ConstructorOptions["dataStore"];
      constructor({ backend, dataStore }: Bun.WebView.ConstructorOptions) {
        if (backend === "webkit" && platform !== "darwin")
          throw new Error("WebKit requires a Mac");
        this.store = dataStore;
        this.page =
          backend === "webkit" ||
          (typeof backend === "object" &&
            backend.type === "chrome" &&
            backend.url === false)
            ? { url: "about:blank" }
            : personal;
      }
      navigate(url: string) {
        this.page.url = url;
      }
    }
    const scratch = () => "/scratch/chrome";
    const existing = new Browser({ backend: "chrome" });
    const board = openOwnView(
      platform,
      Browser,
      { width: 160, height: 100 },
      undefined,
      scratch,
    );
    const journey = openOwnView(
      platform,
      Browser,
      {
        width: 1280,
        height: 800,
        console: () => {},
      },
      undefined,
      scratch,
    );
    board.navigate("preview");
    journey.navigate("journey");
    expect([existing.page.url, board.page.url, journey.page.url]).toEqual([
      "inbox",
      "preview",
      "journey",
    ]);
    expect([board.store, journey.store]).toEqual(
      platform === "darwin"
        ? [undefined, undefined]
        : [{ directory: "/scratch/chrome" }, { directory: "/scratch/chrome" }],
    );
  });
}
