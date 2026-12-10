(() => {
"use strict";
// v3.14 (Oct 29): picker search keeps every typed word (multi-word Hebrew) · price per unit / 100 g / 100 ml / roll under each option · sort by unit price
// v3.13 (Oct 22): Master list (every item ever ordered, once each, with Add again) · the dot deletes a line · no Bought section
// v3.10 (Oct 19): priority is just High / Low (tap toggles; new items Low; old Medium reads as Low)
// v3.9 (Oct 19): a simple list — lines stay as typed, nicknames link them to products (grey dot), Details toggle
// v3.8 (Oct 19): Start order (live pickup slots) · order status strip · Update order (diff) · Last order after the deadline
const CFG = window.STORE;
const PRI = { 3: "High", 1: "Low" };
const p2 = (p) => (p === 3 ? 3 : 1);   // v3.10: two levels; anything else (old Medium) = Low
const $ = (s) => document.querySelector(s);

// ---------- list identity (shared by URL) ----------
const qsList = new URLSearchParams(location.search).get("list");
const LIST = ((qsList || localStorage.getItem(CFG.key + ":list") || CFG.defaultList)
  .toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40)) || CFG.defaultList;
localStorage.setItem(CFG.key + ":list", LIST);
const LS = CFG.key + ":data:" + LIST;
const API = "/api/list/" + LIST;

// ---------- local state (cache works offline) ----------
let state;
try { state = JSON.parse(localStorage.getItem(LS)) || {}; } catch { state = {}; }
state.items = state.items || {};     // id -> item
for (const it of Object.values(state.items)) if (it && it.pri !== 3) it.pri = 1;   // v3.10: old Medium -> Low
state.pending = state.pending || {}; // id -> true (not yet confirmed by server)
state.skew = state.skew || 0;
state.choices = state.choices || {};   // v3: norm(text) -> {k, u, p: product} remembered per family ("חלב" -> that milk)
state.cpending = state.cpending || {}; // v3: choice keys not yet confirmed by the server
state.order = state.order || null;     // v3.8: the placed Yochananof order for this list (server copy)
state.master = Array.isArray(state.master) ? state.master : [];   // v3.13: every item ever ordered, once each (server copy)
let newPri = 1;
function save() { try { localStorage.setItem(LS, JSON.stringify(state)); } catch {} }

const clientNow = () => Math.round(Date.now() + state.skew);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = (s) => s.toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/[^\p{L}\p{N}' "]+/gu, " ").replace(/\s+/g, " ").trim();
const isHe = (s) => /[\u0590-\u05FF]/.test(s);
// v3.9: a line keeps exactly what the family wrote (name); a linked product rides beside it (pn, for pid lp).
// Lines linked before v3.9 carry the product's name in name and what was typed in q.
const hasPn = (it) => !!(it.pn && it.lp && it.lp === it.pid);
const lineOf = (it) => (it.m === "y" && !hasPn(it) ? (it.q || it.name) : it.name);
const prodOf = (it) => (it.m === "y" ? (hasPn(it) ? it.pn : it.name) : "");
// nickname key: "plain yogurt" = "plain yogurt"; okey = the v3 key (nicknames saved before v3.9)
const akey = (s) => String(s || "").toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/['"`\u2018\u2019\u05F3\u05F4]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 120);
const okey = (s) => norm(String(s || "")).slice(0, 120);
function aliasFor(text) { const c = state.choices[akey(text)] || state.choices[okey(text)]; return c && c.p && c.p.id > 0 ? c : null; }

// ---------- parse "milk x2", "2 milk", "חלב ×3" ----------
function parse(text) {
  let t = text.trim().replace(/\s+/g, " "), qty = 0, m;
  if ((m = t.match(/^(.*?)\s*(?:[x×*]\s*(\d{1,3})|(\d{1,3})\s*[x×*])\s*$/i)) && m[1]) { qty = +(m[2] || m[3]); t = m[1]; }
  else if ((m = t.match(/^(\d{1,3})\s*[x×*]?\s+(.+)$/i))) { qty = +m[1]; t = m[2]; }
  else if ((m = t.match(/^(.+?)\s+(\d{1,3})$/)) && !/\d/.test(m[1].slice(-1))) { qty = +m[2]; t = m[1]; }
  return { name: t.trim(), qty: Math.min(qty, 999) };
}

// ---------- mutations ----------
function touch(it) {
  it.u = Math.max(clientNow(), (it.u || 0) + 1);
  state.items[it.id] = it;
  state.pending[it.id] = true;
  save(); render(); kick(250);
}
function findByName(name) {
  const k = akey(name); if (!k) return null;
  return Object.values(state.items).find((i) => i.st !== "d" && i.st !== "r" && (akey(lineOf(i)) === k || akey(i.name) === k));
}
function addItem(text, priOverride) {
  const { name, qty } = parse(text);
  if (!name) return;
  const d = addParsed(name, qty, priOverride || newPri, false);
  flashRows([d.id]);
}
// v3.1: the list's bottom padding follows the composer's height (the "Which one?" strip makes it taller)
const composerEl = document.querySelector(".composer");
if (composerEl && "ResizeObserver" in window) new ResizeObserver(() => {
  $("#main").style.paddingBottom = Math.ceil(composerEl.getBoundingClientRect().height + 24) + "px";
  const f = Object.keys(flashUntil).find((id) => flashUntil[id] > Date.now()); if (f) scrollToRow(f);
}).observe(composerEl);
function scrollToRow(id, instant) {
  if (Date.now() < stayUntil) return;
  const r = document.querySelector(`#list .item[data-id="${id}"]`); if (!r) return;
  const b = r.getBoundingClientRect(), z = visibleBand();
  if (b.top >= z.top && b.bottom <= z.bottom) return;   // already fully in view
  const room = z.bottom - z.top;
  const d = room > b.height ? b.top - (z.top + (room - b.height) / 2) : b.top - z.top;
  // absolute target (row position + scroll offset), so repeated checks during the scroll agree
  window.scrollTo({ top: Math.max(0, Math.round(scrollY + d)), behavior: instant ? "auto" : "smooth" });
}
// v3.6: the part of the screen where a row is really visible. On iPhone the keyboard shrinks and shifts the
// visual viewport (the sticky header can sit above it), so take the overlap of: the visual viewport, below the
// header, above the composer and an open toast.
function visibleBand() {
  const v = window.visualViewport;
  const vt = v ? v.offsetTop : 0, vb = v ? v.offsetTop + v.height : innerHeight;
  const hd = document.querySelector(".top"), hb = hd ? hd.getBoundingClientRect().bottom : 0;
  let bot = composerEl ? composerEl.getBoundingClientRect().top : vb;
  const t = $("#toast"); if (t && !t.hidden) bot = Math.min(bot, t.getBoundingClientRect().top);
  return { top: Math.max(vt, hb) + 8, bottom: Math.min(vb, bot) - 8 };
}
// v3.1: after an add, scroll to where the new row landed (priority order) and highlight it for ~1.5 s
const flashUntil = {}; let flashT = 0, flashChk = [];
// v3.15: adding from the master list keeps the screen where it is (no jump up to the list)
let stayUntil = 0, stayK = null, stayTop = 0;
function keepMasterRow() {
  if (!stayK || Date.now() > stayUntil) return;
  const r = document.querySelector(`#masterList .mstrow[data-k="${CSS.escape(stayK)}"]`); if (!r) return;
  const d = r.getBoundingClientRect().top - stayTop; if (Math.abs(d) > 1) window.scrollTo({ top: Math.max(0, scrollY + d), behavior: "auto" });
}
function flashRows(ids, stay) {
  ids = ids.filter(Boolean); if (!ids.length) return;
  const until = Date.now() + 1500; ids.forEach((id) => (flashUntil[id] = until));
  render(true);
  if (stay) {
    keepMasterRow(); requestAnimationFrame(() => { keepMasterRow(); requestAnimationFrame(keepMasterRow); });
    [180, 420, 800, 1300, 1650].forEach((ms) => setTimeout(keepMasterRow, ms));
    clearTimeout(flashT); flashT = setTimeout(() => { render(true); keepMasterRow(); }, 1600);
    return;
  }
  // v3.6: scroll after the row is laid out, then re-check while the keyboard / toast / composer settle
  flashChk.forEach(clearTimeout);
  requestAnimationFrame(() => requestAnimationFrame(() => scrollToRow(ids[0])));
  flashChk = [180, 420, 800, 1300].map((ms) => setTimeout(() => { if (flashUntil[ids[0]] > Date.now()) scrollToRow(ids[0]); }, ms));
  clearTimeout(flashT); flashT = setTimeout(() => render(true), 1600);
}
// v3.6: keyboard opening/closing changes the visible area: keep a just-added row in view
if (window.visualViewport) visualViewport.addEventListener("resize", () => {
  const f = Object.keys(flashUntil).find((id) => flashUntil[id] > Date.now()); if (f) setTimeout(() => scrollToRow(f), 60);
});
// returns what undo needs: the item's id and its previous state (null if it is new)
function addParsed(name, qty, pri, quiet) {
  const ex = findByName(name);
  if (ex) {
    const prev = { ...ex };
    const was = ex.st;
    const it = { ...ex, st: "a", pri: was === "a" ? Math.max(ex.pri, pri) : pri, qty: qty || (was === "a" ? ex.qty : 0), t: clientNow() };   // v3.1: a re-added item starts blank
    if (was === "a" && !quiet) toast(`“${lineOf(ex)}” is already on the list`);
    touch(it);
    linkFromAlias(ex.id);
    return { id: ex.id, prev };
  }
  // v3.9: the line goes on exactly as typed; a saved nickname links it at once, nothing else is guessed
  const id = uid();
  // v3.11: a new line starts at quantity 1 (dq = defaulted, not chosen); a line sold by weight is cleared again in setProduct
  touch({ id, name, q: name, qty: qty || 1, dq: qty ? 0 : 1, unit: "", pri, st: "a", n: 0, t: clientNow(), bt: 0, note: "", pid: 0, m: "" });
  linkFromAlias(id);
  return { id, prev: null };
}
// v3.13 (Oct 22): the round dot (and swipe right) just DELETES the line from the list. No "Bought" section.
// Stored as "x" (cleared), so typing it again still reuses the line and its product.
function removeLine(id) {
  const it = state.items[id]; if (!it || it.st !== "a") return;
  const prev = { ...it };
  touch({ ...it, st: "x" });
  toast(`Removed “${lineOf(it)}”`, () => touch({ ...prev }));
}
function cyclePri(id) { const it = state.items[id]; touch({ ...it, pri: p2(it.pri) === 3 ? 1 : 3 }); }

// ---------- sync engine ----------
let inflight = false, again = false, timer = 0, fails = 0, lastOk = 0;
function setSync(mode, label) {
  const b = $("#sync"); b.className = "sync " + mode; b.querySelector(".label").textContent = label;
}
function syncLabel() {
  const n = Object.keys(state.pending).length;
  if (!navigator.onLine) return setSync("offline", n ? `Offline · ${n} to sync` : "Offline");
  if (fails) return setSync("offline", n ? `Retrying · ${n}` : "Retrying");
  setSync(n ? "syncing" : "", n ? "Syncing" : "Synced");
}
function kick(ms) { clearTimeout(timer); timer = setTimeout(sync, ms); }
async function sync() {
  if (inflight) { again = true; return; }
  inflight = true;
  const ids = Object.keys(state.pending);
  const items = ids.map((id) => state.items[id]).filter(Boolean);
  ids.forEach((id) => { if (!state.items[id]) delete state.pending[id]; });   // v3.7: drop pending marks for items that no longer exist
  const ckeys = Object.keys(state.cpending);
  const choices = ckeys.map((k) => state.choices[k]).filter(Boolean);
  ckeys.forEach((k) => { if (!state.choices[k]) delete state.cpending[k]; });
  const sentU = {}; items.forEach((it) => (sentU[it.id] = it.u));
  const sentC = {}; choices.forEach((c) => (sentC[c.k] = c.u));
  const posting = items.length || choices.length;
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 15000);
  const t0 = Date.now();
  try {
    if (items.length) setSync("syncing", "Syncing");
    let res = await fetch(API, posting
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items, choices }), signal: ctl.signal, cache: "no-store" }
      : { signal: ctl.signal, cache: "no-store" });
    let posted = posting && res.ok;
    // v3.7: if the server refuses our unsent changes 3 times in a row, still load the shared list
    if (!res.ok && posting && fails >= 2) { res = await fetch(API, { signal: ctl.signal, cache: "no-store" }); posted = false; }
    if (!res.ok) throw new Error("HTTP " + res.status);
    const j = await res.json();
    const t1 = Date.now();
    if (j.now) state.skew = Math.round(j.now - (t0 + t1) / 2);
    merge(j.items || []);
    mergeChoices(j.choices || []);
    if ("order" in j) setOrder(j.order);   // v3.8
    if (Array.isArray(j.master)) setMaster(j.master);   // v3.13
    if (posted) {
      // v3.7: the server answered our send, so what we sent is settled (stored, or superseded by a newer edit
      // from another phone). Clear those marks so the app can't stay stuck on "Syncing" forever.
      Object.keys(sentU).forEach((id) => { const it = state.items[id]; if (!it || it.u === sentU[id]) delete state.pending[id]; });
      Object.keys(sentC).forEach((k) => { const c = state.choices[k]; if (!c || c.u === sentC[k]) delete state.cpending[k]; });
      save();
    }
    fails = posted || !posting ? 0 : fails + 1;
    lastOk = Date.now();
    if (!posted && posting && fails >= 6) {
      // v3.7: changes the server keeps refusing are dropped after ~6 tries so they can't block syncing
      Object.keys(sentU).forEach((id) => delete state.pending[id]);
      Object.keys(sentC).forEach((k) => delete state.cpending[k]);
      fails = 0; save(); render(true);
    }
    linkWaiting();
  } catch (e) {
    fails++;
  } finally {
    clearTimeout(to); inflight = false; syncLabel();
    if (again) { again = false; kick(50); }
    else schedule();
  }
}
function schedule() {
  let ms = document.visibilityState === "visible" ? 4000 : 30000;
  if (Object.keys(state.pending).length) ms = 1500;
  if (fails) ms = Math.min(30000, 1000 * 2 ** Math.min(fails, 5));
  if (!navigator.onLine) ms = 15000;
  kick(ms);
}
function merge(serverItems) {
  let changed = false;
  for (const s of serverItems) {
    if (s.pri !== 3) s.pri = 1;   // v3.10: two levels only
    const l = state.items[s.id];
    if (state.pending[s.id] && l && s.u >= l.u) delete state.pending[s.id];
    if (state.pending[s.id]) continue;          // our newer local edit wins until confirmed
    if (!l || s.u > l.u || JSON.stringify(l) !== JSON.stringify(s) && s.u === l.u) { state.items[s.id] = s; changed = true; }
  }
  save();
  if (changed) render();
}
function mergeChoices(arr) {
  for (const c of arr) {
    const l = state.choices[c.k];
    if (state.cpending[c.k] && l && c.u >= l.u) delete state.cpending[c.k];
    if (state.cpending[c.k]) continue;
    if (!l || c.u > l.u) state.choices[c.k] = c;
  }
  save();
}
addEventListener("online", () => { fails = 0; syncLabel(); kick(0); });
addEventListener("offline", syncLabel);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(0); });
addEventListener("focus", () => kick(0));

