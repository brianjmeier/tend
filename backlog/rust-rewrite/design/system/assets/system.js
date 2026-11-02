/* Sheets are written once; this paints each in both appearances. Page chrome only. */
(function () {
  var q = new URLSearchParams(location.search).get("show");
  var stored = null;
  try { stored = localStorage.getItem("tend-ds-show"); } catch (e) {}
  var show = q || stored || "both";
  var root = document.documentElement;
  var mq = window.matchMedia("(prefers-color-scheme: dark)");

  function paintChrome() {
    var dark = show === "dark" || (show === "both" && mq.matches);
    root.setAttribute("data-appearance", dark ? "dark" : "light");
  }

  document.querySelectorAll(".sheet").forEach(function (sheet) {
    var pair = document.createElement("div");
    pair.className = "pair" + (sheet.classList.contains("wide") ? " wide" : "");
    var light = document.createElement("div");
    light.className = "ap ap-light";
    while (sheet.firstChild) light.appendChild(sheet.firstChild);
    var dark = light.cloneNode(true);
    dark.className = "ap ap-dark";
    dark.setAttribute("aria-label", "Dark");
    pair.appendChild(light);
    pair.appendChild(dark);
    sheet.replaceWith(pair);
  });

  function setShow(next) {
    show = next;
    document.body.setAttribute("data-show", show);
    document.querySelectorAll("[data-show-set]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-show-set") === show ? "true" : "false");
    });
    paintChrome();
    try { localStorage.setItem("tend-ds-show", show); } catch (e) {}
  }
  document.querySelectorAll("[data-show-set]").forEach(function (b) {
    b.addEventListener("click", function () { setShow(b.getAttribute("data-show-set")); });
  });
  if (mq.addEventListener) mq.addEventListener("change", paintChrome);
  setShow(show);

  /* The little behaviour a reader expects from a specimen. */
  document.addEventListener("click", function (e) {
    var sw = e.target.closest(".switch[role=switch]");
    if (sw && sw.getAttribute("aria-disabled") !== "true") {
      var on = sw.classList.toggle("on");
      sw.setAttribute("aria-checked", on ? "true" : "false");
      return;
    }
    var o = e.target.closest('[role=radiogroup] .opt:not(.static)');
    if (o) {
      o.closest("[role=radiogroup]").querySelectorAll(".opt").forEach(function (x) {
        var c = x === o;
        x.classList.toggle("chosen", c);
        x.classList.toggle("faded", !c);
        x.setAttribute("aria-checked", c ? "true" : "false");
      });
      return;
    }
    var s = e.target.closest("[data-agent]");
    if (s) {
      var host = s.closest(".ap");
      host.querySelector("[data-agent-state]").setAttribute("data-agent-state", s.getAttribute("data-agent"));
      s.parentNode.querySelectorAll("[data-agent]").forEach(function (b) {
        b.setAttribute("aria-pressed", b === s ? "true" : "false");
      });
    }
  });

  var QUIET = [900,43,43,43,43,43,43,43,43,43,43,43,43,43,43,43,43,42,42,42,42,42,42,1100];
  if (mq && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var f = 0;
    (function step() {
      f = (f + 1) % QUIET.length;
      document.querySelectorAll(".tendy").forEach(function (el) { el.style.setProperty("--f", f); });
      setTimeout(step, QUIET[f]);
    })();
  }
})();
