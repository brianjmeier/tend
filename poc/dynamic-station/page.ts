/** The page the server hands back: Tend's look, one station, and what it
 *  cost to decide it. Plain HTML, one script, no framework. */

export const PAGE = (fixtures: readonly string[], models: readonly string[], styles: readonly string[]): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Dynamic station</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--paper:#f7f7f5;--ink:#1a1a1c;--muted:#6a6a72;--accent:#5b63c9;--green:#387f4b;--amber:#a06b0d;--red:#b94237;--line:#e4e4e0}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:400 13px/1.45 Geist,"SF Pro Text",-apple-system,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:760px;margin:0 auto;padding:28px 20px 80px}
h1{font-size:15px;font-weight:600;margin:0 0 2px}
.sub{color:var(--muted);margin:0 0 18px}
.bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 0 16px;border-bottom:1px solid var(--line)}
.zdr{display:flex;align-items:center;gap:10px;background:#efeee8;border-bottom:1px solid var(--line);padding:6px 12px;font-size:12px;color:var(--ink)}
.zdr-mark{width:7px;height:7px;border-radius:50%;background:var(--amber);flex:none}
select{font:inherit;padding:5px 8px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}
button{font:500 13px/1 Geist,system-ui,sans-serif;height:28px;padding:0 12px;border-radius:6px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer}
button:disabled{opacity:.4;cursor:default}
.plate{height:28px;display:flex;align-items:center;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin-top:14px}
.row{display:grid;grid-template-columns:14px 1px minmax(0,1fr) auto minmax(40px,auto);align-items:center;column-gap:10px;height:46px;border-bottom:1px solid var(--line)}
.track{display:flex;justify-content:center}
.dot{width:7px;height:7px;border-radius:50%;border:1px solid transparent}
.dot.working{background:var(--green);border-color:var(--green);animation:pulse 1.6s ease-in-out infinite}
.dot.settled{background:var(--green);border-color:var(--green)}
.dot.queued{background:transparent;border-color:var(--green)}
.dot.needs{background:var(--amber);border-color:var(--amber)}
.dot.broken,.dot.lost{background:var(--red);border-color:var(--red)}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}
.rule{height:46px;background:var(--line)}
.body{min-width:0}
.eyebrow{display:flex;gap:6px;align-items:baseline;font-size:11px;color:var(--muted)}
.word{color:var(--ink);font-weight:500}
.word.needs,.word.broken,.word.lost{color:var(--amber)}
.word.broken,.word.lost{color:var(--red)}
.name{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.second{font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chips{display:flex;gap:4px}
.chip{font-size:10px;color:var(--muted);border:1px solid var(--line);border-radius:4px;padding:1px 5px;white-space:nowrap}
.press{height:24px;padding:0 9px;white-space:nowrap;font:500 11px/1 Geist,system-ui,sans-serif;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}
.omitted{margin-top:18px;font-size:11px;color:var(--muted)}
.attempts{margin-top:30px;border-top:1px solid var(--line);padding-top:12px}
.attempt{font-size:11px;color:var(--muted);padding:6px 0;border-bottom:1px solid var(--line)}
.attempt b{color:var(--ink);font-weight:500}
.bad{color:var(--red)}
details pre{white-space:pre-wrap;word-break:break-word;background:#fff;border:1px solid var(--line);border-radius:6px;padding:8px;font-size:10.5px;max-height:280px;overflow:auto}
.note{font-size:11px;color:var(--muted);margin-top:10px}
</style></head>
<body><main>
<h1>Dynamic station</h1>
<p class="sub">Pull requests, drawn by whoever answers the brief.</p>
<div class="bar">
  <select id="source">${fixtures.map((name, index) => `<option value="fixture:${index}">fixture ${index + 1} — ${name}</option>`).join("")}<option value="live">live — gh pr list</option></select>
  <select id="model"><option value="rules">rules (the floor)</option><option value="jev">jev — typesafe.ai</option>${models.map((id) => `<option value="${id}">${id}</option>`).join("")}</select>
  <select id="reasoning"><option value="">reasoning: as the table says</option>${styles.map((style) => `<option value="${style}">${style}</option>`).join("")}</select>
  <button id="go">Decide</button>
</div>
<div id="zdr" class="zdr" role="status"><span class="zdr-mark"></span><span id="zdr-text">ZDR is not on at typesafe.ai; the jev model sends these rows&#39; facts there.</span></div>
<div id="page"></div>
<div id="attempts" class="attempts"></div>
<script>
const $ = (id) => document.getElementById(id)
const escape = (value) => String(value ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))
const zdrSentence = (model) => model === "jev"
  ? "ZDR is not on. Every fact of these rows — titles, branches, check names, bodies, worker reports — leaves this machine for typesafe.ai when the model is jev. Run it only over repositories you accept that for."
  : "ZDR is not on at typesafe.ai; the jev model sends these rows' facts there."
const rowOf = (id, row) => \`<div class="row"><div class="track"><span class="dot \${escape(row.state)}"></span></div><div class="rule"></div><div class="body">
  <div class="eyebrow"><span class="word \${escape(row.state)}">\${escape(row.word)}</span><span class="name">\${escape(row.name)}</span></div>
  <div class="second">\${escape(row.second || "")}</div></div>
  <div class="chips">\${(row.chips || []).map((chip) => \`<span class="chip">\${escape(chip)}</span>\`).join("")}</div>
  <div>\${row.lead ? \`<button class="press" title="\${escape(row.lead.verb)}">\${escape(row.lead.label)}</button>\` : ""}</div></div>\`
const draw = (render) => {
  const plates = render.plates.map((plate) => \`<div class="plate">\${escape(plate.label)}</div>\` + plate.rowIds.map((id) => rowOf(id, render.rows[id] || {})).join("")).join("")
  const left = (render.omitted || []).length ? \`<div class="omitted">not drawn — \${render.omitted.map((one) => escape(one.id + ": " + one.why)).join(" · ")}</div>\` : ""
  const note = render.note ? \`<div class="note">\${escape(render.note)}</div>\` : ""
  $("page").innerHTML = plates + left + note
}
const drawAttempts = (answer) => {
  const head = \`<div class="attempt"><b>\${escape(answer.decider)}</b> · \${answer.rowCount} rows · \${answer.totalMs}ms · \${answer.totalTokens} tokens\${answer.why ? " · " + escape(answer.why) : ""}</div>\`
  $("attempts").innerHTML = head + answer.attempts.map((attempt, index) => \`<div class="attempt"><b>attempt \${index + 1}</b> · \${attempt.latencyMs}ms · \${attempt.usage.total} tokens (\${attempt.usage.reasoning} reasoning) · \${attempt.errors.length ? \`<span class="bad">\${attempt.errors.map(escape).join(" | ")}</span>\` : "inside the contract"}
  <details><summary>raw</summary><pre>\${escape(attempt.raw)}</pre></details></div>\`).join("")
}
const decide = async () => {
  $("go").disabled = true
  $("zdr-text").textContent = zdrSentence($("model").value)
  $("attempts").innerHTML = '<div class="attempt">deciding…</div>'
  const source = $("source").value
  const query = new URLSearchParams({ model: $("model").value, reasoning: $("reasoning").value })
  if (source === "live") query.set("source", "live")
  else { query.set("source", "fixture"); query.set("n", String(Number(source.split(":")[1]) + 1)) }
  try {
    const answer = await (await fetch("/api/decide?" + query)).json()
    if (answer.render) draw(answer.render); else $("page").innerHTML = '<div class="omitted bad">' + escape(answer.error || "no render") + '</div>'
    drawAttempts(answer)
  } catch (trouble) {
    $("page").innerHTML = '<div class="omitted bad">' + escape(String(trouble)) + '</div>'
    $("attempts").innerHTML = ""
  } finally { $("go").disabled = false }
}
$("go").addEventListener("click", decide)
$("model").addEventListener("change", () => { $("zdr-text").textContent = zdrSentence($("model").value) })
decide()
</script>
</main></body></html>`
