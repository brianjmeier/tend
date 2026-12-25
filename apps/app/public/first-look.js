(() => {
  "use strict";

  const remembered = () => {
    try {
      return localStorage.getItem("tend.look");
    } catch {
      return null;
    }
  };

  const kept = remembered();
  const machine = window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
  const face = kept === "dark" || kept === "light" ? kept : machine;

  if (new URLSearchParams(window.location.search).has("overlay"))
    document.documentElement.dataset.overlay = "";
  document.documentElement.dataset.appearance = face;
  document
    .querySelector('meta[name="color-scheme"]')
    .setAttribute("content", face);
})();
