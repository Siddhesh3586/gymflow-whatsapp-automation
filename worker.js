/* GymFlow Phase 2 — WhatsApp Cloud API webhook (Cloudflare Worker skeleton).
 *
 * This is NOT connected until the owner creates a Meta WhatsApp Business
 * account and sets the secrets below. Until then every route answers
 * honestly with a not_configured state — nothing fake-sends.
 *
 * Required secrets (wrangler secret put ...), never commit values:
 *   WHATSAPP_VERIFY_TOKEN   - any string you invent; paste same in Meta webhook setup
 *   WHATSAPP_TOKEN          - Meta Graph API access token
 *   WHATSAPP_PHONE_ID       - WhatsApp Business phone number ID
 *   OWNER_NUMBERS           - comma-separated owner WhatsApp numbers (digits, with country code)
 *   SUPABASE_URL            - https://<project>.supabase.co
 *   SUPABASE_SERVICE_KEY    - service-role key (server-side only)
 *   DASHBOARD_PIN           - PIN for Live Dashboard API (x-dashboard-pin header)
 *
 * Webhook URL to paste in Meta: https://<your-worker>.workers.dev/webhook
 * Subscribe to the "messages" field.
 */

const GRAPH = "https://graph.facebook.com/v21.0";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json" }
  });
}
function configured(env) {
  return Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID &&
    env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY);
}

async function sb(env, path, init = {}) {
  const res = await fetch(env.SUPABASE_URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      authorization: "Bearer " + env.SUPABASE_SERVICE_KEY,
      "content-type": "application/json",
      prefer: "return=representation",
      ...(init.headers || {})
    },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return res.status === 204 ? null : res.json();
}

async function sendWhatsApp(env, to, body) {
  const res = await fetch(GRAPH + "/" + env.WHATSAPP_PHONE_ID + "/messages", {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.WHATSAPP_TOKEN,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp", to, type: "text", text: { body }
    }),
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error("WhatsApp send " + res.status);
  return res.json();
}

/* Command handling mirrors app.js parseCommand (paid / report / due / help).
   Keep the two in sync when extending. */
async function handleOwnerCommand(env, text) {
  const lower = text.trim().toLowerCase().replace(/\s+/g, " ");
  const today = istToday();

  if (/^(help|madad|menu)$/.test(lower))
    return "GymFlow commands:\n• paid <naam> [online]\n• report / hisaab\n• due / baaki\n• add <naam> <plan>";

  if (/^(report|hisaab|hisab)$/.test(lower)) {
    const [members, payments] = await Promise.all([
      sb(env, "gymflow_members?select=*"),
      sb(env, "gymflow_payments?select=*&date=gte." + today.slice(0, 8) + "01")
    ]);
    const todaySum = payments.filter(p => p.date === today)
      .reduce((s, p) => s + p.amount, 0);
    const monthSum = payments.reduce((s, p) => s + p.amount, 0);
    const due = members.filter(m => m.expiry <= addDays(today, 7));
    return "📊 Hisaab (" + today + ")\nAaj: ₹" + todaySum +
      "\nIs mahine: ₹" + monthSum +
      "\nMembers: " + members.length + " · Due ≤7 din: " + due.length;
  }

  if (/^(due|baaki|baki)$/.test(lower)) {
    const due = await sb(env, "gymflow_members?select=*&expiry=lte." +
      addDays(today, 7) + "&order=expiry.asc");
    if (!due.length) return "🎉 Koi due nahi hai!";
    return "⏰ Due members:\n" + due.map(m =>
      "• " + m.name + " — expiry " + m.expiry).join("\n");
  }

  const add = lower.match(/^add\s+(.+?)\s+(monthly|quarterly|yearly)(?:\s+(\d{3,6}))?$/);
  if (add) {
    const name = add[1].trim().replace(/\b\w/g, c => c.toUpperCase());
    const plan = add[2];
    const fees = Number(add[3] || { monthly: 1000, quarterly: 2700, yearly: 9000 }[plan]);
    const months = { monthly: 1, quarterly: 3, yearly: 12 }[plan];
    const expiry = addMonths(today, months);
    await sb(env, "gymflow_members", { method: "POST",
      body: JSON.stringify({ name, plan, fees, joined: today, expiry }) });
    return "✅ " + name + " add ho gaya (" + plan + ", ₹" + fees + "). Expiry: " + expiry;
  }

  const paid = lower.match(/^(?:paid|payment)\s+(.+)$/);
  if (paid) {
    let rest = paid[1];
    const method = /\b(online|upi)\b/.test(rest) ? "online" : "cash";
    rest = rest.replace(/\b(online|upi|cash)\b/g, "").trim();
    const found = await sb(env, "gymflow_members?select=*&name=ilike.*" +
      encodeURIComponent(rest) + "*");
    if (found.length !== 1)
      return found.length === 0
        ? "🤔 \"" + rest + "\" naam ka member nahi mila."
        : "🤔 Kai members mile: " + found.map(m => m.name).join(", ") + " — poora naam likho.";
    const member = found[0];
    const months = { monthly: 1, quarterly: 3, yearly: 12 }[member.plan] || 1;
    const base = member.expiry > today ? member.expiry : today;
    const expiry = addMonths(base, months);
    await sb(env, "gymflow_members?id=eq." + member.id, {
      method: "PATCH", body: JSON.stringify({ expiry })
    });
    await sb(env, "gymflow_payments", {
      method: "POST",
      body: JSON.stringify({ member_id: member.id, amount: member.fees,
        method, date: today, plan: member.plan })
    });
    return "✅ " + member.name + " renew ho gaya. Nayi expiry: " + expiry;
  }

  return "🤔 Command samajh nahi aaya. *help* likho.";
}

function istToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
async function sendTemplate(env, to, name, params) {
  const res = await fetch(GRAPH + "/" + env.WHATSAPP_PHONE_ID + "/messages", {
    method: "POST",
    headers: { authorization: "Bearer " + env.WHATSAPP_TOKEN,
      "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template",
      template: { name, language: { code: env.TEMPLATE_LANG || "en" },
        components: [{ type: "body", parameters:
          params.map(p => ({ type: "text", text: String(p) })) }] } }),
    signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error("WhatsApp template send " + res.status);
  return res.json();
}
function addDays(iso, days) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function addMonths(iso, months) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/* ---- Live Dashboard API (PIN-auth, CORS for GitHub Pages + localhost) ---- */
const PLAN_FEES = { monthly: 1000, quarterly: 2700, yearly: 9000 };
const PLAN_MONTHS = { monthly: 1, quarterly: 3, yearly: 12 };

function corsHeaders(request) {
  const origin = request.headers.get("origin") || "";
  const allowed = origin === "https://siddhesh3586.github.io" ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    "access-control-allow-origin": allowed ? origin : "https://siddhesh3586.github.io",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, x-dashboard-pin",
    "access-control-max-age": "86400",
    "vary": "Origin"
  };
}
function apiJson(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json", ...corsHeaders(request) }
  });
}
async function handleApi(request, env, url) {
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (!env.DASHBOARD_PIN)
    return apiJson(request, { ok: false, error: "not_configured",
      detail: "DASHBOARD_PIN secret set nahi hai — Cloudflare worker secrets mein add karo." }, 501);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY)
    return apiJson(request, { ok: false, error: "not_configured",
      detail: "Supabase secrets set nahi hain." }, 501);
  if (request.headers.get("x-dashboard-pin") !== env.DASHBOARD_PIN)
    return apiJson(request, { ok: false, error: "wrong_pin" }, 401);

  const today = istToday();
  try {
    if (url.pathname === "/api/dashboard" && request.method === "GET") {
      const [members, payments, allPayments] = await Promise.all([
        sb(env, "gymflow_members?select=*&order=expiry.asc"),
        sb(env, "gymflow_payments?select=*&order=date.desc,created_at.desc&limit=100"),
        sb(env, "gymflow_payments?select=amount,date")
      ]);
      const in7 = addDays(today, 7), monthStart = today.slice(0, 8) + "01";
      const sum = (list) => list.reduce((a, p) => a + (p.amount || 0), 0);
      const stats = {
        totalMembers: members.length,
        activeMembers: members.filter(m => m.expiry >= today).length,
        due7: members.filter(m => m.expiry >= today && m.expiry <= in7).length,
        dueToday: members.filter(m => m.expiry === today).length,
        expired: members.filter(m => m.expiry < today).length,
        collectedToday: sum(allPayments.filter(p => p.date === today)),
        collectedMonth: sum(allPayments.filter(p => p.date >= monthStart)),
        totalCollected: sum(allPayments)
      };
      const nameById = Object.fromEntries(members.map(m => [m.id, m.name]));
      return apiJson(request, { ok: true, today, stats, members,
        payments: payments.map(p => ({ ...p, member_name: nameById[p.member_id] || "—" })) });
    }

    if (url.pathname === "/api/members" && request.method === "POST") {
      const b = await request.json().catch(() => null);
      const name = String(b?.name || "").trim().slice(0, 60);
      const plan = PLAN_MONTHS[b?.plan] ? b.plan : "monthly";
      if (!name) return apiJson(request, { ok: false, error: "name_required" }, 400);
      const fees = Number.isFinite(Number(b?.fees)) && Number(b.fees) > 0
        ? Math.round(Number(b.fees)) : PLAN_FEES[plan];
      const phone = String(b?.phone || "").replace(/\D/g, "").slice(0, 15) || null;
      const rows = await sb(env, "gymflow_members", { method: "POST",
        body: JSON.stringify({ name, phone, plan, fees, joined: today,
          expiry: addMonths(today, PLAN_MONTHS[plan]) }) });
      return apiJson(request, { ok: true, member: rows?.[0] || null }, 201);
    }

    if (url.pathname === "/api/payments" && request.method === "POST") {
      const b = await request.json().catch(() => null);
      const memberId = String(b?.member_id || "");
      const method = b?.method === "online" ? "online" : "cash";
      if (!memberId) return apiJson(request, { ok: false, error: "member_id_required" }, 400);
      const found = await sb(env, "gymflow_members?select=*&id=eq." + encodeURIComponent(memberId));
      if (!found.length) return apiJson(request, { ok: false, error: "member_not_found" }, 404);
      const member = found[0];
      const expiry = addMonths(member.expiry > today ? member.expiry : today,
        PLAN_MONTHS[member.plan] || 1);
      await sb(env, "gymflow_members?id=eq." + member.id, {
        method: "PATCH", body: JSON.stringify({ expiry }) });
      const rows = await sb(env, "gymflow_payments", { method: "POST",
        body: JSON.stringify({ member_id: member.id, amount: member.fees,
          method, date: today, plan: member.plan }) });
      return apiJson(request, { ok: true, member: { ...member, expiry },
        payment: rows?.[0] || null });
    }

    return apiJson(request, { ok: false, error: "not_found" }, 404);
  } catch (err) {
    console.error("gymflow api error", String(err));
    return apiJson(request, { ok: false, error: "server_error" }, 500);
  }
}


