export const shortMachine = (machine: string): string => {
  const at = machine.lastIndexOf("@")
  return at === -1 ? machine : machine.slice(at + 1)
}
