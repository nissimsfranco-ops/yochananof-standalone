// v3.19 (Nov 10): Compare is EITHER/OR — scenario A (online + Yochananof branch) vs scenario B (online + Rami Levy branch); no 'both'.
// v3.18 (Nov 10): Rami Levy BRANCH (store 006 Mishor Adumim) as a 4th price in Compare, cheapest per item, a second branch list (bs "rl").
// v3.16 (Nov 5): Compare page — Yochananof online vs. Mishor Adumim branch vs. Rami Levy online (/api/compare/<list>, /compare).
// v3.14 (Oct 29): multi-word product search (all words, last word as a prefix) · n up to 20 for the picker.
// v3.13 (Oct 22): master list (/api/list GET+POST answer carries `master`: every item ever ordered, once each, table master).
// v3.9: plain lines + learned nicknames: a line keeps its own text (name); a linked product rides beside it (pn/lp);
//        aliases (= remembered choices) per list at /api/aliases/<list>; order texts/diffs carry line + product (or "needs product").
// v3.8: placed-order record per list (/api/order/<list>, /diff), live pickup slots (/api/slots), "Last order" state "o".
// v3.3: "Fill Yochananof cart" order requests + /review page (the app still never orders or pays).
// v3: items link to Yochananof products (matching runs here, the catalog is a server-side asset), remembered choices, cart export.
// Shared-list API for the store checklist. Storage: D1 (SQLite), one row per item.
// Each write is a per-item last-writer-wins upsert, so two phones editing at once never
// overwrite each other's other items, and a replayed (offline-queued) write is harmless.
const LIST_RE = /^[a-z0-9_-]{1,40}$/;
let ready = false;
async function init(db) {
  if (ready) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS items (list TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, u INTEGER NOT NULL, PRIMARY KEY (list, id))").run();
  ready = true;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function clean(it) {
  if (!it || typeof it !== "object") return null;
  const id = String(it.id || "");
  const u = Number(it.u);
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id) || !Number.isFinite(u)) return null;
  const st = ["a", "b", "x", "d", "o", "r"].includes(it.st) ? it.st : "a";   // v3.8: "o" = in the last (final) order · v3.17: "r" = on the Branch list
  return {
    id, u: Math.round(u), st,
    name: String(it.name || "").slice(0, 200),
    qty: Math.max(0, Math.min(999, Math.round((parseFloat(it.qty) || 0) * 10) / 10)),   // v3: 0 = not chosen yet; kg in 0.5 steps
    unit: it.unit === "kg" ? "kg" : it.unit === "u" ? "u" : "",
    // v3: the Yochananof product this item is linked to (pid 0 + m "n" = kept as free text)
    q: String(it.q || it.name || "").slice(0, 200),
    pid: Math.max(0, parseInt(it.pid, 10) || 0),
    sku: String(it.sku || "").slice(0, 32),
    brand: String(it.brand || "").slice(0, 80),
    size: String(it.size || "").slice(0, 40),
    price: it.price == null || !Number.isFinite(+it.price) ? null : Math.round(+it.price * 100) / 100,
    img: String(it.img || "").slice(0, 300),
    inc: Number.isFinite(+it.inc) && +it.inc > 0 ? +it.inc : 1,
    m: ["y", "n", "?", ""].includes(it.m) ? it.m : "",
    pri: it.pri === 3 ? 3 : 1,   // v3.10: High / Low only (old Medium = Low)
    cat: String(it.cat || "other").slice(0, 30),
    n: Math.max(0, parseInt(it.n, 10) || 0),
    t: Number(it.t) || u, bt: Number(it.bt) || 0, ot: Number(it.ot) || 0,
    note: String(it.note || "").slice(0, 200),
    pn: String(it.pn || "").slice(0, 200),                 // v3.9: linked product's name (the line text stays in name)
    lp: Math.max(0, parseInt(it.lp, 10) || 0),             // v3.9: the pid pn belongs to (an older app that relinks changes pid, so pn is ignored)
    dq: it.dq ? 1 : 0,                                     // v3.11: qty is the new-line default 1, not chosen by hand
    // v3.17: Branch list (moved off the online order to buy at the Mishor Adumim branch)
    bp: it.bp == null || !Number.isFinite(+it.bp) ? null : Math.round(+it.bp * 100) / 100,     // branch price per unit / kg
    bpt: it.bpt == null || !Number.isFinite(+it.bpt) ? null : Math.round(+it.bpt * 100) / 100, // branch line total for qty (sales counted)
    bk: it.bk ? 1 : 0,                                     // ticked off in the store
    rt: Number(it.rt) || 0,                                // when it was moved to the branch list
    bdue: /^\d{4}-\d\d-\d\d$/.test(String(it.bdue || "")) ? String(it.bdue) : "",   // the pickup day it is for; cleared the day after
    bs: it.bs === "rl" ? "rl" : "",                        // v3.18: which branch list: "" = Yochananof branch, "rl" = Rami Levy branch
  };
}
// v3.9: what the family wrote, and the product it is linked to. Items linked before v3.9 carry the product name in
// name and what was typed in q.
function hasPn(it) { return !!(it.pn && it.lp && it.lp === it.pid); }
function lineOf(it) { return it.m === "y" && !hasPn(it) ? (it.q || it.name) : it.name; }
function prodOf(it) { return it.m === "y" ? (hasPn(it) ? it.pn : it.name) : ""; }
// alias key: lower case, no nikud, no apostrophes/quotes ("brand's" = "brands"), other punctuation = space
const akey = (s) => String(s || "").toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/['"`\u2018\u2019\u05F3\u05F4]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 120);
// the key the v3 app used (kept so nicknames saved before v3.9 still apply)
const okey = (s) => String(s || "").toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/[^\p{L}\p{N}' "]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 120);

async function readAll(db, list) {
  const r = await db.prepare("SELECT data FROM items WHERE list = ?").bind(list).all();
  return (r.results || []).map((row) => { const it = JSON.parse(row.data); if (it && it.pri !== 3) it.pri = 1; return it; });   // v3.10: old Medium reads as Low
}

// ---------- v3.13 (Oct 22): MASTER LIST = every item ever ordered, once each ----------
// Table master: one row per (list, k). k = "p<pid>" for a line linked to a Yochananof product, else "n<line key>".
// Compiled on every list read from the items that are in the last (final) order (st "o"), so each order's items
// land here the moment it goes final. Seeded once from every item that was ever in a final order (ot > 0).
// Rows are never removed by the app; ots = the order times an entry was in (n orders = ots.length).
let msReady = false;
async function initMaster(db) {
  if (msReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS master (list TEXT NOT NULL, k TEXT NOT NULL, data TEXT NOT NULL, u INTEGER NOT NULL, PRIMARY KEY (list, k))").run();
  msReady = true;
}
const MFIELDS = ["name", "q", "pid", "sku", "pn", "lp", "brand", "size", "unit", "price", "img", "inc", "m", "qty"];
function mEntryFrom(it, k) {
  const e = { k, line: lineOf(it), ots: [] };
  for (const f of MFIELDS) e[f] = it[f] == null ? (f === "price" ? null : "") : it[f];
  if (it.m === "y" && it.pid > 0) { e.pn = prodOf(it); e.lp = it.pid; }   // product name, also for lines linked before v3.9
  return e;
}
async function readMaster(db, list) {
  await initMaster(db);
  const r = await db.prepare("SELECT data FROM master WHERE list = ?").bind(list).all();
  return (r.results || []).map((row) => { try { return JSON.parse(row.data); } catch { return null; } }).filter(Boolean);
}
// fold the given ordered items into the master map; returns the keys that changed / were removed
function compileMaster(map, items) {
  const changed = new Set(), removed = new Set();
  const byLine = (lk) => Object.values(map).find((e) => e.k[0] === "p" && akey(e.line) === lk);
  for (const it of items) {
    const ot = Number(it.ot) || 0; if (!ot) continue;
    const lk = akey(lineOf(it)); const linked = it.m === "y" && it.pid > 0;
    if (!linked && !lk) continue;
    let k = linked ? "p" + it.pid : "n" + lk;
    if (!linked) { const pe = byLine(lk); if (pe) k = pe.k; }   // an unlinked line with the same text as a product line = that product
    let e = map[k];
    if (linked && map["n" + lk]) {   // the same line was ordered before without a product: one entry, the product one
      const ne = map["n" + lk]; delete map["n" + lk]; removed.add("n" + lk);
      if (!e) e = mEntryFrom(it, k);
      e.ots = [...new Set([...(e.ots || []), ...(ne.ots || [])])].sort((a, b) => a - b);
      map[k] = e; changed.add(k);
    }
    const isNew = !e; if (!e) e = map[k] = mEntryFrom(it, k);
    const newest = !e.ots.length || ot >= Math.max(...e.ots);
    if (!e.ots.includes(ot)) { e.ots.push(ot); e.ots.sort((a, b) => a - b); changed.add(k); }
    if (isNew) changed.add(k);
    if (newest && k[0] === (linked ? "p" : "n")) {   // refresh the entry from the most recent order (line text, product, qty)
      const fresh = mEntryFrom(it, k); fresh.ots = e.ots;
      if (JSON.stringify(fresh) !== JSON.stringify(e)) { map[k] = fresh; changed.add(k); }
    }
  }
  return { changed, removed };
}
async function syncMaster(db, list, items) {
  const rows = await readMaster(db, list);
  const map = {}; rows.forEach((e) => (map[e.k] = e));
  const seeded = !!map["~seed"];
  const src = seeded ? items.filter((i) => i.st === "o") : items.filter((i) => i.st === "o" || (Number(i.ot) || 0) > 0);
  const { changed, removed } = compileMaster(map, src);
  if (!seeded) { map["~seed"] = { k: "~seed", at: Date.now() }; changed.add("~seed"); }
  const now = Date.now(); const stmts = [];
  const up = db.prepare("INSERT INTO master (list, k, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, k) DO UPDATE SET data = excluded.data, u = excluded.u");
  const del = db.prepare("DELETE FROM master WHERE list = ? AND k = ?");
  for (const k of removed) if (!map[k]) stmts.push(del.bind(list, k));
  for (const k of changed) if (map[k]) stmts.push(up.bind(list, k, JSON.stringify(map[k]), now));
  if (stmts.length) await db.batch(stmts);
  return Object.values(map).filter((e) => e.k !== "~seed").map((e) => ({ ...e, n: (e.ots || []).length, last: Math.max(0, ...(e.ots || [])) }));
}

// ---------- v3: remembered product choices, per family list ("חלב" -> that one milk) ----------
let chReady = false;
async function initChoices(db) {
  if (chReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS choices (list TEXT NOT NULL, k TEXT NOT NULL, data TEXT NOT NULL, u INTEGER NOT NULL, PRIMARY KEY (list, k))").run();
  chReady = true;
}
function cleanChoice(c) {
  if (!c || typeof c !== "object") return null;
  const k = String(c.k || "").slice(0, 120); const u = Number(c.u);
  if (!k || !Number.isFinite(u)) return null;
  const p = c.p && typeof c.p === "object" ? c.p : {};
  return { k, u: Math.round(u), t: String(c.t || "").slice(0, 200), by: String(c.by || "").slice(0, 40), p: { id: Math.max(0, parseInt(p.id, 10) || 0), sku: String(p.sku || "").slice(0, 32), name: String(p.name || "").slice(0, 200), brand: String(p.brand || "").slice(0, 80),
    size: String(p.size || "").slice(0, 40), unit: p.unit === "kg" ? "kg" : "u", price: p.price == null ? null : Math.round(+p.price * 100) / 100, img: String(p.img || "").slice(0, 300), inc: +p.inc > 0 ? +p.inc : 1 } };
}
async function readChoices(db, list) {
  await initChoices(db);
  const r = await db.prepare("SELECT data FROM choices WHERE list = ?").bind(list).all();
  return (r.results || []).map((row) => JSON.parse(row.data));
}
async function writeChoices(db, list, arr) {
  await initChoices(db);
  const rows = (Array.isArray(arr) ? arr : []).slice(0, 200).map(cleanChoice).filter(Boolean);
  if (!rows.length) return;
  const stmt = db.prepare("INSERT INTO choices (list, k, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, k) DO UPDATE SET data = excluded.data, u = excluded.u WHERE excluded.u > choices.u");
  await db.batch(rows.map((c) => stmt.bind(list, c.k, JSON.stringify(c), c.u)));
}



const YOCH_IMG_BASE = "https://api.yochananof.co.il/media/catalog/product/cache/7d40ab1d2c85da43a7701c1338d70a16";
async function withTimeout(ms, fn) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { return await fn(ac.signal); } finally { clearTimeout(t); }
}

// ---------- v3: catalog matching (runs in the Worker; the phone never loads the catalog) ----------
// Hebrew-aware fuzzy search over the ~8,800 products of the pickup branch, plus an English->Hebrew word map.
const FINALS = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };
function normText(s) {
  return String(s || "").toLowerCase().replace(/[\u0591-\u05C7]/g, "").replace(/[״"'’`]/g, "")
    .replace(/[^\p{L}\p{N}%]+/gu, " ").replace(/[ךםןףץ]/g, (c) => FINALS[c]).replace(/\s+/g, " ").trim();
}
// crude Hebrew stem: drop a leading ה/ו/ל/ב, plural ים/ות, feminine ה/ת
function stem(t) {
  if (!/[\u05D0-\u05EA]/.test(t)) return t.length > 4 && t.endsWith("es") ? t.slice(0, -2) : t.length > 3 && t.endsWith("s") ? t.slice(0, -1) : t;
  let w = t;
  if (w.length > 3 && /^[הול]/.test(w)) w = w.slice(1);
  if (w.length > 4 && /(ימ|ות)$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && /[ה]$/.test(w)) w = w.slice(0, -1);
  return w;
}
const toks = (s) => normText(s).split(" ").filter(Boolean);

// English -> Hebrew grocery words (the common ones; anything else goes to the model once and is cached)
const EN = {
  milk: "חלב", eggs: "ביצים", egg: "ביצים", bread: "לחם", pita: "פיתות", pitas: "פיתות", challah: "חלה", rolls: "לחמניות", bagels: "בייגל",
  butter: "חמאה", cheese: "גבינה", "yellow cheese": "גבינה צהובה", "cottage": "קוטג", "cottage cheese": "קוטג", cream: "שמנת", "sour cream": "שמנת חמוצה", yogurt: "יוגורט", yoghurt: "יוגורט", "cream cheese": "גבינת שמנת", labneh: "לאבנה",
  apples: "תפוח עץ", apple: "תפוח עץ", bananas: "בננה", banana: "בננה", oranges: "תפוז", orange: "תפוז", lemons: "לימון", lemon: "לימון", grapes: "ענבים", watermelon: "אבטיח", melon: "מלון", pears: "אגס", pear: "אגס", peaches: "אפרסק", plums: "שזיף", strawberries: "תות", mango: "מנגו", avocado: "אבוקדו", avocados: "אבוקדו", clementines: "קלמנטינה", mandarins: "קלמנטינה", kiwi: "קיווי", pomegranate: "רימון", dates: "תמרים", nectarines: "נקטרינה", cherries: "דובדבן", pineapple: "אננס",
  tomatoes: "עגבניה", tomato: "עגבניה", "cherry tomatoes": "עגבניות שרי", cucumbers: "מלפפון", cucumber: "מלפפון", onions: "בצל", onion: "בצל", potatoes: "תפוא", potato: "תפוא", "sweet potato": "בטטה", "sweet potatoes": "בטטה", carrots: "גזר", carrot: "גזר", peppers: "פלפל", pepper: "פלפל", "bell pepper": "פלפל", lettuce: "חסה", cabbage: "כרוב", garlic: "שום", zucchini: "קישוא", eggplant: "חציל", eggplants: "חציל", mushrooms: "פטריות", mushroom: "פטריות", corn: "תירס", broccoli: "ברוקולי", cauliflower: "כרובית", spinach: "תרד", parsley: "פטרוזיליה", cilantro: "כוסברה", coriander: "כוסברה", dill: "שמיר", mint: "נענע", celery: "סלרי", beets: "סלק", radish: "צנון", "green onion": "בצל ירוק", scallions: "בצל ירוק", ginger: "ג'ינג'ר", pumpkin: "דלעת", squash: "דלעת",
  chicken: "עוף", "chicken breast": "חזה עוף", "chicken thighs": "כרעיים", "chicken wings": "כנפיים", "ground beef": "בשר טחון", beef: "בקר", meat: "בשר", turkey: "הודו", schnitzel: "שניצל", "hot dogs": "נקניקיות", sausages: "נקניקיות", salami: "סלמי", pastrami: "פסטרמה", fish: "דג", salmon: "סלמון", tuna: "טונה", tilapia: "אמנון", sardines: "סרדינים",
  rice: "אורז", pasta: "פסטה", spaghetti: "ספגטי", noodles: "אטריות", couscous: "קוסקוס", flour: "קמח", sugar: "סוכר", salt: "מלח", oil: "שמן", "olive oil": "שמן זית", "canola oil": "שמן קנולה", vinegar: "חומץ", honey: "דבש", tahini: "טחינה", hummus: "חומוס", chickpeas: "חומוס", lentils: "עדשים", beans: "שעועית", "tomato paste": "רסק עגבניות", "tomato sauce": "רוטב עגבניות", ketchup: "קטשופ", mayonnaise: "מיונז", mayo: "מיונז", mustard: "חרדל", "soy sauce": "רוטב סויה", "peanut butter": "חמאת בוטנים", jam: "ריבה", chocolate: "שוקולד", "chocolate spread": "ממרח שוקולד", cereal: "דגני בוקר", cornflakes: "קורנפלקס", oats: "שיבולת שועל", oatmeal: "שיבולת שועל", granola: "גרנולה", crackers: "קרקרים", cookies: "עוגיות", biscuits: "ביסקוויטים", chips: "צ'יפס", pretzels: "בייגלה", bamba: "במבה", bissli: "ביסלי", nuts: "אגוזים", almonds: "שקדים", peanuts: "בוטנים", raisins: "צימוקים", "pickles": "מלפפון חמוץ", olives: "זיתים", "canned corn": "תירס", "coffee": "קפה", tea: "תה", cocoa: "קקאו", "soda": "סודה", cola: "קולה", juice: "מיץ", "orange juice": "מיץ תפוזים", water: "מים", "mineral water": "מים מינרלים", beer: "בירה", wine: "יין", "grape juice": "מיץ ענבים",
  "toilet paper": "נייר טואלט", "paper towels": "נייר סופג", napkins: "מפיות", tissues: "טישו", "dish soap": "נוזל כלים", "dishwasher tablets": "טבליות למדיח", "laundry detergent": "אבקת כביסה", detergent: "אבקת כביסה", "fabric softener": "מרכך כביסה", bleach: "אקונומיקה", sponges: "ספוג", "trash bags": "שקיות אשפה", "garbage bags": "שקיות אשפה", "aluminum foil": "נייר אלומיניום", "plastic wrap": "ניילון נצמד", "baking paper": "נייר אפייה", shampoo: "שמפו", conditioner: "מרכך", soap: "סבון", toothpaste: "משחת שיניים", toothbrush: "מברשת שיניים", deodorant: "דאודורנט", diapers: "חיתולים", wipes: "מגבונים", "baby wipes": "מגבונים",
  candles: "נרות", "shabbat candles": "נרות שבת", matches: "גפרורים", batteries: "סוללות", "ice cream": "גלידה", "frozen": "קפוא", pizza: "פיצה", "frozen peas": "אפונה קפואה", peas: "אפונה", "french fries": "צ'יפס קפוא", tofu: "טופו", "almond milk": "משקה שקדים", "oat milk": "משקה שיבולת שועל", "soy milk": "משקה סויה",
};
const EN_ORDER = Object.keys(EN).sort((a, b) => b.length - a.length);
const HE_SYN = { "תפוחי אדמה": "תפוא", "תפוח אדמה": "תפוא", "תפוד": "תפוא", "תפודים": "תפוא", "בטטות": "בטטה", "פיתה": "פיתות", "לחמניה": "לחמניות", "עגבניה": "עגבניה", "ביצה": "ביצים" };
function heSyn(n) { let s = " " + n + " "; for (const k of Object.keys(HE_SYN).sort((a, b) => b.length - a.length)) s = s.split(" " + k + " ").join(" " + HE_SYN[k] + " "); return s.trim(); }
function enToHe(q) {
  const n = normText(q); if (!/[a-z]/.test(n)) return null;
  let s = " " + n + " ";
  for (const k of EN_ORDER) s = s.replace(" " + k + " ", " " + EN[k] + " ");
  s = s.trim();
  return s === n ? null : s;
}

let CAT = null;   // { items: [...rows], cats, idx: Map stem -> Set(rowIndex), ... }
function loadCatalog(json) {
  const items = json.items.map((r) => {
    const o = {}; json.cols.forEach((c, i) => (o[c] = r[i])); return o;
  });
  const idx = new Map();
  items.forEach((it, i) => {
    it._t = toks(it.name); it._s = it._t.map(stem); it._b = toks(it.brand || "").map(stem);
    it._c = (it.cats || []).map((c) => json.cats[String(c)] || "");
    it._cs = new Set(it._c.flatMap((n) => toks(n).map(stem)));
    it._n = normText(it.name);
    for (const s of new Set(it._s.concat(it._b))) { if (!idx.has(s)) idx.set(s, []); idx.get(s).push(i); }
  });
  CAT = { ...json, items, idx };
  return CAT;
}
function pub(it) {
  return { id: it.id, sku: it.sku, name: it.name, brand: it.brand || "", unit: it.unit, price: it.price, inc: it.unit === "kg" ? Math.max(0.5, it.inc || 0.5) : 1, min: it.min, size: it.size || "",
    img: it.img ? (CAT.img_base + it.img) : "" };
}
const GENERIC = /^(מחיר בפיקוח ממשלתי|מחיר בפיקוח|בפיקוח)$/;
// returns ranked candidates for one query
function matchQuery(q, n = 5) {
  if (!CAT) throw new Error("catalog not loaded");
  const raw = String(q || "").trim();
  if (!raw) return { q: raw, cands: [], auto: null };
  const he = enToHe(raw);
  const qn = normText(heSyn(normText(he || raw)));
  const qt = qn.split(" ").filter(Boolean);
  const qs = qt.map(stem);
  // v3.14: per query word, the best weight each product got (exact 1, prefix 0.6; the LAST word is still being typed,
  // so any token starting with it counts 0.8 — "מחית ע" finds מחית עגבניות). Multi-word queries keep only the
  // products that contain ALL the words when any do.
  const hits = new Map(), cover = new Map();
  qs.forEach((s, k) => {
    const best = new Map();
    const put = (i, w) => { if ((best.get(i) || 0) < w) best.set(i, w); };
    for (const i of CAT.idx.get(s) || []) put(i, 1);
    const last = k === qs.length - 1 && qs.length > 1;
    if (s.length >= 3 || last) for (const [key, arr] of CAT.idx) if (key !== s && key.startsWith(s) && (last || key.length - s.length <= 3)) for (const i of arr) put(i, last ? 0.8 : 0.6);
    // the raw typed word too (stem() can cut a partial word: "עגבניו" -> no ו-less key)
    const rw = qt[k]; if (last && rw && rw.length >= 4) for (const [key, arr] of CAT.idx) if (key.length >= 4 && key !== s && (key.startsWith(rw) || (rw.startsWith(key) && rw.length - key.length <= 2))) for (const i of arr) put(i, 0.8);
    for (const [i, w] of best) { hits.set(i, (hits.get(i) || 0) + w); cover.set(i, (cover.get(i) || 0) + 1); }
  });
  if (qs.length > 1) {
    let anyAll = false; for (const c of cover.values()) if (c >= qs.length) { anyAll = true; break; }
    if (anyAll) for (const [i] of hits) if (cover.get(i) < qs.length) hits.delete(i);
  }
  const scored = [];
  for (const [i, h] of hits) {
    const it = CAT.items[i];
    let sc = h / qs.length * 10;                       // coverage of the query words
    if (h < qs.length * 0.6) continue;
    if (cover.get(i) >= qs.length) sc += 8;            // every query word found
    if (it._n === qn) sc += 25;                        // exact name
    else if (it._s.join(" ") === qs.join(" ")) sc += 15; // same words up to plural/gender (עגבניה ~ עגבניות)
    if (it._n.startsWith(qn + " ") || it._n.startsWith(qn)) sc += 8;      // name starts with the query
    const first = it._s[0]; if (first && qs.includes(first)) sc += 5;    // query word is the product's head word
    if (qs.every((s) => it._cs.has(s))) sc += 6;       // the query names its category (ביצים, חלב, תפוחים)
    else if (qs.some((s) => it._cs.has(s))) sc += 2;
    if (/מחיר בפיקוח/.test(it.name)) sc += 3;           // price-controlled staples first
    const fresh = it._c.includes("פירות וירקות") || it._c.includes("פירות טריים") || it._c.includes("ירק וירקות טריים");
    if (fresh && it.unit === "kg") sc += 6;            // fresh produce by weight beats the canned/juice version
    if (fresh && it._t.length <= 3) sc += 3;
    sc -= Math.min(4, Math.max(0, it._t.length - qt.length) * 0.6);    // shorter names = the basic product
    if (/^(פירורי|אטריות|מחית|סלט|מיץ|נוזל|שמפו|מרכך|תערובת|רוטב|רסק|מרק|אבקת|תחליף|משקה)/.test(it._t[0]) && !qs.includes(stem(it._t[0]))) sc -= 6; // compound products when the query is the plain thing
    if (it.price == null) sc -= 5;
    scored.push([sc, i]);
  }
  scored.sort((a, b) => b[0] - a[0] || CAT.items[a[1]].name.length - CAT.items[b[1]].name.length);
  const cands = scored.slice(0, n).map(([sc, i]) => ({ ...pub(CAT.items[i]), score: Math.round(sc * 10) / 10 }));
  // auto-pick only when one product stands clearly apart (an exact name, or a lone hit)
  let auto = null;
  if (cands.length === 1) auto = cands[0];
  else if (cands.length > 1 && cands[0].score >= 30 && cands[0].score - cands[1].score >= 8) auto = cands[0];
  return { q: raw, he: he || null, cands, auto };
}
function findById(id) { if (!CAT) return null; const it = CAT.items.find((x) => x.id === +id); return it ? pub(it) : null; }


let catVal = null;
let catMetaMem = null;
async function catalog(env, request) {
  let d1Meta = null;
  try {
    await initPc(env.DB);
    const mr = await env.DB.prepare("SELECT v FROM pcache WHERE k = ?").bind("cat:meta").first();
    if (mr && mr.v) d1Meta = JSON.parse(mr.v);
  } catch {}
  const targetVer = d1Meta ? ("d1:" + (d1Meta.fetched || 0)) : "asset";
  if (catVal && catMetaMem === targetVer) return catVal;
  let loaded = null;
  if (d1Meta && d1Meta.chunks > 0) {
    const obj = await pcGet(env.DB, "cat:d", d1Meta.chunks);
    if (obj && Array.isArray(obj.items) && obj.items.length >= 100) {
      loaded = loadCatalog(obj);
      loaded._source = "live";
      loaded._updatedAt = d1Meta.fetched || null;
    }
  }
  if (!loaded) {
    const r = await env.ASSETS.fetch(new Request(new URL("/catalog.json", request.url).toString()));
    if (!r.ok) throw new Error("catalog asset " + r.status);
    loaded = loadCatalog(await r.json());
    loaded._source = "built-in";
  }
  catVal = loaded;
  catMetaMem = targetVer;
  return loaded;
}

async function saveLiveCatalog(db, catObj) {
  if (!catObj || !Array.isArray(catObj.items) || catObj.items.length < 100) {
    throw new Error("Catalog payload must contain at least 100 items.");
  }
  await initPc(db);
  const chunks = await pcPut(db, "cat:d", catObj);
  const meta = {
    v: catObj.v || new Date().toISOString().slice(0, 10),
    store: catObj.store || "s138",
    count: catObj.items.length,
    chunks,
    fetched: Date.now(),
  };
  await db.prepare("INSERT INTO pcache (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v")
    .bind("cat:meta", JSON.stringify(meta)).run();
  catVal = null; catMetaMem = null;
  return meta;
}
// English words the built-in map doesn't know are translated once by a small model and cached
async function translateEn(db, q) {
  const n = normText(q); if (!/[a-z]/.test(n)) return null;
  const key = "tr:" + n.slice(0, 80);
  const hit = await cfgGet(db, key); if (hit != null) return hit || null;
  const token = await cfgGet(db, "proxy_token"); if (!token) return null;
  try {
    const r = await withTimeout(5000, (signal) => fetch(MP + "/chat/completions", { method: "POST", signal,
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ model: "gpt-4.1-mini", temperature: 0, messages: [
        { role: "system", content: "Translate the grocery item to the Hebrew words an Israeli supermarket website would use for it (e.g. 'sour cream' -> 'שמנת חמוצה', 'chicken breast' -> 'חזה עוף'). Keep brand names, numbers, sizes and percentages. Reply with the Hebrew words only, nothing else. If it is already Hebrew or untranslatable, reply with it unchanged." },
        { role: "user", content: q }] }) }));
    if (!r.ok) return null;
    const j = await r.json(); const he = String(j.choices[0].message.content || "").trim().slice(0, 120);
    await cfgPut(db, key, he); return he || null;
  } catch { return null; }
}
async function matchOne(env, request, q, n) {
  await catalog(env, request);
  let r = matchQuery(q, n);
  const weak = !r.cands.length || r.cands[0].score < 18;
  if (weak && /[a-z]/i.test(q)) { const he = await translateEn(env.DB, q); if (he && normText(he) !== normText(q)) { const r2 = matchQuery(he, n); if (r2.cands.length) { r = r2; r.q = q; r.he = he; r.model = true; } } }
  return r;
}
async function handleMatch(request, env) {
  const url = new URL(request.url);
  const t0 = Date.now();
  if (request.method === "POST") {
    let b = {}; try { b = await request.json(); } catch {}
    const qs = (Array.isArray(b.qs) ? b.qs : []).slice(0, 40).map((x) => String(x || "").slice(0, 120));
    const n = Math.max(1, Math.min(10, parseInt(b.n, 10) || 5));
    const results = await Promise.all(qs.map((q) => matchOne(env, request, q, n)));
    return json({ results, ms: Date.now() - t0 });
  }
  const q = String(url.searchParams.get("q") || "").slice(0, 120);
  const n = Math.max(1, Math.min(20, parseInt(url.searchParams.get("n"), 10) || 5));
  const r = await matchOne(env, request, q, n);
  return json({ ...r, ms: Date.now() - t0 });
}

async function buildExport(env, request, list) {
  const cat = await catalog(env, request).catch(() => null);
  const all = (await readAll(env.DB, list)).filter((i) => i.st === "a").sort((a, b) => b.pri - a.pri || a.t - b.t);
  const PRI = { 3: "high", 1: "low" };
  const items = [], unmatched = []; let total = 0;
  for (const i of all) {
    const live = i.pid && cat ? findById(i.pid) : null;        // current catalog price/name when the product is still listed
    // v3.1: the unit always comes from the Yochananof product itself (catalog unit u|kg), never from a guess
    const pu = live ? live.unit : i.unit;
    const unit = i.pid && i.m === "y" ? (pu === "kg" ? "kg" : "unit") : null;
    const qty = i.qty > 0 ? i.qty : null;
    if (i.pid && i.m === "y") {
      const price = live ? live.price : i.price;
      const line = qty != null && price != null ? Math.round(price * qty * 100) / 100 : null;
      if (line) total += line;
      items.push({ key: i.id, id: i.pid, sku: live ? live.sku : i.sku, name: live ? live.name : prodOf(i), brand: live ? live.brand : i.brand, size: live ? live.size : i.size, img: live ? live.img : i.img, unit, unit_he: unit === "kg" ? "ק״ג" : "יח׳", qty, price, line_total: line,
        still_listed: !!live, search_url: (cat ? cat.search_base : "https://yochananof.co.il/search?q=") + encodeURIComponent(live ? live.sku : i.sku), text: lineOf(i), priority: PRI[i.pri] || "low", note: i.note || "" });
    } else {
      unmatched.push({ key: i.id, text: lineOf(i), needs_product: true, qty, unit, priority: PRI[i.pri] || "low", note: i.note || "" });
    }
  }
  return ({ list, store: cat ? { code: cat.store, name: cat.store_name } : null, catalog_version: cat ? cat.v : null, generated_at: new Date().toISOString(),
    minimum_order: 250, service_fee: 15, estimated_total: Math.round(total * 100) / 100, items, unmatched,
    note: "Quantities: unit = count of packages (יח׳); kg = kilograms (ק״ג, weighed), both taken from the Yochananof product. Unmatched items have unit null. qty null = the family has not chosen a quantity yet. search_url finds the exact product by its barcode on yochananof.co.il." });
}


// ---------- v3.9: nicknames ("plain yogurt" -> that one yogurt), learned in the app, per list ----------
// Stored in the same per-list table as v3's remembered choices (a choice with product id 0 = forgotten).
// GET  /api/aliases/<list>                 -> {aliases:[{key, text, product:{id,sku,name,brand,size,unit,price,img}, updated_at, by}]}
// GET  /api/aliases/<list>?text=<line>     -> also {match: <alias or null>} for that line
// POST /api/aliases/<list> {text, sku | id}   -> saves/changes a nickname (and links waiting lines with that text)
// POST /api/aliases/<list> {text, remove: true} -> forgets it
function aliasPublic(c) {
  return { key: c.k, text: c.t || c.k, product: { id: c.p.id, sku: c.p.sku || "", name: c.p.name || "", brand: c.p.brand || "", size: c.p.size || "", unit: c.p.unit === "kg" ? "kg" : "u", price: c.p.price == null ? null : c.p.price, img: c.p.img || "" },
    updated_at: c.u ? new Date(c.u).toISOString() : null, by: c.by || "" };
}
function findAlias(choices, text) {
  const map = new Map(choices.map((c) => [c.k, c]));
  return map.get(akey(text)) || map.get(okey(text)) || null;
}
async function handleAliases(request, env, list) {
  const db = env.DB; await init(db);
  const url = new URL(request.url);
  const choices = await readChoices(db, list);
  if (request.method === "GET") {
    const live = choices.filter((c) => c.p && c.p.id > 0).sort((a, b) => (a.t || a.k).localeCompare(b.t || b.k));
    const out = { list, count: live.length, aliases: live.map(aliasPublic) };
    const t = url.searchParams.get("text");
    if (t != null) { const c = findAlias(choices, t); out.text = t; out.key = akey(t); out.match = c && c.p && c.p.id > 0 ? aliasPublic(c) : null; }
    return json(out);
  }
  if (request.method !== "POST") return json({ error: "method" }, 405);
  let b; try { b = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const text = String((b && b.text) || "").trim().slice(0, 200); const k = akey(text);
  if (!k) return json({ error: "bad_text", message: "text: the line as the family writes it" }, 400);
  const now = Date.now(); const by = String(b.by || "").slice(0, 40);
  const prev = findAlias(choices, text); const keys = new Set([k]); if (prev) keys.add(prev.k);
  if (b.remove === true) {
    await writeChoices(db, list, [...keys].map((kk) => ({ k: kk, u: Math.max(now, prev ? prev.u + 1 : 0), t: text, by, p: { id: 0 } })));
    return json({ list, removed: true, key: k });
  }
  const cat = await catalog(env, request);
  let p = null;
  if (b.id || (b.product && b.product.id)) p = findById(b.id || b.product.id);
  const sku = String(b.sku || (b.product && b.product.sku) || "").trim();
  if (!p && sku) { const hit = cat.items.find((x) => String(x.sku) === sku); if (hit) p = pub(hit); }
  if (!p) return json({ error: "unknown_product", message: "No Mishor Adumim product with that sku/id in the app's catalog." }, 404);
  const c = { k, u: Math.max(now, prev ? prev.u + 1 : 0), t: text, by, p: { id: p.id, sku: p.sku, name: p.name, brand: p.brand, size: p.size, unit: p.unit, price: p.price, img: p.img, inc: p.inc } };
  await writeChoices(db, list, [c]);
  // lines already waiting with that text get the product now (the phones would do it on their next sync too)
  const items = await readAll(db, list); const linked = [];
  for (const it of items) {
    if (it.st !== "a" || it.m === "y" || akey(lineOf(it)) !== k) continue;
    Object.assign(it, { pid: p.id, sku: p.sku || "", brand: p.brand || "", size: p.size || "", unit: p.unit || "u", price: p.price == null ? null : p.price, img: p.img || "", inc: p.inc || 1, m: "y", pn: p.name, lp: p.id, q: it.name, u: Math.max(now, it.u + 1) });
    if (p.unit === "kg" && it.dq && it.qty === 1) { it.qty = 0; it.dq = 0; }   // v3.11: by weight -> blank, they choose the kg
    linked.push(it);
  }
  if (linked.length) { const stmt = db.prepare("INSERT INTO items (list, id, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data, u = excluded.u WHERE excluded.u > items.u");
    await db.batch(linked.map((it) => stmt.bind(list, it.id, JSON.stringify(clean(it)), it.u))); }
  return json({ list, alias: aliasPublic(cleanChoice(c)), linked_lines: linked.map((i) => i.name) });
}

function ilDate(ms) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)); }
function addDays(ds, n) { const d = new Date(ds + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function branchDue(now, order) {
  const today = ilDate(now);
  const sd = order && order.slot && order.slot.date;
  if (sd && /^\d{4}-\d\d-\d\d$/.test(sd) && sd >= today && sd <= addDays(today, 7)) return sd;
  const wd = new Date(today + "T12:00:00Z").getUTCDay();   // 0 Sun … 3 Wed
  return addDays(today, (3 - wd + 7) % 7);
}
const ITEM_UPSERT = "INSERT INTO items (list, id, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data, u = excluded.u WHERE excluded.u > items.u";
async function putItems(db, list, arr) { if (arr.length) { const stmt = db.prepare(ITEM_UPSERT); await db.batch(arr.map((it) => stmt.bind(list, it.id, JSON.stringify(it), it.u))); } }
async function maybeClearBranch(db, list, items) {   // v3.20 (Nov 10): branch lists NEVER clear themselves (not after pickup, not with the online order); only Clear or Move back
  return false;
  const today = ilDate(Date.now()), now = Date.now(), changed = [];
  for (const it of items) if (it.st === "r" && (!it.bdue || it.bdue < today)) { it.st = "d"; it.bk = 0; it.u = Math.max(now, it.u + 1); changed.push(it); }
  await putItems(db, list, changed);
  return changed.length > 0;
}
function branchSummary(items, bs) {   // v3.18: bs "" = Yochananof branch list, "rl" = Rami Levy branch list
  const b = items.filter((i) => i.st === "r" && (i.bs || "") === (bs || ""));
  return { n: b.length, total: r2(b.reduce((s, i) => s + (i.bpt || 0), 0)), due: b.reduce((m, i) => (i.bdue && (!m || i.bdue < m) ? i.bdue : m), "") };
}
async function handleBranch(request, env, list) {
  const db = env.DB; await init(db);
  let all = await readAll(db, list);
  if (await maybeClearBranch(db, list, all)) all = await readAll(db, list);
  if (request.method === "POST") {
    let b; try { b = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
    const byId = new Map(all.map((i) => [i.id, i])), now = Date.now(), changed = [], done = [];
    if (b.act === "move") {
      const order = null;
      const due = branchDue(now, order), bs = b.store === "rl" ? "rl" : "";
      for (const x of (Array.isArray(b.items) ? b.items : []).slice(0, 200)) {
        const it = x && byId.get(String(x.id)); if (!it || it.st !== "a") continue;
        const num = (v) => (v == null || !Number.isFinite(+v) ? null : Math.round(+v * 100) / 100);
        Object.assign(it, { st: "r", bs, bp: num(x.price), bpt: num(x.total), bk: 0, rt: now, bdue: due, u: Math.max(now, it.u + 1) });
        changed.push(it); done.push(it.id);
      }
    } else if (b.act === "undo") {
      for (const id of (Array.isArray(b.ids) ? b.ids : []).slice(0, 200)) {
        const it = byId.get(String(id)); if (!it || it.st !== "r") continue;
        Object.assign(it, { st: "a", bk: 0, u: Math.max(now, it.u + 1) }); changed.push(it); done.push(it.id);
      }
    } else return json({ error: "bad_act" }, 400);
    await putItems(db, list, changed.map((it) => clean(it)).filter(Boolean));
    all = await readAll(db, list);
    return json({ ok: true, act: b.act, done, branch: branchSummary(all, ""), branch_rl: branchSummary(all, "rl"), rl_branch: RL_BRANCH, items: all.filter((i) => i.st === "r") });
  }
  return json({ ok: true, branch: branchSummary(all, ""), branch_rl: branchSummary(all, "rl"), rl_branch: RL_BRANCH, items: all.filter((i) => i.st === "r") });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/catalog-info") {
      try {
        const c = await catalog(env, request);
        return json({ ok: true, source: c._source || "built-in", version: c.v || "", store: c.store || "s138", count: (c.items || []).length, updatedAt: c._updatedAt || null });
      } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 500); }
    }
    if (url.pathname === "/api/catalog/update" && request.method === "POST") {
      try {
        const body = await request.json();
        const meta = await saveLiveCatalog(env.DB, body);
        return json({ ok: true, ...meta });
      } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 400); }
    }
    if (url.pathname === "/api/cart-items" && request.method === "GET") {
      const list = String(url.searchParams.get("list") || "family").toLowerCase();
      if (!LIST_RE.test(list)) return json({ error: "bad_list" }, 400);
      await init(env.DB);
      const out = await buildExport(env, request, list);
      return json(out);
    }
    if (url.pathname === "/api/import-history" && request.method === "POST") {
      try {
        const b = await request.json();
        const list = String(b.list || "family").toLowerCase();
        if (!LIST_RE.test(list)) return json({ error: "bad_list" }, 400);
        await init(env.DB); await initChoices(env.DB); await initMaster(env.DB);
        const now = Date.now();
        const stmts = [];
        if (b.remove_probe) {
          stmts.push(env.DB.prepare("DELETE FROM items WHERE list = ? AND id = ?").bind(list, "probe_1"));
        }
        if (Array.isArray(b.items)) {
          const stI = env.DB.prepare("INSERT INTO items (list, id, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data, u = excluded.u WHERE excluded.u >= items.u");
          for (const it of b.items) {
            if (!it || !it.id) continue;
            stmts.push(stI.bind(list, String(it.id), JSON.stringify(it), Number(it.u) || now));
          }
        }
        if (Array.isArray(b.choices)) {
          const stC = env.DB.prepare("INSERT INTO choices (list, k, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, k) DO UPDATE SET data = excluded.data, u = excluded.u WHERE excluded.u >= choices.u");
          for (const c of b.choices) {
            if (!c || !c.k) continue;
            stmts.push(stC.bind(list, String(c.k), JSON.stringify(c), Number(c.u) || now));
          }
        }
        if (Array.isArray(b.master)) {
          const stM = env.DB.prepare("INSERT INTO master (list, k, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, k) DO UPDATE SET data = excluded.data, u = excluded.u");
          for (const m of b.master) {
            if (!m || !m.k) continue;
            stmts.push(stM.bind(list, String(m.k), JSON.stringify(m), now));
          }
        }
        for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
        return json({ ok: true, imported: stmts.length });
      } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 400); }
    }
    if (url.pathname === "/api/mark-ordered" && request.method === "POST") {
      try {
        const list = String(url.searchParams.get("list") || "family").toLowerCase();
        if (!LIST_RE.test(list)) return json({ error: "bad_list" }, 400);
        await init(env.DB); await initMaster(env.DB);
        const now = Date.now();
        const all = await readAll(env.DB, list);
        const stI = env.DB.prepare("INSERT INTO items (list, id, data, u) VALUES (?, ?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data, u = excluded.u");
        const stmts = [];
        const moved = [];
        for (const it of all) {
          if (it.st === "o") {
            const old = { ...it, st: "x", u: now };
            stmts.push(stI.bind(list, old.id, JSON.stringify(old), now));
          } else if (it.st === "a" && it.m === "y" && it.pid > 0) {
            const ord = { ...it, st: "o", ot: now, u: now };
            moved.push(ord);
            stmts.push(stI.bind(list, ord.id, JSON.stringify(ord), now));
          }
        }
        if (stmts.length) {
          for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
        }
        if (moved.length) await foldMaster(env.DB, list, moved);
        return json({ ok: true, count: moved.length });
      } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 500); }
    }
    const m = url.pathname.match(/^\/api\/list\/([^/]+)\/?$/);
    if (url.pathname === "/api/health") return json({ ok: true, now: Date.now() });
    const bm = url.pathname.match(/^\/api\/branch\/([^/]+)\/?$/);   // v3.17: Branch list (move / undo)
    if (bm) {
      const bl = decodeURIComponent(bm[1]).toLowerCase();
      if (!LIST_RE.test(bl)) return json({ error: "bad_list" }, 400);
      try { return await handleBranch(request, env, bl); } catch (e) { return json({ error: "branch", message: "Branch list failed.", detail: String(e && e.message || e) }, 500); }
    }
    const cm = url.pathname.match(/^\/api\/compare\/([^/]+)\/?$/);   // v3.16: Compare (3 prices per item)
    if (cm) {
      const cl = decodeURIComponent(cm[1]).toLowerCase();
      if (!LIST_RE.test(cl)) return json({ error: "bad_list" }, 400);
      try { return await handleCompare(request, env, cl); } catch (e) { return json({ error: "compare", message: "Compare failed.", detail: String(e && e.message || e) }, 500); }
    }
    if (url.pathname === "/compare" || url.pathname === "/compare/") {
      const r = await env.ASSETS.fetch(new Request(new URL("/compare.html", request.url).toString())); const h = new Headers(r.headers); h.set("cache-control", "no-cache");
      return new Response(r.body, { status: r.status, headers: h });
    }
    const am = url.pathname.match(/^\/api\/aliases\/([^/]+)\/?$/);   // v3.9: nicknames
    if (am) {
      const al = decodeURIComponent(am[1]).toLowerCase();
      if (!LIST_RE.test(al)) return json({ error: "bad_list" }, 400);
      try { return await handleAliases(request, env, al); } catch (e) { return json({ error: "aliases", detail: String(e && e.message || e) }, 500); }
    }
    if (url.pathname === "/api/match") {
      try { return await handleMatch(request, env); } catch (e) { return json({ error: "match", message: "Matching failed.", detail: String(e && e.message || e) }, 500); }
    }
    if (url.pathname === "/catalog.json") return json({ error: "not_found" }, 404);   // the catalog stays server-side
    if (!m) {
      if (url.pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
      if (url.pathname === "/sw.js" || url.pathname === "/config.js") {
        const r = await env.ASSETS.fetch(request); const h = new Headers(r.headers); h.set("cache-control", "no-cache");
        return new Response(r.body, { status: r.status, headers: h });
      }
      return env.ASSETS.fetch(request);
    }
    const list = decodeURIComponent(m[1]).toLowerCase();
    if (!LIST_RE.test(list)) return json({ error: "bad_list" }, 400);
    const db = env.DB;
    try {
      await init(db);
      if (request.method === "POST") {
        let body;
        try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
        if (Array.isArray(body.choices) && body.choices.length) { try { await writeChoices(db, list, body.choices); } catch (e) {} }   // v3.7: a bad remembered choice can't block item sync
        const items = (Array.isArray(body.items) ? body.items : []).slice(0, 500).map(clean).filter(Boolean);
        if (items.length) {
          const stmt = db.prepare(
            "INSERT INTO items (list, id, data, u) VALUES (?, ?, ?, ?) " +
            "ON CONFLICT (list, id) DO UPDATE SET data = excluded.data, u = excluded.u WHERE excluded.u > items.u"
          );
          try { await db.batch(items.map((it) => stmt.bind(list, it.id, JSON.stringify(it), it.u))); }
          catch (e) { for (const it of items) { try { await stmt.bind(list, it.id, JSON.stringify(it), it.u).run(); } catch (e2) {} } }   // v3.7: one bad row can't block the rest
        }
      } else if (request.method !== "GET") {
        return json({ error: "method" }, 405);
      }
      let all = await readAll(db, list), order = null;
      try { if (await maybeClearBranch(db, list, all)) all = await readAll(db, list); } catch (e) {}   // v3.17: branch list clears itself after pickup day
      // standalone: order archiving is handled via /api/mark-ordered
      let master = [];
      try { master = await syncMaster(db, list, all); } catch (e) {}   // v3.13: every item ever ordered, once each
      return json({ items: all, choices: await readChoices(db, list), now: Date.now(), order, master });
    } catch (e) {
      return json({ error: "storage", detail: String(e && e.message || e) }, 503);
    }
  },
};

