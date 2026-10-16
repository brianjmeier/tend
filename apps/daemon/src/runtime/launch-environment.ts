export type LaunchEnvironment = {
  readonly variables: () => Readonly<Record<string, string>>
}

export const launchEnvironmentOf = (
  read: Readonly<Record<string, string | undefined>>,
): LaunchEnvironment => {
  const variables = Object.freeze(Object.fromEntries(Object.entries(read)
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")))
  return { variables: () => variables }
}

export const pathDirectories = (path: string | undefined): readonly string[] =>
  (path ?? "").split(":").filter((directory) => directory.length > 0)
