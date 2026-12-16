const OWNER_EMAIL = "buzalt@mail.ru";
const MAP_URL = "https://buzaltik.github.io/";

function safeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left[i] ^ right[i];
  return mismatch === 0;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] || character);
}

Deno.serve(async request => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const configuredSecret = Deno.env.get("REGISTRATION_WEBHOOK_SECRET") || "";
  const providedSecret = request.headers.get("x-registration-webhook-secret") || "";
  if (!configuredSecret || !providedSecret || !safeEqual(providedSecret, configuredSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY") || "";
  const from = Deno.env.get("REGISTRATION_EMAIL_FROM") || "";
  if (!resendApiKey || !from) {
    console.error("Missing RESEND_API_KEY or REGISTRATION_EMAIL_FROM Edge Function secret");
    return Response.json({ error: "Email sender is not configured" }, { status: 500 });
  }

  let payload: { type?: string; record?: { user_id?: string; user_email?: string | null; status?: string; requested_at?: string } };
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const record = payload.record;
  if (!record?.user_id || record.status !== "pending") {
    return Response.json({ ignored: true });
  }

  const email = String(record.user_email || "не указан");
  const escapedEmail = escapeHtml(email);
  const createdAt = record.requested_at
    ? new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Moscow" }).format(new Date(record.requested_at))
    : "время неизвестно";

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${resendApiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `map-registration-${record.user_id}`
    },
    body: JSON.stringify({
      from,
      to: [OWNER_EMAIL],
      subject: "Новая регистрация в Путевом Атласе",
      text: `Зарегистрировался новый пользователь: ${email}. Время: ${createdAt}. Откройте карту и выберите Аккаунт → Подтверждение регистрации: ${MAP_URL}`,
      html: `<div style="font-family:Arial,sans-serif;color:#21172c"><h2>Новая регистрация</h2><p>В Путевом Атласе зарегистрировался пользователь <strong>${escapedEmail}</strong>.</p><p>Время регистрации: ${escapeHtml(createdAt)} (МСК).</p><p><a href="${MAP_URL}">Открыть карту и подтвердить доступ</a></p></div>`
    })
  });

  if (!response.ok) {
    console.error("Resend rejected registration notice with status", response.status);
    return Response.json({ error: "Email provider rejected the notification" }, { status: 502 });
  }

  return Response.json({ sent: true });
});