// ===================== v3.16 (Nov 5): Compare — 3 prices per item =====================
// Yochananof online (the app's catalog, store s138) · Yochananof Mishor Adumim BRANCH (store 046 price file)
// · Rami Levy ONLINE (store 039 "מרלוג אינטרנט" price file). Price files come from the chains' legal
// price-transparency portal (url.publishedprices.co.il, public users "yohananof" / "RamiLevi", no password).
// Parsed once a day (or on Refresh, at most every 15 min) and cached in D1 table pcache.
// Rami Levy: barcode first, then same-name produce, then the closest product (heuristic shortlist + a small model's pick, cached per item).
const PP = "https://url.publishedprices.co.il";
const SRC = {
  br: { user: "yohananof", price: "PriceFull7290803800003-000-046-", promo: "PromoFull7290803800003-000-046-", label: "Yochananof Mishor Adumim branch (store 046)" },
  rl: { user: "RamiLevi", price: "PriceFull7290058140886-039-", promo: "PromoFull7290058140886-039-", label: "Rami Levy online (store 039)" },
};
// v3.18: the Rami Levy BRANCH compared. To change it, put another StoreID from Rami Levy's Stores file on the portal
// (user "RamiLevi", file Stores7290058140886-000-*.xml) and its name here; the next Compare load fetches that store.
// Checked Nov 10, 2026: Rami Levy has no store in Ma'ale Adumim itself; 006 "מישור אדומים" (Eitam 1, Mishor Adumim)
// is the nearest to Mitzpe Yericho. Next nearest: 008 Sha'ar Binyamin, 001 Talpiot, 048 Atarot.
const RL_BRANCH = { store: "006", name: "Rami Levy Mishor Adumim", nameHe: "רמי לוי מישור אדומים", address: "Eitam 1, Mishor Adumim" };
SRC.rb = { user: "RamiLevi", price: "PriceFull7290058140886-001-" + RL_BRANCH.store + "-", promo: "PromoFull7290058140886-001-" + RL_BRANCH.store + "-", label: RL_BRANCH.name + " branch (store " + RL_BRANCH.store + ")" };
const RL_DELIVERY_FEE = 35.9;      // rami-levy.co.il/he/orders-and-deliveries (checked Nov 5, 2026)
const RL_MIN_ORDER = 0;            // Rami Levy FAQ: no minimum order
const Y_SERVICE_FEE = 15, Y_FEE_FREE_OVER = 999, Y_MIN_ORDER = 250;   // Yochananof online (memory, Oct 17)
let pcReady = false;
async function initPc(db) {
  if (pcReady) return;
  await db.prepare("CREATE TABLE IF NOT EXISTS pcache (k TEXT PRIMARY KEY, v TEXT NOT NULL)").run();
  pcReady = true;
}
function ilDay(ms) { return new Date((ms || Date.now()) + 2 * 3600e3).toISOString().slice(0, 10); }   // Israel date (winter time; a 1h slip in summer only shifts the daily refresh)
function ilToday() { return new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); }