// ---------- rendering ----------
let lastSig = "";
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function render(force) {
  const all = Object.values(state.items);
  if (typeof renderBranch === "function") try { renderBranch(); } catch (e) {}   // v3.17
  const active = all.filter((i) => i.st === "a");
  const last = all.filter((i) => i.st === "o").sort((a, b) => b.pri - a.pri || a.t - b.t);   // v3.8: the final order's items
  const masterSig = JSON.stringify(state.master.map((e) => [e.k, e.n, e.line]));
  const sig = JSON.stringify(active.map((i) => [i.id, i.u])) + masterSig + JSON.stringify(last.map((i) => [i.id, i.u])) + orderSig();
  renderOrder();
  $("#count").textContent = active.length === 1 ? "1 item" : `${active.length} items`;
  renderEst(active);
  const ae = document.activeElement; if (ae && ae.classList && ae.classList.contains("qsel")) return; // don't rebuild under an open quantity wheel
  if (sig === lastSig && !force) return;
  lastSig = sig;
  const list = $("#list"); list.textContent = "";
  $("#empty").hidden = active.length > 0;
  const byTime = (a, b) => a.t - b.t;
  const groups = [3, 1].map((p) => ({ key: "p" + p, title: PRI[p], he: { 3: "דחוף", 1: "לא דחוף" }[p], color: `var(--p${p})`, items: active.filter((i) => i.pri === p).sort(byTime) }));
  for (const g of groups) {
    if (!g.items.length) continue;
    const sec = el("div", "group"); const gh = el("div", "gh");
    if (g.color) { const b = el("span", "bar"); b.style.background = g.color; gh.append(b); }
    gh.append(el("span", "", `${g.title} · ${g.items.length}`));
    const he = el("span", "he", g.he); he.dir = "rtl"; he.lang = "he"; gh.append(he);
    const box = el("div", "items");
    g.items.forEach((it) => box.append(row(it)));
    sec.append(gh, box); list.append(sec);
  }
  // v3.8: "Last order" (collapsed): items of the order that went final; one tap puts one back, or Repeat last order
  $("#lastOrder").hidden = last.length === 0;
  $("#lastCount").textContent = last.length;
  const ll = $("#lastList"); ll.textContent = "";
  last.forEach((it) => {
    const r = el("div", "brow lrow"); r.dataset.id = it.id;
    const n = el("span", "name", it.qty ? `${lineOf(it)} ×${qtyLabel(it)}` : lineOf(it)); n.dir = "auto";
    const b = el("button", "readd", "↺ Add again"); b.type = "button"; b.dataset.act = "lreadd";
    r.append(n, b); ll.append(r);
  });
  renderMaster(active);
  renderSugg();
}
const money = (v) => { const r = Math.round(v * 100) / 100; return "₪" + (Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, "")); };
function priceLabel(it) { return it.price == null ? "" : money(it.price) + (it.unit === "kg" ? "/kg" : ""); }
function qtyLabel(it) { return !it.qty ? "" : it.unit === "kg" ? `${it.qty} kg` : String(it.qty); }
function renderEst(active) {
  const box = $("#est"); if (!box) return;
  let total = 0, n = 0;
  for (const i of active) if (i.qty > 0 && i.price != null && i.m === "y") { total += i.price * i.qty; n++; }
  box.hidden = active.length === 0;
  $("#estTotal").textContent = money(total);
  $("#estHint").textContent = n ? (total >= 250 ? "above the ₪250 minimum" : `₪${Math.ceil(250 - total)} more to the ₪250 minimum`) : "minimum order ₪250";
}
function thumb(it) {
  const t = el("span", "thumb" + (it.m === "y" ? "" : it.m === "?" ? " needpick" : it.m === "n" ? " none" : " wait"));
  if (it.m === "y" && it.img) { const im = document.createElement("img"); im.src = it.img; im.alt = ""; im.loading = "lazy"; im.decoding = "async"; im.onerror = () => { im.remove(); t.textContent = "🛒"; }; t.append(im); }
  else t.textContent = it.m === "?" ? "?" : it.m === "n" ? "✎" : "…";
  return t;
}
function row(it) {
  const r = el("div", "item"); r.dataset.id = it.id; r.dataset.p = it.pri; r.dataset.m = it.m || "";
  if (flashUntil[it.id] > Date.now()) r.classList.add("flash");
  const line = lineOf(it), linked = it.m === "y";
  const c = el("button", "check"); c.type = "button"; c.dataset.act = "buy"; c.setAttribute("aria-label", "Remove " + line); c.append(el("span"));
  r.append(c);
  // v3.9: the product picture only in Details view
  if (linked) { const tb = el("button", "tbtn dview"); tb.type = "button"; tb.dataset.act = "edit"; tb.setAttribute("aria-label", "Product for " + line); tb.append(thumb(it)); r.append(tb); }
  const body = el("button", "body"); body.type = "button"; body.dataset.act = "edit";
  const nm = el("span", "name", line); nm.dir = "auto";
  body.append(nm);
  const meta = el("span", "meta"); meta.dir = "auto";
  if (linked) {   // Details view only: which product, size, price
    const pn = el("span", "pinfo dview", prodOf(it)); pn.dir = "auto"; meta.append(pn);
    const bits = [it.brand, it.size].filter(Boolean); if (bits.length) meta.append(el("span", "dview", bits.join(" · ")));
    if (it.price != null) { const pr = el("span", "price dview", priceLabel(it)); pr.dir = "ltr"; meta.append(pr); }
  } else meta.append(el("span", "flag none dview", "no product yet"));
  if (it.note) meta.append(el("span", "", it.note));
  const mk = markOf(it);   // v3.8: in order / new / changed since the order's snapshot
  if (mk) { const s = el("span", "omark " + mk, mk === "in" ? "✓ in order" : mk === "new" ? "+ new" : "changed"); if (mk === "chg") { const sn = snapMap(state.order)[it.id]; s.textContent = `changed ${sn.qty || "?"}→${it.qty || "?"}`; } meta.prepend(s); }
  if (meta.childNodes.length) body.append(meta);
  r.append(body);
  // v3.9: a line with no product yet carries a small grey dot; tapping it picks the product and saves the nickname
  if (!linked) { const d = el("button", "ndot"); d.type = "button"; d.dataset.act = "pick"; d.setAttribute("aria-label", `Link “${line}” to a Yochananof product`); d.append(el("span")); r.append(d); }
  // v3: quantity on every item, always visible; blank until the family fills it in
  const q = el("div", "qstep"); q.dataset.id = it.id;
  const minus = el("button", "qm", "−"); minus.type = "button"; minus.dataset.act = "qminus"; minus.setAttribute("aria-label", "Less");
  // v3.1: a linked row always names its unit, taken from the Yochananof product (ק״ג by weight, else יח׳)
  const val = el("span", "qv" + (it.qty ? "" : " blank"));
  val.append(el("span", "qn", it.qty ? String(it.qty) : "—"));
  if (it.m === "y") { const u = el("span", "qu", it.unit === "kg" ? "ק״ג kg" : "יח׳ units"); u.dir = "rtl"; val.append(u); val.dataset.unit = it.unit === "kg" ? "kg" : "unit";
    // v3.2: the number is also a native dropdown (iOS wheel): blank, 1–20 units or 0.5–10 kg; −/+ stay
    const sel = document.createElement("select"); sel.className = "qsel"; sel.setAttribute("aria-label", "Quantity (" + (it.unit === "kg" ? "kg" : "units") + ")");
    const kg = it.unit === "kg"; const vals = []; for (let v = kg ? 0.5 : 1; v <= (kg ? 10 : 20) + 1e-9; v += kg ? 0.5 : 1) vals.push(Math.round(v * 10) / 10);
    if (it.qty && !vals.includes(it.qty)) { vals.push(it.qty); vals.sort((a, b) => a - b); }
    const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "—"; sel.append(o0);
    vals.forEach((v) => { const o = document.createElement("option"); o.value = String(v); o.textContent = kg ? v + " ק״ג kg" : v + " יח׳"; sel.append(o); });
    sel.value = it.qty ? String(it.qty) : "";
    sel.addEventListener("change", () => { const cur = state.items[it.id]; if (!cur) return; const v = parseFloat(sel.value); touch({ ...cur, qty: v > 0 ? v : 0, dq: 0 }); });
    val.append(sel); val.classList.add("hasel");
  }
  const plus = el("button", "qp", "+"); plus.type = "button"; plus.dataset.act = "qplus"; plus.setAttribute("aria-label", "More");
  q.append(minus, val, plus); r.append(q);
  const p = el("button", "pbtn"); p.type = "button"; p.dataset.act = "pri"; p.setAttribute("aria-label", `Priority ${PRI[it.pri]}, tap to change`);
  p.append(el("span", "pdot")); r.append(p);
  return r;
}
function stepOf(it) { return it.unit === "kg" ? 0.5 : 1; }
function stepQty(id, dir) {
  const it = state.items[id]; if (!it) return;
  const s = stepOf(it);
  let q = Math.round(((it.qty || 0) + dir * s) * 10) / 10;
  if (q < 0) q = 0; if (q > 999) q = 999;
  touch({ ...it, qty: q, dq: 0 });
}

