/** Deterministic public JSONL agent for the local acceptance proof; no provider claims. */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { createInterface } from "node:readline"
const sessionFile = process.argv[process.argv.indexOf("--session") + 1]!
const home = process.env.DELIVERY_TEST_HOME!
/* The session's id names the state directory the daemon owns for it. */
const id = basename(dirname(sessionFile))
mkdirSync(dirname(sessionFile), { recursive: true })
const entries: any[] = existsSync(sessionFile) ? readFileSync(sessionFile,"utf8").split("\n").filter(Boolean).map(line=>JSON.parse(line)) : []
const emit = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`)
const log = (value: unknown) => appendFileSync(join(home, "worker-observations.jsonl"), `${JSON.stringify({ id, value })}\n`)
let model = { provider: "fixture", id: "worker", name: "Worker" }
let active = false
let turn = 0
createInterface({ input: process.stdin }).on("line", line => {
  const command = JSON.parse(line)
  const respond = (data?: unknown) => emit({ type: "response", id: command.id, command: command.type, success: true, data })
  if (command.type === "prompt") {
    const entry = { id: crypto.randomUUID(), parentId: entries.at(-1)?.id ?? null, type: "message", message: { role: "user", content: command.message } }
    entries.push(entry); appendFileSync(sessionFile, `${JSON.stringify(entry)}\n`)
    const currentTurn = ++turn
    emit({type:"message_end",message:entry.message}); respond(); active = true; emit({type:"agent_start"})
    void (async () => {
      let plan: any
      try { plan = JSON.parse(command.message) } catch { log({ brief: command.message }); return }
      if (plan.holdUntilAbort) {
        log({ tag: plan.tag, holding: true })
        while (active && turn === currentTurn) await new Promise(resolve => setTimeout(resolve, 10))
      }
      for (const step of plan.steps ?? []) {
        if (!active || turn !== currentTurn) break
        const response = await fetch(`http://tend.local/v1/rpc/${step.name}`, {
          method:"POST", unix: process.env.TEND_SOCKET,
          headers:{"content-type":"application/json",authorization:`Bearer ${process.env.TEND_SESSION_TOKEN}`},
          body:JSON.stringify(step.input ?? {}), signal:AbortSignal.timeout(20_000),
        })
        log({tag:plan.tag,name:step.name,status:response.status,body:await response.json()})
      }
    })().catch(error=>log({error:String(error)})).finally(()=>{if(turn===currentTurn){active=false;emit({type:"agent_end",messages:[]});emit({type:"agent_settled"})}})
  } else if (command.type === "abort") { active = false; turn += 1; log({ abort: true }); respond(); emit({type:"agent_end",messages:[]});emit({type:"agent_settled"}) }
  else if (command.type === "get_state") respond({ model, thinkingLevel:"medium",isStreaming:active,sessionFile })
  else if (command.type === "get_entries") respond({entries,leafId:entries.at(-1)?.id??null})
  else if (command.type === "get_messages") respond({messages:entries.map(entry=>entry.message)})
  else if (command.type === "set_model") {
    if (existsSync(join(home,"refuse-model"))) {log({configureRefused:{provider:command.provider,modelId:command.modelId}});emit({type:"response",id:command.id,command:command.type,success:false,error:"The fixture refuses model configuration."});return}
    log({configure:{provider:command.provider,modelId:command.modelId}});model={provider:command.provider,id:command.modelId,name:command.modelId};respond(model) }
  else if (command.type === "get_available_models") respond({models:[model]})
  else if (command.type === "get_available_thinking_levels") respond({levels:["medium"]})
  else if (command.type === "get_commands") respond({commands:[]})
  else respond({})
})
