import mermaid from "mermaid/dist/mermaid.min.js" with { type: "text" };
import type { WebView } from "../../../world/src/index";

export const offline =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export const openRenderer = async (view: WebView): Promise<void> => {
  const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${offline}; script-src 'nonce-preview'"><body></body>`;
  await view.navigate("data:text/html," + encodeURIComponent(page));
};

export const mermaidRenderer = (view: WebView) => {
  let count = 0;
  return async (source: string): Promise<string> => {
    if (count === 0) {
      await view.evaluate(`(() => {
        const script = document.createElement("script")
        script.nonce = "preview"
        script.text = ${JSON.stringify(mermaid)}
        document.head.append(script)
      })()`);
    }
    const svg = await view.evaluate(`(async () => {
      mermaid.initialize({
        startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, htmlLabels: true,
        maxTextSize: ${source.length}, theme: "base", look: "classic", fontFamily: "system-ui",
        flowchart: { wrappingWidth: 180 },
        themeVariables: {
          primaryColor: "#edf6f2", primaryTextColor: "#152e2c", primaryBorderColor: "#65998a",
          lineColor: "#536b71", clusterBkg: "#f7f9fb", clusterBorder: "#ced9dd", edgeLabelBackground: "#ffffff"
        }
      })
      const result = await mermaid.render("diagram${++count}", ${JSON.stringify(source)})
      return result.svg
    })()`);
    if (typeof svg !== "string" || !svg.startsWith("<svg"))
      throw new Error("Mermaid returned no drawing.");
    return svg;
  };
};
