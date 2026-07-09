import React from "react";
import { createRoot } from "react-dom/client";
import { TendBoardShell } from "./App";
import "./styles.css";

const mount = document.getElementById("root") ?? document.getElementById("app");

if (mount) {
	createRoot(mount).render(
		<React.StrictMode>
			<TendBoardShell />
		</React.StrictMode>,
	);
}
