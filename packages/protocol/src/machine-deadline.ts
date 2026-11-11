export const machineDeadlineMessage = (machineId: string, procedure: string, ms: number): string =>
  `${machineId} didn't answer ${procedure} within ${ms / 1000} s; it may have been done — retry with the same requestId`

const MACHINE_DEADLINE = /^(.+) didn't answer [A-Za-z0-9._-]{1,128} within [0-9.]+ s; it may have been done — retry with the same requestId$/

export const refusalForPerson = (message: string): string => {
  const deadline = MACHINE_DEADLINE.exec(message)
  return deadline === null ? message : `${deadline[1]} didn't answer in time; the change may still land.`
}
