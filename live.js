/* GymFlow Live Dashboard — synced with WhatsApp bot via Cloudflare worker API.
   PIN lives only in sessionStorage (this tab). No secrets in this file. */
(function () {
  "use strict";
  var API = "https://gymflow-api.mahadiksiddheshbmx.workers.dev";
  var $ = function (id) { return document.getElementById(id); };
  var pin = sessionStorage.getItem("gymflow-live-pin") || "";
  var data = null, filter = "all", timer = null, busy = false;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function inr(n) { return "₹" + Number(n || 0).toLocaleString("en-IN"); }
  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso + "T00:00:00");
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }
  function daysLeft(expiry, today) {
    return Math.round((new Date(expiry + "T00:00:00Z") - new Date(today + "T00:00:00Z")) / 86400000);
  }
  function statusOf(m, today) {
    var d = daysLeft(m.expiry, today);
    if (d < 0) return { key: "expired", label: "Expired · " + Math.abs(d) + " din pehle" };
    if (d === 0) return { key: "due7", label: "Aaj expiry! ⚠️" };
    if (d <= 7) return { key: "due7", label: d + " din baaki ⏰" };
    return { key: "active", label: d + " din baaki ✓" };
  }
  function toast(msg) {
    var t = $("toast"); if (!t) return;
    t.textContent = msg; t.classList.add("show");
    setTimeout(function () { t.classList.remove("show"); }, 3200);
  }

  function api(path, opts) {
    opts = opts || {};
    return fetch(API + path, {
      method: opts.method || "GET",
      headers: { "content-type": "application/json", "x-dashboard-pin": pin },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok) { var e = new Error(j.error || ("http_" + res.status)); e.status = res.status; e.detail = j.detail; throw e; }
        return j;
      });
    });
  }

  function showBody() {
    $("liveGate").hidden = true; $("liveBody").hidden = false;
    if (!timer) timer = setInterval(function () { if (!document.hidden) load(true); }, 30000);
  }
  function lock() {
    pin = ""; sessionStorage.removeItem("gymflow-live-pin"); data = null;
    if (timer) { clearInterval(timer); timer = null; }
    $("liveBody").hidden = true; $("liveGate").hidden = false;
    $("livePinErr").textContent = "";
  }

  function load(silent) {
    if (busy || !pin) return Promise.resolve();
    busy = true;
    if (!silent) $("liveSynced").textContent = "Sync ho raha hai…";
    return api("/api/dashboard").then(function (j) {
      data = j; $("liveErr").textContent = "";
      showBody(); render();
      $("liveSynced").textContent = "Last synced: " +
        new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" }) +
        " · auto-refresh 30s";
    }).catch(function (e) {
      if (e.status === 401) {
        lock();
        $("livePinErr").textContent = "Galat PIN 😅 — sahi PIN daalo.";
      } else if (e.status === 501) {
        $("livePinErr").textContent = "⚠️ Live dashboard abhi setup nahi hua: " + (e.detail || "DASHBOARD_PIN secret baki hai.");
        if (data) $("liveErr").textContent = "⚠️ " + (e.detail || "Setup baki hai.");
      } else {
        var msg = "⚠️ Live data nahi aaya — internet ya server check karo, phir Refresh dabao.";
        if (data) { $("liveErr").textContent = msg; }
        else { $("livePinErr").textContent = msg; }
      }
    }).then(function () { busy = false; });
  }

  function render() {
    if (!data) return;
    var s = data.stats, today = data.today;
    $("liveKpis").innerHTML =
      kpi(s.totalMembers, "Total members") +
      kpi(s.activeMembers, "Active") +
      kpi(s.due7 + (s.dueToday ? " (" + s.dueToday + " aaj)" : ""), "Due ≤ 7 din") +
      kpi(s.expired, "Expired") +
      kpi(inr(s.collectedToday), "Aaj collection") +
      kpi(inr(s.collectedMonth), "Is mahine collection");
    function kpi(v, label) { return '<div class="kpi"><b>' + esc(v) + "</b><span>" + esc(label) + "</span></div>"; }

    var q = $("liveSearch").value.trim().toLowerCase();
    var rows = data.members
      .map(function (m) { return { m: m, st: statusOf(m, today) }; })
      .filter(function (x) {
        if (filter === "all") return true;
        if (filter === "active") return x.st.key === "active" || x.st.key === "due7";
        return x.st.key === filter;
      })
      .filter(function (x) { return !q || x.m.name.toLowerCase().indexOf(q) !== -1; });

    $("liveMembers").innerHTML = rows.map(function (x) {
      var m = x.m;
      return '<article class="live-card ' + x.st.key + '">' +
        '<div class="live-card-main"><b>' + esc(m.name) + "</b>" +
        (m.phone ? '<small>📱 ' + esc(m.phone) + "</small>" : "") +
        "<small>" + esc(m.plan) + " · " + inr(m.fees) + " · joined " + fmtDate(m.joined) + "</small></div>" +
        '<div class="live-card-side"><span class="status ' + (x.st.key === "expired" ? "overdue" : x.st.key) + '">' + esc(x.st.label) + "</span>" +
        "<small>Expiry " + fmtDate(m.expiry) + "</small>" +
        '<span class="live-paid-btns">' +
        '<button class="row-paid" type="button" data-live-paid="' + esc(m.id) + '" data-method="cash">💵 Cash paid</button>' +
        '<button class="row-paid online" type="button" data-live-paid="' + esc(m.id) + '" data-method="online">📱 Online</button>' +
        "</span></div></article>";
    }).join("");
    $("liveEmpty").hidden = rows.length > 0;
    if (!rows.length && data.members.length)
      $("liveEmpty").textContent = "Is filter/search mein koi member nahi mila.";
    else if (!data.members.length)
      $("liveEmpty").innerHTML = 'Abhi koi member nahi — upar se add karo, ya WhatsApp pe <code>add Rohit monthly</code> bhejo, yahan apne aap dikhega.';

    $("livePayments").innerHTML = data.payments.map(function (p) {
      return '<div class="live-pay"><span><b>' + esc(p.member_name) + "</b> · " + esc(p.plan) +
        " · " + (p.method === "online" ? "📱 online" : "💵 cash") + "</span>" +
        "<span>" + fmtDate(p.date) + " · <b>" + inr(p.amount) + "</b></span></div>";
    }).join("");
    $("livePayEmpty").hidden = data.payments.length > 0;
  }

  $("livePinForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    pin = $("livePinInput").value.trim();
    $("livePinInput").value = "";
    if (!pin) { $("livePinErr").textContent = "PIN daalo bhai."; return; }
    sessionStorage.setItem("gymflow-live-pin", pin);
    $("livePinErr").textContent = "Check ho raha hai…";
    load(false).then(function () {
      if (data) { $("livePinErr").textContent = ""; toast("🔴 Live dashboard khul gaya — sab synced!"); }
    });
  });
  $("liveLock").addEventListener("click", lock);
  $("liveRefresh").addEventListener("click", function () { load(false); });
  $("liveSearch").addEventListener("input", render);
  document.querySelectorAll("[data-live-filter]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      filter = btn.getAttribute("data-live-filter");
      document.querySelectorAll("[data-live-filter]").forEach(function (b) {
        b.setAttribute("aria-pressed", b === btn ? "true" : "false");
      });
      render();
    });
  });

  $("liveAddForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var btn = $("liveAddBtn"); btn.disabled = true; btn.textContent = "Add ho raha hai…";
    var fees = parseInt($("liveAddFees").value, 10);
    api("/api/members", { method: "POST", body: {
      name: $("liveAddName").value.trim(),
      phone: $("liveAddPhone").value.trim(),
      plan: $("liveAddPlan").value,
      fees: isNaN(fees) ? undefined : fees
    } }).then(function (j) {
      toast("✅ " + (j.member ? j.member.name : "Member") + " add ho gaya — WhatsApp bot mein bhi dikhega!");
      $("liveAddName").value = ""; $("liveAddPhone").value = ""; $("liveAddFees").value = "";
      return load(true);
    }).catch(function (e) {
      $("liveErr").textContent = e.status === 401 ? "PIN galat ho gaya — lock karke dobara kholo."
        : "⚠️ Member add nahi hua — dobara try karo.";
    }).then(function () { btn.disabled = false; btn.textContent = "Member add karo"; });
  });

  $("liveMembers").addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-live-paid]");
    if (!btn || btn.disabled) return;
    btn.disabled = true; btn.textContent = "…";
    api("/api/payments", { method: "POST", body: {
      member_id: btn.getAttribute("data-live-paid"),
      method: btn.getAttribute("data-method")
    } }).then(function (j) {
      toast("💸 " + j.member.name + " renew — nayi expiry " + fmtDate(j.member.expiry));
      return load(true);
    }).catch(function () {
      $("liveErr").textContent = "⚠️ Payment record nahi hua — dobara try karo.";
      btn.disabled = false;
    });
  });

  if (pin) load(true);
})();
