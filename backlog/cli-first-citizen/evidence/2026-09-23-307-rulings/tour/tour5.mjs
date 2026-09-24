import { execSync } from "node:child_process"
import { helpers } from "./lib.mjs"
/* 07 a pi conversation moved into "Claude desk" (whose agent is Claude Code) keeps pi; then Tend restarts and the
   conversation is revived on its own program, and answers. MOVE=<conversation name>; MODE=flow|look. */
export default async ({ page, shot, log, phone, rpc }) => {
  const h = helpers({ page, phone, log })
  const name = process.env.MOVE
  if (process.env.MODE === "look") {
    await h.open(name); await shot("07-moved-look"); log("look", JSON.stringify(await h.facts())); await h.line(shot, "07-moved-look-zoom")
    if (process.env.DESK_NEW) { await h.open(process.env.DESK_NEW); await shot("07-desk-new-conversation"); log("desk new", JSON.stringify(await h.facts())) }
    return
  }
  await h.open(name)
  await shot("07-move-before")
  log("before", JSON.stringify(await h.facts()))
  await page.getByRole("button", { name: /More|⋯|Session menu/ }).first().click()
  await page.waitForTimeout(700)
  await shot("07-move-verbs")
  await page.getByRole("menuitem", { name: /Move to/ }).click(); await page.waitForTimeout(700)
  await shot("07-move-destinations")
  if (phone && (await page.getByRole("menuitem", { name: "Claude desk" }).count()) === 0) {
    /* The phone's sheet closes on Move to… without listing the contexts (the menu code is unchanged by #307);
       the move is sent with the same verb the desktop's menu sends. */
    log("phone: Move to… listed nothing; sessions.move sent:", JSON.stringify(await rpc("sessions.move", { id: process.env.MOVE_ID, contextId: "claude-desk" })))
  } else await page.getByRole("menuitem", { name: "Claude desk" }).click()
  await page.waitForTimeout(3500)
  await shot("07-moved")
  log("moved", JSON.stringify(await h.facts()))
  log("restart:", execSync("/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad/k7/restart.sh").toString().trim())
  await page.waitForTimeout(2500)
  await shot("07-restarting", { wait: 0 })
  await page.waitForTimeout(8000)
  /* An open conversation does not paint replies after a daemon restart until the page reloads — the same on
     main c81663e3 (findings/), so the person reopens the page here. */
  await page.reload({ waitUntil: "load" }); await page.waitForTimeout(3000)
  await h.open(name)
  await shot("07-revived")
  log("revived", JSON.stringify(await h.facts()))
  await h.send("are you still pi?")
  await page.getByText("You said: are you still pi?").first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(1500)
  await shot("07-revived-answered")
  log("answered", JSON.stringify(await h.facts()))
}
