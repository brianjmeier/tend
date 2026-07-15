const APP_HEADER_HEIGHT = 56;
const ICONS = {
  archive: "./assets/archive.svg",
  close: "./assets/x.svg",
  maximize: "./assets/maximize-2.svg",
  minimize: "./assets/minimize-2.svg",
  resize: "./assets/move-diagonal-2.svg",
  retry: "./assets/rotate-ccw.svg",
  source: "./assets/folder-code.svg",
};

const initialContexts = [
  {
    id: "pr-babysitters",
    title: "PR Babysitters",
    status: "idle",
    availability: "available",
    sessions: [
      {
        id: "babysitters-login",
        title: "PR #123 · Fix login button",
        lifecycle: "alive",
        purpose: "Respond to requested changes and keep the pull request healthy",
        lines: [
          "Session attached",
          "Context: PR Babysitters",
          "Review status: requested changes",
          "",
          "Waiting for the next instruction.",
        ],
      },
      {
        id: "babysitters-buy",
        title: "PR #124 · Add buy screen",
        lifecycle: "alive",
        purpose: "Watch review and checks for the buy screen",
        lines: [
          "Session attached",
          "Context: PR Babysitters",
          "Review status: pending review",
          "",
          "Waiting for the next instruction.",
        ],
      },
    ],
  },
  {
    id: "pr-reviewers",
    title: "PR Reviewers",
    status: "idle",
    availability: "available",
    sessions: [
      {
        id: "reviewers-login",
        title: "PR #123 · Fix login button",
        lifecycle: "alive",
        purpose: "Review the login fix for correctness and accessibility",
        lines: [
          "Session attached",
          "Context: PR Reviewers",
          "Goal: Review the login fix so users can sign in successfully.",
          "",
          "Review notes:",
          "1. Inspect the login form",
          "2. Check validation and keyboard behavior",
          "3. Run the focused tests",
          "",
          "Ready for input.",
        ],
      },
      {
        id: "reviewers-checkout",
        title: "PR #131 · Review checkout",
        lifecycle: "starting",
        purpose: "Review the checkout changes",
        lines: [
          "Session is starting",
          "Context: PR Reviewers",
          "",
          "The interactive surface will appear here.",
        ],
      },
    ],
  },
  {
    id: "workers",
    title: "Workers",
    status: "idle",
    availability: "available",
    wide: true,
    sessions: [
      {
        id: "workers-buy-endpoint",
        title: "Add buy endpoint",
        lifecycle: "alive",
        purpose: "Implement the buy endpoint and tests",
        lines: [
          "Session attached",
          "Context: Workers",
          "Goal: Add buy endpoint with request validation and tests.",
          "",
          "Scaffolded endpoint: POST /api/buy",
          "Created file: src/routes/buy.ts",
          "Created test: tests/buy.test.ts",
          "",
          "Next: implement request validation and endpoint logic.",
        ],
      },
      {
        id: "workers-cancel-button",
        title: "Add cancel button",
        lifecycle: "alive",
        purpose: "Add a clear cancel action to checkout",
        lines: [
          "Session attached",
          "Context: Workers",
          "Goal: Add a cancel button to checkout.",
          "",
          "Ready for input.",
        ],
      },
      {
        id: "workers-cancel-endpoint",
        title: "Add cancel endpoint",
        lifecycle: "alive",
        purpose: "Implement the cancellation endpoint",
        lines: [
          "Session attached",
          "Context: Workers",
          "Goal: Add a cancellation endpoint and tests.",
          "",
          "Ready for input.",
        ],
      },
      {
        id: "workers-buy-screen",
        title: "Add buy screen",
        lifecycle: "alive",
        purpose: "Build the buy screen",
        lines: [
          "Session attached",
          "Context: Workers",
          "Goal: Build the buy screen.",
          "",
          "Ready for input.",
        ],
      },
    ],
  },
];

const state = {
  contexts: structuredClone(initialContexts),
  openWindows: new Map(),
  activeWindowId: null,
  newSessionContextId: null,
  zIndex: 1,
  toastTimer: null,
};

