/**
 * PR #289 evidence: the board's HTML pages and comments, captured from the
 * visual harness (no daemon). Run against `bun run dev` on port 5189:
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers TEND_CHROMIUM=/opt/pw-browsers/chromium-1194/chrome-linux/chrome \
 *     node backlog/board/evidence/2026-09-23-pr289/capture.mjs [base] [out]
 *
 * Every scene is scripted the way a hand would do it — the mouse's wheel and
 * drag on the desk, a pencil (CDP pen pointer events) and a finger on the
 * iPad, a finger on the phone — and each one is a screenshot and a short
 * video (recordVideo).
 *
 * WHAT THIS DOES NOT SHOW: every scene runs in Chromium. The "iPad" and
 * "phone" scenes are Chromium at those viewports with CDP touch and pen
 * input, not WebKit — this box has no WebKit build. The page is an iframe
 * inside an SVG <foreignObject> under the camera's viewBox, and its pointer
 * mapping reads getBoundingClientRect() against clientWidth; WebKit places
 * and hit-tests composited content in a foreignObject differently from
 * Chromium. The Pencil pick, the finger composer and the drag-move on iPad
 * Safari stay UNVERIFIED until they are run on an iPad (or Playwright's
 * WebKit with its touchscreen; it has no pen input) and checked there.
 */

import { mkdir, readdir, rename, stat, unlink } from "node:fs/promises"
import { join } from "node:path"
import { chromium } from "playwright"

const [base = "http://127.0.0.1:5189", out = new URL("./", import.meta.url).pathname] = process.argv.slice(2)
await mkdir(out, { recursive: true })
const executablePath = process.env.TEND_CHROMIUM
const browser = await chromium.launch(executablePath === undefined || executablePath === "" ? {} : { executablePath })
const SESSION = "w-extract"
const BOARD = "review"

