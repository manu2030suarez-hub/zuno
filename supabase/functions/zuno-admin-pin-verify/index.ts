// Build refresh: correct Bearer token and numeric PIN parsing.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse(405, { error: "Método no permitido." });
  try {
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return jsonResponse(401, { error: "Iniciá sesión nuevamente." });
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const expectedPin = Deno.env.get("ZUNO_ADMIN_PIN");
    if (!url || !anonKey || !serviceKey || !expectedPin) {
      return jsonResponse(503, { error: "La verificación segura del PIN todavía no está configurada." });
    }
    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return jsonResponse(401, { error: "La sesión no es válida." });
    // zuno_is_admin() is the source of truth. It includes both the primary
    // owner and accounts explicitly granted access in public.admin_users.
    // Do not hard-code the primary owner's username here: delegated admins
    // must also be able to pass the PIN gate.
    const { data: isAdmin, error: adminError } = await userClient.rpc("zuno_is_admin");
    if (adminError) {
      console.error("zuno_is_admin RPC failed:", adminError);
      return jsonResponse(500, { error: "No se pudo comprobar tu permiso administrativo. Revisá la configuración de acceso." });
    }
    if (isAdmin !== true) {
      return jsonResponse(403, { error: "Esta cuenta todavía no tiene autorización de administrador." });
    }
    let body: { pin?: unknown };
    try { body = await request.json(); } catch { return jsonResponse(400, { error: "Solicitud inválida." }); }
    const pin = typeof body.pin === "string" ? body.pin : "";
    if (!/^\d{4,12}$/.test(pin)) return jsonResponse(400, { error: "Ingresá el PIN de administración." });

    const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: attempt, error: attemptError } = await service.rpc("zuno_admin_pin_attempt", { p_user_id: user.id, p_success: false });
    if (attemptError) return jsonResponse(500, { error: "No se pudo validar el intento de acceso." });
    if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
      return jsonResponse(429, { error: "Demasiados intentos. Probá nuevamente más tarde." });
    }
    if (pin !== expectedPin) {
      return jsonResponse(401, { error: attempt?.remaining_attempts > 0 ? `PIN incorrecto. Te quedan ${attempt.remaining_attempts} intentos.` : "PIN incorrecto. Acceso bloqueado temporalmente." });
    }
    const { error: resetError } = await service.rpc("zuno_admin_pin_attempt", { p_user_id: user.id, p_success: true });
    if (resetError) return jsonResponse(500, { error: "No se pudo completar la verificación." });
    return jsonResponse(200, { verified: true });
  } catch (error) {
    console.error("zuno-admin-pin-verify:", error);
    return jsonResponse(500, { error: "No se pudo verificar el PIN." });
  }
});
