// Standalone Yochananof Mishor Adumim (Store s138) direct GraphQL order flow
// Runs directly from the browser on an Israeli connection: SMS OTP login, pickup slot reservation,
// cart population, and silent 24h background catalog price refresh.
(() => {
  const GQL = "https://api.yochananof.co.il/graphql";
  const STORE = "s138";
  const IMG_BASE = "https://api.yochananof.co.il/media/catalog/product/cache/7d40ab1d2c85da43a7701c1338d70a16";
  const TOK_KEY = "yoch_direct_tok";
  const REM_KEY = "yoch_direct_rem";

  const mod = document.getElementById("yOrdModal"), openBtn = document.getElementById("yOrdBtn");
  if (!mod || !openBtn) return;

  const subLine = document.getElementById("ySubLine");
  const authView = document.getElementById("yAuthView"), orderView = document.getElementById("yOrderView");
  const phoneIn = document.getElementById("yPhoneIn"), otpRow = document.getElementById("yOtpRow"), otpIn = document.getElementById("yOtpIn"), authMsg = document.getElementById("yAuthMsg");
  const ordSum = document.getElementById("yOrdSum"), slotsArea = document.getElementById("ySlotsArea");
  const clearFirst = document.getElementById("yClearFirst"), goBtn = document.getElementById("yGoOrderBtn");
  const fillMsg = document.getElementById("yFillMsg"), doneBox = document.getElementById("yDoneBox"), doneText = document.getElementById("yDoneText");
  const userTag = document.getElementById("yUserTag"), logoutBtn = document.getElementById("yLogoutBtn");

  let selectedSlot = null; // { date, id, label }
  let cachedExport = null;

  async function ygql(query, variables = {}, token = null) {
    const headers = { "content-type": "application/json", "Store": STORE };
    if (token) headers["Authorization"] = "Bearer " + token;
    const r = await fetch(GQL, { method: "POST", headers, body: JSON.stringify({ query, variables }) });
    if (!r.ok) throw new Error("Yochananof answered HTTP " + r.status + " (make sure you're on an Israeli connection, no VPN).");
    return r.json();
  }

  async function getValidToken() {
    const tok = localStorage.getItem(TOK_KEY) || "";
    const rem = localStorage.getItem(REM_KEY) || "";
    if (tok) {
      try {
        const j = await ygql("{ customer { firstname lastname } }", {}, tok);
        if (j && j.data && j.data.customer && j.data.customer.firstname) return { token: tok, name: j.data.customer.firstname };
      } catch {}
    }
    if (rem) {
      try {
        const j = await ygql("mutation R($r:String!){ generateCustomerTokenFromRememberMeToken(rememberMeToken:$r){ token } }", { r: rem });
        const nt = j && j.data && j.data.generateCustomerTokenFromRememberMeToken && j.data.generateCustomerTokenFromRememberMeToken.token;
        if (nt) {
          localStorage.setItem(TOK_KEY, nt);
          const c = await ygql("{ customer { firstname } }", {}, nt);
          return { token: nt, name: (c && c.data && c.data.customer && c.data.customer.firstname) || "Account" };
        }
      } catch {}
    }
    return null;
  }

  async function loadSlots() {
    slotsArea.textContent = "Loading Mishor Adumim pickup slots…";
    try {
      const j = await ygql("{ deliverySlots { date label timeslots { id label available } } }");
      const days = (j && j.data && j.data.deliverySlots) || [];
      const avail = days.map((d) => ({ ...d, timeslots: (d.timeslots || []).filter((t) => t.available) })).filter((d) => d.timeslots.length);
      if (!avail.length) { slotsArea.textContent = "No pickup slots open right now — you can still fill your cart and pick a slot on Yochananof."; return; }
      slotsArea.innerHTML = avail.slice(0, 5).map((d) =>
        `<div style="margin-bottom:8px"><div style="font-weight:700;font-size:12px;margin-bottom:4px;opacity:.85">${d.label || d.date}</div><div style="display:flex;flex-wrap:wrap;gap:6px">` +
        d.timeslots.map((t) => `<button type="button" class="ySlotPill" data-date="${d.date}" data-id="${t.id}" data-day="${(d.label || d.date).replace(/"/g,"")}" data-lbl="${(t.label || "").replace(/"/g,"")}" style="padding:7px 11px;border-radius:9px;border:1.5px solid rgba(23,63,138,.45);background:transparent;color:inherit;font-size:12.5px;font-weight:600;cursor:pointer">${t.label}</button>`).join("") +
        `</div></div>`
      ).join("");
      slotsArea.querySelectorAll(".ySlotPill").forEach((btn) => {
        btn.onclick = () => {
          const same = selectedSlot && selectedSlot.date === btn.dataset.date && selectedSlot.id === Number(btn.dataset.id);
          slotsArea.querySelectorAll(".ySlotPill").forEach((b) => { b.style.background = "transparent"; b.style.color = "inherit"; b.style.borderColor = "rgba(23,63,138,.45)"; });
          if (same) { selectedSlot = null; updateGoBtn(); return; }
          selectedSlot = { date: btn.dataset.date, id: Number(btn.dataset.id), label: btn.dataset.day + " · " + btn.dataset.lbl };
          btn.style.background = "#173f8a"; btn.style.color = "#fff"; btn.style.borderColor = "#173f8a";
          updateGoBtn();
        };
      });
    } catch (e) { slotsArea.innerHTML = `<span style="color:#b91c1c">${e && e.message || e}</span>`; }
  }

  function updateGoBtn() {
    const cnt = cachedExport ? (cachedExport.items || []).filter((x) => x.sku && x.qty > 0).length : 0;
    const pn = document.getElementById("yPayNow"); if (pn) pn.hidden = !selectedSlot;
    goBtn.textContent = selectedSlot
      ? `🛒 Fill ${cnt} Items & Reserve Slot`
      : `🛒 Fill ${cnt} Items in Yochananof Cart`;
  }

  async function openOrderFlow() {
    mod.hidden = false; mod.style.display = "flex";
    fillMsg.textContent = ""; authMsg.textContent = ""; doneBox.hidden = true;
    selectedSlot = null;
    subLine.textContent = "Mishor Adumim Pickup · checking login…";
    authView.hidden = true; orderView.hidden = true;

    const listName = (new URLSearchParams(location.search).get("list") || "family");
    const [auth, expRes] = await Promise.all([
      getValidToken(),
      fetch("/api/cart-items?list=" + encodeURIComponent(listName)).then((r) => r.json()).catch(() => null),
    ]);
    cachedExport = expRes;
    const items = expRes ? (expRes.items || []).filter((x) => x.sku && x.qty > 0) : [];
    const un = expRes ? (expRes.unmatched || []) : [];
    const est = items.reduce((s, x) => s + (x.line_total || 0), 0);

    if (!auth) {
      subLine.textContent = `${items.length} items ready (est. ₪${est.toFixed(0)})`;
      authView.hidden = false;
      return;
    }

    subLine.textContent = "Mishor Adumim Pickup";
    userTag.textContent = `Signed in as ${auth.name} ✓`;
    ordSum.innerHTML = `<b>${items.length}</b> items ready · est. <b>₪${est.toFixed(0)}</b>` +
      (un.length ? `<div style="color:#b45309;font-size:12px;margin-top:3px">${un.length} unmatched item(s) won't be added until matched.</div>` : "");
    orderView.hidden = false;
    updateGoBtn();
    loadSlots();
  }

  openBtn.onclick = openOrderFlow;
  document.getElementById("yOrdClose").onclick = () => { mod.style.display = "none"; mod.hidden = true; };
  mod.onclick = (e) => { if (e.target === mod) { mod.style.display = "none"; mod.hidden = true; } };
  logoutBtn.onclick = () => { localStorage.removeItem(TOK_KEY); localStorage.removeItem(REM_KEY); openOrderFlow(); };

  // SMS OTP Login
  document.getElementById("ySendOtpBtn").onclick = async () => {
    const phone = phoneIn.value.trim().replace(/[^0-9+]/g, "");
    if (!phone) { authMsg.textContent = "Enter your Yochananof phone number."; return; }
    authMsg.textContent = "Sending SMS code…";
    try {
      const j = await ygql("mutation S($m:String!){ sendLoginOtpV2(mobileNumber:$m){ success error nextSendAllowedAt } }", { m: phone });
      const res = j && j.data && j.data.sendLoginOtpV2;
      if (!res || !res.success) throw new Error((res && res.error) || (j.errors && j.errors[0] && j.errors[0].message) || "Could not send SMS");
      otpRow.hidden = false; otpRow.style.display = "flex";
      otpIn.focus();
      authMsg.innerHTML = `<span style="color:#0f766e">Code sent to ${phone} — enter the 6 digits above.</span>`;
    } catch (e) { authMsg.innerHTML = `<span style="color:#b91c1c">${e && e.message || e}</span>`; }
  };

  document.getElementById("yVerifyOtpBtn").onclick = async () => {
    const phone = phoneIn.value.trim().replace(/[^0-9+]/g, "");
    const otp = otpIn.value.trim().replace(/[^0-9]/g, "");
    if (!otp) { authMsg.textContent = "Enter the SMS code."; return; }
    authMsg.textContent = "Signing in…";
    try {
      const lj = await ygql(
        "mutation L($m:String!,$o:String!){ generateCustomerTokenOtp(mobileNumber:$m,otp:$o){ success error isTooManyAttempts result{ token rememberMeToken } } }",
        { m: phone, o: otp }
      );
      const out = lj && lj.data && lj.data.generateCustomerTokenOtp;
      if (lj.errors && lj.errors.length && !out) throw new Error(lj.errors[0].message);
      if (!out || !out.success || !out.result || !out.result.token) {
        throw new Error((out && out.error) || (out && out.isTooManyAttempts ? "Too many attempts — wait a minute and request a new SMS." : "Invalid or expired code — tap Send SMS for a fresh code."));
      }
      localStorage.setItem(TOK_KEY, out.result.token);
      if (out.result.rememberMeToken) localStorage.setItem(REM_KEY, out.result.rememberMeToken);
      otpIn.value = "";
      openOrderFlow();
    } catch (e) { authMsg.innerHTML = `<span style="color:#b91c1c">${e && e.message || e}</span>`; }
  };

  // ONE-TAP SEAMLESS ORDER: Clear (if checked) -> Reserve Slot (if picked) -> Add all items -> Ready to Pay!
  goBtn.onclick = async () => {
    goBtn.disabled = true; doneBox.hidden = true;
    fillMsg.textContent = "Starting order…";
    try {
      const auth = await getValidToken();
      if (!auth) { openOrderFlow(); return; }
      const tok = auth.token;
      const items = ((cachedExport && cachedExport.items) || []).filter((x) => x.sku && x.qty > 0).map((x) => ({ sku: String(x.sku), quantity: Number(x.qty) }));
      if (!items.length) throw new Error("No matched items on your list yet.");

      const cc = await ygql("{ customerCart { id total_quantity items { uid } } }", {}, tok);
      const cart = cc && cc.data && cc.data.customerCart;
      if (!cart || !cart.id) throw new Error("Could not open your Yochananof cart.");
      const cid = cart.id;

      if (clearFirst.checked && Array.isArray(cart.items) && cart.items.length) {
        fillMsg.textContent = `Clearing ${cart.items.length} old cart item(s)…`;
        for (const it of cart.items) {
          if (it && it.uid) {
            await ygql("mutation R($i:RemoveItemFromCartInput){ removeItemFromCart(input:$i){ cart{ total_quantity } } }", { i: { cart_id: cid, cart_item_uid: it.uid } }, tok);
          }
        }
      }

      let slotNote = "";
      if (selectedSlot) {
        fillMsg.textContent = `Reserving ${selectedSlot.label}…`;
        const rj = await ygql("mutation S($i:DeliverySlotInput!){ ReserveDeliverySlot(input:$i){ success message reservedDeliverySlot{ formattedDate from to } } }",
          { i: { cart_id: cid, date: selectedSlot.date, timeslot: selectedSlot.id } }, tok);
        const r = rj && rj.data && rj.data.ReserveDeliverySlot;
        if (r && r.success) {
          slotNote = r.reservedDeliverySlot ? ` · Slot: ${r.reservedDeliverySlot.formattedDate} ${r.reservedDeliverySlot.from}-${r.reservedDeliverySlot.to}` : ` · Slot reserved`;
        } else {
          slotNote = ` · (Slot wasn't reserved: ${(r && r.message) || "try picking it on Yochananof"})`;
        }
      }

      let added = 0, errs = [], lastCart = null;
      for (let i = 0; i < items.length; i += 10) {
        const batch = items.slice(i, i + 10);
        fillMsg.textContent = `Adding items ${i + 1}–${Math.min(i + 10, items.length)} of ${items.length}…`;
        const mj = await ygql(
          "mutation A($cid:String!,$ci:[CartItemInput!]!){ addProductsToCart(cartId:$cid,cartItems:$ci){ cart{ total_quantity prices{ grand_total{ value } } } user_errors{ code message } } }",
          { cid, ci: batch }, tok
        );
        const res = mj && mj.data && mj.data.addProductsToCart;
        if (res && res.cart) lastCart = res.cart;
        if (res && res.user_errors && res.user_errors.length) errs.push(...res.user_errors.map((e) => e.message));
        added += batch.length;
      }

      const gt = lastCart && lastCart.prices && lastCart.prices.grand_total ? lastCart.prices.grand_total.value : null;
      fillMsg.textContent = errs.length ? ("Note: " + errs.slice(0, 2).join("; ")) : "";
      doneText.textContent = `Cart ready! ${added} items loaded` + (gt != null ? ` (₪${Number(gt).toFixed(2)})` : "") + slotNote;
      doneBox.hidden = false;
    } catch (e) {
      fillMsg.innerHTML = `<span style="color:#b91c1c">${e && e.message || e}</span>`;
    } finally { goBtn.disabled = false; }
  };

  // Archive current matched items to Last Order + Master list after paying
  const markBtn = document.getElementById("yMarkOrdBtn");
  if (markBtn) markBtn.onclick = async () => {
    if (!confirm("Move your current matched items to Last Order & Master list?")) return;
    markBtn.disabled = true;
    try {
      const listName = (new URLSearchParams(location.search).get("list") || "family");
      const r = await fetch("/api/mark-ordered?list=" + encodeURIComponent(listName), { method: "POST" });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "Failed");
      doneText.textContent = `Saved ${j.count} items to Last Order & Master ✓`;
      setTimeout(() => location.reload(), 800);
    } catch (e) { fillMsg.innerHTML = `<span style="color:#b91c1c">${e && e.message || e}</span>`; markBtn.disabled = false; }
  };

  // Silent background price auto-refresh (runs once per 24h on any phone in Israel — zero button needed!)
  async function autoRefreshCatalogSilent() {
    try {
      const lastTry = Number(localStorage.getItem("yoch_auto_cat_try") || 0);
      if (Date.now() - lastTry < 3 * 3600e3) return;
      const ci = await (await fetch("/api/catalog-info")).json();
      const ageMs = ci && ci.updatedAt ? (Date.now() - Number(ci.updatedAt)) : Infinity;
      if (ageMs <= 24 * 3600e3) return;
      localStorage.setItem("yoch_auto_cat_try", String(Date.now()));
      const Q = `query P($f:ProductAttributeFilterInput,$n:Int,$p:Int){ products(filter:$f, pageSize:$n, currentPage:$p){ total_count page_info{total_pages} items{ id sku name brand item_unit stock_item_config{min_sale_qty qty_increments} baseprice_product_amount baseprice_product_unit small_image{url} price_range{maximum_price{final_price{value}}} categories{id name} } } }`;
      const all = [];
      let totalPages = 1;
      for (let p = 1; p <= Math.min(totalPages, 60); p++) {
        const j = await ygql(Q, { f: { category_id: { eq: "2" } }, n: 300, p });
        const pr = j && j.data && j.data.products;
        if (!pr || !Array.isArray(pr.items)) return;
        totalPages = (pr.page_info && pr.page_info.total_pages) || 1;
        for (const it of pr.items) all.push(it);
      }
      const seen = new Map();
      for (const i of all) if (i && i.id != null) seen.set(i.id, i);
      const cats = {}, rows = [];
      for (const i of seen.values()) {
        const iu = String(i.item_unit || "");
        const u = (iu.includes("ק״ג") || iu.includes('ק"ג')) ? "kg" : "u";
        const sc = i.stock_item_config || {};
        const inc = sc.qty_increments || 1;
        const mn = sc.min_sale_qty || inc;
        let img = (i.small_image && i.small_image.url) || "";
        if (img.startsWith(IMG_BASE)) img = img.slice(IMG_BASE.length);
        const price = i.price_range?.maximum_price?.final_price?.value ?? null;
        const cids = [];
        for (const c of (i.categories || [])) {
          cats[String(c.id)] = String(c.name || "").replace(/\s+/g, " ").trim();
          cids.push(c.id);
        }
        let size = "";
        if (i.baseprice_product_amount && i.baseprice_product_unit && u === "u") {
          size = `${Number(i.baseprice_product_amount)} ${i.baseprice_product_unit}`;
        }
        rows.push([i.id, i.sku, String(i.name || "").replace(/\s+/g, " ").trim(), String(i.brand || "").trim(), u, price, inc, mn, img, cids, size]);
      }
      await fetch("/api/catalog/update", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          v: new Date().toISOString().slice(0, 10), store: STORE, store_name: "מישור אדומים פיקאפ",
          img_base: IMG_BASE, search_base: "https://yochananof.co.il/search?q=",
          cols: ["id","sku","name","brand","unit","price","inc","min","img","cats","size"], cats, items: rows,
        }),
      });
    } catch {}
  }
  setTimeout(autoRefreshCatalogSilent, 3500);
})();
