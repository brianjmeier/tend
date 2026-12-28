(() => {
  "use strict";

  document.documentElement.dataset.os = ((agent, platform, touch) =>
    /Android/i.test(agent)
      ? "android"
      : /iPhone|iPad|iPod/.test(agent) || (/Mac/i.test(platform) && touch > 1)
        ? "ios"
        : /Mac/i.test(platform)
          ? "mac"
          : /Linux/i.test(platform) && !/CrOS/.test(agent)
            ? "linux"
            : "other")(
    navigator.userAgent,
    navigator.userAgentData?.platform ?? navigator.platform ?? "",
    navigator.maxTouchPoints ?? 0,
  );

  const STORAGE_KEY = "tend-theme";

  const storedTheme = () => {
    try {
      const value = localStorage.getItem(STORAGE_KEY);
      return value === "light" || value === "dark" ? value : null;
    } catch {
      return null;
    }
  };

  const systemTheme = () =>
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";

  const currentTheme = () => storedTheme() ?? systemTheme();

  const applyTheme = (theme) => {
    document.documentElement.dataset.theme = theme;
  };

  const rememberTheme = (theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Keep the choice for this page even when storage is disabled.
    }
  };

  applyTheme(currentTheme());

  const SUN =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.4"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7"/></svg>';
  const MOON =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.2 14.2A8.3 8.3 0 0 1 9.8 3.8a8.3 8.3 0 1 0 10.4 10.4Z"/></svg>';

  const mountToggle = () => {
    const nav = document.querySelector(".site-nav");
    if (nav === null || nav.querySelector(".theme-toggle") !== null) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";

    const renderButton = () => {
      const theme = document.documentElement.dataset.theme;
      const next = theme === "dark" ? "light" : "dark";
      button.innerHTML = theme === "dark" ? SUN : MOON;
      button.title = `Switch to ${next} mode`;
      button.setAttribute("aria-label", button.title);
    };

    button.addEventListener("click", () => {
      const next =
        document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      rememberTheme(next);
      applyTheme(next);
      renderButton();
    });

    renderButton();
    nav.append(button);
  };

  // A clip lasts about a second: it waits until the page has come to rest on it,
  // and the browser's controls would cover the end of it.
  const mountClip = (clip) => {
    const film = clip.querySelector("video");
    const button = document.createElement("button");
    button.type = "button";
    const say = (words) => {
      button.textContent = words;
      button.setAttribute(
        "aria-label",
        `${words}: ${film.getAttribute("aria-label")}`,
      );
    };
    let resting;
    const play = () => {
      clearTimeout(resting);
      inView.disconnect();
      film.currentTime = 0;
      film.play().then(
        () => say("Play again"),
        () => {},
      );
    };
    const inView = new IntersectionObserver(
      (entries) => {
        clearTimeout(resting);
        if (entries.at(-1).intersectionRatio >= 0.9)
          resting = setTimeout(play, 400);
      },
      { threshold: 0.9 },
    );
    say("Play");
    button.addEventListener("click", play);
    film.controls = false;
    clip.append(button);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      inView.observe(film);
  };

  const mount = () => {
    mountToggle();
    document.querySelectorAll(".clip").forEach(mountClip);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
