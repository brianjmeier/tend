import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { createServer as reservePort } from "node:net"
import { chromium, type Locator } from "playwright"
import { createServer } from "vite"

const repo = resolve(import.meta.dir, "../../../..")
const [manifestPath, fixturePath] = process.argv.slice(2)
assert.ok(manifestPath && fixturePath, "Pass the root-owned manifest and stable Day receipt")
const manifest = JSON.parse(await readFile(manifestPath, "utf8"))
const fixture = JSON.parse(await readFile(fixturePath, "utf8"))
assert.equal(fixture.stationId, "day")
const evidence = join(manifest.evidence, "day-mobile", crypto.randomUUID().slice(0,8))
await mkdir(evidence, {recursive:true})
const json = (name:string,value:unknown) => writeFile(join(evidence,name),JSON.stringify(value,null,2)+"\n")
const helper = join(repo,".agents/skills/verify-tend/helpers/verify-tend.ts")
async function invoke(args:string[]) {
  const environment={...process.env}; delete environment.TEND_SESSION_TOKEN
  const command=[process.execPath,helper,...args]
  const child=Bun.spawn(command,{env:environment,stdout:"pipe",stderr:"pipe"})
  const timer=setTimeout(()=>child.kill("SIGTERM"),15000)
  try {
    const [stdout,stderr,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited])
    await json(`invocation-${crypto.randomUUID()}.json`,{command,stdout,stderr,code})
    assert.equal(code,0,stderr)
    return JSON.parse(stdout)
  } finally {clearTimeout(timer)}
}
const call=(name:string,input:object={})=>invoke(["call",manifestPath,name,JSON.stringify(input)])
const source=()=>readFile(fixture.statePath,"utf8").then(JSON.parse)
await invoke(["doctor",manifestPath])
const before=await call("board.read",{station:"day",board:"today"})
const sourceBefore=await source()
const goal=sourceBefore.goals.find((entry:any)=>entry.line==="Saved from the actual Goals board registry")
assert.ok(goal,"The designated Goal from the completed desktop proof must exist")
await json("board-before.json",before)
await json("source-before.json",sourceBefore)
const reservation=reservePort()
await new Promise<void>((resolve,reject)=>{reservation.once("error",reject);reservation.listen(0,"127.0.0.1",resolve)})
const port=(reservation.address() as {port:number}).port
await new Promise<void>((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()))
const server=await createServer({configFile:join(repo,"apps/desktop/vite.config.ts"),root:repo,cacheDir:join(evidence,"vite-cache"),server:{host:"127.0.0.1",port,strictPort:true,cors:true,proxy:{"/v1":{target:{socketPath:manifest.socket,host:"tend.local",port:0}}},fs:{allow:[repo]}}})
await server.listen()
const browserUrl=new URL("backlog/tendy-companion/implementation/mobile/isolated-board-browser.html",server.resolvedUrls!.local[0]).href
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
const network:object[]=[],errors:string[]=[],external:string[]=[],consoleLines:string[]=[]
let failure:unknown
let saved=false
try {
  browser=await chromium.launch({executablePath:process.env.TEND_CHROMIUM??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"})
  const context=await browser.newContext({viewport:{width:393,height:852},isMobile:true,hasTouch:true,deviceScaleFactor:1})
  await context.tracing.start({screenshots:true,snapshots:true,sources:true})
  const page=await context.newPage(); page.setDefaultTimeout(20000)
  page.on("pageerror",error=>errors.push(error.message))
  page.on("console",message=>consoleLines.push(`${message.type()}: ${message.text()}`))
  page.on("request",request=>{
    if(request.url().includes("/v1/rpc/"))network.push({url:request.url(),body:request.postData()})
    if(/^https?:/.test(request.url())&&new URL(request.url()).origin!==new URL(browserUrl).origin)external.push(request.url())
  })
  const frameElement=page.locator('iframe[title="Today — Goals isolated board view"]')
  const view=page.frameLocator('iframe[title="Today — Goals isolated board view"]')
  const capture=async(name:string)=>{
    await page.screenshot({path:join(evidence,`${name}.png`)})
    await writeFile(join(evidence,`${name}.aria.txt`),await page.locator("body").ariaSnapshot())
    if(await frameElement.count())await writeFile(join(evidence,`${name}.frame.aria.txt`),await view.locator("body").ariaSnapshot())
  }
  const measure=async(locator:Locator)=>{
    const outer=await frameElement.boundingBox(); assert.ok(outer)
    const size=await frameElement.evaluate(node=>({width:node.clientWidth,height:node.clientHeight}))
    const logical=await locator.evaluate(node=>{const rect=node.getBoundingClientRect();const style=getComputedStyle(node);return{x:rect.x,y:rect.y,width:rect.width,height:rect.height,fontSize:parseFloat(style.fontSize),zoom:parseFloat(getComputedStyle(document.documentElement).zoom)||1,screen:{phone:document.documentElement.hasAttribute("data-phone"),tablet:document.documentElement.hasAttribute("data-tablet"),width:window.innerWidth,height:window.innerHeight}}})
    const scaleX=outer.width/size.width,scaleY=outer.height/size.height
    const rendered={x:outer.x+logical.x*scaleX,y:outer.y+logical.y*scaleY,width:logical.width*scaleX,height:logical.height*scaleY,fontSize:logical.fontSize*logical.zoom*scaleY}
    const clip=await page.locator('svg[data-board="today"]').boundingBox();assert.ok(clip)
    const withinFrame=logical.x>=0&&logical.y>=0&&logical.x+logical.width<=size.width&&logical.y+logical.height<=size.height
    const withinCanvas=rendered.x>=clip.x&&rendered.y>=clip.y&&rendered.x+rendered.width<=clip.x+clip.width&&rendered.y+rendered.height<=clip.y+clip.height
    return{logical,outer,size,scaleX,scaleY,rendered,withinFrame,withinCanvas}
  }
  try {
    await page.goto(browserUrl)
    await page.getByRole("button",{name:"Today",exact:true}).first().click()
    const region=page.frameLocator('iframe[title="Today isolated view"]')
    await region.getByRole("button",{name:"Open board",exact:true}).click()
    const edit=view.locator(`[data-goal="${goal.id}"]`).getByRole("button",{name:"Edit Goal",exact:true})
    await edit.waitFor()
    const overview=await measure(edit)
    await json("01-phone-fit-edit-target.json",overview)
    await capture("01-phone-fit-goals")
    const r=overview.rendered
    await page.mouse.click(r.x+r.width/2,r.y+r.height/2)
    const input=view.getByRole("textbox",{name:"Goal",exact:true})
    await input.waitFor()
    const fitInput=await measure(input)
    await json("02-phone-fit-dialog.json",{input:fitInput,save:await measure(view.getByRole("button",{name:"Save",exact:true})),dialog:await measure(view.getByRole("dialog"))})
    await capture("02-phone-fit-dialog")
    await page.getByRole("button",{name:"Zoom to 100%",exact:true}).click()
    await page.waitForTimeout(100)
    const actualInput=await measure(input)
    const actualSave=await measure(view.getByRole("button",{name:"Save",exact:true}))
    await json("03-phone-100-percent-dialog.json",{input:actualInput,save:actualSave,dialog:await measure(view.getByRole("dialog"))})
    await capture("03-phone-100-percent-dialog")
    await input.fill("Unsent actual mobile Goal draft")
    const original=await input.elementHandle()
    await page.setViewportSize({width:393,height:500})
    await page.waitForTimeout(100)
    await input.focus()
    await json("04-keyboard-proxy-dialog.json",{input:await measure(input),save:await measure(view.getByRole("button",{name:"Save",exact:true}))})
    await capture("04-keyboard-proxy-retains-draft")
    assert.equal(await input.inputValue(),"Unsent actual mobile Goal draft")
    assert.equal(await input.evaluate((node,previous)=>node===previous,original),true)
    await page.setViewportSize({width:820,height:1180})
    await page.waitForTimeout(100)
    const tablet={input:await measure(input),save:await measure(view.getByRole("button",{name:"Save",exact:true}))}
    await json("05-tablet-dialog.json",tablet)
    await capture("05-tablet-dialog")
    const usable=tablet.input.rendered.fontSize>=16&&tablet.save.rendered.height>=44&&tablet.input.withinCanvas&&tablet.save.withinCanvas&&tablet.input.withinFrame&&tablet.save.withinFrame
    if(usable){
      await input.fill("Saved through the isolated actual Goals view")
      const save=tablet.save.rendered
      await page.mouse.click(save.x+save.width/2,save.y+save.height/2)
      await input.waitFor({state:"hidden"})
      assert.equal((await source()).goals.find((entry:any)=>entry.id===goal.id).line,"Saved through the isolated actual Goals view")
      saved=true
      await capture("06-tablet-durable-save")
    } else {
      await input.press("Escape")
      await input.waitFor({state:"hidden"})
    }
    const after=await call("board.read",{station:"day",board:"today"})
    assert.deepEqual(after,before,"Viewing, dialog drafts and source actions preserve desktop placement/note/selection")
    if(!saved)assert.deepEqual((await source()).goals,sourceBefore.goals)
    await json("board-after.json",after)
    await json("source-after.json",await source())
    assert.deepEqual(errors,[]);assert.deepEqual(external,[])
    await json("result.json",{status:usable?"passed":"mobile-editing-layout-blocked",actualCompiledDayGoals:true,isolatedRegionDeskNamedView:true,camelCaseBoardOpening:true,boardLayoutNoteSelectionPreserved:true,draftNodeRetained:true,durableSave:saved,phoneUsableAt100:actualInput.rendered.fontSize>=16&&actualSave.rendered.height>=44&&actualInput.withinCanvas&&actualSave.withinCanvas,tabletUsable:usable,frameCount:page.frames().length-1,questions:usable?[]:["Should authored live elements enter a full-size interaction surface that preserves the same iframe/draft and board placement? The existing canvas-scaled iframe cannot provide these Goal dialog control bounds on phone/tablet."],limits:["Browser phone/tablet emulation only; no packaged shell, physical device or enrollment/transport proof","Reduced viewport is a keyboard proxy, not an OS keyboard","Overview input measurements include the actual SVG canvas transform; Playwright frame locator boxes alone do not account for that transform","Only the designated completed-desktop-proof Goal may be saved; no board reset or provider enablement"]})
  }catch(error){await capture("failure");throw error}
  finally{await context.tracing.stop({path:join(evidence,"trace.zip")});await context.close()}
}catch(error){failure=error;await json("result.json",{status:"failed",failure:String(error)})}
finally{
  try{await browser?.close()}finally{await server.close()}
  await json("browser-errors.json",{errors,external})
  await json("browser-requests.json",network)
  await json("browser-console.json",consoleLines)
  await json("browser-cleanup.json",{browserClosed:true,fixtureServerClosed:true})
}
console.log(`Evidence: ${evidence}`)
if(failure)throw failure
