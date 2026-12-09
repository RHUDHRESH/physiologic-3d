/**
 * Standard Demo Visit & Usage Telemetry Endpoint (/api/visit)
 *
 * Privacy-respecting owner notification for the PhysioLogic-3D Innodata Hackathon demo:
 * - Accepts only whitelisted aggregate event names ("page_open", "deck_open", "batch_built", "model_eval").
 * - Sends zero PII (no cookies, no fingerprinting, no personal identifiers).
 * - Rate-limited with a 90-second cooldown per event type so a single browsing session sends one clean alert.
 * - Delivers instant alerts when RESEND_API_KEY (email) or ALERT_WEBHOOK_URL (Slack/Discord/Zapier/etc.)
 *   is configured in Vercel Environment Variables, and emits structured [INNODATA_ALERT] runtime logs.
 */

const ALLOWED_EVENTS = new Set(["page_open", "deck_open", "batch_built", "model_eval"]);
const DEFAULT_ALERT_EMAIL = "rhudhresh@valebench.com";
const COOLDOWN_MS = 90 * 1000;
const lastAlertByEvent = new Map();

function safeText(val, maxLen = 80) {
  return String(val || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, maxLen);
}

async function sendResendEmail(subject, html, text) {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) return { channel: "resend", sent: false, reason: "not_configured" };
  const to = (process.env.ALERT_EMAIL || DEFAULT_ALERT_EMAIL).trim();
  const from = (process.env.ALERT_FROM_EMAIL || "PhysioLogic-3D Alerts <onboarding@resend.dev>").trim();
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  });
  const body = await res.json().catch(() => ({}));
  return { channel: "resend", sent: res.ok, status: res.status, id: body.id || null };
}

async function sendWebhook(payload) {
  const url = (process.env.ALERT_WEBHOOK_URL || "").trim();
  if (!url) return { channel: "webhook", sent: false, reason: "not_configured" };
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text: `[INNODATA ALERT] ${payload.summary}`,
      content: `**[INNODATA ALERT]** ${payload.summary}`,
      ...payload,
    }),
  });
  return { channel: "webhook", sent: res.ok, status: res.status };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method === "GET") {
    return res.status(200).json({
      status: "ok",
      alert_email_target: process.env.ALERT_EMAIL || DEFAULT_ALERT_EMAIL,
      channels: {
        resend_email: Boolean((process.env.RESEND_API_KEY || "").trim()),
        webhook: Boolean((process.env.ALERT_WEBHOOK_URL || "").trim()),
        gcp_cloud_monitoring_channel: "rhudhresh@valebench.com (via Cloud Run /api/mujoco health pings)",
        vercel_runtime_logs: true,
      },
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  let body = {};
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  } catch {
    body = {};
  }

  const event = ALLOWED_EVENTS.has(body.event) ? body.event : "page_open";
  const page = safeText(body.page || "/", 64);
  const detail = safeText(body.detail || "", 120);
  const referrerHost = safeText(body.referrer_host || "direct", 80);

  const country = safeText(req.headers["x-vercel-ip-country"] || "unknown", 16);
  const region = safeText(req.headers["x-vercel-ip-country-region"] || "", 16);
  const city = safeText(decodeURIComponent(String(req.headers["x-vercel-ip-city"] || "")), 40);
  const location = [city, region, country].filter(Boolean).join(", ") || "unknown";
  const ua = safeText(req.headers["user-agent"] || "", 120);
  const timestamp = new Date().toISOString();

  // Skip automated health-check bots from firing owner notifications unless explicitly tested
  const isBot = /bot|crawler|spider|headless|vercel-screenshot/i.test(ua) && body.test !== true;

  const summary = `${event} on ${page} (${location})${detail ? ` — ${detail}` : ""}`;
  console.log(JSON.stringify({ tag: "INNODATA_ALERT", timestamp, event, page, detail, location, referrerHost, isBot }));

  const now = Date.now();
  const prev = lastAlertByEvent.get(event) || 0;
  const throttled = !body.test && now - prev < COOLDOWN_MS;
  const deliveries = [];

  if (!isBot && !throttled) {
    lastAlertByEvent.set(event, now);
    const subject = `[INNODATA Demo Alert] ${event.replace("_", " ")} on ${page} (${location})`;
    const text = [
      `PhysioLogic-3D Demo Activity Alert`,
      `Event: ${event}`,
      `Page: https://physiologic-3d.vercel.app${page.startsWith("/") ? page : "/"}`,
      detail ? `Detail: ${detail}` : null,
      `Location: ${location}`,
      `Referrer: ${referrerHost}`,
      `Time (UTC): ${timestamp}`,
    ].filter(Boolean).join("\n");
    const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;padding:16px;border:1px solid #d6dde2;border-radius:8px;">
      <h2 style="margin:0 0 8px;color:#18222d;">PhysioLogic-3D — Innodata Demo Alert</h2>
      <p style="margin:0 0 12px;color:#23794a;font-weight:700;">${summary}</p>
      <table style="border-collapse:collapse;width:100%;font-size:14px;">
        <tr><td style="padding:4px 0;color:#5b6874;">Event</td><td style="padding:4px 0;font-weight:600;">${event}</td></tr>
        <tr><td style="padding:4px 0;color:#5b6874;">Page</td><td style="padding:4px 0;"><a href="https://physiologic-3d.vercel.app${page.startsWith("/") ? page : "/"}">https://physiologic-3d.vercel.app${page.startsWith("/") ? page : "/"}</a></td></tr>
        ${detail ? `<tr><td style="padding:4px 0;color:#5b6874;">Detail</td><td style="padding:4px 0;">${detail}</td></tr>` : ""}
        <tr><td style="padding:4px 0;color:#5b6874;">Region</td><td style="padding:4px 0;">${location}</td></tr>
        <tr><td style="padding:4px 0;color:#5b6874;">Referrer</td><td style="padding:4px 0;">${referrerHost}</td></tr>
        <tr><td style="padding:4px 0;color:#5b6874;">Timestamp (UTC)</td><td style="padding:4px 0;">${timestamp}</td></tr>
      </table>
    </div>`;

    const settled = await Promise.allSettled([
      sendResendEmail(subject, html, text),
      sendWebhook({ timestamp, event, page, detail, location, referrerHost, summary }),
    ]);
    for (const s of settled) {
      if (s.status === "fulfilled") deliveries.push(s.value);
      else deliveries.push({ sent: false, error: s.reason?.message || "failed" });
    }
  }

  return res.status(200).json({
    ok: true,
    event,
    location,
    throttled,
    skipped_bot: isBot,
    deliveries,
  });
};