function ppCookies(res, jar) {
  const sc = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [res.headers.get("set-cookie") || ""];
  for (const c of sc) { const m = /^\s*([^=;\s]+)=([^;]*)/.exec(c || ""); if (m) jar[m[1]] = m[2]; }
  return Object.entries(jar).map(([k, v]) => k + "=" + v).join("; ");
}
async function ppFetch(url, jar, opt = {}) {
  const h = Object.assign({ "user-agent": "Mozilla/5.0 (family shopping list price compare)" }, opt.headers || {});
  const ck = Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "); if (ck) h.cookie = ck;
  const r = await withTimeout(opt.ms || 25000, (signal) => fetch(url, { method: opt.method || "GET", body: opt.body, headers: h, redirect: "manual", signal }));
  ppCookies(r, jar);
  return r;
}
async function ppLogin(user) {
  const jar = {};
  let r = await ppFetch(PP + "/login", jar); let t = await r.text();
  let tok = (/name="csrftoken" content="([^"]+)"/.exec(t) || [])[1];
  if (!tok) throw new Error("price portal login page: no token (HTTP " + r.status + ")");
  r = await ppFetch(PP + "/login/user", jar, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ username: user, password: "", csrftoken: tok, Submit: "Sign in" }).toString() });
  if (r.status >= 400) throw new Error("price portal login HTTP " + r.status);
  r = await ppFetch(PP + "/file", jar); t = await r.text();
  tok = (/name="csrftoken" content="([^"]+)"/.exec(t) || [])[1];
  if (!tok) throw new Error("price portal: login refused for " + user);
  return { jar, tok };
}
async function ppLatest(s, prefix) {
  const r = await ppFetch(PP + "/file/json/dir", s.jar, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ sEcho: "1", iColumns: "5", iDisplayStart: "0", iDisplayLength: "500", sSearch: prefix, cd: "/", csrftoken: s.tok }).toString() });
  const j = await r.json();
  const names = (j.aaData || []).map((x) => x.name).filter((n) => n.toLowerCase().startsWith(prefix.toLowerCase())).sort();
  if (!names.length) throw new Error("no file " + prefix + "* on the price portal");
  return names[names.length - 1];
}
async function inflate(bytes, fmt) {
  const ds = new DecompressionStream(fmt);
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
async function unpack(buf) {
  let b = new Uint8Array(buf);
  if (b[0] === 0x1f && b[1] === 0x8b) b = await inflate(b, "gzip");
  else if (b[0] === 0x50 && b[1] === 0x4b) {   // zip: first entry, sizes from the central directory
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let e = b.length - 22; while (e > 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    const cd = dv.getUint32(e + 16, true);
    const method = dv.getUint16(cd + 10, true), csize = dv.getUint32(cd + 20, true), lho = dv.getUint32(cd + 42, true);
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const data = b.subarray(start, start + csize);
    b = method === 0 ? data : await inflate(data, "deflate-raw");
  }
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  return new TextDecoder("utf-8").decode(b);
}
function tag(s, name) {
  const a = s.indexOf("<" + name + ">"); if (a < 0) return "";
  const b = s.indexOf("</" + name + ">", a); return b < 0 ? "" : s.slice(a + name.length + 2, b).trim();
}
function xmlUnesc(s) { return s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"); }
function parsePrices(x) {   // -> { code: [name, price, weighted, unitOfMeasure, qty, unitQty] }
  const out = {}; let i = 0;
  while ((i = x.indexOf("<Item>", i)) >= 0) {
    const j = x.indexOf("</Item>", i); if (j < 0) break;
    const s = x.slice(i, j); i = j;
    const code = tag(s, "ItemCode"); const price = parseFloat(tag(s, "ItemPrice"));
    if (!code || !(price > 0)) continue;
    const name = xmlUnesc(tag(s, "ItemName") || tag(s, "ItemNm") || tag(s, "ManufactureItemDescription") || tag(s, "ManufacturerItemDescription")).replace(/\s+/g, " ");
    out[code] = [name, price, tag(s, "bIsWeighted") === "1" ? 1 : 0, tag(s, "UnitOfMeasure").replace(/\s+/g, " "), parseFloat(tag(s, "Quantity")) || 0, tag(s, "UnitQty")];
  }
  return out;
}
function parsePromos(x, today) {   // -> { code: [[desc, minQty, discountedPrice, end]] } (all customers, active today, not coupons/gifts)
  const out = {}; let i = 0;
  while ((i = x.indexOf("<Promotion>", i)) >= 0) {
    const j = x.indexOf("</Promotion>", i); if (j < 0) break;
    const s = x.slice(i, j); i = j;
    const desc = xmlUnesc(tag(s, "PromotionDescription")).replace(/\s+/g, " ");
    const start = (tag(s, "PromotionStartDateTime") || tag(s, "PromotionStartDate")).slice(0, 10);
    const end = (tag(s, "PromotionEndDateTime") || tag(s, "PromotionEndDate")).slice(0, 10);
    if ((start && start > today) || (end && end < today)) continue;
    const club = tag(s, "ClubID") || tag(s, "ClubId");
    if (club && !/^0(\s|$|-)/.test(club.trim())) continue;
    if (tag(s, "AdditionalIsCoupon") === "1" || /קופון|מתנה|בקניה מעל|בקנייה מעל/.test(desc)) continue;
    const minQty = parseFloat(tag(s, "MinQty")) || 1, dp = parseFloat(tag(s, "DiscountedPrice"));
    if (!(dp > 0)) continue;
    const codes = []; let k = 0;
    while ((k = s.indexOf("<ItemCode>", k)) >= 0) { const e = s.indexOf("</ItemCode>", k); codes.push(s.slice(k + 10, e).trim()); k = e; }
    if (codes.length > 400) continue;
    for (const c of codes) (out[c] = out[c] || []).push([desc, minQty, dp, end]);
  }
  return out;
}
async function pcPut(db, key, obj) {
  const s = JSON.stringify(obj), CH = 900000, n = Math.ceil(s.length / CH) || 1;
  const st = db.prepare("INSERT INTO pcache (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v");
  const batch = [];
  for (let c = 0; c < n; c++) batch.push(st.bind(key + ":" + c, s.slice(c * CH, (c + 1) * CH)));
  await db.batch(batch);
  return n;
}
async function pcGet(db, key, n) {
  const rows = await db.prepare("SELECT k, v FROM pcache WHERE k LIKE ?").bind(key + ":%").all();
  const m = {}; for (const r of rows.results || []) m[r.k] = r.v;
  let s = ""; for (let c = 0; c < n; c++) { if (m[key + ":" + c] == null) return null; s += m[key + ":" + c]; }
  return JSON.parse(s);
}
const srcMem = {};   // per-isolate copy
async function loadSource(db, id, force) {
  await initPc(db);
  const metaRow = await db.prepare("SELECT v FROM pcache WHERE k = ?").bind(id + ":meta").first();
  const meta = metaRow ? JSON.parse(metaRow.v) : null;
  const today = ilToday();
  const sameSrc = !meta || !meta.ok || String(meta.file || "").toLowerCase().startsWith(SRC[id].price.toLowerCase());   // v3.18: store changed -> refetch
  const fresh = meta && meta.ok && meta.day === today && sameSrc;
  const tooSoon = meta && sameSrc && Date.now() - (meta.tried || 0) < 15 * 60e3;
  if (meta && meta.ok && (fresh || tooSoon) && !(force && !tooSoon)) {
    if (srcMem[id] && srcMem[id].file === meta.file) return { meta, data: srcMem[id] };
    const data = await pcGet(db, id + ":d", meta.chunks);
    if (data) { srcMem[id] = data; return { meta, data }; }
  }
  if (meta && !meta.ok && tooSoon && !force) return { meta, data: null };
  // fetch from the portal
  const t0 = Date.now(), cfg = SRC[id];
  try {
    const s = await ppLogin(cfg.user);
    const fp = await ppLatest(s, cfg.price);
    const rp = await ppFetch(PP + "/file/d/" + encodeURIComponent(fp), s.jar, { ms: 40000 });
    if (!rp.ok) throw new Error("price file HTTP " + rp.status);
    const prices = parsePrices(await unpack(await rp.arrayBuffer()));
    let promos = {}, promoFile = "", promoErr = "";
    try {
      promoFile = await ppLatest(s, cfg.promo);
      const rq = await ppFetch(PP + "/file/d/" + encodeURIComponent(promoFile), s.jar, { ms: 30000 });
      if (rq.ok) promos = parsePromos(await unpack(await rq.arrayBuffer()), today); else promoErr = "promo file HTTP " + rq.status;
    } catch (e) { promoErr = String(e && e.message || e); }
    const n = Object.keys(prices).length;
    if (n < 1000) throw new Error("price file had only " + n + " items");
    const data = { file: fp, prices, promos };
    const chunks = await pcPut(db, id + ":d", data);
    const m2 = { ok: true, day: today, file: fp, promoFile, promoErr, n, fetched: Date.now(), tried: Date.now(), ms: Date.now() - t0, chunks };
    await db.prepare("INSERT INTO pcache (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(id + ":meta", JSON.stringify(m2)).run();
    srcMem[id] = data;
    return { meta: m2, data };
  } catch (e) {
    const err = String(e && e.message || e);
    if (meta && meta.ok && sameSrc) {   // keep serving the last good copy, say it's old
      const m2 = Object.assign({}, meta, { tried: Date.now(), lastErr: err });
      await db.prepare("INSERT INTO pcache (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(id + ":meta", JSON.stringify(m2)).run();
      const data = srcMem[id] && srcMem[id].file === meta.file ? srcMem[id] : await pcGet(db, id + ":d", meta.chunks);
      return { meta: m2, data };
    }
    const m2 = { ok: false, tried: Date.now(), lastErr: err };
    await db.prepare("INSERT INTO pcache (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v").bind(id + ":meta", JSON.stringify(m2)).run();
    return { meta: m2, data: null };
  }
}

// ---- matching helpers ----
const HEB_STOP = new Set(["מחיר", "בפיקוח", "ממשלתי", "בפיקוח", "של", "עם", "ללא", "ב", "ו", "ה", "מארז", "חסכון", "חיסכון", "יח", "יחידות", "גרם", "גר", "ג", "מל", "ליטר", "ל", "קג", "קילו", "מ", "x", "-", "the"]);
function nrm(s) {
  return String(s || "").toLowerCase().replace(/[״"׳'`’.,()\[\]*:+!\/\\|_%-]/g, " ").replace(/\d+(\.\d+)?/g, " ").replace(/יי/g, "י").replace(/וו/g, "ו").replace(/\s+/g, " ").trim();
}
function cToks(s) { return nrm(s).split(" ").filter((w) => w && w.length > 1 && !HEB_STOP.has(w)); }
function sizeOf(name, sizeField) {   // -> { d: "g"|"ml"|"u", v } total
  const t = (String(name || "") + " | " + String(sizeField || "")).replace(/״/g, '"').replace(/׳/g, "'");
  let mult = 1; const mm = /(\d+)\s*[*xX×]\s*(\d+(?:\.\d+)?)/.exec(t);
  const re = /(\d+(?:\.\d+)?)\s*(ק"ג|קג|קילו|ק'ג|גרם|גר'?|ג'?(?=\s|$|\|)|מ"ל|מל|מיליליטר|ליטר|ל'|יח'?|יחידות)/;
  const m = re.exec(t);
  if (!m) return null;
  let v = parseFloat(m[1]); const u = m[2];
  if (mm && Math.abs(parseFloat(mm[2]) - v) < 1e-9) mult = parseInt(mm[1], 10);
  let d = "u";
  if (/ק"ג|קג|קילו|ק'ג/.test(u)) { d = "g"; v *= 1000; }
  else if (/^ג|גרם|גר/.test(u)) d = "g";
  else if (/מ"ל|מל|מיליליטר/.test(u)) d = "ml";
  else if (/ליטר|ל'/.test(u)) { d = "ml"; v *= 1000; }
  return { d, v: v * mult };
}
function heurScore(yt, ys, yw, cand) {
  const ct = cToks(cand[0]); if (!ct.length || !yt.length) return 0;
  let hit = 0;
  for (const w of yt) if (ct.some((c) => c === w || (w.length > 2 && (c.startsWith(w) || w.startsWith(c))) || (c.length > 2 && c.slice(1) === w) || (w.length > 2 && w.slice(1) === c))) hit++;
  let s = hit / yt.length * 0.75 + hit / Math.max(ct.length, 1) * 0.25;
  if (yw !== cand[2]) s -= 0.35;
  const cs = sizeOf(cand[0], cand[3]);
  if (ys && cs && ys.d === cs.d && ys.v > 0 && cs.v > 0) { const r = Math.min(ys.v, cs.v) / Math.max(ys.v, cs.v); s += r > 0.85 ? 0.2 : r > 0.6 ? 0.08 : -0.1; }
  return s;
}
function lineCost(price, qty, weighted, promos) {   // -> { total, promo: {desc, applied, minQty} | null }
  const q = qty > 0 ? qty : 1; let total = price * q, best = null;
  for (const p of promos || []) {
    const [desc, minQty, dp] = p; let t = null;
    if (weighted || minQty < 1) { if (dp < price && q >= minQty) t = dp * q; }
    else if (minQty <= 1) { if (dp < price) t = dp * q; }
    else if (q >= minQty) {
      const bundle = dp >= price * 0.9;   // "2 for 18" (a total) vs. a per-unit price when you buy N
      const groups = Math.floor(q / minQty), rest = q - groups * minQty;
      t = bundle ? groups * dp + rest * price : (groups * minQty) * dp + rest * price;
      if (!(t < total)) t = null;
    }
    if (t != null && t < total - 0.004) { total = t; best = { desc, applied: true, minQty }; }
    else if (!best) best = { desc, applied: false, minQty };
  }
  return { total: Math.round(total * 100) / 100, promo: best };
}
async function llmPick(db, asks) {   // asks: [{i, item, cands:[{j,name,size,price}]}] -> {i: j|-1}
  const token = await cfgGet(db, "proxy_token"); if (!token || !asks.length) return null;
  const sys = "You match grocery products between two Israeli supermarkets. For each item you get the product at Yochananof and up to 8 candidate products at Rami Levy. Pick the candidate that is the SAME kind of product with a similar size/pack (a different brand is fine, e.g. another brand of 750 g goat yogurt, or the same fresh vegetable). Prefer the same brand when available. Never pick a different kind of product (e.g. pickled cucumbers for fresh cucumbers, juice for fruit, wafers for tortillas, cooked/vacuum-packed for fresh). The kind of product matters far more than the size. If none is a fair substitute, use -1. Reply JSON only: {\"picks\":[{\"i\":0,\"j\":2}]}";
  try {
    const r = await withTimeout(20000, (signal) => fetch(MP + "/chat/completions", { method: "POST", signal,
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ model: "gpt-4.1", temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "system", content: sys }, { role: "user", content: JSON.stringify(asks) }] }) }));
    if (!r.ok) return null;
    const j = await r.json(); const o = JSON.parse(j.choices[0].message.content);
    const m = {}; for (const p of o.picks || []) m[p.i] = typeof p.j === "number" ? p.j : -1;
    return m;
  } catch (e) { return null; }
}
const r2 = (x) => Math.round(x * 100) / 100;

// v3.18: the Rami Levy matching, shared by Rami Levy online (store 039, cache "rlm2:") and the Rami Levy branch (cache "rbm1:").
// hint(row) -> {code, kind} reuses a match already made for the same chain (same barcodes) before searching again.
async function matchChain(db, rows, rp, rpr, pfx, key, hint) {
  const counts = { exact: 0, same: 0, close: 0, none: 0, nodata: 0 };
  if (rp) {
    const asks = [], pend = [];
    let rlList = null;
    for (const row of rows) {
      if (!row.sku) continue;
      const s = row.sku;
      if (rp[s]) { row._rl = { code: s, kind: "exact" }; continue; }
      const hm = hint ? hint(row) : null;
      if (hm && hm.code && rp[hm.code]) { row._rl = { code: hm.code, kind: hm.kind === "exact" ? "same" : hm.kind }; continue; }
      const cached = await cfgGet(db, pfx + s);
      if (cached) { try { const c = JSON.parse(cached); if (c.code === "" || rp[c.code]) { row._rl = c.code ? { code: c.code, kind: c.kind } : { code: "", kind: "none" }; continue; } } catch (e) {} }
      if (!rlList) rlList = Object.entries(rp);
      const yt = cToks(row.product), ys = sizeOf(row.product, row.size), yw = row.unit === "kg" ? 1 : 0;
      const yn = nrm(row.product);
      if (yw) {   // produce: same name, sold by weight
        const yk = yt.slice().sort().join(" ");
        const same = rlList.find(([c, v]) => v[2] === 1 && (nrm(v[0]) === yn || (yk && cToks(v[0]).sort().join(" ") === yk)));
        if (same) { row._rl = { code: same[0], kind: "same" }; await cfgPut(db, pfx + s, JSON.stringify({ code: same[0], kind: "same" })); continue; }
      }
      const scored = [];
      for (const [c, v] of rlList) { const sc = heurScore(yt, ys, yw, v); if (sc > 0.3) scored.push([sc, c]); }
      scored.sort((a, b) => b[0] - a[0]);
      const top = scored.slice(0, 8);
      if (!top.length) { row._rl = { code: "", kind: "none" }; await cfgPut(db, pfx + s, JSON.stringify({ code: "" })); continue; }
      const i = asks.length;
      asks.push({ i, item: row.product + (row.size ? " (" + row.size + ")" : "") + (yw ? " [sold by kg]" : ""), cands: top.map(([sc, c], j) => ({ j, name: rp[c][0], price: rp[c][1], by_kg: rp[c][2] === 1 })) });
      pend.push({ row, top });
    }
    if (asks.length) {
      const picks = await llmPick(db, asks);
      for (let k = 0; k < pend.length; k++) {
        const { row, top } = pend[k];
        let code = "";
        if (picks) { const j = picks[k]; code = j != null && j >= 0 && top[j] ? top[j][1] : ""; await cfgPut(db, pfx + row.sku, JSON.stringify({ code, kind: "close", by: "model" })); }
        else if (top[0][0] >= 0.6) code = top[0][1];   // no model: only a strong heuristic match, not cached
        row._rl = code ? { code, kind: "close" } : { code: "", kind: "none" };
      }
    }
    for (const row of rows) {
      if (!row.sku) continue;
      const m = row._rl; delete row._rl;
      if (!m || !m.code) { counts.none++; row[key] = { kind: "none" }; continue; }
      const v = rp[m.code]; const weighted = row.unit === "kg" ? 1 : 0;
      let lc = lineCost(v[1], row.qty, weighted, rpr[m.code]), scale = 1;
      if (m.kind === "close" && !weighted && v[2] !== 1) {
        const ys = sizeOf(row.product, row.size), cs = sizeOf(v[0], v[3]);
        if (ys && cs && ys.d === cs.d && ys.d !== "u" && cs.v > 0) { const r = ys.v / cs.v; if (r >= 0.5 && r <= 2 && Math.abs(r - 1) > 0.05) scale = r; }
      }
      counts[m.kind]++;
      row[key] = { kind: m.kind, code: m.code, name: v[0], price: v[1], total: r2(lc.total * scale), promo: lc.promo, scaled: scale !== 1 ? r2(scale) : null };
    }
  } else counts.nodata = rows.filter((r) => r.sku).length;
  return counts;
}
async function handleCompare(request, env, list) {
  const url = new URL(request.url), db = env.DB;
  const force = url.searchParams.get("refresh") === "1";
  const which = url.searchParams.get("which") || "auto";
  await init(db);
  const all = await readAll(db, list);
  const active = all.filter((i) => i.st === "a"), last = all.filter((i) => i.st === "o");
  const use = which === "last" ? "last" : which === "active" ? "active" : (active.length ? "active" : "last");
  const items = use === "last" ? last : active;
  const cat = await catalog(env, request);
  const [br, rl, rb] = await Promise.all([loadSource(db, "br", force), loadSource(db, "rl", force), loadSource(db, "rb", force)]);
  const bbp = rb.data ? rb.data.prices : null, bbpr = rb.data ? rb.data.promos : {};
  const bp = br.data ? br.data.prices : null, bpr = br.data ? br.data.promos : {};
  const rp = rl.data ? rl.data.prices : null, rpr = rl.data ? rl.data.promos : {};
  // Rami Levy name index (for produce & closest)
  const rows = [];
  for (const it of items) {
    if (!cat._bySku) { cat._bySku = new Map(); for (const p of cat.items) cat._bySku.set(String(p.sku), p); }
    const pr = it.sku ? cat._bySku.get(String(it.sku)) : null;
    const yname = (pr && pr.name) || it.pn || it.name;
    const weighted = it.unit === "kg" || (pr && pr.unit === "kg") ? 1 : 0;
    const qty = it.qty > 0 ? it.qty : 1;
    const online = pr && pr.price > 0 ? pr.price : (it.price > 0 ? it.price : null);
    const row = { id: it.id, line: it.name, product: it.sku ? yname : "", sku: it.sku || "", qty, unit: weighted ? "kg" : "u", size: (pr && pr.size) || it.size || "",
      online: online != null ? { price: online, total: r2(online * qty) } : null, branch: null, rl: null };
    if (!it.sku) row.note = "not linked to a product";
    if (bp && it.sku) {
      const s = String(it.sku), alt = s.length <= 5 ? "729" + s.padStart(10, "0") : null;
      const code = bp[s] ? s : (alt && bp[alt] ? alt : null);
      if (code) { const b = bp[code], lc = lineCost(b[1], qty, weighted, bpr[code]); row.branch = { price: b[1], total: lc.total, name: b[0], promo: lc.promo }; }
    }
    rows.push(row);
  }
  // Rami Levy matching (online 039, then the branch, reusing the online match)
  const counts = await matchChain(db, rows, rp, rpr, "rlm2:", "rl", null);
  const countsB = await matchChain(db, rows, bbp, bbpr, "rbm1:", "rb", (row) => row.rl);
  // v3.18: the cheapest of the four per item (row.best); "move" recommendations go to the cheapest PICK-UP store:
  // Yochananof branch (row.move) or Rami Levy branch (row.move_rb). Ties: online, then Yochananof branch, then Rami Levy branch.
  for (const row of rows) {
    let best = null, bv = Infinity;
    for (const k of ["online", "branch", "rb", "rl"]) { const o = row[k]; if (o && o.total != null && o.total < bv - 0.004) { bv = o.total; best = k; } }
    row.best = best;
  }
  // v3.19 (Nov 10): EITHER/OR. The shopper places a Yochananof online order (pick-up) and buys cheaper items at ONE branch,
  // never both. Scenario A = online + Yochananof branch (every item cheaper at the Yochananof branch than online);
  // Scenario B = online + Rami Levy branch (every item cheaper at the Rami Levy branch than online). Each scenario is independent.
  let onlineSub = 0, moveSave = 0, moveSum = 0, moveBr = 0, rbSave = 0, rbSum = 0, rbBr = 0; const move = [], moveRb = [];
  for (const row of rows) {
    if (!row.online) continue;
    onlineSub += row.online.total;
    const ot = row.online.total, bt = row.branch && row.branch.total != null ? row.branch.total : Infinity, rt = row.rb && row.rb.total != null ? row.rb.total : Infinity;
    if (bt < ot - 0.004) { const sv = r2(ot - bt); row.move = sv; moveSave += sv; moveSum += ot; moveBr += bt; move.push(row.id); }
    if (rt < ot - 0.004) { const sv = r2(ot - rt); row.move_rb = sv; rbSave += sv; rbSum += ot; rbBr += rt; moveRb.push(row.id); }
    row.best_a = bt < ot - 0.004 ? "branch" : "online";   // green within scenario A
    row.best_b = rt < ot - 0.004 ? "rb" : "online";       // green within scenario B
  }
  onlineSub = r2(onlineSub); moveSave = r2(moveSave); rbSave = r2(rbSave);
  const feeNow = onlineSub > 0 && onlineSub < Y_FEE_FREE_OVER ? Y_SERVICE_FEE : 0;
  const feeOf = (x) => (x > 0 && x < Y_FEE_FREE_OVER ? Y_SERVICE_FEE : 0);
  const warnFor = (aft, what) => { const ws = [];
    if (aft > 0 && aft < Y_MIN_ORDER) ws.push("Moving " + what + " leaves the online order at ₪" + aft.toFixed(2) + ", under Yochananof's ₪" + Y_MIN_ORDER + " minimum.");
    if (feeOf(aft) > feeNow) ws.push("The online order would drop under ₪" + Y_FEE_FREE_OVER + ", so the ₪" + Y_SERVICE_FEE + " service fee comes back.");
    return ws; };
  const after = r2(onlineSub - moveSum);
  const feeAfter = feeOf(after);
  const warn = warnFor(after, "all of these");
  const afterRb = r2(onlineSub - rbSum);
  const recRb = { move: moveRb, save: rbSave, net_save: r2(rbSave - (feeOf(afterRb) - feeNow)), online_before: onlineSub, online_after: afterRb, fee_before: feeNow, fee_after: feeOf(afterRb), warn: warnFor(afterRb, "all of these") };
  const scen = (ids, sv, aft, brSum, key) => { const fee = feeOf(aft), allOnline = r2(onlineSub + feeNow), total = r2(aft + fee + brSum);
    return { key, n: ids.length, online_after: aft, fee, branch_items: r2(brSum), total, all_online: allOnline, save: r2(allOnline - total), under_min: aft > 0 && aft < Y_MIN_ORDER, min_order: Y_MIN_ORDER }; };
  const scenarios = { a: scen(move, moveSave, after, moveBr, "branch"), b: scen(moveRb, rbSave, afterRb, rbBr, "rb") };
  { const d = r2(scenarios.b.save - scenarios.a.save); scenarios.winner = Math.abs(d) < 0.005 ? "tie" : d > 0 ? "b" : "a"; scenarios.by = Math.abs(d); }
  // v3.18: the whole basket at each option (only the items that option has a price for, beside Yochananof online for the same items)
  const basket = {};
  for (const k of ["online", "branch", "rb", "rl"]) { let s = 0, so = 0, n = 0; for (const row of rows) if (row.online && row[k] && row[k].total != null) { s += row[k].total; so += row.online.total; n++; } basket[k] = { n, total: r2(s), online_same: r2(so) }; }
  { let s = 0; for (const row of rows) if (row.online) s += row[row.best] && row[row.best].total != null ? row[row.best].total : row.online.total; basket.cheapest = { n: rows.filter((r) => r.online).length, total: r2(s) }; }
  // Rami Levy comparison (items Rami Levy has, exact or closest)
  let rlSub = 0, ySame = 0, rlN = 0;
  for (const row of rows) if (row.rl && row.rl.total != null && row.online) { rlSub += row.rl.total; ySame += row.online.total; rlN++; }
  const nOnline = rows.filter((r) => r.online).length;
  const res = {
    ok: true, list, use, counts: { active: active.length, last: last.length }, now: Date.now(), branch_list: branchSummary(all, ""),
    rows,
    rec: { move, save: moveSave, net_save: r2(moveSave - (feeAfter - feeNow)), online_before: onlineSub, online_after: after, fee_before: feeNow, fee_after: feeAfter, warn },
    rec_rb: recRb, scenarios, basket, rl_branch: RL_BRANCH, branch_list_rl: branchSummary(all, "rl"),
    rb: { match: countsB },
    rl: { n: rlN, of: nOnline, items: r2(rlSub), fee: RL_DELIVERY_FEE, min_order: RL_MIN_ORDER, total: rlN ? r2(rlSub + RL_DELIVERY_FEE) : null,
          y_same_items: r2(ySame), y_same_total: r2(ySame + (ySame < Y_FEE_FREE_OVER ? Y_SERVICE_FEE : 0)), match: counts },
    y: { subtotal: onlineSub, fee: feeNow, total: r2(onlineSub + feeNow), catalog_date: cat.v || "" },
    sources: {
      online: { label: "Yochananof online (Mishor Adumim pick-up), the app's catalog", date: cat.v || "" },
      branch: { label: SRC.br.label, ok: !!bp, file: br.meta && br.meta.file || "", fetched: br.meta && br.meta.fetched || null, error: br.meta && br.meta.lastErr || "", promo_error: br.meta && br.meta.promoErr || "" },
      rb: { label: SRC.rb.label, name: RL_BRANCH.name, store: RL_BRANCH.store, ok: !!bbp, file: rb.meta && rb.meta.file || "", fetched: rb.meta && rb.meta.fetched || null, error: rb.meta && rb.meta.lastErr || "", promo_error: rb.meta && rb.meta.promoErr || "" },
      rl: { label: SRC.rl.label, ok: !!rp, file: rl.meta && rl.meta.file || "", fetched: rl.meta && rl.meta.fetched || null, error: rl.meta && rl.meta.lastErr || "", promo_error: rl.meta && rl.meta.promoErr || "" },
    },
  };
  return json(res);
}