const pause = (page, ms = 350) => page.waitForTimeout(ms)
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`), animations: "disabled" })
const center = async (locator) => {
  const box = await locator.boundingBox()
  if (box === null) throw new Error(`${locator} has no box`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box }
}
const openScene = async (context, url, videoName) => {
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(url, { waitUntil: "networkidle" })
  await page.evaluate(() => document.fonts.ready)
  await pause(page, 500)
  return {
    page,
    errors,
    close: async () => {
      const video = page.video()
      await page.close()
      if (video !== null) {
        const path = await video.path()
        await rename(path, join(out, `${videoName}.webm`))
      }
      if (errors.length > 0) console.log(`  page errors (${videoName}):`, errors.slice(0, 3))
    },
  }
}
/** The sheet takes the whole pane (the divider dragged to the edge), as
 *  a person reviewing a page would have it. */
const widenSheet = async (page) => {
  const split = page.locator("[data-sheet-split]")
  const handle = page.getByRole("separator", { name: "Sheet divider" })
  const box = await handle.boundingBox()
  const bounds = await split.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width - 2, y, { steps: 12 })
  await page.mouse.up()
  await page.getByRole("button", { name: "Show chat", exact: true }).waitFor()
  await pause(page, 400)
}
const agentReply = (page, comment, body) =>
  page.evaluate(([session, board, comment, body]) => window.tendVisual.agentHand.reply({ session, board, comment, body }), [SESSION, BOARD, comment, body])

/* ——— the desk: a mouse, 1440×1000, the sheet wide beside a 300px chat ——— */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, recordVideo: { dir: out, size: { width: 960, height: 667 } } })
  const scene = await openScene(context, `${base}/visual.html?state=html-comments-fresh&layout=s2boardwide`, "desktop-flow")
  const { page } = scene
  const frame = page.frameLocator("iframe[title='HTML landing']")
  const pageBox = () => page.locator("[data-shape='landing'] foreignObject").boundingBox()
  await widenSheet(page)
  await shot(page, "01-desktop-board")

  /* D4: the wheel over the page scrolls it inside its box; hover styles show. */
  const step2 = await center(frame.locator("#step-2"))
  await page.mouse.move(step2.x, step2.y)
  await pause(page)
  await page.mouse.wheel(0, 260)
  await pause(page, 250)
  await page.mouse.wheel(0, 260)
  await pause(page, 500)
  const scrolled = await frame.locator("html").evaluate((root) => root.ownerDocument.scrollingElement.scrollTop)
  console.log("  page scrolled inside its box by", scrolled)
  await shot(page, "02-desktop-html-scrolled")

  /* D4: under Select, a drag anywhere on the page moves the box. */
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Select" }).click()
  await pause(page, 200)
  const before = await pageBox()
  const grab = await center(frame.locator("#why"))
  await page.mouse.move(grab.x, grab.y)
  await page.mouse.down()
  await page.mouse.move(grab.x + 30, grab.y + 20, { steps: 4 })
  await page.mouse.move(grab.x + 60, grab.y + 40, { steps: 8 })
  await pause(page, 200)
  await page.mouse.up()
  await pause(page, 500)
  const after = await pageBox()
  console.log("  page moved by", Math.round(after.x - before.x), Math.round(after.y - before.y))
  await shot(page, "03-desktop-html-moved")
  /* And back. */
  await page.mouse.move(grab.x + 60, grab.y + 40)
  await page.mouse.down()
  await page.mouse.move(grab.x, grab.y, { steps: 8 })
  await page.mouse.up()
  await pause(page, 400)
  /* Scroll the page back to its top for the comment on the headline. */
  await page.mouse.move(step2.x, step2.y)
  await page.mouse.wheel(0, -800)
  await pause(page, 400)

  /* D3: the Comment tool from the strip (N); the panel opens beside. */
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Comment" }).click()
  await pause(page, 400)
  await shot(page, "04-desktop-comment-tool")

  /* A comment on an element: hover highlights, a click picks; the pin
     stands at the point pressed (the headline's left third), the composer
     beside the headline, never over it. */
  const headline = await center(frame.locator("#headline"))
  await page.mouse.move(headline.x - 60, headline.y)
  await pause(page, 500)
  await shot(page, "05-desktop-element-hover")
  await page.mouse.click(headline.x - 60, headline.y)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await page.getByRole("textbox", { name: "Comment" }).fill("Make this heading shorter — five words at most.")
  await pause(page, 400)
  const coming = await page.locator("[data-comment-pin='new']").boundingBox()
  const composer = await page.getByRole("dialog", { name: "New comment" }).boundingBox()
  console.log("  new pin at", Math.round(coming.x), Math.round(coming.y), "pressed at", Math.round(headline.x - 60), Math.round(headline.y), "composer at", Math.round(composer.x), Math.round(composer.y))
  await shot(page, "06-desktop-composer-element")
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.locator("[data-comment-pin]:not([data-provisional])").first().waitFor()
  await pause(page, 400)

  /* A comment on a plain shape. */
  const calm = await center(page.locator("[data-shape='calm']"))
  await page.mouse.click(calm.x - 30, calm.y + 10)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await page.getByRole("textbox", { name: "Comment" }).fill("Rename this to Parse — it feeds the page.")
  await pause(page, 300)
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.locator("[data-comment-pin]").nth(1).waitFor()
  await pause(page, 500)
  await shot(page, "07-desktop-two-drafts")

  /* Send: one message, both pins turn sent. */
  await page.getByRole("button", { name: "Send comments (2)" }).click()
  await page.getByRole("status").filter({ hasText: "Sent 2" }).waitFor()
  await pause(page, 500)
  await shot(page, "08-desktop-sent")

  /* The agent replies (as `board.comments.reply` would land): the pin threads it. */
  const first = await page.locator("[data-comment-pin]").first().getAttribute("data-comment-pin")
  await agentReply(page, first, "Shortened to “Ideas need room.” — five words. Keep the kicker?")
  await pause(page, 500)
  await page.locator("[data-comment-pin]").first().click()
  await page.getByRole("dialog", { name: "Comment 1" }).waitFor()
  await pause(page, 500)
  await shot(page, "09-desktop-thread-reply")

  /* Resolve: the pin goes behind the filter; the switch brings it back. */
  await page.getByRole("button", { name: "Resolve", exact: true }).click()
  await page.getByRole("dialog", { name: "Comment 1" }).getByRole("button", { name: "Reopen", exact: true }).waitFor()
  await pause(page, 400)
  await page.getByRole("button", { name: "Close comment", exact: true }).click()
  await pause(page, 400)
  await shot(page, "10-desktop-resolved-hidden")
  await page.getByRole("switch", { name: "Show resolved" }).click()
  await pause(page, 500)
  await shot(page, "11-desktop-show-resolved")

  /* Leaving the tool (Esc, or the panel's close): the pins stay under Select. */
  await page.getByRole("button", { name: "Close comments" }).click()
  await pause(page, 500)
  await shot(page, "12-desktop-pins-under-select")
  await pause(page, 600)
  await scene.close()
  await context.close()
}

/* ——— the desk's board beside its chat: a sheet too narrow for the band ——— */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 })
  const scene = await openScene(context, `${base}/visual.html?state=html-comments&layout=s2board`, "desktop-narrow")
  const { page } = scene
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Comment" }).click()
  await page.locator("[data-comment-bar]").waitFor()
  await pause(page, 300)
  await shot(page, "12b-desktop-narrow-bar")
  /* The list opens where the bar stood, inside the sheet — never over the
     chat or the sidebar. */
  await page.getByRole("button", { name: "Comment list" }).click()
  const panel = page.getByRole("complementary", { name: "Board comments" })
  await panel.waitFor()
  await pause(page, 400)
  const sheet = await page.locator("[data-sheet]").boundingBox()
  const list = await panel.boundingBox()
  const inside = list.x >= sheet.x && list.x + list.width <= sheet.x + sheet.width && list.y + list.height <= sheet.y + sheet.height
  console.log("  narrow desk: sheet x", Math.round(sheet.x), "to", Math.round(sheet.x + sheet.width), "— list x", Math.round(list.x), "to", Math.round(list.x + list.width), "y", Math.round(list.y), "to", Math.round(list.y + list.height), inside ? "(inside the sheet)" : "(OVER THE CHAT)")
  await shot(page, "12c-desktop-narrow-list")
  await scene.close()
  await context.close()
}

/* ——— the desk in the dark: the seeded board and a thread ——— */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, recordVideo: { dir: out, size: { width: 960, height: 667 } } })
  const scene = await openScene(context, `${base}/visual.html?state=html-comments-dark&layout=s2boardwide`, "desktop-dark")
  const { page } = scene
  await widenSheet(page)
  await shot(page, "13-desktop-dark-pins")
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Comment" }).click()
  await pause(page, 400)
  await page.getByRole("switch", { name: "Show resolved" }).click()
  await pause(page, 300)
  await page.locator("[data-comment-pin='bc-seed-2']").click()
  await page.getByRole("dialog", { name: "Comment 2" }).waitFor()
  await pause(page, 500)
  await shot(page, "14-desktop-dark-thread")
  /* A long thread: eleven more replies land while it stands open. The
     composer is bounded by the sheet — the replies scroll inside it, and
     the Reply field and its buttons stay on the sheet. */
  for (let index = 2; index <= 12; index += 1) await agentReply(page, "bc-seed-2", `Reply ${index}: moved it another 8px and checked the kicker's line length again.`)
  await pause(page, 600)
  const thread = await page.getByRole("dialog", { name: "Comment 2" }).boundingBox()
  const reply = await page.getByRole("dialog", { name: "Comment 2" }).getByRole("button", { name: "Reply", exact: true }).boundingBox()
  const viewport = page.viewportSize()
  const calm = await page.locator("[data-shape='calm']").boundingBox()
  const clear = thread.x >= calm.x + calm.width || thread.x + thread.width <= calm.x || thread.y >= calm.y + calm.height || thread.y + thread.height <= calm.y
  console.log("  long thread: composer", Math.round(thread.y), "to", Math.round(thread.y + thread.height), "of", viewport.height, "— Reply button at", Math.round(reply.y + reply.height), reply.y + reply.height <= viewport.height ? "(on the sheet)" : "(OFF THE SHEET)", "— the box it is about at x", Math.round(calm.x), "to", Math.round(calm.x + calm.width), clear ? "(beside it)" : "(LAID OVER IT)")
  await shot(page, "14b-desktop-dark-long-thread")
  await page.getByRole("button", { name: "Close comment", exact: true }).click()
  const frame = page.frameLocator("iframe[title='HTML landing']")
  const lede = await center(frame.locator("#lede"))
  await page.mouse.move(lede.x, lede.y)
  await pause(page, 400)
  await page.mouse.click(lede.x, lede.y)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await page.getByRole("textbox", { name: "Comment" }).fill("One sentence here.")
  await pause(page, 500)
  await shot(page, "15-desktop-dark-composer")
  /* A mis-click on the bare sheet while writing: the composer closes and
     the words are a draft on the lede — a pin, and a row in the batch. */
  await page.mouse.click(60, 700)
  await page.locator("[data-comment-pin][data-state='draft']:not([data-provisional])").last().waitFor()
  await pause(page, 500)
  const kept = await page.getByRole("complementary", { name: "Board comments" }).getByRole("region", { name: "Drafts" }).textContent()
  console.log("  words kept after a mis-click:", kept.includes("One sentence here.") ? "yes — a draft on the lede" : "NO")
  await shot(page, "15b-desktop-dark-words-kept")
  await pause(page, 400)
  await scene.close()
  await context.close()
}

