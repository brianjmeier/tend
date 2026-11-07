type CpuUsage = { readonly user: number; readonly system: number }

export type ProcessCpu = {
  readonly cpuUsage: () => CpuUsage
  readonly threadCpuUsage?: () => CpuUsage
}

export const mainThreadCpuMs = (cpu: ProcessCpu): (() => number) => {
  const { threadCpuUsage } = cpu
  const read = threadCpuUsage === undefined ? () => cpu.cpuUsage() : () => threadCpuUsage.call(cpu)
  return () => {
    const used = read()
    return (used.user + used.system) / 1_000
  }
}
