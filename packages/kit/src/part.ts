import { defineComponent, type DefinedComponent } from "@openuidev/lang-core"
import { z } from "zod/v4"

export type Holds = "none" | "any" | readonly string[]

export type Sample = { readonly text: string; readonly narrow: boolean }

export type Part<S extends z.ZodObject = z.ZodObject> = DefinedComponent<S, null> & { readonly holds: Holds; readonly sample: Sample }

export const part = <S extends z.ZodObject>(shape: { readonly name: string; readonly description: string; readonly props: S; readonly holds: Holds; readonly sample: Sample }): Part<S> => ({
  ...defineComponent({ name: shape.name, description: shape.description, props: shape.props, component: null }),
  holds: shape.holds,
  sample: shape.sample,
})

export const words = z.string().min(1)

export const anything = z.array(z.any())

export const lines = (...said: readonly string[]): string => said.join("\n")
