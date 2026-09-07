/** Opaque configuration identity is authored presentation, never daemon data. */
export type ContextConfigurationTarget = {
  readonly contextId: string
  readonly key: string
}

export const outstandingContextConfiguration = <Context extends {
  readonly id: string
  readonly presentation?: { readonly configurationKey?: string }
}>(
  targets: ReadonlyMap<string, string>,
  contexts: readonly Context[],
): readonly ContextConfigurationTarget[] =>
  [...targets].flatMap(([contextId, key]) =>
    contexts.find((context) => context.id === contextId)?.presentation?.configurationKey === key
      ? []
      : [{ contextId, key }],
  )
