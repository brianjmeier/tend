import { mkdir } from "node:fs/promises"
import { dirname } from "node:path"
import { Database } from "bun:sqlite"
import { deliveryFiles, type DeliveryFiles } from "./lib/delivery/state"
import type { CoordinatorState } from "./types"

/** One author's JSON state; SQLite holds exclusion but no workflow records. */
export const coordinatorState = (path: string, files: DeliveryFiles = deliveryFiles) => {
  let tail: Promise<unknown> = Promise.resolve()
  const read = async (): Promise<CoordinatorState> => {
    try { return JSON.parse(await files.read(path)) as CoordinatorState }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {units:[]}
      throw error
    }
  }
  return {
    observe: read,
    exclusive<T>(operation:(state:CoordinatorState,save:()=>Promise<void>)=>Promise<T>):Promise<T> {
      const result=tail.then(async()=>{
        await mkdir(dirname(path),{recursive:true})
        const lock=new Database(`${path}.lock.sqlite`,{create:true})
        try {
          try {lock.exec("BEGIN IMMEDIATE")}
          catch(error) {
            if ((error as {code?:string}).code==="SQLITE_BUSY") throw new Error("Another activation owns coordinator state. Retry after it settles.")
            throw error
          }
          const state=await read()
          return await operation(state,()=>files.replace(path,JSON.stringify(state)))
        } finally {lock.close()}
      })
      tail=result.catch(()=>{})
      return result
    },
  }
}
