export type Vars = readonly (readonly [string, string])[];

export type Daemon = Readonly<Record<string, string>>;

export const onDaemon = (daemon: Daemon, ...over: readonly Vars[]): Vars => [
  ...new Map<string, string>([
    ...Object.entries(daemon),
    ...over.flat(),
  ]).entries(),
];
