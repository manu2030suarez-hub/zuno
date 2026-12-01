import { createClient } from "npm:@supabase/supabase-js@2";
import { AccessToken } from "npm:livekit-server-sdk@2.20.1";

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
    const authorization = request.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!accessToken) return jsonResponse(401, { error: "Iniciá sesión para continuar." });

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const livekitUrl = Deno.env.get("LIVEKIT_URL");
    const livekitApiKey = Deno.env.get("LIVEKIT_API_KEY");
    const livekitApiSecret = Deno.env.get("LIVEKIT_API_SECRET");
    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse(500, { error: "La función no está configurada correctamente." });
    }
    if (!livekitUrl || !livekitApiKey || !livekitApiSecret) {
      return jsonResponse(503, { error: "LiveKit todavía no está configurado en ZUNO." });
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data: userData, error: authError } = await supabase.auth.getUser(accessToken);
    const user = userData?.user;
    if (authError || !user) return jsonResponse(401, { error: "La sesión no es válida. Volvé a iniciar sesión." });

    let body: { streamId?: unknown; role?: unknown; inviteId?: unknown };
    try { body = await request.json(); } catch { return jsonResponse(400, { error: "Solicitud inválida." }); }
    const streamId = typeof body.streamId === "string" ? body.streamId : "";
    const role = body.role;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(streamId)) {
      return jsonResponse(400, { error: "Transmisión inválida." });
    }
    if (role !== "host" && role !== "viewer" && role !== "guest") return jsonResponse(400, { error: "Rol de transmisión inválido." });

    const { data: stream, error: streamError } = await supabase
      .from("zuno_live_streams")
      .select("id,host_id,status,provider,room_name")
      .eq("id", streamId)
      .maybeSingle();
    if (streamError || !stream) return jsonResponse(404, { error: "La transmisión no existe o ya no está disponible." });
    if (stream.provider !== "livekit" || !stream.room_name) {
      return jsonResponse(409, { error: "La transmisión todavía no está preparada para LiveKit." });
    }
    if (stream.status !== "live") return jsonResponse(409, { error: "Esta transmisión ya finalizó." });
    if (role === "host" && stream.host_id !== user.id) {
      return jsonResponse(403, { error: "Solo quien inició este Live puede transmitir." });
    }

    if (role === "guest") {
      const inviteId = typeof body.inviteId === "string" ? body.inviteId : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(inviteId)) {
        return jsonResponse(400, { error: "Invitación inválida." });
      }
      const { data: invite, error: inviteError } = await supabase
        .from("zuno_live_guest_invites")
        .select("id,stream_id,host_id,guest_id,status")
        .eq("id", inviteId).eq("stream_id", streamId).eq("host_id", stream.host_id)
        .eq("guest_id", user.id).eq("status", "accepted").maybeSingle();
      if (inviteError || !invite) return jsonResponse(403, { error: "Necesitás aceptar la invitación del anfitrión para participar." });
    }

    const token = new AccessToken(livekitApiKey, livekitApiSecret, {
      identity: `u_${user.id}`,
      name: `ZUNO ${user.id.slice(0, 8)}`,
      ttl: 600,
    });
    token.addGrant({
      roomJoin: true,
      room: stream.room_name,
      canPublish: role === "host" || role === "guest",
      canSubscribe: true,
      canPublishData: false,
    });
    const participantToken = await token.toJwt();
    return jsonResponse(200, {
      server_url: livekitUrl,
      participant_token: participantToken,
      role,
      expires_in: 600,
    });
  } catch (error) {
    console.error("zuno-live-token:", error);
    return jsonResponse(500, { error: "No se pudo preparar la conexión del Live." });
  }
});