const elements = {
  shell: document.querySelector("#appShell"),
  canvas: document.querySelector("#contextCanvas"),
  windowLayer: document.querySelector("#windowLayer"),
  connectionStatus: document.querySelector("#connectionStatus"),
  connectionLabel: document.querySelector("#connectionLabel"),
  retryConnectionButton: document.querySelector("#retryConnectionButton"),
  createContextButton: document.querySelector("#createContextButton"),
  createContextDialog: document.querySelector("#createContextDialog"),
  createContextForm: document.querySelector("#createContextForm"),
  newSessionDialog: document.querySelector("#newSessionDialog"),
  newSessionForm: document.querySelector("#newSessionForm"),
  newSessionContextLabel: document.querySelector("#newSessionContextLabel"),
  reviewStatesButton: document.querySelector("#reviewStatesButton"),
  reviewStatesDialog: document.querySelector("#reviewStatesDialog"),
  toast: document.querySelector("#toast"),
};

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function createIconButton(className, icon, label, title = label) {
  const button = createElement("button", className);
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.title = title;
  const image = document.createElement("img");
  image.src = icon;
  image.alt = "";
  button.append(image);
  return button;
}

function findContext(contextId) {
  return state.contexts.find((context) => context.id === contextId);
}

function findSession(contextId, sessionId) {
  return findContext(contextId)?.sessions.find((session) => session.id === sessionId);
}

function activeSessions(context) {
  return context.sessions.filter((session) => !session.archived);
}

function lifecycleLabel(session) {
  if (state.openWindows.has(session.id)) return "open";
  if (session.lifecycle === "starting") return "starting";
  if (session.lifecycle === "missing") return "missing";
  return "";
}

function showToast(message) {
  window.clearTimeout(state.toastTimer);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  state.toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, 3200);
}

