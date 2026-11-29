import { createClient } from "npm:@supabase/supabase-js@2";
import { RoomServiceClient } from "npm:livekit-server-sdk@2.20.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function livekitHttpUrl(url: string) {
  return url.replace(/^wss:/i, "https:").replace(/^ws:/i, "http:");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse(405, { error: "Método no permitido." });

  try {
    const accessToken = (request.headers.get("Authorization") || "").replace(/^Bearer\\s+/i, "").trim();
    if (!accessToken) return jsonResponse(401, { error: "Iniciá sesión para continuar." });

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const livekitUrl = Deno.env.get("LIVEKIT_URL");
    const livekitApiKey = Deno.env.get("LIVEKIT_API_KEY");
    const livekitApiSecret = Deno.env.get("LIVEKIT_API_SECRET");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !livekitUrl || !livekitApiKey || !livekitApiSecret) {
      return jsonResponse(503, { error: "El servicio de transmisiones todavía no está configurado." });
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    const user = authData?.user;
    if (authError || !user) return jsonResponse(401, { error: "La sesión no es válida. Volvé a iniciar sesión." });

    let body: { streamId?: unknown };
    try { body = await request.json(); } catch { return jsonResponse(400, { error: "Solicitud inválida." }); }
    const streamId = typeof body.streamId === "string" ? body.streamId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(streamId)) {
      return jsonResponse(400, { error: "Transmisión inválida." });
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: stream, error: streamError } = await admin
      .from("zuno_live_streams")
      .select("id,host_id,status,room_name")
      .eq("id", streamId)
      .maybeSingle();
    if (streamError) {
      console.error("zuno-live-end lookup:", streamError);
      return jsonResponse(500, { error: "No se pudo consultar la transmisión." });
    }
    if (!stream) return jsonResponse(404, { error: "El Live no existe." });
    if (stream.host_id !== user.id) return jsonResponse(403, { error: "Solo quien inició este Live puede finalizarlo." });
    if (stream.status === "ended") return jsonResponse(200, { ended: true, already_ended: true });

    const { error: updateError } = await admin
      .from("zuno_live_streams")
      .update({ status: "ended", ended_at: new Date().toISOString() })
      .eq("id", streamId)
      .eq("host_id", user.id)
      .eq("status", "live");
    if (updateError) {
      console.error("zuno-live-end update:", updateError);
      return jsonResponse(500, { error: "No se pudo finalizar el Live." });
    }

    if (stream.room_name) {
      try {
        const roomService = new RoomServiceClient(livekitHttpUrl(livekitUrl), livekitApiKey, livekitApiSecret);
        await roomService.deleteRoom(stream.room_name);
      } catch (roomError) {
        // The database is already marked ended; a missing room must not block the user's end action.
        console.warn("zuno-live-end room cleanup:", roomError);
      }
    }

    return jsonResponse(200, { ended: true });
  } catch (error) {
    console.error("zuno-live-end:", error);
    return jsonResponse(500, { error: "No se pudo finalizar el Live. Intentá nuevamente." });
  }
});
