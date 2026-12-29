import { expect, test } from "bun:test";
import { builtPage, onPage, WINDOW } from "../test-support/app-page";

test("a welcome without an agent names programs to install and Try again offers the newly installed choices", async () => {
  const page = await builtPage("./welcome-page.tsx");
  await onPage(page, "", WINDOW, async (view) => {
    await view.click("[data-welcome=hello] button");
    const status = await view.evaluate(`(async () => {
      while (!document.querySelector("[data-welcome=brain] button")) await new Promise(requestAnimationFrame);
      return document.querySelector("[role=status]").innerText;
    })()`);
    expect(status).toContain("Claude Code, Pi or OpenCode");
    expect(status).toContain("Install one");
    expect(status).toContain("Try again");
    await view.click("[data-welcome=brain] button:first-child");
    expect(
      await view.evaluate(`(async () => {
      while (!document.querySelector("fieldset button")) await new Promise(requestAnimationFrame);
      return [...document.querySelectorAll("fieldset button")].map(button => button.innerText);
    })()`),
    ).toEqual(["Pi", "Claude Code"]);
  });
});
