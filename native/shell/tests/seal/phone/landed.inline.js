if (
  window !== window.top ||
  !["/", "/index.html"].includes(location.pathname)
) {
  const landing = new WebSocket("__REPORT__");
  landing.onopen = () =>
    landing.send(
      JSON.stringify({
        kind: "landed",
        href: location.href,
        framed: window !== window.top,
      }),
    );
}
