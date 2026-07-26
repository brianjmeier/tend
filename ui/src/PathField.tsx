import { useId, useLayoutEffect, useRef, useState } from "react"

import type { DirectorySuggestionsPort } from "./directory-suggestions"

interface PathFieldProps {
  readonly label: string
  readonly name: string
  readonly defaultValue: string
  readonly disabled: boolean
  readonly suggest?: DirectorySuggestionsPort
}

/* Path input with a design-system suggestion popover (replaces the native
   datalist, which renders OS chrome). Combobox pattern: arrows move the
   active option, Enter picks it, Escape closes the popover without reaching
   the dialog's window-level Escape handler. */
export function PathField({
  label,
  name,
  defaultValue,
  disabled,
  suggest,
}: PathFieldProps) {
  const inputId = useId()
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(defaultValue)
  const [options, setOptions] = useState<readonly string[]>([])
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const requestRef = useRef(0)

  const close = () => {
    setOpen(false)
    setActiveIndex(-1)
  }

  const fetchSuggestions = (prefix: string) => {
    if (suggest === undefined) return
    const request = ++requestRef.current
    void suggest
      .suggest(prefix)
      .then((directories) => {
        if (request !== requestRef.current) return
        setOptions(directories)
        setOpen(directories.length > 0)
        setActiveIndex(-1)
      })
      .catch(() => {
        // Suggestions are a typing aid; an unreadable directory offers none.
      })
  }

  const pick = (directory: string) => {
    setValue(directory)
    close()
  }

  /* Native listener instead of React onKeyDown: React's delegated keydown
     never dispatches for input targets under happy-dom, and a native
     handler also lets Escape stop before the dialog's window listener.

     Layout, not passive: this closure reads `open`, `options` and
     `activeIndex` from the render that attached it, so it has to be replaced
     in the same beat the popover appears. A passive effect is scheduled after
     the commit rather than run with it, which leaves a window where the
     options are on screen and the listener still believes the popover is
     closed — every key falls through, and Tab walks focus out of the field
     instead of completing. */
  useLayoutEffect(() => {
    const input = inputRef.current
    if (input === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!open) {
        if (event.key === "ArrowDown") fetchSuggestions(input.value)
        return
      }
      if (event.key === "ArrowDown") {
        event.preventDefault()
        setActiveIndex((index) => (index + 1) % options.length)
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        setActiveIndex((index) =>
          index <= 0 ? options.length - 1 : index - 1,
        )
      } else if (event.key === "Enter" && activeIndex >= 0) {
        event.preventDefault()
        pick(options[activeIndex]!)
      } else if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        close()
      } else if (event.key === "Tab") {
        // Shell-style completion: fill the active (or first) suggestion and
        // keep focus in the field so typing can continue.
        event.preventDefault()
        pick(options[activeIndex >= 0 ? activeIndex : 0]!)
      }
    }
    input.addEventListener("keydown", onKeyDown)
    return () => input.removeEventListener("keydown", onKeyDown)
  })

  return (
    <div className="path-field">
      <label htmlFor={inputId}>
        <span>{label}</span>
      </label>
      <input
        ref={inputRef}
        id={inputId}
        name={name}
        value={value}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          activeIndex >= 0 ? `${listId}-option-${activeIndex}` : undefined
        }
        onInput={(event) => {
          setValue(event.currentTarget.value)
          fetchSuggestions(event.currentTarget.value)
        }}
        onBlur={close}
      />
      {open ? (
        <ul
          className="path-suggest"
          role="listbox"
          id={listId}
          aria-label={`${label} suggestions`}
        >
          {options.map((directory, index) => (
            <li
              key={directory}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              className={`path-suggest__option${
                index === activeIndex ? " path-suggest__option--active" : ""
              }`}
              onMouseDown={(event) => {
                event.preventDefault()
                pick(directory)
              }}
              onMouseEnter={() => setActiveIndex(index)}
            >
              {directory}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
