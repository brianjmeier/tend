import { useId, useLayoutEffect, useRef, useState } from "react"

import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import { cx } from "../../../kit/src/index"

interface PathFieldProps {
  readonly label: string
  readonly name: string
  readonly defaultValue: string
  readonly disabled: boolean
  readonly suggest?: DirectorySuggestionsPort
  readonly onChange?: (value: string) => void
}

export function PathField({
  label,
  name,
  defaultValue,
  disabled,
  suggest,
  onChange,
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
      })
  }

  const pick = (directory: string) => {
    setValue(directory)
    onChange?.(directory)
    close()
  }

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
        event.preventDefault()
        pick(options[activeIndex >= 0 ? activeIndex : 0]!)
      }
    }
    input.addEventListener("keydown", onKeyDown)
    return () => input.removeEventListener("keydown", onKeyDown)
  })

  return (
    <div className="relative grid max-w-[520px] gap-[5px]">
      <label htmlFor={inputId} className="text-meta font-medium text-muted">
        {label}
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
        className="h-7 w-full rounded-press border border-line-strong bg-card px-[10px] font-mono text-fact text-ink outline-none disabled:opacity-40"
        onInput={(event) => {
          setValue(event.currentTarget.value)
          onChange?.(event.currentTarget.value)
          fetchSuggestions(event.currentTarget.value)
        }}
        onBlur={close}
      />
      {open ? (
        <ul
          className="absolute left-0 right-0 top-full z-[3] m-0 mt-1 max-h-[240px] list-none overflow-y-auto rounded-menu bg-surface p-1 shadow-pop"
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
              className={cx(
                "flex h-7 cursor-pointer items-center truncate rounded-row px-[10px] font-mono text-fact text-ink",
                index === activeIndex && "bg-hover",
              )}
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
