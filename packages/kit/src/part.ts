import { z } from "zod/v4"

import { component, Do, type Component } from "./language"
import type { Signed } from "./signature"

export type Holds = "none" | "any" | readonly string[]

export type Sample = { readonly text: string; readonly narrow: boolean }

export type Part<S extends z.ZodObject = z.ZodObject, N extends string = string> = Component<S> & { readonly name: N; readonly holds: Holds; readonly sample: Sample; readonly signed: Signed }

type Holding = { readonly holds: Holds }

const holding = <T extends z.ZodType>(schema: T, holds: Holds): T & Holding => Object.assign(schema, { holds })

export const holdsAny = holding(z.array(z.any()), "any")

export const holdsOnly = (one: Part, ...more: readonly Part[]) =>
  holding(z.array(more.length === 0 ? one.ref : z.union([one.ref, ...more.map((each) => each.ref)])), [one, ...more].map((each) => each.name))

const isHolding = (schema: z.ZodType): schema is z.ZodType & Holding => "holds" in schema

const holdsOf = (name: string, props: z.ZodObject): Holds => {
  const children = (props.shape as Readonly<Record<string, z.ZodType>>).children
  if (children === undefined) return "none"
  if (!isHolding(children)) throw new Error(`${name}'s children prop is made with holdsAny or holdsOnly, so the kit knows what it holds`)
  return children.holds
}

export const part = <const N extends string, S extends z.ZodObject>(shape: { readonly name: N; readonly description: string; readonly props: S; readonly sample: Sample; readonly signed: Signed }): Part<S, N> => ({
  ...component(shape.name, shape.description, shape.props),
  name: shape.name,
  holds: holdsOf(shape.name, shape.props),
  sample: shape.sample,
  signed: shape.signed,
})

export const actionsOf = (one: Part): readonly string[] => Object.entries(one.props.shape as Readonly<Record<string, z.ZodType>>).flatMap(([key, schema]) => (schema === Do.ref ? [key] : []))

export const words = z.string().min(1)

export const lines = (...said: readonly string[]): string => said.join("\n")
