export function renderWipPage({ invalidPassword = false, unavailable = false } = {}) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow, noarchive">
  <title>Tend — private preview</title>
  <style>
    /* Dark is the default, exactly like the app (tend/ui's warm ramp);
       light follows only an explicit OS preference. */
    :root {
      color-scheme: dark;
      --paper: #191712;
      --card: #211e18;
      --ink: #f4ead9;
      --muted: #b7ac9a;
      --line: #9c9181;
      --accent: #d8ab66;
      --on-accent: #191712;
      --line-soft: rgb(244 234 217 / 7%);
      --line-faint: rgb(244 234 217 / 6%);
      --grain: rgb(244 234 217 / 8%);
      --shadow: 0 1px 2px rgb(0 0 0 / .25), 0 22px 58px rgb(0 0 0 / .44);
      --sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      --mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
    }

    @media (prefers-color-scheme: light) {
      :root {
        color-scheme: light;
        --paper: #faf7f0;
        --card: #fffdf8;
        --ink: #202022;
        --muted: #676460;
        --line: #5d5a56;
        --accent: #2653c5;
        --on-accent: #faf7f0;
        --line-soft: color-mix(in srgb, var(--line) 28%, transparent);
        --line-faint: color-mix(in srgb, var(--line) 14%, transparent);
        --grain: color-mix(in srgb, var(--line) 16%, transparent);
        --shadow: 0 1px 2px rgb(32 32 34 / .05), 0 18px 48px rgb(32 32 34 / .12);
      }
    }

    * { box-sizing: border-box; }

    html { min-width: 320px; min-height: 100%; }

    body {
      min-height: 100vh;
      margin: 0;
      display: grid;
      grid-template-rows: auto 1fr auto;
      font-family: var(--sans);
      color: var(--ink);
      background-color: var(--paper);
      background-image: radial-gradient(var(--grain) 1px, transparent 1px);
      background-size: 22px 22px;
      -webkit-font-smoothing: antialiased;
    }

    header,
    footer,
    main { width: min(100% - 40px, 1080px); margin-inline: auto; }

    header {
      padding-block: 22px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--line-faint);
    }

    .brand { display: inline-flex; align-items: center; gap: 9px; font-weight: 650; }
    .brand svg { width: 21px; height: 21px; stroke: currentColor; }
    .brand span { font-size: 18px; letter-spacing: -.02em; }

    .status {
      font: 600 9px/1 var(--mono);
      letter-spacing: .16em;
      text-transform: uppercase;
      padding: 6px 8px 5px;
      border: 1px solid var(--line-soft);
      border-radius: 4px;
      color: var(--muted);
      background: color-mix(in srgb, var(--card) 82%, transparent);
    }

    main {
      display: grid;
      place-items: center;
      padding-block: clamp(54px, 10vh, 112px);
    }

    .gate {
      width: min(100%, 820px);
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(280px, .8fr);
      background: var(--card);
      border: 1px solid var(--line-soft);
      border-radius: 12px;
      box-shadow: var(--shadow);
      overflow: hidden;
    }

    .intro { padding: clamp(34px, 6vw, 68px); }

    .label {
      display: flex;
      align-items: center;
      gap: 14px;
      color: var(--muted);
      font: 500 10px/1.3 var(--mono);
      letter-spacing: .2em;
      text-transform: uppercase;
    }

    .label::after { content: ""; width: 52px; height: 1px; background: var(--line-soft); }

    h1 {
      max-width: 8.5em;
      margin: 24px 0 18px;
      font-size: clamp(2.45rem, 7vw, 4.2rem);
      line-height: .99;
      letter-spacing: -.045em;
      text-wrap: balance;
    }

    .lede {
      max-width: 35em;
      margin: 0;
      color: var(--muted);
      font-size: 15px;
      line-height: 1.65;
      text-wrap: pretty;
    }

    .unlock {
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: clamp(28px, 5vw, 48px);
      border-left: 1px solid var(--line-faint);
      background: color-mix(in srgb, var(--paper) 58%, var(--card));
    }

    .unlock h2 {
      margin: 0 0 7px;
      font: 600 13px/1.4 var(--mono);
      letter-spacing: .02em;
    }

    .unlock p {
      margin: 0 0 24px;
      color: var(--muted);
      font-size: 13px;
      line-height: 1.55;
    }

    .error {
      margin: -10px 0 18px;
      color: #d99a7c;
      font: 600 11px/1.45 var(--mono);
    }

    @media (prefers-color-scheme: light) {
      .error { color: #a2543f; }
    }

    label {
      display: block;
      margin-bottom: 8px;
      color: var(--muted);
      font: 500 10px/1.2 var(--mono);
      letter-spacing: .14em;
      text-transform: uppercase;
    }

    input,
    button { width: 100%; font: 500 14px/1.2 var(--mono); border-radius: 7px; }

    input {
      height: 44px;
      padding: 0 12px;
      color: var(--ink);
      background: var(--card);
      border: 1px solid var(--line-soft);
    }

    input:hover { border-color: var(--line); }

    input:focus-visible,
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

    button {
      min-height: 44px;
      margin-top: 12px;
      padding: 11px 16px;
      border: 1px solid transparent;
      color: var(--on-accent);
      background: var(--accent);
      cursor: pointer;
      box-shadow: 0 1px 2px rgb(32 32 34 / .08);
    }

    button:hover { filter: brightness(1.06); }

    footer {
      padding-block: 22px 28px;
      color: var(--muted);
      font: 500 10px/1.4 var(--mono);
      letter-spacing: .06em;
      text-align: center;
    }

    @media (max-width: 700px) {
      .gate { grid-template-columns: 1fr; }
      .unlock { border-left: 0; border-top: 1px solid var(--line-faint); }
      .intro { padding-bottom: 42px; }
    }

    @media (max-width: 420px) {
      header, footer, main { width: min(100% - 28px, 1080px); }
      header { padding-block: 17px; }
      .status { letter-spacing: .1em; }
      main { padding-block: 28px; }
      .intro, .unlock { padding-inline: 24px; }
    }
  </style>
</head>
<body>
  <header>
    <div class="brand" aria-label="Tend">
      <svg viewBox="0 0 24 24" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 4.5C11 4.5 4.5 10.5 4.5 19.5C13.5 19.5 19.5 13 19.5 4.5"/>
        <path d="M5.5 18.5C9 14.5 13 10.5 18 6"/>
      </svg>
      <span>Tend</span>
    </div>
    <span class="status">private preview</span>
  </header>

  <main>
    <section class="gate" aria-labelledby="wip-title">
      <div class="intro">
        <div class="label">Work in progress</div>
        <h1 id="wip-title">Tend is still growing.</h1>
        <p class="lede">Tend is a macOS app that gives the workflows you write a place on screen — stations hold your agent sessions, and the agents inside write back. The greenhouse is closed while the first release takes shape; if you have the preview password, you can step inside.</p>
      </div>

      <div class="unlock">
        ${
          unavailable
            ? '<h2>Preview access is temporarily unavailable.</h2><p>The gate is safely closed. Please try again later.</p>'
            : `<h2>Enter the greenhouse</h2>
        <p>This private preview is not ready for visitors yet.</p>
        ${invalidPassword ? '<div class="error" role="alert">That password did not open the gate.</div>' : ""}
        <form method="post" action="/unlock">
          <label for="password">Preview password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
          <button type="submit">Unlock Tend</button>
        </form>`
        }
      </div>
    </section>
  </main>

  <footer>tend.brianmeier.dev · not yet released</footer>
</body>
</html>`;
}
