import { createClient } from "npm:@supabase/supabase-js@2.120.1";

function readDefaultKey(jsonName: string, legacyName: string): string {
  const raw = Deno.env.get(jsonName) || "";
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys?.default === "string" && keys.default) return keys.default;
    } catch {
      console.error("Could not parse Supabase key set:", jsonName);
    }
  }
  return Deno.env.get(legacyName) || "";
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_ANON_KEY = readDefaultKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
const SUPABASE_SERVICE_ROLE_KEY = readDefaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
const ALLOWED_ORIGINS = new Set([
  "https://buzaltik.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000"
]);

function corsHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin || "https://buzaltik.github.io",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

function json(data: unknown, status: number, headers: Record<string, string>) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...headers, "Content-Type": "application/json" }
  });
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || "";
  const headers = corsHeaders(origin);

  if (request.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405, headers);
  }
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return json({ error: "Origin is not allowed" }, 403, headers);
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("Supabase admin function environment is incomplete");
    return json({ error: "Server is not configured for account administration" }, 500, headers);
  }

  const authorization = request.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return json({ error: "Требуется авторизация владельца карты" }, 401, headers);
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: userResult, error: userError } = await userClient.auth.getUser();
  const owner = userResult?.user;
  if (userError || !owner) {
    return json({ error: "Не удалось проверить сессию пользователя" }, 401, headers);
  }

  const { data: role, error: roleError } = await userClient
    .from("map_editors")
    .select("role")
    .eq("user_id", owner.id)
    .maybeSingle();
  if (roleError || role?.role !== "owner") {
    return json({ error: "Это действие доступно только владельцу карты" }, 403, headers);
  }

  let body: { action?: string; user_id?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: "Некорректный JSON" }, 400, headers);
  }

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  if (body.action === "confirm_email") {
    const userId = String(body.user_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return json({ error: "Некорректный идентификатор аккаунта" }, 400, headers);
    }
    const { data: target, error: lookupError } = await admin.auth.admin.getUserById(userId);
    if (lookupError || !target.user) {
      return json({ error: "Аккаунт не найден" }, 404, headers);
    }
    if (!target.user.email) {
      return json({ error: "У аккаунта не указан Email" }, 400, headers);
    }
    if (target.user.email_confirmed_at) {
      return json({ confirmed: true, already_confirmed: true }, 200, headers);
    }
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
      email_confirm: true
    });
    if (updateError) {
      console.error("Manual email confirmation failed:", updateError.message);
      return json({ error: "Supabase не смог подтвердить Email: " + updateError.message }, 400, headers);
    }
    return json({ confirmed: true }, 200, headers);
  }

  if (body.action === "create_test_account") {
    const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10).toLowerCase();
    const email = `atlas-test-${suffix}@example.com`;
    const password = `Atlas-${crypto.randomUUID().replaceAll("-", "")}!`;
    const nickname = `Tester${suffix.slice(0, 8)}`;

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { nickname, account_type: "atlas_test" }
    });
    if (createError || !created.user) {
      console.error("Test account creation failed:", createError?.message || "No user returned");
      return json({ error: "Не удалось создать тестовый аккаунт: " + (createError?.message || "неизвестная ошибка") }, 400, headers);
    }

    const now = new Date().toISOString();
    const { error: profileError } = await admin.from("map_profiles").insert({
      user_id: created.user.id,
      nickname
    });
    if (profileError) {
      await admin.auth.admin.deleteUser(created.user.id);
      console.error("Test account profile creation failed:", profileError.message);
      return json({ error: "Не удалось создать профиль тестового аккаунта" }, 500, headers);
    }

    // Registration hooks may already have created a pending access request.
    // Upsert that row to approved instead of inserting a duplicate primary key.
    const { error: accessError } = await admin.from("map_access_requests").upsert({
      user_id: created.user.id,
      status: "approved",
      requested_at: now,
      reviewed_at: now,
      reviewed_by: owner.id
    }, { onConflict: "user_id" });
    if (accessError) {
      await admin.auth.admin.deleteUser(created.user.id);
      console.error("Test account access setup failed:", accessError.message);
      return json({ error: "Не удалось подготовить доступ тестового аккаунта" }, 500, headers);
    }

    return json({
      created: true,
      account: {
        email,
        password,
        nickname,
        user_id: created.user.id,
        email_confirmed: true,
        map_access: "approved"
      }
    }, 201, headers);
  }

  return json({ error: "Неизвестное действие" }, 400, headers);
});
