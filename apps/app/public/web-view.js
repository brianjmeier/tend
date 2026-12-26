(function () {
  "use strict";

  var LOWEST = 111;

  var agent = navigator.userAgent;
  var android = /Android (\d+)/.exec(agent);
  var chrome = /Chrome\/(\d+)/.exec(agent);

  function tooOld() {
    var device = agent.indexOf("Mobile") === -1 ? "tablet" : "phone";
    var updated =
      Number(android[1]) < 10
        ? "Chrome and Android System WebView"
        : "Android System WebView";
    var page = document.documentElement;
    var root = document.getElementById("root");

    function say(tag, words, style) {
      var line = document.createElement(tag);
      line.textContent = words;
      line.style.cssText = "margin:0 0 16px;" + style;
      root.appendChild(line);
    }

    page.setAttribute("data-web-view", "too-old");
    page.style.cssText =
      page.getAttribute("data-appearance") === "dark"
        ? "background:#101915;color:#edf6ef"
        : "background:#f4f7f4;color:#12271f";
    document.body.style.cssText =
      "margin:0;overflow:auto;background:transparent;color:inherit";
    root.style.cssText =
      "box-sizing:border-box;max-width:480px;margin:0 auto;padding:96px 24px 24px;font:17px/1.5 system-ui,sans-serif";
    say(
      "h1",
      "This " + device + "'s web view is too old for Tend",
      "font-size:24px;line-height:1.25",
    );
    say(
      "p",
      "Android System WebView draws Tend. This " +
        device +
        " has version " +
        chrome[1] +
        ", and Tend needs " +
        LOWEST +
        " or later.",
      "",
    );
    say(
      "p",
      "Update " + updated + " in the Play Store, then open Tend again.",
      "font-weight:600",
    );
    say(
      "p",
      "No Play Store? Look for a system update in the " +
        device +
        "'s Settings.",
      "",
    );
  }

  function fillIn() {
    if (!URL.canParse)
      URL.canParse = function (url, base) {
        try {
          return Boolean(new URL(url, base));
        } catch (_) {
          return false;
        }
      };

    if (!URL.parse)
      URL.parse = function (url, base) {
        try {
          return new URL(url, base);
        } catch (_) {
          return null;
        }
      };

    if (!Promise.withResolvers)
      Promise.withResolvers = function () {
        var made = {};
        made.promise = new this(function (resolve, reject) {
          made.resolve = resolve;
          made.reject = reject;
        });
        return made;
      };

    if (!AbortSignal.any)
      AbortSignal.any = function (signals) {
        var either = new AbortController();
        Array.from(signals).forEach(function (signal) {
          function stop() {
            either.abort(signal.reason);
          }
          if (signal.aborted) stop();
          else
            signal.addEventListener("abort", stop, { signal: either.signal });
        });
        return either.signal;
      };
  }

  if (android && chrome && Number(chrome[1]) < LOWEST) tooOld();
  else fillIn();
})();
