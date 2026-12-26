"use strict";
/* GymFlow Phase 1 — WhatsApp-style gym fees bot, fully in-browser.
   Core ledger + command parser are pure-ish and unit-tested in Node.
   Real WhatsApp automation = Phase 2 (worker.js + Meta account). */

var PLANS = {
  monthly:   { key: "monthly",   label: "Monthly",   months: 1,  price: 1000 },
  quarterly: { key: "quarterly", label: "Quarterly", months: 3,  price: 2700 },
  yearly:    { key: "yearly",    label: "Yearly",    months: 12, price: 9000 }
};
var PLAN_ALIASES = {
  monthly: "monthly", month: "monthly", mahina: "monthly", mahine: "monthly", "1": "monthly",
  quarterly: "quarterly", quarter: "quarterly", "3": "quarterly", teen: "quarterly",
  yearly: "yearly", year: "yearly", saal: "yearly", annual: "yearly", "12": "yearly"
};

function pad(n) { return (n < 10 ? "0" : "") + n; }
function toISO(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
function todayISO(now) { return toISO(now || new Date()); }
function parseISO(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
function addDaysISO(iso, days) { var d = parseISO(iso); d.setDate(d.getDate() + days); return toISO(d); }
function addMonthsISO(iso, months) {
  var d = parseISO(iso), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + months);
  var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}
function daysBetween(fromISO, toISODate) {
  return Math.round((parseISO(toISODate) - parseISO(fromISO)) / 86400000);
}
var MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function fmtDate(iso) { var d = parseISO(iso); return d.getDate() + " " + MONTHS[d.getMonth()] + " " + d.getFullYear(); }
function inr(n) { return "₹" + Number(n || 0).toLocaleString("en-IN"); }
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function uid() { return "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function seedState(now) {
  var t = todayISO(now);
  function member(name, plan, expiryOffset, joinedOffset) {
    return { id: uid() + name, name: name, phone: "", plan: plan,
      joined: addDaysISO(t, joinedOffset), expiry: addDaysISO(t, expiryOffset), sample: true };
  }
  var members = [
    member("Rohit Sharma", "monthly", 2, -28),
    member("Sneha Patil", "quarterly", 5, -85),
    member("Amit Verma", "monthly", -3, -33),
    member("Priya Nair", "yearly", 64, -301),
    member("Vikram Singh", "monthly", 18, -12),
    member("Kajal Gupta", "quarterly", 1, -89)
  ];
  var payments = [
    { id: uid() + "p1", memberId: members[4].id, name: "Vikram Singh", amount: 1000, method: "cash", date: t, plan: "monthly" },
    { id: uid() + "p2", memberId: members[3].id, name: "Priya Nair", amount: 9000, method: "online", date: addDaysISO(t, -6), plan: "yearly" },
    { id: uid() + "p3", memberId: members[1].id, name: "Sneha Patil", amount: 2700, method: "online", date: addDaysISO(t, -9), plan: "quarterly" }
  ];
  return {
    gymName: "Iron Paradise Gym", upiId: "", sampleMode: true,
    plans: JSON.parse(JSON.stringify(PLANS)), members: members, payments: payments
  };
}

function memberStatus(m, t) {
  var d = daysBetween(t, m.expiry);
  if (d < 0) return { key: "overdue", days: d, label: "Overdue " + Math.abs(d) + " din" };
  if (d <= 7) return { key: "due7", days: d, label: d === 0 ? "Aaj due" : d + " din mein due" };
  return { key: "active", days: d, label: "Active · " + d + " din bache" };
}
function planOf(state, m) { return state.plans[m.plan] || state.plans.monthly; }

function findMember(state, query) {
  var q = String(query || "").trim().toLowerCase();
  if (!q) return { member: null, matches: [] };
  var exact = state.members.filter(function (m) { return m.name.toLowerCase() === q; });
  if (exact.length === 1) return { member: exact[0], matches: exact };
  var starts = state.members.filter(function (m) {
    return m.name.toLowerCase().split(/\s+/).some(function (w) { return w.indexOf(q) === 0; }) ||
           m.name.toLowerCase().indexOf(q) === 0;
  });
  if (starts.length === 1) return { member: starts[0], matches: starts };
  var contains = state.members.filter(function (m) { return m.name.toLowerCase().indexOf(q) !== -1; });
  if (contains.length === 1) return { member: contains[0], matches: contains };
  return { member: null, matches: starts.length ? starts : contains };
}

function markPaid(state, member, method, t) {
  var plan = planOf(state, member);
  var base = daysBetween(t, member.expiry) > 0 ? member.expiry : t;
  member.expiry = addMonthsISO(base, plan.months);
  var payment = { id: uid(), memberId: member.id, name: member.name, amount: plan.price,
    method: method || "cash", date: t, plan: plan.key };
  state.payments.push(payment);
  return payment;
}
function receiptText(state, member, payment) {
  return "🧾 *Receipt — " + state.gymName + "*\n" +
    "Member: " + member.name + "\n" +
    "Plan: " + planOf(state, member).label + " · " + inr(payment.amount) +
    " (" + (payment.method === "online" ? "Online/UPI" : "Cash") + ")\n" +
    "Date: " + fmtDate(payment.date) + "\n" +
    "Membership valid till: " + fmtDate(member.expiry) + " ✅\n" +
    "Dhanyavaad! 💪";
}
function welcomeText(state, member) {
  return "🎉 Welcome to *" + state.gymName + "*, " + member.name + "!\n" +
    "Plan: " + planOf(state, member).label + " (" + inr(planOf(state, member).price) + ")\n" +
    "Valid till: " + fmtDate(member.expiry) + "\n" +
    "Fees due hone se pehle hum yahin WhatsApp pe reminder bhejenge. " +
    "Koi sawaal ho toh bas reply kar do. 💪";
}
function reminderText(state, member, t) {
  var st = memberStatus(member, t), plan = planOf(state, member);
  var when = st.days < 0 ? "expiry ho chuki hai (" + fmtDate(member.expiry) + ")"
    : st.days === 0 ? "aaj (" + fmtDate(member.expiry) + ") expiry hai"
    : st.days + " din mein (" + fmtDate(member.expiry) + ") expiry hai";
  return "Namaste " + member.name + " 🙏\n" +
    "*" + state.gymName + "* se reminder: tumhari " + plan.label +
    " membership ki " + when + ".\n" +
    "Renewal fees: " + inr(plan.price) + " — UPI ya counter pe cash, dono chalega.\n" +
    "Renew karne ke liye bas reply karo: *renew* 💪";
}
function reminderSchedule(member, t) {
  return [7, 3, 1].map(function (d) {
    var date = addDaysISO(member.expiry, -d);
    return { daysBefore: d, date: date, state: daysBetween(t, date) < 0 ? "past" :
      (daysBetween(t, date) === 0 ? "today" : "upcoming") };
  });
}
function reportData(state, t) {
  var monthPrefix = t.slice(0, 7);
  var todaySum = 0, monthSum = 0;
  state.payments.forEach(function (p) {
    if (p.date === t) todaySum += p.amount;
    if (p.date.slice(0, 7) === monthPrefix) monthSum += p.amount;
  });
  var active = 0, due7 = [], overdue = [], pending = 0;
  state.members.forEach(function (m) {
    var st = memberStatus(m, t);
    if (st.key === "active") active++;
    if (st.key === "due7") { due7.push(m); pending += planOf(state, m).price; }
    if (st.key === "overdue") { overdue.push(m); pending += planOf(state, m).price; }
  });
  due7.sort(function (a, b) { return a.expiry < b.expiry ? -1 : 1; });
  overdue.sort(function (a, b) { return a.expiry < b.expiry ? -1 : 1; });
  return { todaySum: todaySum, monthSum: monthSum, active: active,
    total: state.members.length, due7: due7, overdue: overdue, pending: pending };
}
function dueList(state, t) {
  return state.members
    .map(function (m) { return { m: m, st: memberStatus(m, t) }; })
    .filter(function (x) { return x.st.key !== "active"; })
    .sort(function (a, b) { return a.m.expiry < b.m.expiry ? -1 : 1; });
}

function addMember(state, name, phone, planKey, t) {
  if (state.sampleMode) { state.members = []; state.payments = []; state.sampleMode = false; }
  var plan = state.plans[planKey] || state.plans.monthly;
  var member = { id: uid(), name: name, phone: phone || "", plan: plan.key,
    joined: t, expiry: addMonthsISO(t, plan.months), sample: false };
  state.members.push(member);
  return member;
}

var HELP_TEXT =
  "🤖 *GymFlow commands*\n" +
  "• *paid <naam>* — cash payment + auto-renew (e.g. paid Rohit)\n" +
  "• *paid <naam> online* — UPI/online payment\n" +
  "• *report* / *hisaab* — aaj + mahine ki collection, due list\n" +
  "• *due* / *baaki* — jinki fees due/overdue hai\n" +
  "• *add <naam> <plan>* — naya member (monthly/quarterly/yearly)\n" +
  "• *remind <naam>* — reminder message preview\n" +
  "• *help* — ye list";

function titleCase(s) {
  return s.split(/\s+/).map(function (w) {
    return w ? w.charAt(0).toUpperCase() + w.slice(1) : w;
  }).join(" ");
}

/* Returns { reply, changed, member?, payment?, preview? } */
function parseCommand(raw, state, t) {
  var text = String(raw || "").trim();
  var lower = text.toLowerCase().replace(/\s+/g, " ");
  if (!lower) return { reply: "Kuch likho toh sahi 😄 — *help* type karo, commands dikhenge.", changed: false };

  if (/^(help|madad|commands?|menu|\?)$/.test(lower))
    return { reply: HELP_TEXT, changed: false };

  if (/^(report|hisaab|hisab|collection|summary)$/.test(lower)) {
    var r = reportData(state, t);
    var lines = ["📊 *" + state.gymName + " — Hisaab* (" + fmtDate(t) + ")",
      "💵 Aaj ki collection: " + inr(r.todaySum),
      "🗓️ Is mahine: " + inr(r.monthSum),
      "🏋️ Active members: " + r.active + " / " + r.total,
      "⏰ 7 din mein due: " + r.due7.length +
        (r.due7.length ? " (" + r.due7.map(function (m) { return m.name.split(" ")[0]; }).join(", ") + ")" : ""),
      "🔴 Overdue: " + r.overdue.length +
        (r.overdue.length ? " (" + r.overdue.map(function (m) { return m.name.split(" ")[0]; }).join(", ") + ")" : ""),
      "🧾 Pending amount: " + inr(r.pending)];
    if (state.sampleMode) lines.push("_(sample data — pehla asli member add karte hi hat jayega)_");
    return { reply: lines.join("\n"), changed: false };
  }

  if (/^(due|baaki|baki|pending|due list)$/.test(lower)) {
    var due = dueList(state, t);
    if (!due.length) return { reply: "🎉 Koi due nahi hai! Sab members ki fees up to date hai.", changed: false };
    var out = ["⏰ *Due / Overdue members* (" + due.length + ")"];
    due.forEach(function (x) {
      out.push((x.st.key === "overdue" ? "🔴 " : "🟡 ") + x.m.name + " — " +
        planOf(state, x.m).label + " " + inr(planOf(state, x.m).price) +
        ", expiry " + fmtDate(x.m.expiry) + " (" + x.st.label + ")");
    });
    out.push("Payment aate hi likho: *paid <naam>*");
    return { reply: out.join("\n"), changed: false };
  }

  var paidMatch = lower.match(/^(?:paid|payment|paisa|fees?)\s+(.+)$/);
  if (paidMatch) {
    var rest = paidMatch[1].replace(/\b(ho gaya|ho gya|mil gaya|aa gaya|done)\b/g, "").trim();
    var method = "cash";
    if (/\b(online|upi|gpay|phonepe|paytm)\b/.test(rest)) method = "online";
    rest = rest.replace(/\b(online|upi|gpay|phonepe|paytm|cash)\b/g, "").replace(/\s+/g, " ").trim();
    if (!rest) return { reply: "Kiska payment? Naam likho — e.g. *paid Rohit*", changed: false };
    var found = findMember(state, rest);
    if (!found.member) {
      if (found.matches.length > 1)
        return { reply: "🤔 \"" + rest + "\" se " + found.matches.length + " members milte hain: " +
          found.matches.map(function (m) { return m.name; }).join(", ") +
          "\nPoora naam likho — e.g. *paid " + found.matches[0].name + "*", changed: false };
      return { reply: "🤔 \"" + titleCase(rest) + "\" naam ka member nahi mila.\n" +
        "*due* likh ke list dekho, ya naya hai toh *add " + titleCase(rest) + " monthly* likho.", changed: false };
    }
    var payment = markPaid(state, found.member, method, t);
    return { reply: "✅ " + found.member.name + " ka payment mil gaya — " + inr(payment.amount) +
        " (" + (method === "online" ? "Online/UPI" : "Cash") + ").\n" +
        "Membership renew ho gayi, nayi expiry: *" + fmtDate(found.member.expiry) + "* 💪\n\n" +
        receiptText(state, found.member, payment),
      changed: true, member: found.member, payment: payment };
  }

  var addMatch = text.match(/^(?:add|join|naya member)\s+(.+)$/i);
  if (addMatch) {
    var parts = addMatch[1].trim().split(/\s+/);
    var planKey = "monthly";
    var last = parts[parts.length - 1].toLowerCase();
    if (PLAN_ALIASES[last] && parts.length > 1) { planKey = PLAN_ALIASES[last]; parts.pop(); }
    var name = titleCase(parts.join(" ").trim());
    if (!name) return { reply: "Naam toh likho — e.g. *add Aarav monthly*", changed: false };
    var existing = findMember(state, name);
    if (existing.member && existing.member.name.toLowerCase() === name.toLowerCase())
      return { reply: "⚠️ " + existing.member.name + " pehle se member hai (expiry " +
        fmtDate(existing.member.expiry) + "). Payment ke liye *paid " + existing.member.name.split(" ")[0] + "* likho.", changed: false };
    var member = addMember(state, name, "", planKey, t);
    return { reply: "➕ " + member.name + " add ho gaya — " + planOf(state, member).label +
        " plan, expiry *" + fmtDate(member.expiry) + "*.\n\n" + welcomeText(state, member),
      changed: true, member: member, added: true };
  }

  var remindMatch = lower.match(/^(?:remind|reminder)\s+(.+)$/);
  if (remindMatch) {
    var rf = findMember(state, remindMatch[1].trim());
    if (!rf.member)
      return { reply: "🤔 \"" + titleCase(remindMatch[1].trim()) + "\" nahi mila. *due* likh ke list dekho.", changed: false };
    return { reply: reminderText(state, rf.member, t), changed: false, member: rf.member, preview: true };
  }

  return { reply: "🤔 Ye command samajh nahi aaya: \"" + text + "\"\n" + HELP_TEXT, changed: false };
}

function upiLink(state, member) {
  var plan = planOf(state, member);
  var pa = (state.upiId || "").trim() || "yourgym@upi";
  return "upi://pay?pa=" + encodeURIComponent(pa) +
    "&pn=" + encodeURIComponent(state.gymName) +
    "&am=" + plan.price + "&cu=INR" +
    "&tn=" + encodeURIComponent(plan.label + " fees - " + member.name);
}
function membersCSV(state, t) {
  var rows = [["Name", "Phone", "Plan", "Fees (INR)", "Joined", "Expiry", "Status"]];
  state.members.forEach(function (m) {
    rows.push([m.name, m.phone || "", planOf(state, m).label, planOf(state, m).price,
      m.joined, m.expiry, memberStatus(m, t).label]);
  });
  return rows.map(function (r) {
    return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(",");
  }).join("\n");
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { PLANS: PLANS, seedState: seedState, parseCommand: parseCommand,
    reportData: reportData, dueList: dueList, findMember: findMember, markPaid: markPaid,
    addMember: addMember, memberStatus: memberStatus, reminderSchedule: reminderSchedule,
    reminderText: reminderText, upiLink: upiLink, membersCSV: membersCSV,
    addMonthsISO: addMonthsISO, daysBetween: daysBetween, todayISO: todayISO };
}

/* ================= Browser UI ================= */
if (typeof document !== "undefined") {
  var LS_KEY = "gymflow-v1";
  var state;
  try {
    var saved = localStorage.getItem(LS_KEY);
    state = saved ? JSON.parse(saved) : seedState();
    if (!state || !state.members || !state.plans) state = seedState();
  } catch (e) { state = seedState(); }
  var dashUnlocked = false, dashFilter = "all";

  function $(id) { return document.getElementById(id); }
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }
  function toast(msg) {
    var el = $("toast"); el.textContent = msg; el.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.remove("show"); }, 3200);
  }
  function richText(s) { /* *bold* + line breaks, everything else escaped */
    return esc(s).replace(/\*([^*]+)\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
  }

  /* ---- chat ---- */
  var chatBody = $("chatBody");
  function bubble(text, who, opts) {
    opts = opts || {};
    var div = document.createElement("div");
    div.className = "bubble " + who + (opts.preview ? " preview" : "");
    var html = "";
    if (opts.preview) html += '<span class="preview-tag">👁️ PREVIEW — asli WhatsApp pe Phase 2 mein jayega</span>';
    html += richText(text);
    if (opts.waLink) html += '<br><a href="' + opts.waLink + '" target="_blank" rel="noopener">📲 wa.me se asli bhejo →</a>';
    if (who === "out") html += '<span class="tick">✓✓</span>';
    div.innerHTML = html;
    chatBody.appendChild(div);
    chatBody.scrollTop = chatBody.scrollHeight;
    return div;
  }
  function botReply(text, opts) {
    var typing = document.createElement("div");
    typing.className = "typing"; typing.innerHTML = "<i></i><i></i><i></i>";
    typing.setAttribute("aria-label", "Bot is typing");
    chatBody.appendChild(typing);
    chatBody.scrollTop = chatBody.scrollHeight;
    setTimeout(function () { typing.remove(); bubble(text, "in", opts); }, 420);
  }
  function sendCommand(text) {
    text = String(text || "").trim();
    if (!text) return;
    bubble(text, "out");
    var res = parseCommand(text, state, todayISO());
    if (res.changed) { save(); renderAll(); }
    var opts = {};
    if (res.preview && res.member) opts = { preview: true, waLink: waLinkFor(res.member, res.reply) };
    botReply(res.reply, opts);
    if (res.added) toast("✅ " + res.member.name + " add ho gaya — welcome message chat mein hai");
    if (res.payment) toast("💸 Payment recorded — " + res.member.name + " renew till " + fmtDate(res.member.expiry));
  }
  function waLinkFor(member, text) {
    var digits = String(member.phone || "").replace(/\D/g, "");
    if (digits.length === 10) digits = "91" + digits;
    return "https://wa.me/" + (digits.length >= 11 ? digits : "") + "?text=" + encodeURIComponent(text.replace(/\*/g, ""));
  }
  $("chatForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var v = $("chatInput").value; $("chatInput").value = "";
    sendCommand(v);
  });
  $("chips").addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-cmd]");
    if (btn) sendCommand(btn.getAttribute("data-cmd"));
  });

  /* ---- selects ---- */
  function planOptions(sel, selected) {
    sel.innerHTML = Object.keys(state.plans).map(function (k) {
      var p = state.plans[k];
      return '<option value="' + k + '"' + (k === selected ? " selected" : "") + ">" +
        esc(p.label) + " — " + inr(p.price) + " (" + p.months + (p.months === 1 ? " mahina" : " mahine") + ")</option>";
    }).join("");
  }
  function memberOptions(sel) {
    var cur = sel.value;
    if (!state.members.length) { sel.innerHTML = '<option value="">— koi member nahi —</option>'; return; }
    sel.innerHTML = state.members.map(function (m) {
      return '<option value="' + m.id + '">' + esc(m.name) + " · " + esc(planOf(state, m).label) +
        " · expiry " + fmtDate(m.expiry) + "</option>";
    }).join("");
    if (cur && state.members.some(function (m) { return m.id === cur; })) sel.value = cur;
  }

  /* ---- join form ---- */
  $("joinForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var name = $("joinName").value.trim();
    if (!name) { toast("Naam likho pehle 🙂"); return; }
    var wasSample = state.sampleMode;
    var member = addMember(state, titleCase(name), $("joinPhone").value.trim(), $("joinPlan").value, todayISO());
    save(); renderAll();
    bubble("➕ Naya member join hua: " + member.name, "out");
    botReply(welcomeText(state, member), { preview: true, waLink: waLinkFor(member, welcomeText(state, member)) });
    toast(wasSample ? "🎉 Pehla asli member! Sample data hat gaya." : "✅ " + member.name + " add ho gaya");
    $("joinName").value = ""; $("joinPhone").value = "";
    document.getElementById("chat").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  /* ---- QR ---- */
  function renderQR() {
    var url = location.href.split("#")[0] + "#join";
    $("qrUrl").textContent = url;
    $("qrGymName").textContent = state.gymName;
    var box = $("qrBox");
    if (typeof QRCode !== "undefined") {
      box.innerHTML = "";
      try {
        new QRCode(box, { text: url, width: 220, height: 220,
          colorDark: "#14161a", colorLight: "#f4f1ea", correctLevel: QRCode.CorrectLevel.M });
        return;
      } catch (e) { /* fall through */ }
    }
    box.innerHTML = '<p class="fine" style="color:#555">QR library load nahi hui (internet check karo).<br>Link: <b>' + esc(url) + "</b></p>";
  }
  $("printQr").addEventListener("click", function () { window.print(); });

  /* ---- reminders ---- */
  function renderReminders() {
    var t = todayISO(), list = $("reminderList");
    var rows = state.members.map(function (m) { return { m: m, st: memberStatus(m, t) }; })
      .sort(function (a, b) { return a.m.expiry < b.m.expiry ? -1 : 1; });
    if (!rows.length) {
      list.innerHTML = '<p class="empty">🏋️ Abhi koi member nahi hai. Upar join form se pehla member add karo, reminder schedule apne aap banega.</p>';
      return;
    }
    list.innerHTML = rows.map(function (x) {
      var sched = reminderSchedule(x.m, t);
      var nextIdx = sched.findIndex(function (s) { return s.state !== "past"; });
      var chips = sched.map(function (s, i) {
        return '<span class="' + (i === nextIdx ? "next" : "") + '">' + s.daysBefore + " din pehle · " +
          fmtDate(s.date) + (s.state === "today" ? " · AAJ" : s.state === "past" ? " · gaya" : "") + "</span>";
      }).join("");
      var cls = x.st.key === "overdue" ? "overdue" : x.st.key === "due7" ? "due" : "ok";
      return '<div class="rem-card ' + cls + '">' +
        '<div class="rem-main"><b>' + esc(x.m.name) + "</b>" +
        (x.m.sample ? '<span class="sample-tag">SAMPLE</span>' : "") +
        "<p>" + esc(planOf(state, x.m).label) + " · " + inr(planOf(state, x.m).price) +
        " · expiry " + fmtDate(x.m.expiry) + " · " + esc(x.st.label) + "</p></div>" +
        '<div class="rem-sched">' + chips + "</div>" +
        '<div class="rem-actions"><button class="btn btn-orange" type="button" data-remind="' + x.m.id +
        '">📩 Reminder preview</button></div></div>';
    }).join("");
  }
  $("reminderList").addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-remind]");
    if (!btn) return;
    var m = state.members.find(function (x) { return x.id === btn.getAttribute("data-remind"); });
    if (!m) return;
    var text = reminderText(state, m, todayISO());
    bubble("Reminder bhejo: " + m.name, "out");
    botReply(text, { preview: true, waLink: waLinkFor(m, text) });
    document.getElementById("chat").scrollIntoView({ behavior: "smooth", block: "start" });
    toast("👁️ Reminder preview chat mein hai — fake send nahi hua");
  });

  /* ---- payment ---- */
  $("payForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var m = state.members.find(function (x) { return x.id === $("payMember").value; });
    if (!m) { toast("Pehle ek member add karo 🙂"); return; }
    state.upiId = $("upiId").value.trim(); save();
    var link = upiLink(state, m);
    $("payOut").hidden = false;
    $("upiLink").textContent = link;
    $("upiOpen").href = link;
    $("upiNote").textContent = state.upiId
      ? "Ye asli UPI intent link hai — member ke phone pe UPI app khulega, " + inr(planOf(state, m).price) + " " + state.upiId + " ko jayega. Payment ke baad neeche se ya chat mein 'paid " + m.name.split(" ")[0] + "' mark kar do."
      : "⚠️ Demo link hai — apni asli UPI ID daalo toh paisa tumhare account mein aayega. Abhi 'yourgym@upi' placeholder hai, ispe payment mat bhejna.";
  });
  $("upiCopy").addEventListener("click", function () {
    var link = $("upiLink").textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(link).then(function () { toast("📋 Payment link copy ho gaya"); });
    else toast(link);
  });
  function markFromPanel(method) {
    var m = state.members.find(function (x) { return x.id === $("markMember").value; });
    if (!m) { toast("Pehle ek member add karo 🙂"); return; }
    var payment = markPaid(state, m, method, todayISO());
    save(); renderAll();
    var box = $("receiptBox");
    box.hidden = false;
    box.textContent = receiptText(state, m, payment).replace(/\*/g, "");
    bubble("paid " + m.name + (method === "online" ? " online" : ""), "out");
    botReply("✅ " + m.name + " renew ho gaya — nayi expiry *" + fmtDate(m.expiry) + "*\n\n" + receiptText(state, m, payment));
    toast("💸 " + m.name + " · " + inr(payment.amount) + " recorded");
  }
  $("markCash").addEventListener("click", function () { markFromPanel("cash"); });
  $("markOnline").addEventListener("click", function () { markFromPanel("online"); });

  /* ---- dashboard ---- */
  $("pinForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    if ($("pinInput").value === "1234") {
      dashUnlocked = true;
      $("pinGate").hidden = true; $("dashBody").hidden = false;
      $("pinErr").textContent = ""; renderDashboard();
      toast("🔓 Dashboard khul gaya");
    } else {
      $("pinErr").textContent = "Galat PIN 😅 — demo PIN 1234 hai, upar likha hai.";
    }
    $("pinInput").value = "";
  });
  $("lockBtn").addEventListener("click", function () {
    dashUnlocked = false; $("pinGate").hidden = false; $("dashBody").hidden = true;
  });
  document.querySelectorAll(".filter-row button").forEach(function (btn) {
    btn.addEventListener("click", function () {
      dashFilter = btn.getAttribute("data-filter");
      document.querySelectorAll(".filter-row button").forEach(function (b) {
        b.setAttribute("aria-pressed", b === btn ? "true" : "false");
      });
      renderDashboard();
    });
  });
  $("memberSearch").addEventListener("input", renderDashboard);
  $("memberRows").addEventListener("click", function (ev) {
    var btn = ev.target.closest("button[data-row-paid]");
    if (!btn) return;
    var m = state.members.find(function (x) { return x.id === btn.getAttribute("data-row-paid"); });
    if (!m) return;
    var payment = markPaid(state, m, "cash", todayISO());
    save(); renderAll();
    botReply("✅ " + m.name + " ka cash payment dashboard se recorded — " + inr(payment.amount) +
      ", nayi expiry *" + fmtDate(m.expiry) + "*");
    toast("💸 " + m.name + " renew ho gaya");
  });
  function renderDashboard() {
    if (!dashUnlocked) return;
    var t = todayISO(), r = reportData(state, t);
    $("kpis").innerHTML =
      '<div class="kpi"><b>' + r.active + " / " + r.total + '</b><span>Active members</span></div>' +
      '<div class="kpi"><b>' + r.due7.length + '</b><span>Due ≤ 7 din</span></div>' +
      '<div class="kpi"><b>' + inr(r.monthSum) + '</b><span>Is mahine collection</span></div>' +
      '<div class="kpi"><b>' + inr(r.pending) + '</b><span>Pending amount</span></div>';
    var q = $("memberSearch").value.trim().toLowerCase();
    var rows = state.members
      .map(function (m) { return { m: m, st: memberStatus(m, t) }; })
      .filter(function (x) { return dashFilter === "all" || x.st.key === dashFilter; })
      .filter(function (x) { return !q || x.m.name.toLowerCase().indexOf(q) !== -1; })
      .sort(function (a, b) { return a.m.expiry < b.m.expiry ? -1 : 1; });
    $("memberRows").innerHTML = rows.map(function (x) {
      return "<tr><td><b>" + esc(x.m.name) + "</b>" +
        (x.m.sample ? '<span class="sample-tag">SAMPLE</span>' : "") +
        (x.m.phone ? '<br><small style="color:var(--chalk-dim)">' + esc(x.m.phone) + "</small>" : "") + "</td>" +
        "<td>" + esc(planOf(state, x.m).label) + "</td>" +
        "<td>" + fmtDate(x.m.expiry) + "</td>" +
        '<td><span class="status ' + x.st.key + '">' + esc(x.st.label) + "</span></td>" +
        "<td>" + inr(planOf(state, x.m).price) + "</td>" +
        '<td><button class="row-paid" type="button" data-row-paid="' + x.m.id + '">Paid ✓</button></td></tr>';
    }).join("");
    $("memberEmpty").hidden = rows.length > 0;
    $("setGymName").value = state.gymName;
    $("setMonthly").value = state.plans.monthly.price;
    $("setQuarterly").value = state.plans.quarterly.price;
    $("setYearly").value = state.plans.yearly.price;
  }
  $("saveSettings").addEventListener("click", function () {
    state.gymName = $("setGymName").value.trim() || state.gymName;
    ["monthly", "quarterly", "yearly"].forEach(function (k) {
      var v = parseInt($("set" + k.charAt(0).toUpperCase() + k.slice(1)).value, 10);
      if (!isNaN(v) && v >= 0) state.plans[k].price = v;
    });
    save(); renderAll();
    toast("⚙️ Settings save ho gayi — " + state.gymName);
  });
  $("csvBtn").addEventListener("click", function () {
    var blob = new Blob([membersCSV(state, todayISO())], { type: "text/csv" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "gymflow-members.csv";
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast("⬇️ Members CSV download ho gaya");
  });
  $("resetBtn").addEventListener("click", function () {
    if (!confirm("Demo data reset kar dein? Tumhara add kiya data hat jayega, sample members wapas aayenge.")) return;
    state = seedState(); save(); renderAll();
    botReply("🔄 Demo reset ho gaya — sample members wapas aa gaye. *report* likh ke dekho!");
    toast("🔄 Demo data reset");
  });

  /* ---- render all ---- */
  function renderAll() {
    $("gymNameHead").textContent = state.gymName;
    $("sampleNote").textContent = state.sampleMode
      ? "Sample members abhi dikh rahe hain — pehla asli member add karte hi samples hat jayenge."
      : "✅ Asli data chal raha hai — sab kuch isi browser mein save hai.";
    planOptions($("joinPlan"), $("joinPlan").value || "monthly");
    memberOptions($("payMember"));
    memberOptions($("markMember"));
    if (state.upiId && !$("upiId").value) $("upiId").value = state.upiId;
    renderReminders();
    renderQR();
    renderDashboard();
  }
  renderAll();
  /* QR lib loads with defer after app.js sometimes — retry once */
  window.addEventListener("load", renderQR);
  bubble("Namaste owner sahab 🙏 Main *GymFlow bot* hu.\n" +
    (state.sampleMode ? "Abhi sample members loaded hain (Rohit, Sneha, Amit…). " : "") +
    "Neeche command likho ya chip dabao — *report*, *due*, *paid Rohit*, *help*.\n" +
    "_(Phase 1 demo: sab browser mein chalta hai, asli WhatsApp Phase 2 mein connect hoga.)_", "in");
}
