/* Add to My Calendar: a person's private calendar link (server/calfeed.py), what's in it, and how to add it.

   Drawn the same in Lectern (the offering's Calendar → Add to My Calendar, in a dialog: every offering the person
   is on) and on the course page (a signed-in student, under Course Calendar: every course they're in).
   linkPanel(box, { get, post, team, esc, btn, confirm, toast }):
     get()        → Promise of the link: { url, webcal, google, opts: { kinds, scope? }, fetched }
     post(body)   → the same, after { opts } (what's in it, saved as soon as it's changed) or { reset: true }
     team         the teaching team's: Just Mine / Whole Course
     btn          the page's button class ("lt-btn" in Lectern, "hb-btn" on the course page)
   The link stays the same when what's in it changes: the calendar app picks the change up at its next fetch. */

const KINDS = [
  ["meetings", "Section meetings", "Lectures, tutorials and labs, each week"],
  ["office", "Times to chat", "When the teaching team is available"],
  ["events", "Events", "One-offs on the calendar"],
  ["evals", "Evaluations", "Tests and labs at their times; due dates all day"],
];
const IC = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const CAL_ADD = IC('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8.5 3v4M15.5 3v4M12 13v5M9.5 15.5h5"/>');
const COPY = IC('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>');
const GOOGLE = IC('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>');

let styled = false;
function style() {
  if (styled) return; styled = true;
  const s = document.createElement("style");
  s.textContent = `
.cs{display:grid;gap:16px;font-size:14px;color:var(--ink,#1f2329)}
.cs p{margin:0;line-height:1.5}
.cs-h{margin:0 0 6px;font:600 11.5px/1.2 var(--font-ui,system-ui);letter-spacing:.07em;text-transform:uppercase;color:var(--ink-3,#7a7f87)}
.cs-kinds{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.cs-kind{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border:1px solid var(--line,#d4d5d8);border-radius:9px;background:var(--card,var(--field,#fff));cursor:pointer;line-height:1.35}
.cs-kind:has(input:checked){border-color:var(--accent,#a67c00);background:var(--accent-bg,#fdf3d6)}
.cs-kind input{width:16px;height:16px;margin:1px 0 0;accent-color:var(--accent,#a67c00);flex:none}
.cs-kind b{display:block;font-weight:600;font-size:13.5px}
.cs-kind small{display:block;color:var(--ink-3,#7a7f87);font-size:12.5px}
.cs-scope{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.cs-seg{display:inline-flex;border:1px solid var(--line,#d4d5d8);border-radius:9px;overflow:hidden}
.cs-seg button{border:0;border-left:1px solid var(--line,#d4d5d8);background:none;padding:0 12px;height:32px;font:600 13px var(--font-ui,system-ui);color:var(--ink-2,#4a4f57);cursor:pointer}
.cs-seg button:first-child{border-left:0}
.cs-seg button[aria-pressed="true"]{background:var(--ink,#1f2329);color:var(--card,#fff)}
.cs-scope small{color:var(--ink-3,#7a7f87);font-size:12.5px;flex:1;min-width:200px}
.cs-link{display:flex;gap:8px}
.cs-link input{flex:1;min-width:0;height:36px;padding:0 10px;border:1px solid var(--line,#d4d5d8);border-radius:8px;background:var(--strip,#f4f3ef);color:var(--ink-2,#4a4f57);font:13px ui-monospace,SFMono-Regular,Menlo,monospace}
.cs-acts{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.cs-acts svg,.cs-link svg{width:16px;height:16px}
.cs-foot{display:flex;gap:12px;align-items:baseline;justify-content:space-between;flex-wrap:wrap;color:var(--ink-3,#7a7f87);font-size:12.5px;line-height:1.45}
.cs-reset{border:0;background:none;padding:0;font:600 12.5px var(--font-ui,system-ui);color:var(--danger,#b42318);cursor:pointer}
.cs-reset:hover{text-decoration:underline}
.cs-note{min-height:1em;color:var(--accent,#a67c00);font-weight:600}
@media (max-width:560px){.cs-kinds{grid-template-columns:1fr}}`;
  document.head.append(s);
}

const when = t => t ? new Date(t * 1000).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\.$/, "") : "";   // (en-CA ends with "a.m.")