// ---------- suggestions: recent & frequent ----------
function renderSugg() {
  const q = norm($("#addInput").value);
  const box = $("#sugg"); box.textContent = "";
  const focused = document.activeElement === $("#addInput");
  if (!q && !focused) return;
  if (stripFor) return;
  const pool = Object.values(state.items).filter((i) => i.st === "b" || i.st === "x");
  let picks;
  if (q) {
    const scored = [];
    for (const i of pool) { const n = norm(lineOf(i)); const at = n.indexOf(q); if (at >= 0) scored.push([at === 0 ? 0 : 1, -(i.n || 0), -(i.bt || 0), i]); }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    picks = scored.slice(0, 8).map((s) => s[3]);
  } else {
    const now = Date.now();
    picks = pool.map((i) => [(i.n || 0) + Math.max(0, 3 - (now - (i.bt || 0)) / 864e5 / 3), i]).sort((a, b) => b[0] - a[0]).slice(0, 10).map((x) => x[1]);
  }
  picks.forEach((i) => {
    const b = el("button", "chip"); b.type = "button"; b.dataset.sid = i.id;
    const t = el("span", "", lineOf(i)); t.dir = "auto"; b.append(t);
    box.append(b);
  });
}

// ---------- toast with undo ----------
let toastTimer = 0, undoFn = null;
function toast(text, undo) {
  $("#toastText").textContent = text;
  undoFn = undo || null;
  $("#toastUndo").hidden = !undo;
  $("#toast").hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("#toast").hidden = true; undoFn = null; }, undo ? 5000 : 2200);
}
$("#toastUndo").addEventListener("click", () => { const f = undoFn; $("#toast").hidden = true; undoFn = null; if (f) f(); });