function renderCanvas() {
  elements.canvas.replaceChildren();

  for (const context of state.contexts) {
    const sessions = activeSessions(context);

    const classes = [
      "context-region",
      context.wide ? "context-region--wide" : "",
      context.loadError ? "context-region--error" : "",
      context.isNew ? "is-new" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const region = createElement("section", classes);
    region.dataset.contextId = context.id;
    region.setAttribute("aria-labelledby", "context-title-" + context.id);

    const header = createElement("header", "context-region__header");
    const titleGroup = createElement("div", "context-region__title");
    const titleLine = createElement("div", "context-region__title-line");
    const title = createElement("h2", "", context.title);
    title.id = "context-title-" + context.id;

    const status = createElement("span", "context-status");
    const dotClass = context.loadError ? "status-dot status-dot--danger" : "status-dot";
    const dot = createElement("span", dotClass);
    dot.setAttribute("aria-hidden", "true");
    status.append(
      dot,
      document.createTextNode(context.loadError ? "load failed" : context.status),
    );
    titleLine.append(title, status);
    titleGroup.append(
      titleLine,
      createElement(
        "span",
        "context-region__count",
        sessions.length + " " + (sessions.length === 1 ? "session" : "sessions"),
      ),
    );

    const newSessionButton = createElement(
      "button",
      "paper-button paper-button--accent",
      "New session",
    );
    newSessionButton.type = "button";
    newSessionButton.disabled = Boolean(context.loadError);
    newSessionButton.addEventListener("click", () => openNewSessionDialog(context.id));

    header.append(titleGroup, newSessionButton);
    region.append(header);

    if (context.loadError) {
      region.append(renderContextLoadError(context));
    }

    const grid = createElement("div", "session-grid");
    if (sessions.length === 0) {
      grid.append(
        createElement("div", "empty-context", "No active sessions."),
      );
    } else {
      for (const session of sessions) {
        grid.append(renderSessionRow(context, session));
      }
    }
    region.append(grid);

    elements.canvas.append(region);
    context.isNew = false;
  }
}

function renderContextLoadError(context) {
  const error = createElement("section", "context-load-error");
  error.setAttribute("role", "alert");
  const copy = createElement("div", "context-load-error__copy");
  copy.append(
    createElement("strong", "", context.loadError.title),
    createElement("span", "", context.loadError.message),
  );

  const actions = createElement("div", "context-load-error__actions");
  const retry = createIconButton(
    "compact-action",
    ICONS.retry,
    "Retry loading " + context.title,
    "Retry",
  );
  retry.append(document.createTextNode("Retry"));
  retry.addEventListener("click", () => {
    context.loadError = null;
    context.status = "idle";
    renderCanvas();
    showToast(context.title + " loaded from its source.");
  });

  const openSource = createIconButton(
    "compact-action",
    ICONS.source,
    "Open source for " + context.title,
    "Open source",
  );
  openSource.append(document.createTextNode("Open source"));
  openSource.addEventListener("click", () => {
    showToast("Production Tend will open the source for " + context.title + ".");
  });

  actions.append(retry, openSource);
  error.append(copy, actions);
  return error;
}

function renderSessionRow(context, session) {
  const row = createElement(
    "article",
    "session-row" + (session.isNew ? " is-new" : ""),
  );
  row.dataset.sessionId = session.id;
  row.title = "Drag to another context to move this session";
  makeSessionRowDraggable(row, context, session);

  const openButton = createElement("button", "session-row__open");
  openButton.type = "button";
  openButton.setAttribute("aria-label", "Open " + session.title);
  openButton.addEventListener("click", () => openSession(context.id, session.id));

  const title = createElement("span", "session-row__title", session.title);
  const label = lifecycleLabel(session);
  openButton.append(title);
  if (label) {
    const stateClasses = [
      "session-row__state",
      label === "open" ? "session-row__state--open" : "",
      label === "missing" ? "session-row__state--missing" : "",
    ]
      .filter(Boolean)
      .join(" ");
    openButton.append(createElement("span", stateClasses, label));
  }

  const archiveButton = createIconButton(
    "session-row__archive",
    ICONS.archive,
    "Archive " + session.title,
    "Archive session",
  );
  archiveButton.addEventListener("click", (event) => {
    event.stopPropagation();
    archiveSession(context.id, session.id);
  });

  row.append(openButton, archiveButton);
  session.isNew = false;
  return row;
}

function makeSessionRowDraggable(row, context, session) {
  let suppressClick = false;

  row.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || event.target.closest(".session-row__archive")) return;

    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let targetRegion = null;

    const onMove = (moveEvent) => {
      if (!dragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) {
        return;
      }

      dragging = true;
      suppressClick = true;
      row.classList.add("is-dragging");
      document.body.classList.add("is-moving-session");
      targetRegion?.classList.remove("is-drop-target");
      targetRegion = null;

      const candidate = document
        .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
        ?.closest(".context-region");
      const targetContext = candidate ? findContext(candidate.dataset.contextId) : null;
      if (targetContext && targetContext.id !== context.id && !targetContext.loadError) {
        targetRegion = candidate;
        targetRegion.classList.add("is-drop-target");
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      row.classList.remove("is-dragging");
      document.body.classList.remove("is-moving-session");
      targetRegion?.classList.remove("is-drop-target");
      if (dragging && targetRegion) {
        moveSession(context.id, targetRegion.dataset.contextId, session.id);
      }
      window.setTimeout(() => {
        suppressClick = false;
      });
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });

  row.addEventListener(
    "click",
    (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
}

function openSession(contextId, sessionId, options = {}) {
  const existing = state.openWindows.get(sessionId);
  if (existing) {
    raiseWindow(existing);
    if (options.focused) setFocused(existing, true);
    return;
  }

  const context = findContext(contextId);
  const session = findSession(contextId, sessionId);
  if (!context || !session || session.archived) return;

  const windowElement = buildSessionWindow(context, session);
  state.openWindows.set(sessionId, windowElement);
  elements.windowLayer.append(windowElement);
  raiseWindow(windowElement);
  renderCanvas();

  if (options.focused) setFocused(windowElement, true);
  window.setTimeout(() => windowElement.classList.remove("is-new"), 400);
}

function buildSessionWindow(context, session) {
  const windowElement = createElement("section", "session-window is-new");
  windowElement.dataset.contextId = context.id;
  windowElement.dataset.sessionId = session.id;
  windowElement.setAttribute("role", "dialog");
  windowElement.setAttribute("aria-modal", "false");
  windowElement.setAttribute("aria-labelledby", "window-title-" + session.id);

  const width = Math.min(
    680,
    window.innerWidth - 64,
    Math.max(560, Math.round(window.innerWidth * 0.38)),
  );
  const height = Math.min(
    490,
    window.innerHeight - 138,
    Math.max(380, Math.round(window.innerHeight * 0.49)),
  );
  const scenario = new URLSearchParams(window.location.search).get("state");
  const multiWindowLayout = scenario === "multi";
  const defaultLeft = Math.max(24, window.innerWidth - width - 38 - state.openWindows.size * 36);
  const defaultTop = Math.max(24, 62 + state.openWindows.size * 32);
  const left = multiWindowLayout
    ? session.id === "reviewers-login"
      ? window.innerWidth - width - 32
      : Math.max(32, window.innerWidth - width * 2 - 20)
    : defaultLeft;
  const top = multiWindowLayout
    ? session.id === "reviewers-login"
      ? 48
      : Math.min(230, window.innerHeight - APP_HEADER_HEIGHT - height - 16)
    : defaultTop;
  windowElement.style.left = left + "px";
  windowElement.style.top = top + "px";
  windowElement.style.width = width + "px";
  windowElement.style.height = height + "px";

  const bar = createElement("header", "session-window__bar");
  const breadcrumb = createElement("div", "session-window__breadcrumb");
  breadcrumb.id = "window-title-" + session.id;
  breadcrumb.append(
    createElement("span", "breadcrumb-context", context.title),
    document.createTextNode(" / "),
    createElement("strong", "", session.title),
  );

  const controls = createElement("div", "session-window__controls");
  const focusButton = createIconButton(
    "window-button",
    ICONS.maximize,
    "Maximize " + session.title,
    "Maximize",
  );
  focusButton.dataset.action = "focus";
  focusButton.addEventListener("click", () => {
    setFocused(windowElement, !windowElement.classList.contains("is-focused"));
  });

  const detachButton = createIconButton(
    "window-button",
    ICONS.close,
    "Close " + session.title + " window; the session keeps running",
    "Close window",
  );
  detachButton.addEventListener("click", () => detachSession(session.id));
  controls.append(focusButton, detachButton);
  bar.append(breadcrumb);

  if (session.lifecycle === "starting") {
    bar.append(createElement("span", "session-window__health", "Starting"));
  } else if (session.lifecycle === "missing") {
    const health = createElement("span", "session-window__health session-window__health--error");
    health.append(document.createTextNode("Connection lost"));
    const retry = createIconButton(
      "icon-button icon-button--compact",
      ICONS.retry,
      "Retry session connection",
      "Retry",
    );
    retry.addEventListener("click", () => {
      session.lifecycle = "alive";
      health.remove();
      showToast("Session connection restored.");
    });
    health.append(retry);
    bar.append(health);
  }
  bar.append(controls);

  const surface = createElement("div", "session-surface");
  const log = createElement("pre", "session-surface__log", session.lines.join("\n"));
  const prompt = createElement("div", "session-prompt");
  prompt.append(
    createElement("span", "", ">"),
    createElement("span", "session-prompt__cursor"),
  );
  surface.append(log, prompt);

  const composer = createElement("form", "session-composer");
  const label = createElement("label", "sr-only", "Send input to " + session.title);
  const input = document.createElement("input");
  input.id = "session-input-" + session.id;
  input.type = "text";
  input.name = "sessionInput";
  input.placeholder = session.purpose;
  input.autocomplete = "off";
  label.htmlFor = input.id;
  const sendButton = createElement(
    "button",
    "paper-button paper-button--accent",
    "Send",
  );
  sendButton.type = "submit";
  composer.append(label, input, sendButton);
  composer.addEventListener("submit", (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) {
      input.focus();
      return;
    }
    session.lines.push("> " + value, "", "Input sent to the running session.");
    log.textContent = session.lines.join("\n");
    input.value = "";
    surface.scrollTop = surface.scrollHeight;
  });

  const resizeHandle = createIconButton(
    "session-resize-handle",
    ICONS.resize,
    "Resize " + session.title + " session",
    "Resize",
  );

  windowElement.append(bar, surface, composer, resizeHandle);
  windowElement.addEventListener("pointerdown", () => raiseWindow(windowElement));
  makeDraggable(windowElement, bar);
  makeResizable(windowElement, resizeHandle);
  return windowElement;
}

function makeDraggable(windowElement, handle) {
  handle.addEventListener("pointerdown", (event) => {
    if (
      event.button !== 0 ||
      windowElement.classList.contains("is-focused") ||
      event.target.closest("button")
    ) {
      return;
    }

    const rect = windowElement.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = rect.left;
    const startTop = rect.top - APP_HEADER_HEIGHT;
    handle.setPointerCapture(event.pointerId);

    const onMove = (moveEvent) => {
      const nextLeft = Math.min(
        window.innerWidth - windowElement.offsetWidth - 16,
        Math.max(16, startLeft + moveEvent.clientX - startX),
      );
      const nextTop = Math.min(
        window.innerHeight - APP_HEADER_HEIGHT - windowElement.offsetHeight - 16,
        Math.max(16, startTop + moveEvent.clientY - startY),
      );
      windowElement.style.left = nextLeft + "px";
      windowElement.style.top = nextTop + "px";
    };

    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
    };

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  });
}