/* ——— the iPad: 1024×1366, a pencil and a finger ——— */
{
  const context = await browser.newContext({ viewport: { width: 1024, height: 1366 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, recordVideo: { dir: out, size: { width: 640, height: 854 } } })
  const scene = await openScene(context, `${base}/visual.html?state=html-comments-fresh&layout=t3portrait`, "ipad-flow")
  const { page } = scene
  const cdp = await context.newCDPSession(page)
  /* Apple Pencil: pen pointer events. */
  const pen = async (type, x, y) =>
    cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, pointerType: "pen", force: type === "mouseReleased" ? 0 : 0.6 })
  const penTap = async (x, y) => {
    await pen("mouseMoved", x, y)
    await pen("mousePressed", x, y)
    await pause(page, 80)
    await pen("mouseReleased", x, y)
  }
  /* A finger: touch pointer events. */
  const fingerTap = async (x, y) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    await pause(page, 80)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  await page.getByRole("button", { name: "Fit the drawing" }).click()
  await pause(page, 500)
  await shot(page, "16-ipad-board")
  const frame = page.frameLocator("iframe[title='HTML landing']")
  const pageBox = () => page.locator("[data-shape='landing'] foreignObject").boundingBox()

  /* D4 with the pencil, under Select: a drag on the page moves it. */
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Select" }).click()
  await pause(page, 200)
  const before = await pageBox()
  const grab = await center(frame.locator("#step-1"))
  await pen("mouseMoved", grab.x, grab.y)
  await pen("mousePressed", grab.x, grab.y)
  for (let step = 1; step <= 8; step += 1) await pen("mouseMoved", grab.x + (50 * step) / 8, grab.y + (30 * step) / 8)
  await pause(page, 150)
  await pen("mouseReleased", grab.x + 50, grab.y + 30)
  await pause(page, 500)
  const after = await pageBox()
  console.log("  iPad: pencil moved the page by", Math.round(after.x - before.x), Math.round(after.y - before.y))
  await shot(page, "17-ipad-pencil-moved")

  /* D4 with two fingers: they scroll the page inside its box; the box
     stays where it is and the camera holds. */
  const step2 = await center(frame.locator("#step-2"))
  const boxBefore = await pageBox()
  const twoFingers = async (from, to, steps = 8) => {
    const points = (t) => [{ x: from.x - 30, y: from.y + (to.y - from.y) * t }, { x: from.x + 30, y: from.y + (to.y - from.y) * t }]
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(0) })
    for (let step = 1; step <= steps; step += 1) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(step / steps) })
      await pause(page, 30)
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  await twoFingers(step2, { x: step2.x, y: step2.y - 160 })
  await pause(page, 500)
  const scrolledBy = await frame.locator("html").evaluate((root) => root.ownerDocument.scrollingElement.scrollTop)
  const boxAfter = await pageBox()
  console.log("  iPad: two fingers scrolled the page by", scrolledBy, "— the box moved by", Math.round(boxAfter.x - boxBefore.x), Math.round(boxAfter.y - boxBefore.y))
  await shot(page, "17b-ipad-two-finger-scroll")
  await twoFingers({ x: step2.x, y: step2.y - 160 }, step2)
  await pause(page, 400)

  /* The Comment tool, in the tablet's strip. */
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Comment" }).click()
  await pause(page, 400)
  /* A pencil tap on an element picks it; nothing hovers first. */
  const headline = await center(frame.locator("#headline"))
  await penTap(headline.x - 40, headline.y)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await pause(page, 400)
  await shot(page, "18-ipad-pencil-picked-element")
  await page.getByRole("textbox", { name: "Comment" }).fill("Shorter, please.")
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.locator("[data-comment-pin]").first().waitFor()
  await pause(page, 400)
  /* A finger tap on a plain shape. */
  const calm = await center(page.locator("[data-shape='calm']"))
  await fingerTap(calm.x - 20, calm.y + 10)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await page.getByRole("textbox", { name: "Comment" }).fill("Rename this to Parse.")
  await pause(page, 300)
  await shot(page, "19-ipad-finger-composer")
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await page.locator("[data-comment-pin]").nth(1).waitFor()
  await pause(page, 400)
  /* The iPad's sheet beside its chat has no room for the panel: the batch
     rides the bar above the strip, and the list opens where the bar
     stood, inside the sheet — never over the chat. */
  await page.getByRole("button", { name: "Comment list" }).tap()
  const list = page.getByRole("complementary", { name: "Board comments" })
  await list.waitFor()
  await pause(page, 400)
  {
    const sheet = await page.locator("[data-sheet]").boundingBox()
    const box = await list.boundingBox()
    const inside = box.x >= sheet.x && box.x + box.width <= sheet.x + sheet.width
    console.log("  iPad list: sheet x", Math.round(sheet.x), "to", Math.round(sheet.x + sheet.width), "— list x", Math.round(box.x), "to", Math.round(box.x + box.width), inside ? "(inside the sheet)" : "(OVER THE CHAT)")
  }
  await shot(page, "19b-ipad-list-afloat")
  await page.getByRole("button", { name: "Close comments" }).tap()
  await page.locator("[data-comment-bar]").waitFor()
  await page.getByRole("button", { name: "Send comments (2)" }).click()
  await page.locator("[data-comment-pin][data-state='sent']").nth(1).waitFor()
  await pause(page, 500)
  await shot(page, "20-ipad-sent")
  const first = await page.locator("[data-comment-pin]").first().getAttribute("data-comment-pin")
  await agentReply(page, first, "Done — five words now.")
  await pause(page, 400)
  await page.locator("[data-comment-pin]").first().tap()
  await page.getByRole("dialog", { name: "Comment 1" }).waitFor()
  await pause(page, 500)
  await shot(page, "21-ipad-thread")
  await pause(page, 400)
  await scene.close()
  await context.close()
}

