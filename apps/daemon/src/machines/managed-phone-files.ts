/** Stopped-service file custody for first phone activation of an inert managed
 * installation. A pre-existing phone publication is never claimed as ours. */

export const managedPhoneFilesCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly action: "prepare" | "restore"
  readonly gateway: string
  readonly relay: string
  readonly credential: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => {
  if (!/^\/[A-Za-z0-9_./-]{1,1023}$/.test(input.stateDirectory) ||
      !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid) ||
      input.gateway.length > 1024 * 1024 || input.relay.length > 4096 ||
      input.credential.length > 4096) {
    throw new Error("The managed phone file custody was refused.")
  }
  return {
    argv: [input.runtimePath, "--managed-phone-maintenance-v1", "phone-files",
      input.stateDirectory, input.ownerUid, input.action],
    stdin: JSON.stringify({ gateway: input.gateway, relay: input.relay, credential: input.credential }),
  }
}