// ---------- events ----------
const input = $("#addInput");
$("#addForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = input.value; if (!v.trim()) return;
  addItem(v); input.value = ""; input.focus(); renderSugg();
});
input.addEventListener("input", renderSugg);
input.addEventListener("focus", renderSugg);
input.addEventListener("blur", () => setTimeout(renderSugg, 150));
$("#sugg").addEventListener("pointerdown", (e) => { if (e.target.closest(".chip")) e.preventDefault(); });
$("#sugg").addEventListener("click", (e) => {
  const c = e.target.closest(".chip"); if (!c) return;
  const it = state.items[c.dataset.sid]; if (!it) return;
  touch({ ...it, st: "a", t: clientNow(), qty: parse(input.value).qty || 0, pri: newPri !== 1 ? newPri : it.pri });
  linkFromAlias(it.id);
  flashRows([it.id]);
  input.value = ""; renderSugg();
});
function setNewPri(p) { newPri = p; const b = $("#newPri"); b.dataset.pri = p; b.setAttribute("aria-label", "Priority for new item: " + PRI[p]); }
$("#newPri").addEventListener("pointerdown", (e) => e.preventDefault());
$("#newPri").addEventListener("click", () => { setNewPri(newPri === 3 ? 1 : 3); toast(`New items: ${PRI[newPri]} priority`); });
setNewPri(1);

$("#list").addEventListener("click", (e) => {
  if (swiped) { swiped = false; return; }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const r = b.closest(".item"); const id = r.dataset.id;
  if (b.dataset.act === "buy") { r.classList.add("leaving"); setTimeout(() => removeLine(id), 220); }
  else if (b.dataset.act === "pri") cyclePri(id);
  else if (b.dataset.act === "edit") openSheet(id);
  else if (b.dataset.act === "pick") openPicker(id);
  else if (b.dataset.act === "qminus") stepQty(id, -1);
  else if (b.dataset.act === "qplus") stepQty(id, 1);
});
$("#list").addEventListener("focusout", (e) => { if (e.target.classList && e.target.classList.contains("qsel")) setTimeout(() => render(), 50); });
$("#sync").addEventListener("click", () => { fails = 0; kick(0); });

// swipe right on a row = remove it (v3.13)
let sx = 0, sy = 0, srow = null, dx = 0, swiped = false;
$("#list").addEventListener("pointerdown", (e) => { const r = e.target.closest(".item"); if (!r || e.target.closest(".pbtn,.qstep,.tbtn,.ndot")) return; srow = r; sx = e.clientX; sy = e.clientY; dx = 0; });
$("#list").addEventListener("pointermove", (e) => {
  if (!srow) return; dx = e.clientX - sx;
  if (Math.abs(e.clientY - sy) > 24 && Math.abs(dx) < 30) { srow.style.transform = ""; srow = null; return; }
  if (dx > 10) { srow.style.transition = "none"; srow.style.transform = `translateX(${dx}px)`; }
});
const endSwipe = () => {
  if (!srow) return; const r = srow; srow = null; r.style.transition = "";
  if (dx > 100) { swiped = true; r.classList.add("leaving"); setTimeout(() => removeLine(r.dataset.id), 200); setTimeout(() => (swiped = false), 400); }
  else { r.style.transform = ""; if (dx > 10) { swiped = true; setTimeout(() => (swiped = false), 300); } }
};
$("#list").addEventListener("pointerup", endSwipe);
$("#list").addEventListener("pointercancel", endSwipe);

// ---------- edit sheet ----------
const sheet = $("#sheet"); let editing = null;
function paintSheet() {
  $("#eQty").textContent = (editing.qty ? editing.qty : "—") + (editing.m === "y" ? (editing.unit === "kg" ? " ק״ג" : " יח׳") : "");
  // v3.9: tapping a line shows its product (picture, name, price) with Change product / Forget nickname
  const pc = $("#eProdCard"); pc.textContent = ""; const linked = editing.m === "y";
  if (linked) {
    pc.append(thumb(editing));
    const tx = el("div", "ep-text"); const n = el("div", "ep-name", prodOf(editing)); n.dir = "auto"; tx.append(n);
    const sub = [editing.brand, editing.size, priceLabel(editing)].filter(Boolean).join(" · "); if (sub) { const s2 = el("div", "ep-sub", sub); s2.dir = "auto"; tx.append(s2); }
    const nick = aliasFor(lineOf(editing)); tx.append(el("div", "ep-nick", nick && nick.p.id === editing.pid ? `Nickname: “${lineOf(editing)}” → this product` : "Linked to this product"));
    pc.append(tx);
  } else {
    const tx = el("div", "ep-text"); tx.append(el("div", "ep-name muted", "No Yochananof product yet"), el("div", "ep-sub", `Pick it once and the app remembers “${lineOf(editing)}” on both phones.`)); pc.append(tx);
  }
  $("#eProd").textContent = linked ? "Change product" : "Choose product";
  $("#eForget").hidden = !linked;
  document.querySelectorAll(".pris button").forEach((b) => b.classList.toggle("on", +b.dataset.p === editing.pri));
}
function openSheet(id) {
  editing = { ...state.items[id] };
  $("#eName").value = lineOf(editing); $("#eNote").value = editing.note || "";
  paintSheet();
  sheet.showModal();
}
$("#qMinus").onclick = () => { editing.qty = Math.max(0, Math.round(((editing.qty || 0) - stepOf(editing)) * 10) / 10); paintSheet(); };
$("#qPlus").onclick = () => { editing.qty = Math.min(999, Math.round(((editing.qty || 0) + stepOf(editing)) * 10) / 10); paintSheet(); };
$("#eProd").onclick = () => { const id = editing.id; sheet.close(); editing = null; openPicker(id); };
$("#eForget").onclick = () => { const id = editing.id; sheet.close(); editing = null; forgetNick(id); };
document.querySelectorAll(".pris button").forEach((b) => (b.onclick = () => { editing.pri = +b.dataset.p; paintSheet(); }));
$("#sheetForm").addEventListener("submit", () => {
  if (!editing) return;
  const orig = state.items[editing.id];
  const name = $("#eName").value.trim() || lineOf(orig);
  const next = { ...editing, note: $("#eNote").value.trim() };
  if (next.qty !== orig.qty) next.dq = 0;   // v3.11: a quantity chosen by hand is no longer the default
  // v3.9: a renamed line is a different line: it drops its product, and a saved nickname for the new text links it
  if (name !== lineOf(orig)) { Object.assign(next, { name, q: name, pn: "", lp: 0, pid: 0, m: "", sku: "", brand: "", size: "", price: null, img: "", unit: "", inc: 1 }); if (orig.unit === "kg") next.qty = Math.round(next.qty || 0); const rid = orig.id; setTimeout(() => linkFromAlias(rid), 0); }
  if (JSON.stringify({ ...orig, u: 0 }) !== JSON.stringify({ ...next, u: 0 })) touch(next);
  editing = null;
});
$("#eDelete").onclick = () => {
  const prev = { ...state.items[editing.id] };
  touch({ ...prev, st: "d" }); sheet.close(); editing = null;
  toast(`Deleted “${lineOf(prev)}”`, () => touch({ ...prev }));
};
sheet.addEventListener("click", (e) => { if (e.target === sheet) sheet.close(); });


