const at = () => history.state?.tendDepth ?? 0;
history.replaceState({ tendDepth: 0 }, "");
addEventListener("popstate", () => {
  if (at() !== told) dioxus.send(at());
});
let told = 0;
for (;;) {
  told = await dioxus.recv();
  if (told < at()) {
    const landed = new Promise((done) => addEventListener("popstate", done, { once: true }));
    history.go(told - at());
    await landed;
  }
  while (at() < told) history.pushState({ tendDepth: at() + 1 }, "");
}
