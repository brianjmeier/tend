if (window !== window.top) {
  for (const name of Object.getOwnPropertyNames(window)) {
    if (/^(webkit)?RTC|^WebTransport/.test(name)) delete window[name];
  }
  delete window.ipc;
  delete window.UserMessageHandler?.prototype.postMessage;
  delete window.WebKitNamespace?.prototype.messageHandlers;
  delete window.UserMessageHandler;
  delete window.UserMessageHandlersNamespace;
  delete window.WebKitNamespace;
}
