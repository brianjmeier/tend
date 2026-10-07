import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Lucide from "lucide-react";

const names = ["ChevronRight", "ChevronDown", "ChevronLeft", "Check", "X", "Plus", "Search", "Settings", "Sun", "Moon", "Sunset", "Bot", "GitPullRequest", "GitBranch", "GitMerge", "List", "Package", "Cable", "Terminal", "RefreshCw", "ArrowUpRight", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "File", "FileText", "Folder", "FolderOpen", "Paperclip", "Clock", "TriangleAlert", "Info", "CircleDashed", "Circle", "Ellipsis", "Pencil", "Trash2", "Archive", "Play", "Pause", "Square", "Columns2", "PanelLeft", "PanelRight", "GripVertical", "Hand", "MousePointer2", "Wrench", "Sparkles", "Type", "Send", "Eye", "Leaf", "Keyboard", "Command", "Download", "RotateCcw", "Link", "Copy", "ExternalLink", "LockKeyhole", "ShieldCheck", "ScanLine", "Smartphone", "Laptop", "QrCode", "ZoomIn", "ZoomOut", "Maximize2", "Minimize2", "Move", "MessageCircle", "CheckCircle2", "CircleHelp", "LoaderCircle"];
const icons: Record<string,string> = {};
for (const name of names) {
  const component = (Lucide as any)[name];
  if (!component) throw new Error(`Installed Lucide icon missing: ${name}`);
  const key = name.replace(/([a-z\d])([A-Z])/g,"$1-$2").replace(/([A-Z])([A-Z][a-z])/g,"$1-$2").toLowerCase();
  icons[key] = renderToStaticMarkup(React.createElement(component, { size:16, strokeWidth:1.7, "aria-hidden":true }));
}
await Bun.write(new URL("./icons.json",import.meta.url),JSON.stringify(icons));
console.log(`Exported ${Object.keys(icons).length} existing Lucide icons for design specimens.`);