// ---------- v3: link each item to the exact Yochananof product ----------
// The catalog (8,800+ products of the Mishor Adumim pickup branch) stays on the server; the app asks
// /api/match for the top few candidates. A choice the family made once is remembered per list and
// applied instantly (offline too). Items the server can't place stay as typed, flagged "Not matched".
const cands = {};            // item id -> candidates shown in the picker / strip
let stripFor = null;         // item id whose candidates are in the composer strip
const ckey = (s) => norm(s).slice(0, 120);
const prodOfP = (p) => ({ id: p.id, sku: p.sku || "", name: p.name, brand: p.brand || "", size: p.size || "", unit: p.unit === "kg" ? "kg" : "u", price: p.price == null ? null : p.price, img: p.img || "", inc: p.inc || 1 });
// v3.9: link (p) or unlink (null) ONE line. Its text never changes; the product rides beside it.
function setProduct(id, p) {
  const it = state.items[id]; if (!it) return;
  const line = lineOf(it);
  const dflt = p && p.unit === "kg" && it.dq && it.qty === 1;   // v3.11: the untouched default 1 goes back to blank for a by-weight product
  if (p) touch({ ...it, name: line, q: line, pn: p.name, lp: p.id, pid: p.id, sku: p.sku || "", brand: p.brand || "", size: p.size || "", unit: p.unit === "kg" ? "kg" : "u", price: p.price == null ? null : p.price, img: p.img || "", inc: p.inc || 1, m: "y",
    qty: dflt ? 0 : it.unit === "kg" && p.unit !== "kg" ? Math.round(it.qty || 0) : it.qty, dq: dflt ? 0 : it.dq || 0 });
  else touch({ ...it, name: line, q: line, pn: "", lp: 0, pid: 0, sku: "", brand: "", size: "", unit: "", price: null, img: "", inc: 1, m: "",
    qty: it.unit === "kg" ? Math.round(it.qty || 0) : it.qty });
}
// save / change (p) or forget (null) the nickname "<line text> -> product", shared with the other phones through the list sync
function remember(text, p) {
  const k = akey(text); if (!k) return;
  const ok = okey(text); const u = clientNow();
  const c = { k, u, t: text.trim().slice(0, 200), by: "app", p: p ? prodOfP(p) : { id: 0 } };
  state.choices[k] = c; state.cpending[k] = true;
  if (ok !== k && state.choices[ok]) { state.choices[ok] = { ...c, k: ok }; state.cpending[ok] = true; }   // an old-style key would otherwise still apply
  save(); kick(250);
}
// picking a product for a line: link it, remember the nickname, and give every other open line with the same text the same product
function applyProduct(id, p, rememberIt) {
  const it = state.items[id]; if (!it) return;
  const text = lineOf(it), k = akey(text);
  setProduct(id, p);
  if (!rememberIt) return;
  remember(text, p);
  Object.values(state.items).forEach((o) => { if (o.id !== id && o.st === "a" && akey(lineOf(o)) === k && (p ? o.pid !== p.id : o.m === "y")) setProduct(o.id, p); });
}
// a line typed with a known nickname is linked at once (offline too); nothing else is matched automatically
function linkFromAlias(id) {
  const it = state.items[id]; if (!it || it.m === "y") return false;
  const c = aliasFor(lineOf(it)); if (!c) return false;
  setProduct(id, c.p); return true;
}
// after a sync: a nickname taught on the other phone links the lines waiting here
function linkWaiting() { Object.values(state.items).forEach((i) => { if (i.st === "a" && i.m !== "y") linkFromAlias(i.id); }); }
// candidate strip in the composer: one tap links the item just typed
// v3.14: price per unit / per 100 g / per 100 ml, like the Yochananof app — from the chain's own size field
// (and the roll/unit count in the exact product name); nothing shown when it can't be worked out
function unitPrice(p) {
  if (!p || !(p.price > 0)) return null;
  const nm = String(p.name || ""), sz = String(p.size || "").replace(/״/g, '"').replace(/[׳’]/g, "'");
  const num = (s) => parseFloat(String(s).replace(",", "."));
  const mk = (v, b) => (v > 0 && isFinite(v) ? { v, b } : null);
  if (p.unit === "kg") return mk(p.price / 10, "g");                                   // weighed: ₪/kg -> per 100 g
  let m = nm.match(/(\d+)\s*(?:\*\s*(\d+)\s*)?(?:גלילים|גליל|רולים|רול)(?![\u05D0-\u05EA])/);   // toilet paper / paper towels: per roll
  if (m) return mk(p.price / (num(m[1]) * (m[2] ? num(m[2]) : 1)), "roll");
  const fromText = (t) => {
    let r = t.match(/(\d+(?:[.,]\d+)?)\s*(ק"ג|קג|קילו|גרם|גר'?|ג'|מ"ל|מל|ליטר|ל'|יח'?|יחידות|יחידה|יחי|מטר)(?![\u05D0-\u05EA])/);
    if (!r) return null;
    let q = num(r[1]); const u = r[2];
    const mul = t.slice(0, r.index).match(/(\d+)\s*\*\s*$/); if (mul) q *= num(mul[1]);   // "3*500 מ"ל"
    if (/^(ק"ג|קג|קילו)$/.test(u)) return { q: q * 1000, b: "g" };
    if (/^(גרם|גר'?|ג')$/.test(u)) return { q, b: "g" };
    if (u === "ליטר" || u === "ל'") return { q: q * 1000, b: "ml" };
    if (/^(מ"ל|מל)$/.test(u)) return { q, b: "ml" };
    if (u === "מטר") return { q, b: "m" };
    return { q, b: "u" };
  };
  let s = fromText(sz);
  const n2 = fromText(nm.replace(/״/g, '"').replace(/[׳’]/g, "'"));
  if (s && s.b === "u" && n2 && n2.b === "u" && n2.q > s.q) s = n2;   // "3*50 יח'" wipes listed as size "3 יח'"
  if (!s || (s.b === "u" && s.q <= 1)) s = n2 && !(n2.b === "u" && n2.q <= 1) ? n2 : null;
  if (!s || !(s.q > 0)) return null;
  if (s.b === "g" || s.b === "ml") return mk(p.price / s.q * 100, s.b);
  if (s.b === "m") return mk(p.price / s.q, "m");
  return mk(p.price / s.q, "u");
}
const UP_LABEL = { g: "per 100 g", ml: "per 100 ml", u: "per unit", roll: "per roll", m: "per meter" };
function unitPriceText(p) {
  const u = unitPrice(p); if (!u) return "";
  const d = u.v < 0.1 ? 3 : 2;
  return "₪" + u.v.toFixed(d) + " " + UP_LABEL[u.b];
}
function candChip(p, id) {
  const b = el("button", "cchip"); b.type = "button"; b.dataset.pid = p.id; b.dataset.id = id;
  if (p.img) { const im = document.createElement("img"); im.src = p.img; im.alt = ""; im.loading = "lazy"; im.onerror = () => im.remove(); b.append(im); }
  const t = el("span", "ct"); const n = el("span", "cn", p.name); n.dir = "auto"; t.append(n);
  const sub = [p.brand, p.size].filter(Boolean).join(" · ");
  if (sub) { const s = el("span", "cs", sub); s.dir = "auto"; t.append(s); }
  if (p.price != null) { const pr = el("span", "cs price", money(p.price) + (p.unit === "kg" ? "/kg" : "")); pr.dir = "ltr"; t.append(pr); }
  const upt = unitPriceText(p); if (upt) { const ue = el("span", "cs uprice", upt); ue.dir = "ltr"; t.append(ue); }   // v3.14
  b.append(t); return b;
}
function showStripFor(id) {
  const it = state.items[id]; const list = cands[id]; if (!it || !list) return;
  stripFor = id;
  const box = $("#mstrip"); box.textContent = "";
  const head = el("div", "mhead"); const hl = el("span", "", "Which one?"); const hq = el("span", "mq", it.q || it.name); hq.dir = "auto"; head.append(hl, hq);
  const keep = el("button", "mkeep", "Keep as typed"); keep.type = "button"; keep.dataset.keep = id; head.append(keep);
  const row = el("div", "mrow"); list.forEach((p) => row.append(candChip(p, id)));
  const more = el("button", "cchip more", "More…"); more.type = "button"; more.dataset.more = id; row.append(more);
  box.append(head, row); box.hidden = false; $("#sugg").hidden = true;
}
function hideStrip() { stripFor = null; $("#mstrip").hidden = true; $("#mstrip").textContent = ""; $("#sugg").hidden = false; }
$("#mstrip").addEventListener("pointerdown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
$("#mstrip").addEventListener("click", (e) => {
  const c = e.target.closest(".cchip:not(.more)"); const k = e.target.closest(".mkeep"); const m = e.target.closest(".more");
  if (c) { const p = (cands[c.dataset.id] || []).find((x) => String(x.id) === c.dataset.pid); if (p) applyProduct(c.dataset.id, p, true); }
  else if (k) applyProduct(k.dataset.keep, null, true);
  else if (m) { const id = m.dataset.more; hideStrip(); openPicker(id); }
});
// picker sheet: top candidates + a search box, for any item (also to change a remembered choice)
const pick = $("#pick"); let picking = null, pickT = 0;
// v3.14: sort the options by price per unit (per roll / per 100 g / …) — products on the most common basis first
let pickSortUP = false; try { pickSortUP = localStorage.getItem("yoch_sort_up") === "1"; } catch {}
function sortByUnit(list) {
  const ups = list.map((p) => unitPrice(p)); const cnt = {}; ups.forEach((u) => { if (u) cnt[u.b] = (cnt[u.b] || 0) + 1; });
  const main = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0];
  return list.map((p, i) => [p, ups[i], i]).sort((A, B) => {
    const ra = A[1] ? (A[1].b === main ? 0 : 1) : 2, rb = B[1] ? (B[1].b === main ? 0 : 1) : 2;
    return ra - rb || (ra < 2 && A[1].b === B[1].b ? A[1].v - B[1].v : 0) || A[2] - B[2];
  }).map((x) => x[0]);
}
function paintSortBtn() { const s = $("#pickSort"); if (!s) return; s.setAttribute("aria-pressed", pickSortUP ? "true" : "false"); s.textContent = pickSortUP ? "✓ Cheapest per unit first" : "Sort: cheapest per unit"; }
let lastPainted = null;
function paintPick(list, note) {
  lastPainted = { list, note }; paintSortBtn();
  const box = $("#pickList"); box.textContent = ""; box.scrollTop = 0;
  if (note) box.append(el("div", "pnote", note));
  (pickSortUP && list ? sortByUnit(list) : (list || [])).forEach((p) => {
    const b = el("button", "prow"); b.type = "button"; b.dataset.pid = p.id; b.setAttribute("role", "listitem");
    const t = el("span", "pthumb"); if (p.img) { const im = document.createElement("img"); im.src = p.img; im.alt = ""; im.decoding = "async"; im.onerror = () => im.remove(); t.append(im); } b.append(t);
    const tx = el("span", "ptext"); const n = el("span", "pn", p.name); n.dir = "auto"; tx.append(n);
    const sub = [p.brand, p.size].filter(Boolean).join(" · "); if (sub) { const s = el("span", "ps", sub); s.dir = "auto"; tx.append(s); }
    b.append(tx);
    const pr = el("span", "pprice", p.price != null ? money(p.price) + (p.unit === "kg" ? "/kg" : "") : "");
    pr.append(el("small", "", p.unit === "kg" ? "ק״ג · kg" : "יח׳ · units"));
    const upt = unitPriceText(p); if (upt) { const ue = el("small", "uprice", upt); ue.dir = "ltr"; pr.append(ue); }   // v3.14
    b.append(pr);
    if (picking && state.items[picking] && state.items[picking].pid === p.id) b.classList.add("on");
    box.append(b);
  });
  if (!(list || []).length && !note) box.append(el("div", "pnote", "No products found. Try other words, or keep it as typed."));
}
// v3.2: never an empty, silent list — a spinner while loading, a visible error with Retry
function pickState(kind, msg) {
  const box = $("#pickList"); box.textContent = ""; const d = el("div", "pstate" + (kind === "err" ? " err" : ""));
  if (kind === "load") d.append(el("div", "spin"));
  d.append(el("div", "", msg));
  if (kind === "err") { const r = el("button", "retry", "Retry · נסה שוב"); r.type = "button"; r.onclick = () => searchPick(lastPickQ || $("#pickQ").value); d.append(r); }
  box.append(d);
}
let lastPickQ = "";
async function searchPick(q, quiet, opening) {
  q = (q || "").trim(); if (!q) return;
  lastPickQ = q; const my = ++pickT;
  if (!quiet) pickState("load", "Loading Yochananof products…");
  const ac = typeof AbortController === "function" ? new AbortController() : null; const to = setTimeout(() => ac && ac.abort(), 12000);
  try {
    const r = await fetch("/api/match?q=" + encodeURIComponent(q) + "&n=20", { cache: "no-store", signal: ac ? ac.signal : undefined });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json(); if (my !== pickT) return;
    const list = j.cands || [];
    // v3.9: "plain yogurt" finds nothing as a whole -> try the last word ("yogurt") once — v3.14: only for the line's own
    // text when the picker opens; never while the family is typing (it replaced "מחית ע…" with "ע…" and ate the first word)
    const words = q.split(/\s+/);
    if (!list.length && words.length > 1 && opening) { $("#pickQ").value = words[words.length - 1]; return searchPick(words[words.length - 1], false, false); }
    if (picking && list.length && q === searchText(state.items[picking] && lineOf(state.items[picking]))) cands[picking] = list;
    paintPick(list);
  } catch (e) {
    if (my !== pickT) return;
    if (quiet && $("#pickList").querySelector(".prow")) return; // cached candidates are already showing
    pickState("err", navigator.onLine ? "Couldn't load products. Check your connection and try again." : "You're offline. Try again when connected.");
  } finally { clearTimeout(to); }
}
// keep the sheet inside the visible area when the iOS keyboard opens (100vh ignores the keyboard)
function syncVV() {
  const v = window.visualViewport, st = document.documentElement.style;
  if (!v) return; st.setProperty("--vvh", Math.round(v.height) + "px"); st.setProperty("--vvt", Math.round(v.offsetTop) + "px");
  maxVVH = Math.max(maxVVH, v.height, window.screen && screen.height ? screen.height * 0.6 : 0);
  pick.classList.toggle("kb", v.height < maxVVH * 0.75); // keyboard up: compact header, more room for the list
}
let maxVVH = 0;
if (window.visualViewport) { visualViewport.addEventListener("resize", syncVV); visualViewport.addEventListener("scroll", syncVV); }
// v3.9: "plain yogurt" / "kids' yogurt" / "יוגורט טבעי" -> search "yogurt" / "יוגורט"
function searchText(line) {
  let t = String(line || "").replace(/\b[\p{L}]+['\u2019]s?(?=\s)/giu, " ").replace(/\b(my|our|your|his|her|the|for|kids|kid's)\b/gi, " ").replace(/\s+של\s+\S+/g, " ").replace(/\s+/g, " ").trim();
  return t || String(line || "").trim();
}
function openPicker(id) {
  const it = state.items[id]; if (!it) return;
  picking = id; hideStrip();
  const line = lineOf(it), q = searchText(line);
  $("#pickFor").textContent = line; $("#pickQ").value = q;
  const keep = $("#pickKeep"); keep.hidden = it.m !== "y"; keep.textContent = "Forget nickname · הסר קישור";
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  syncVV();
  if (cands[id] && cands[id].length) { paintPick(cands[id]); searchPick(q, true); } else searchPick(q, false, true);
  pick.showModal();
  // no autofocus on the search field: the keyboard would open by itself and cover the list
  const pq = $("#pickQ"); if (document.activeElement === pq) pq.blur();
  try { $("#pickTitle").focus({ preventScroll: true }); } catch {}
}
let pickDeb = 0;
$("#pickQ").addEventListener("input", () => { clearTimeout(pickDeb); pickDeb = setTimeout(() => searchPick($("#pickQ").value), 250); });
$("#pickForm").addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(pickDeb); searchPick($("#pickQ").value); });
$("#pickSort").addEventListener("click", () => {
  pickSortUP = !pickSortUP; try { localStorage.setItem("yoch_sort_up", pickSortUP ? "1" : "0"); } catch {}
  if (lastPainted) paintPick(lastPainted.list, lastPainted.note); else paintSortBtn();
});
$("#pickList").addEventListener("click", async (e) => {
  const b = e.target.closest(".prow"); if (!b || !picking) return;
  let p = (cands[picking] || []).find((x) => String(x.id) === b.dataset.pid) || (lastPainted && lastPainted.list || []).find((x) => String(x.id) === b.dataset.pid);
  if (!p) { try { const r = await fetch("/api/match?q=" + encodeURIComponent($("#pickQ").value) + "&n=20", { cache: "no-store" }); p = ((await r.json()).cands || []).find((x) => String(x.id) === b.dataset.pid); } catch {} }
  const done = picking;
  if (p) { const line = lineOf(state.items[done]); applyProduct(done, p, true); toast(`“${line}” = ${p.name} · remembered`); }
  pick.close(); picking = null;
  if (p) nextInQueue(done);
});
$("#pickKeep").addEventListener("click", () => { if (picking) forgetNick(picking); pick.close(); picking = null; });
$("#pickClose").addEventListener("click", () => { pick.close(); picking = null; linkQueue = []; });
function forgetNick(id) {
  const it = state.items[id]; if (!it) return; const line = lineOf(it);
  applyProduct(id, null, true); toast(`Forgot the nickname “${line}”`);
}
// v3.9: "N lines need a product" -> pick them one after another (close the picker to stop)
let linkQueue = [];
function linkAll(ids) { linkQueue = ids.slice(1); openPicker(ids[0]); }
function nextInQueue(doneId) {
  linkQueue = linkQueue.filter((x) => x !== doneId && state.items[x] && state.items[x].st === "a" && state.items[x].m !== "y");
  if (linkQueue.length) { const nx = linkQueue.shift(); setTimeout(() => openPicker(nx), 350); }
}
pick.addEventListener("click", (e) => { if (e.target === pick) { pick.close(); picking = null; linkQueue = []; } });
input.addEventListener("input", () => { if (stripFor) hideStrip(); });

// ---------- Standalone order hooks (handled directly in yochananof-order.js) ----------
function orderActive() { return false; }
function markOf() { return ""; }
function orderSig() { return ""; }
function renderOrder() {}
function setOrder() {}

// --- 4. "Last order": one-tap re-add, Repeat last order ---
function reAddLast(ids) {
  const t = clientNow(); const prev = ids.map((id) => ({ ...state.items[id] }));
  ids.forEach((id, k) => { const it = state.items[id]; if (!it) return; it.st = "a"; it.t = t + k; it.u = Math.max(t, (it.u || 0) + 1); state.pending[id] = true; });
  save(); render(); kick(250); flashRows(ids);
  toast(ids.length === 1 ? `“${prev[0].name}” back on the list` : `${ids.length} items back on the list`, () => prev.forEach((p) => touch(p)));
}
$("#lastList").addEventListener("click", (e) => { const b = e.target.closest("[data-act=lreadd]"); if (b) reAddLast([b.closest(".brow").dataset.id]); });
$("#lastToggle").addEventListener("click", () => { const t = $("#lastToggle"); const open = t.getAttribute("aria-expanded") !== "true"; t.setAttribute("aria-expanded", open); $("#lastList").hidden = !open; });
$("#repeatLast").addEventListener("click", () => { const ids = Object.values(state.items).filter((i) => i.st === "o").map((i) => i.id); if (ids.length) reAddLast(ids); });

// ---------- v3.13 (Oct 22): MASTER LIST (collapsed, below Last order) ----------
// Every item ever ordered, once each (one per product; a line with no product once per text). Compiled on the server
// each time an order goes final; each row has the same "add to the next order" button as Last order.
function setMaster(arr) {
  const before = JSON.stringify(state.master.map((e) => [e.k, e.n, e.line, e.pid, e.qty]));
  state.master = arr.filter((e) => e && e.k); save();
  if (JSON.stringify(state.master.map((e) => [e.k, e.n, e.line, e.pid, e.qty])) !== before) render(true);
}
const mLine = (e) => String(e.line || e.name || "").trim();
function masterMatch(e, pool) {   // the list line this entry is (same product, else same text)
  const lk = akey(mLine(e));
  return pool.find((i) => i.st !== "d" && e.pid > 0 && i.m === "y" && i.pid === e.pid) ||
    pool.find((i) => i.st !== "d" && !(e.pid > 0 && i.m === "y" && i.pid > 0 && i.pid !== e.pid) && lk && akey(lineOf(i)) === lk);
}
function renderMaster(active) {
  const ms = state.master.slice().sort((x, y) => mLine(x).localeCompare(mLine(y), ["he", "en"], { sensitivity: "base" }));
  $("#masterList").hidden = $("#masterToggle").getAttribute("aria-expanded") !== "true";
  $("#master").hidden = ms.length === 0;
  $("#masterCount").textContent = ms.length;
  const dupLine = {}; ms.forEach((e) => { const k = akey(mLine(e)); dupLine[k] = (dupLine[k] || 0) + 1; });
  const ml = $("#masterList"); ml.textContent = "";
  ms.forEach((e) => {
    const r = el("div", "brow mstrow"); r.dataset.k = e.k;
    const tx = el("span", "mtext");
    const n = el("span", "name", mLine(e)); n.dir = "auto"; tx.append(n);
    if (e.m === "y" && e.pn && e.pn !== mLine(e)) { const p = el("span", "mprod" + (dupLine[akey(mLine(e))] > 1 ? "" : " dview"), e.pn); p.dir = "auto"; tx.append(p); }
    const on = active.some((i) => masterMatch(e, [i]));
    const b = el("button", "readd" + (on ? " onlist" : ""), on ? "✓ On list" : "↺ Add again"); b.type = "button"; b.dataset.act = "madd";
    if (on) { b.disabled = true; b.setAttribute("aria-label", mLine(e) + " is on the list"); }
    r.append(tx, b); ml.append(r);
  });
}
function addFromMaster(k) {
  const e = state.master.find((x) => x.k === k); if (!e) return;
  const pool = Object.values(state.items);
  const act = masterMatch(e, pool.filter((i) => i.st === "a"));
  if (act) { toast(`“${lineOf(act)}” is already on the list`); return; }
  const ex = masterMatch(e, pool);
  const t = clientNow();
  if (ex) {   // the line still exists (cleared / in Last order): put it back, like Last order's button
    const prev = { ...ex };
    touch({ ...ex, st: "a", t, qty: ex.qty || e.qty || 0 });
    flashRows([ex.id], true);
    toast(`“${lineOf(ex)}” back on the list`, () => touch({ ...prev }));
    return;
  }
  const id = uid(); const line = mLine(e);
  const it = { id, name: line, q: e.q || line, qty: e.qty || 0, dq: 0, unit: e.unit || "", pri: 1, st: "a", n: 0, t, bt: 0, note: "", m: e.m === "y" ? "y" : "", pid: 0 };
  if (e.m === "y" && e.pid > 0) Object.assign(it, { pid: e.pid, lp: e.pid, pn: e.pn || e.name || "", sku: e.sku || "", brand: e.brand || "", size: e.size || "", price: e.price == null ? null : e.price, img: e.img || "", inc: e.inc || 1 });
  touch(it); if (it.m !== "y") linkFromAlias(id);
  flashRows([id], true);
  toast(`“${line}” added`, () => { const cur = state.items[id]; if (cur) touch({ ...cur, st: "d" }); });
}
$("#masterList").addEventListener("click", (ev) => { const b = ev.target.closest("[data-act=madd]"); if (b && !b.disabled) { const row = b.closest(".mstrow"); stayK = row.dataset.k; stayTop = row.getBoundingClientRect().top; stayUntil = Date.now() + 1800; addFromMaster(stayK); } });
$("#masterToggle").addEventListener("click", () => { const t = $("#masterToggle"); const open = t.getAttribute("aria-expanded") !== "true"; t.setAttribute("aria-expanded", open); $("#masterList").hidden = !open; });


// ---------- v3.9: Details view (products, pictures, prices), remembered on this phone ----------
const DKEY = CFG.key + ":details";
function setDetails(on) {
  document.body.classList.toggle("details", on); const b = $("#detailsBtn");
  b.setAttribute("aria-pressed", on ? "true" : "false"); b.textContent = on ? "Details ✓" : "Details";
  try { localStorage.setItem(DKEY, on ? "1" : "0"); } catch {}
}
setDetails(localStorage.getItem(DKEY) === "1");
$("#detailsBtn").addEventListener("click", () => setDetails(!document.body.classList.contains("details")));

// ---------- boot ----------
render(true); syncLabel(); kick(0); linkWaiting();
// v3.1: make sure a new version reaches the installed home-screen app. The browser is asked to check sw.js
// on every open/return; when a new worker takes over, the app reloads itself if nothing is being typed or
// edited, otherwise it shows "Update ready · tap to refresh".
if ("serviceWorker" in navigator) {
  const hadCtl = !!navigator.serviceWorker.controller; let reloading = false;
  const busy = () => document.activeElement === input && input.value.trim() || $("#sheet").open || pick.open || ($("#yOrdModal") && !$("#yOrdModal").hidden);
  const showUpd = () => {
    let b = $("#upd"); if (b) return;
    b = el("button", "upd", "Update ready · tap to refresh"); b.id = "upd"; b.type = "button";
    b.onclick = () => { reloading = true; location.reload(); }; document.body.append(b);
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadCtl || reloading) return;
    if (busy()) showUpd(); else { reloading = true; location.reload(); }
  });
  navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    setInterval(check, 30 * 60 * 1000);
  }).catch(() => {});
}
// ---------- v3.17: Branch list (moved off the online order on the Compare page; shared with the family) ----------
const brSheet = $("#brSheet");
const ilToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(clientNow()));
// v3.18: two branch lists on the same items (st "r"): bs "" = Yochananof Mishor Adumim, bs "rl" = Rami Levy branch
const BRS = [
  { bs: "", p: "br", sheet: brSheet, store: "Yochananof Mishor Adumim", short: "Yochananof branch" },
  { bs: "rl", p: "rb", sheet: $("#rbSheet"), store: (self.STORE && self.STORE.rlBranchName) || "Rami Levy branch", short: "Rami Levy branch" },
];
function branchItems(bs) { return Object.values(state.items).filter((i) => i.st === "r" && (bs === undefined || (i.bs || "") === bs)); }   // v3.20: no date filter — a branch list stays until Clear / Move back
const shek = (x) => "₪" + (Math.round((x || 0) * 100) / 100).toFixed(2);
function dueLabel(ds) { if (!ds) return ""; const d = new Date(ds + "T12:00:00Z"); return d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }) + " " + ds.slice(8, 10) + "." + ds.slice(5, 7); }
function renderBranch() { for (const c of BRS) renderBr(c); }
function renderBr(c) {
  const b = branchItems(c.bs), P = (s) => $("#" + c.p + s);
  P("Btn").hidden = false;   // v3.20: both branch lists are always on the main screen
  P("Count").textContent = b.length;
  P("Sum").textContent = b.length ? shek(b.reduce((s, i) => s + (i.bpt || 0), 0)) + " ›" : "";
  if (!c.sheet.open) return;
  const list = P("List"); list.textContent = "";
  const sorted = b.slice().sort((x, y) => (x.bk - y.bk) || (x.rt - y.rt) || (x.t - y.t));
  const due = b.reduce((m, i) => (i.bdue && (!m || i.bdue < m) ? i.bdue : m), "");
  P("Sub").textContent = b.length ? `${c.store} · stays here until you clear it, whatever happens to the online order. Tick items as you pick them up.` : "";
  if (!b.length) list.append(el("div", "brempty", c.loading ? "Loading the list…" : `Nothing on the ${c.short} list. On the Compare page, tap “Move to ${c.short}” on an item that's cheapest there.`));
  let tot = 0, got = 0, nGot = 0;
  for (const it of sorted) {
    const r = el("div", "brrow" + (it.bk ? " done" : "")); r.dataset.id = it.id;
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = !!it.bk; cb.setAttribute("aria-label", "Got it");
    cb.onchange = () => { const cur = state.items[it.id]; if (cur) touch({ ...cur, bk: cb.checked ? 1 : 0 }); };
    const n = el("label", "bn"); const nb = el("b", "", lineOf(it)); nb.dir = "auto"; n.append(nb);
    const q = qtyLabel(it) || "1";
    n.append(el("small", "", (it.unit === "kg" ? q : "× " + q) + (it.bp != null ? ` · ${shek(it.bp)}${it.unit === "kg" ? "/kg" : " each"}` : "")));
    n.onclick = (e) => { e.preventDefault(); cb.click(); };
    const p = el("span", "bp", it.bpt != null ? shek(it.bpt) : "–");
    const u = el("button", "bundo", "↩ Move back to online"); u.type = "button"; u.title = "Put it back on the online order";
    u.onclick = () => { const cur = state.items[it.id]; if (!cur) return; const prev = { ...cur }; touch({ ...cur, st: "a", bk: 0 });
      toast(`“${lineOf(cur)}” is back on the online order`, () => touch({ ...state.items[it.id], st: "r", bs: prev.bs || "", bk: prev.bk, bdue: prev.bdue })); };
    r.append(cb, n, p, u); list.append(r);
    tot += it.bpt || 0; if (it.bk) { got += it.bpt || 0; nGot++; }
  }
  const t = P("Tot"); t.textContent = "";
  if (b.length) { const l = el("span", "", "Total " + shek(tot)); const rr = el("small", "", `In cart ${nGot} of ${b.length} · ${shek(got)}`); t.append(l, rr); }
  t.hidden = !b.length; P("Clear").hidden = !b.length;
}
for (const c of BRS) {
  const P = (s) => $("#" + c.p + s);
  P("Btn").onclick = () => openBr(c);
  P("Close").onclick = () => c.sheet.close();
  c.sheet.addEventListener("click", (e) => { if (e.target === c.sheet) c.sheet.close(); });
  P("Clear").onclick = () => {
    const b = branchItems(c.bs); if (!b.length) return;
    if (!confirm(`Clear the ${c.short} list (${b.length} item${b.length === 1 ? "" : "s"})? They won't go back to the online order.`)) return;
    const prev = b.map((i) => ({ ...i }));
    for (const it of b) touch({ ...state.items[it.id], st: "d", bk: 0 });
    toast(`${c.short} list cleared`, () => prev.forEach((p) => touch({ ...state.items[p.id], st: "r", bs: p.bs || "", bk: p.bk, bdue: p.bdue })));
  };
}
// v3.20: opening a branch list asks the server for it first, so items moved on the Compare page always show
// (the phone's saved copy can be older than the move).
function openBr(c) {
  if (!c.sheet.open) c.sheet.showModal();
  c.loading = !branchItems(c.bs).length; renderBr(c);
  fetch("/api/branch/" + encodeURIComponent(LIST), { cache: "no-store" }).then((r) => r.json()).then((j) => { if (j && Array.isArray(j.items)) merge(j.items); })
    .catch(() => {}).finally(() => { c.loading = false; renderBr(c); kick(0); });
}
{ const bq = new URLSearchParams(location.search).get("branch");   // ?branch=1 Yochananof branch list, ?branch=rl Rami Levy branch list
  if (bq === "1" || bq === "rl") { history.replaceState(null, "", location.pathname + (qsList ? "?list=" + encodeURIComponent(LIST) : "")); const c = BRS[bq === "rl" ? 1 : 0]; setTimeout(() => openBr(c), 0); } }
renderBranch();
window.__app = { state, sync, parse, LIST, cands, lineOf, prodOf, akey, aliasFor };
})();