export async function linkPanel(box, { get, post, team = false, esc, btn = "lt-btn", confirm = async () => window.confirm("Make a new link?"), toast = () => {} }) {
  style();
  box.innerHTML = `<p class="cs-wait">Getting your link…</p>`;
  let L;
  try { L = await get(); } catch (e) { box.innerHTML = `<p>${esc(e.message || "Couldn't get your calendar link.")}</p>`; return; }
  const draw = () => {
    const k = new Set(L.opts.kinds || []), sc = L.opts.scope || "mine";
    box.innerHTML = `<div class="cs">
      <p>Add this link to Google Calendar, Apple Calendar or Outlook once, and ${team ? "every course you're on" : "your courses"} will be there and stay up to date. Your calendar app checks it for changes on its own schedule (Google: every few hours, sometimes up to a day).</p>
      <div><h3 class="cs-h">What's in it</h3><div class="cs-kinds">${KINDS.map(([v, n, h]) => `<label class="cs-kind"><input type="checkbox" data-k="${v}"${k.has(v) ? " checked" : ""}><span><b>${n}</b><small>${h}</small></span></label>`).join("")}</div></div>
      ${team ? `<div class="cs-scope"><span class="cs-seg" role="radiogroup" aria-label="Whose">${[["mine", "Just Mine"], ["all", "Whole Course"]].map(([v, n]) => `<button type="button" role="radio" data-sc="${v}" aria-pressed="${sc === v}" aria-checked="${sc === v}">${n}</button>`).join("")}</span>
        <small>${sc === "mine" ? "The sections you run and your own times to chat. In a course where you run no section, all of them." : "Every section, everyone's times to chat, and every session of each evaluation."}</small></div>` : ""}
      <div><h3 class="cs-h">Your link</h3><div class="cs-link"><input type="text" readonly value="${esc(L.url)}" aria-label="Your calendar link"><button type="button" class="${btn}" data-copy>${COPY}Copy</button></div></div>
      <div class="cs-acts"><a class="${btn} primary" href="${esc(L.google)}" target="_blank" rel="noopener" data-google>${GOOGLE}Add to Google Calendar</a><a class="${btn}" href="${esc(L.webcal)}" data-webcal>${CAL_ADD}Open in Calendar App</a><span class="cs-note" aria-live="polite"></span></div>
      <div class="cs-foot"><span>${L.fetched ? `A calendar app last checked it ${esc(when(L.fetched))}.` : "No calendar app has checked it yet."} Keep it to yourself: anyone with it sees your schedule.</span><button type="button" class="cs-reset" data-reset>Make a New Link</button></div>
    </div>`;
    wire();
  };
  const note = t => { const n = box.querySelector(".cs-note"); if (n) { n.textContent = t; clearTimeout(note.t); note.t = setTimeout(() => { if (n.isConnected) n.textContent = ""; }, 2500); } };
  const save = async opts => {
    try { L = await post({ opts }); draw(); note("Saved"); } catch (e) { toast(`Couldn't save it. ${e.message || ""}`.trim()); draw(); }
  };
  function wire() {
    box.querySelectorAll("[data-k]").forEach(c => { c.onchange = () => save({ ...L.opts, kinds: [...box.querySelectorAll("[data-k]:checked")].map(x => x.dataset.k) }); });
    box.querySelectorAll("[data-sc]").forEach(b => { b.onclick = () => { if (b.dataset.sc !== (L.opts.scope || "mine")) save({ ...L.opts, scope: b.dataset.sc }); }; });
    const inp = box.querySelector(".cs-link input");
    inp.onfocus = () => inp.select();
    box.querySelector("[data-copy]").onclick = async () => {
      try { await navigator.clipboard.writeText(L.url); note("Copied"); } catch (_) { inp.focus(); inp.select(); note("Press Ctrl+C to copy"); }
    };
    box.querySelector("[data-reset]").onclick = async () => {
      if (!await confirm()) return;
      try { L = await post({ reset: true }); draw(); note("New link made"); toast("Made a new calendar link. The old one stopped working: add the new one to your calendar."); } catch (e) { toast(`Couldn't make a new link. ${e.message || ""}`.trim()); }
    };
  }
  draw();
}
