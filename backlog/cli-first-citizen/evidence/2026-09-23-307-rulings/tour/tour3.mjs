import { helpers } from "./lib.mjs"
/* 05 branching from an earlier message: the person's second message offers "Fork from here"; the branch opens as its own conversation on the same program. */
export default async ({ page, shot, log, phone }) => {
  const h = helpers({ page, phone, log })
  await h.open("Branch tour")
  const bubble = page.getByText("second question", { exact: true }).first()
  await bubble.scrollIntoViewIfNeeded()
  if (phone) await bubble.tap(); else await bubble.hover()
  await page.waitForTimeout(600)
  const fork = page.getByRole("button", { name: "Fork from here" })
  log("fork buttons", await fork.count())
  await shot("05-branch-offer")
  const visible = []
  for (const b of await fork.all()) visible.push(await b.isVisible())
  log("visible", JSON.stringify(visible))
  const button = fork.nth(1)
  if (phone && !(await button.isVisible())) log("phone: the fork press is not visible after a tap")
  await button.click({ force: true })
  await page.waitForTimeout(3000)
  await shot("05-branch-after-press")
  log("after press, still on:", JSON.stringify(await h.facts()))
  await h.open("Branch tour (fork)", { last: true })
  await shot("05-branch-opened")
  log("fork draft:", await page.getByPlaceholder(/^(Message…|Answer, or steer…)$/).first().inputValue())
  log((await page.locator("body").innerText()).slice(-400).replace(/\n/g, " | "))
}
