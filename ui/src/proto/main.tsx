/**
 * The chat prototype harness (chat-proto.html): a real pi conversation in a
 * browser tab, through ui/chat-proto-bridge.ts over the Vite proxy.
 * `?fixture` plays a scripted tape instead — design iteration without a
 * model call.
 */

import { createRoot } from "react-dom/client"

import "../styles.css"
import "./proto.css"

import { applyRememberedAppearance } from "../board-preferences"
import { ChatProto } from "./ChatProto"
import { createChatController } from "./controller"
import { createBridgeTransport, createFixtureTransport } from "./transports"

applyRememberedAppearance()

const fixture = new URLSearchParams(window.location.search).has("fixture")
const controller = createChatController(
  fixture ? createFixtureTransport() : createBridgeTransport(),
)

const rootElement = document.querySelector("#root")
if (rootElement === null) throw new Error("chat proto root is missing")

createRoot(rootElement).render(<ChatProto controller={controller} />)
