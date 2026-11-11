import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

export async function prepareSourceFrameFixture(directory: string, stateDirectory?: string) {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.station.ts"), `import { defineStation, local } from "tend";
import { mkdir, writeFile, rename } from "node:fs/promises";
const terminal={id:"ui-audit-no-terminal",spawn(){throw new Error("No terminal/provider")},async alive(){return false},async kill(){},attach(){throw new Error("No native attach")}};
let state="ready";
export default defineStation({ starterBoard: "blank", childRoles: [], id:"qa-source",title:"Source port fixture",machine:local({terminal}),${stateDirectory ? 'credentials:["UI_AUDIT_TOKEN"],' : ""}loop:{every:"1s",async run(tend){if(state==="failed")throw new Error("Fixture source port is unavailable; no external service was contacted.");await tend.draw({state,rows:state==="ready"?["Deterministic source item"]:[]});}},actions:{qaSourceState:{description:"Select a local source DTO or real loop failure; no provider/service is run.",access:"user",delegable:true,input:{state:{type:"string",enum:["preparing","empty","ready","failed"]}},async run(tend,input){state=input.state;return {state};}},${stateDirectory ? `qaModelCatalog:{description:"Select the declared model catalogue port double; no provider is scanned.",access:"user",delegable:true,input:{mode:{type:"string",enum:["known","unknown"]}},async run(tend,input){const directory=${JSON.stringify(stateDirectory)};await mkdir(directory,{recursive:true});const file=directory+"/qa-model-catalogue.json";const temporary=file+"-"+crypto.randomUUID();await writeFile(temporary,JSON.stringify({mode:input.mode}));await rename(temporary,file);return {mode:input.mode};}}` : ""}}});
`)
  await writeFile(join(directory, "tend.view.tsx"), `import { Loader, type RegionProps } from "tend/kit";
export default function SourceView({draw}:RegionProps<{state:string;rows:string[]}>){return <div data-source-fixture="" className="p-4"><span className="text-row-title">Owned source port</span>{draw?.state==="preparing"?<span role="status" className="flex items-center gap-2"><Loader/>Preparing fixture data</span>:draw?.rows.length?<ul>{draw.rows.map(row=><li key={row}>{row}</li>)}</ul>:<p>No fixture source items</p>}</div>;}
`)
}
