import { sidecarCommand } from "../bootstrap/sidecar-command"

export const ISOLATE_FLAG = "--tend-isolate"

export const isolateCommand = (): string[] => sidecarCommand([ISOLATE_FLAG])