/* ——— the phone: 390×844, a finger; the composer a bottom sheet ——— */
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, recordVideo: { dir: out, size: { width: 390, height: 844 } } })
  const scene = await openScene(context, `${base}/visual.html?state=html-comments&layout=m5sheet`, "phone-flow")
  const { page } = scene
  const cdp = await context.newCDPSession(page)
  const fingerTap = async (x, y) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    await pause(page, 80)
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  await page.getByRole("button", { name: "Fit the drawing" }).click()
  await pause(page, 500)
  await shot(page, "22-phone-board-pins")
  /* D3 on the phone: the Comment tool is in the strip, one tap away. */
  await page.getByRole("toolbar", { name: "Tools" }).getByRole("button", { name: "Comment" }).tap()
  await pause(page, 500)
  await shot(page, "23-phone-comment-bar")
  /* A finger on the box, clear of the pin already on it. */
  const calm = await center(page.locator("[data-shape='calm']"))
  await fingerTap(calm.x - calm.box.width / 4, calm.y + calm.box.height / 4)
  await page.getByRole("dialog", { name: "New comment" }).waitFor()
  await page.getByRole("textbox", { name: "Comment" }).fill("Give this box more room.")
  await pause(page, 400)
  await shot(page, "24-phone-composer-sheet")
  await page.getByRole("button", { name: "Add", exact: true }).click()
  await pause(page, 500)
  await page.getByRole("button", { name: "Comment list" }).click()
  await page.getByRole("complementary", { name: "Board comments" }).waitFor()
  await pause(page, 500)
  await shot(page, "25-phone-list-sheet")
  await page.getByRole("button", { name: "Send comments (2)" }).click()
  await pause(page, 600)
  await page.getByRole("button", { name: "Close comments" }).click()
  await pause(page, 300)
  await page.locator("[data-comment-pin='bc-seed-2']").tap()
  await page.getByRole("dialog", { name: "Comment 2" }).waitFor()
  await pause(page, 500)
  await shot(page, "26-phone-thread-sheet")
  await pause(page, 400)
  await scene.close()
  await context.close()
}

await browser.close()
/* Stray videos (a context closed before its page was renamed) go. */
for (const name of await readdir(out)) {
  if (/^(page@)?[0-9a-f]{32}\.webm$/i.test(name)) await unlink(join(out, name))
}
let total = 0
for (const name of (await readdir(out)).sort()) {
  const size = (await stat(join(out, name))).size
  total += size
  console.log(`${name}\t${(size / 1024).toFixed(0)} KiB`)
}
console.log(`total ${(total / 1024 / 1024).toFixed(2)} MiB`)