function makeResizable(windowElement, handle) {
  handle.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || windowElement.classList.contains("is-focused")) return;

    const rect = windowElement.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = rect.width;
    const startHeight = rect.height;
    const onMove = (moveEvent) => {
      const maxWidth = Math.min(760, window.innerWidth - rect.left - 16);
      const maxHeight = window.innerHeight - rect.top - 16;
      const nextWidth = Math.min(
        maxWidth,
        Math.max(560, startWidth + moveEvent.clientX - startX),
      );
      const nextHeight = Math.min(
        maxHeight,
        Math.max(380, startHeight + moveEvent.clientY - startY),
      );
      windowElement.style.width = nextWidth + "px";
      windowElement.style.height = nextHeight + "px";
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });
}

function raiseWindow(windowElement) {
  state.zIndex += 1;
  state.activeWindowId = windowElement.dataset.sessionId;
  for (const openWindow of state.openWindows.values()) {
    openWindow.classList.toggle("is-active", openWindow === windowElement);
  }
  windowElement.style.zIndex = String(state.zIndex);
}

function setFocused(windowElement, focused) {
  if (focused) {
    for (const openWindow of state.openWindows.values()) {
      if (openWindow !== windowElement) {
        openWindow.classList.remove("is-focused");
        updateFocusControl(openWindow, false);
      }
    }
  }
  windowElement.classList.toggle("is-focused", focused);
  updateFocusControl(windowElement, focused);
  elements.shell.classList.toggle(
    "has-focused-window",
    Array.from(state.openWindows.values()).some((openWindow) =>
      openWindow.classList.contains("is-focused"),
    ),
  );
  raiseWindow(windowElement);
}

