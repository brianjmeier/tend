import React from "react";
import { createRendererRoot, browserRendererIO } from "../../../../../packages/renderer/src/platform/renderer-io.tsx";
import { App } from "./App.jsx";
import "../../../../../packages/kit/src/design-system.css";
import {installScreenMark} from "../../../../../packages/kit/src/screen";
import "./styles.css";
const disposeScreen=installScreenMark();
if(import.meta.hot) import.meta.hot.dispose(disposeScreen);

createRendererRoot(document.getElementById("root"), browserRendererIO()).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
