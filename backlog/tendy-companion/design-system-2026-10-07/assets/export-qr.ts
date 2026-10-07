import qrcode from "qrcode-generator";
const code=qrcode(0,"M");
code.addData("tend-design-only:component-canvas-not-an-enrollment-credential");
code.make();
const svg=code.createSvgTag({ cellSize:4, margin:16, scalable:true });
await Bun.write(new URL("./qr.svg",import.meta.url),svg);
console.log("Generated a real QR with a design-only payload and quiet zone; no enrollment credential.");