export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health")
      return json({ ok: true, service: "gymflow-worker",
        configured: { whatsapp: Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID),
          supabase: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY),
          dashboard: Boolean(env.DASHBOARD_PIN) } });

    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url);

    if (url.pathname !== "/webhook") return json({ error: "not_found" }, 404);

    /* Meta webhook verification handshake */
    if (request.method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");
      if (mode === "subscribe" && env.WHATSAPP_VERIFY_TOKEN &&
          token === env.WHATSAPP_VERIFY_TOKEN)
        return new Response(challenge, { status: 200 });
      return json({ error: "verify_failed" }, 403);
    }

    if (request.method !== "POST") return json({ error: "method" }, 405);
    if (!configured(env))
      return json({ error: "not_configured",
        detail: "Set WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, SUPABASE_URL, SUPABASE_SERVICE_KEY secrets first." }, 501);

    const payload = await request.json().catch(() => null);
    const msg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!msg || msg.type !== "text") return json({ ok: true, ignored: true });

    const from = msg.from;
    const owners = String(env.OWNER_NUMBERS || "").split(",").map(s => s.trim());
    try {
      const reply = owners.includes(from)
        ? await handleOwnerCommand(env, msg.text.body)
        : "Namaste! 🙏 Fees/renewal ke liye gym counter pe sampark karein, " +
          "ya apna naam + plan bhejein, hum jald reply karenge.";
      await sendWhatsApp(env, from, reply);
      return json({ ok: true });
    } catch (err) {
      /* Never claim success on failure; Meta retries non-200, so answer 200
         with the error recorded in logs instead of looping forever. */
      console.error("gymflow webhook error", String(err));
      return json({ ok: false, error: "handler_failed" });
    }
  },

  /* Cron (wrangler.toml: daily 09:00 IST): send 7/3/1-day reminders.
     Requires a WhatsApp template message for out-of-24h-window sends —
     create one in Meta Business Manager and switch sendWhatsApp to
     type:"template" before enabling in production. */
  async scheduled(event, env) {
    if (!configured(env)) return;
    const today = istToday();
    for (const days of [7, 3, 1]) {
      const target = addDays(today, days);
      const due = await sb(env, "gymflow_members?select=*&expiry=eq." + target);
      for (const m of due) {
        if (!m.phone) continue;
        if (!env.REMINDER_TEMPLATE) { console.error("gymflow cron: REMINDER_TEMPLATE not set, reminder skipped for member " + m.id); continue; }
        await sendTemplate(env, m.phone, env.REMINDER_TEMPLATE,
          [m.name, m.fees, m.expiry]);
        await sb(env, "gymflow_reminders", { method: "POST", body: JSON.stringify({
          member_id: m.id, days_before: days, sent_on: today }) });
      }
    }
  }
};