function updateFocusControl(windowElement, focused) {
  const button = windowElement.querySelector('[data-action="focus"]');
  const session = findSession(windowElement.dataset.contextId, windowElement.dataset.sessionId);
  const title = session?.title ?? "session";
  button.querySelector("img").src = focused ? ICONS.minimize : ICONS.maximize;
  button.setAttribute(
    "aria-label",
    (focused ? "Minimize " : "Maximize ") + title,
  );
  button.title = focused ? "Minimize to canvas" : "Maximize";
}

function detachSession(sessionId) {
  const windowElement = state.openWindows.get(sessionId);
  if (!windowElement) return;
  const context = findContext(windowElement.dataset.contextId);
  const session = findSession(windowElement.dataset.contextId, sessionId);
  windowElement.remove();
  state.openWindows.delete(sessionId);
  elements.shell.classList.toggle(
    "has-focused-window",
    Array.from(state.openWindows.values()).some((openWindow) =>
      openWindow.classList.contains("is-focused"),
    ),
  );
  renderCanvas();
  showToast(
    "Closed the window — " +
      (session?.title ?? "the session") +
      " keeps running in " +
      (context?.title ?? "its context") +
      ".",
  );
}

function archiveSession(contextId, sessionId) {
  const session = findSession(contextId, sessionId);
  if (!session) return;
  if (state.openWindows.has(sessionId)) detachSession(sessionId);
  session.archived = true;
  renderCanvas();
  showToast("Archived " + session.title + ". Its program and session were closed.");
}

function moveSession(sourceContextId, targetContextId, sessionId) {
  if (!targetContextId || sourceContextId === targetContextId) return;
  const source = findContext(sourceContextId);
  const target = findContext(targetContextId);
  const index = source?.sessions.findIndex((session) => session.id === sessionId) ?? -1;
  if (!source || !target || target.loadError || index < 0) return;

  const moved = source.sessions.splice(index, 1);
  const session = moved[0];
  session.isNew = true;
  target.sessions.unshift(session);

  const openWindow = state.openWindows.get(sessionId);
  if (openWindow) {
    openWindow.dataset.contextId = target.id;
    openWindow.querySelector(".breadcrumb-context").textContent = target.title;
  }

  renderCanvas();
  showToast("Moved " + session.title + " to " + target.title + ".");
}

function openNewSessionDialog(contextId) {
  const context = findContext(contextId);
  if (!context) return;
  state.newSessionContextId = contextId;
  elements.newSessionContextLabel.textContent = context.title;
  elements.newSessionDialog.showModal();
  window.setTimeout(() => {
    elements.newSessionForm.elements.sessionTitle.select();
  });
}

