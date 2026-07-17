/*
 * Tend landing theme toggle — self-contained, print voice.
 *
 * Wiring (index.html):
 *   <script src="theme-toggle.js" defer></script>
 * The explicit-theme CSS overrides (`:root[data-theme="dark"]` /
 * `:root[data-theme="light"]`) already live in index.html and must win over
 * the prefers-color-scheme media query.
 */
(() => {
  "use strict"

  const STORAGE_KEY = "tend-theme"

  const storedTheme = () => {
    try {
      const value = localStorage.getItem(STORAGE_KEY)
      return value === "light" || value === "dark" ? value : null
    } catch {
      return null
    }
  }

  const systemTheme = () =>
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"

  const currentTheme = () => storedTheme() ?? systemTheme()

  const applyTheme = (theme) => {
    document.documentElement.dataset.theme = theme
  }

  const rememberTheme = (theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      /* Private mode: the toggle still works for this visit. */
    }
  }

  // Apply before the button exists so the page never flashes the wrong ramp.
  applyTheme(currentTheme())

  // Follow OS changes only while the visitor has not chosen explicitly.
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => {
      if (storedTheme() === null) applyTheme(systemTheme())
    })

  const SUN =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.4"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7"/></svg>'
  const MOON =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.2 14.2A8.3 8.3 0 0 1 9.8 3.8a8.3 8.3 0 1 0 10.4 10.4Z"/></svg>'

  const mountToggle = () => {
    const nav = document.querySelector(".site-nav")
    if (nav === null || nav.querySelector(".theme-toggle") !== null) return

    const style = document.createElement("style")
    style.textContent = [
      ".theme-toggle {",
      "  display: inline-flex;",
      "  align-items: center;",
      "  gap: 7px;",
      "  padding: 5px 11px;",
      "  border: 1px solid var(--line);",
      "  border-radius: 8px;",
      "  background: var(--card);",
      "  color: var(--muted);",
      "  font: inherit;",
      "  font-size: 13px;",
      "  letter-spacing: 0.02em;",
      "  cursor: pointer;",
      "}",
      ".theme-toggle:hover { color: var(--ink); }",
      ".theme-toggle:focus-visible {",
      "  outline: 2px solid var(--accent);",
      "  outline-offset: 2px;",
      "}",
      ".theme-toggle svg { display: block; }",
    ].join("\n")
    document.head.append(style)

    const button = document.createElement("button")
    button.type = "button"
    button.className = "theme-toggle"

    const renderButton = () => {
      const theme = currentTheme()
      const next = theme === "dark" ? "light" : "dark"
      // Static, developer-authored SVG markup only — no untrusted content.
      button.innerHTML = theme === "dark" ? SUN : MOON
      const label = document.createElement("span")
      label.textContent = `${next} mode`
      button.append(label)
      button.setAttribute("aria-label", `Switch to ${next} mode`)
    }

    button.addEventListener("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark"
      rememberTheme(next)
      applyTheme(next)
      renderButton()
    })

    renderButton()
    nav.append(button)
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountToggle)
  } else {
    mountToggle()
  }
})()
