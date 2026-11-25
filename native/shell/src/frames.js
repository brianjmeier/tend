if (window !== window.top) {
  for (const name of Object.getOwnPropertyNames(window)) {
    if (/^(webkit)?RTC|^WebTransport/.test(name)) delete window[name]
  }
}
