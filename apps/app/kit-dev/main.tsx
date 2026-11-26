import "../src/design-system.css"

import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { KitPage } from "../src/kit-page/kit-page"

const appearance = new URLSearchParams(location.search).get("appearance")
if (appearance === "dark" || appearance === "light") document.documentElement.dataset.appearance = appearance

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <KitPage />
  </StrictMode>,
)
