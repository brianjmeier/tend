import { createRoot } from "react-dom/client";
import { browserClock } from "../src/browser-clock";
import { PracticeGarden } from "./garden";

createRoot(document.getElementById("practice")!).render(
  <PracticeGarden clock={browserClock} />,
);