function applyScenario() {
  const scenario = new URLSearchParams(window.location.search).get("state") ?? "canvas";

  if (scenario === "stale") {
    elements.connectionStatus.hidden = false;
    elements.connectionLabel.textContent = "Connection lost";
  }

  if (scenario === "errors") {
    const babysitters = findContext("pr-babysitters");
    const reviewers = findContext("pr-reviewers");
    babysitters.loadError = {
      title: "Context source could not be loaded",
      message:
        "Tend could not find or import this context's source. Its known sessions remain visible, but new sessions are disabled until the source loads.",
    };
    reviewers.loadError = {
      title: "Context update failed",
      message:
        "The last working definition is still active. Retry the update or open the source to fix the import error.",
    };
  }

  if (scenario === "dense") {
    state.contexts.push(
      {
        id: "release-notes",
        title: "Release notes",
        status: "watching",
        availability: "available",
        sessions: Array.from({ length: 5 }, (_, index) => ({
          id: "release-note-" + index,
          title: "Prepare release note " + (index + 1),
          lifecycle: "alive",
          purpose: "Prepare the next release note",
          lines: ["Session attached", "Context: Release notes", "", "Ready for input."],
        })),
      },
      {
        id: "support",
        title: "Support queue with a deliberately long title",
        status: "idle",
        availability: "available",
        sessions: [],
      },
    );
  }

  renderCanvas();

  if (scenario === "multi") {
    openSession("pr-reviewers", "reviewers-login");
    openSession("workers", "workers-buy-endpoint");
  }

  if (scenario === "focused") {
    openSession("workers", "workers-buy-endpoint", { focused: true });
  }
}

elements.createContextButton.addEventListener("click", () => {
  elements.createContextDialog.showModal();
  window.setTimeout(() => elements.createContextForm.elements.contextTitle.select());
});

elements.createContextForm.addEventListener("submit", (event) => {
  if (event.submitter?.value !== "default") return;
  event.preventDefault();
  const formData = new FormData(elements.createContextForm);
  const title = String(formData.get("contextTitle") ?? "").trim();
  if (!title) return;
  const id = "prototype-context-" + Date.now();
  state.contexts.push({
    id,
    title,
    status: "idle",
    availability: "available",
    sessions: [],
    isNew: true,
  });
  elements.createContextDialog.close();
  renderCanvas();
  document.querySelector('[data-context-id="' + id + '"]')?.scrollIntoView({
    behavior: "smooth",
    block: "center",
  });
  showToast("Added " + title + " to this prototype canvas.");
});

elements.newSessionForm.addEventListener("submit", (event) => {
  if (event.submitter?.value !== "default") return;
  event.preventDefault();
  const context = findContext(state.newSessionContextId);
  if (!context) return;
  const formData = new FormData(elements.newSessionForm);
  const title = String(formData.get("sessionTitle") ?? "").trim();
  const purpose = String(formData.get("sessionPurpose") ?? "").trim();
  if (!title || !purpose) return;
  const session = {
    id: "prototype-session-" + Date.now(),
    title,
    lifecycle: "starting",
    purpose,
    isNew: true,
    lines: [
      "Session is starting",
      "Context: " + context.title,
      "Goal: " + purpose,
      "",
      "The interactive surface will appear here.",
    ],
  };
  context.sessions.unshift(session);
  elements.newSessionDialog.close();
  renderCanvas();
  openSession(context.id, session.id);
});

elements.reviewStatesButton.addEventListener("click", () => {
  elements.reviewStatesDialog.showModal();
});

elements.retryConnectionButton.addEventListener("click", () => {
  elements.connectionLabel.textContent = "Reconnecting";
  elements.retryConnectionButton.disabled = true;
  window.setTimeout(() => {
    elements.connectionStatus.hidden = true;
    elements.retryConnectionButton.disabled = false;
    elements.connectionLabel.textContent = "Connection lost";
    showToast("Connection restored. The retained canvas is current again.");
  }, 700);
});

window.addEventListener("resize", () => {
  for (const windowElement of state.openWindows.values()) {
    if (windowElement.classList.contains("is-focused")) continue;
    const rect = windowElement.getBoundingClientRect();
    const maxLeft = Math.max(16, window.innerWidth - rect.width - 16);
    const maxTop = Math.max(
      16,
      window.innerHeight - APP_HEADER_HEIGHT - rect.height - 16,
    );
    windowElement.style.left = Math.min(rect.left, maxLeft) + "px";
    windowElement.style.top = Math.min(rect.top - APP_HEADER_HEIGHT, maxTop) + "px";
  }
});

applyScenario();
