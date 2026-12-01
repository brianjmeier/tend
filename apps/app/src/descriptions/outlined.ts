import { createContext, useContext } from "react"

import { cx } from "../kit/icons"

export const OutlinedContext = createContext<ReadonlySet<string>>(new Set())

export type CardOnCanvas = { readonly region: string; readonly element: HTMLElement }

export const cardsOn = (world: HTMLElement): readonly CardOnCanvas[] =>
  [...world.querySelectorAll<HTMLElement>("[data-card], [data-card-rest]")].flatMap((element) => {
    const region = element.dataset.card ?? element.dataset.cardRest
    return region === undefined ? [] : [{ region, element }]
  })

export const useCardLook = (region: string): string => cx("w-fit max-w-full", useContext(OutlinedContext).has(region) && "rounded-card outline-2 outline-offset-2 outline-accent")
