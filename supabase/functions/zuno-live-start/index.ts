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

  let roomName = "";
  let roomCreated = false;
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

    let body: { title?: unknown };
    try { body = await request.json(); } catch { return jsonResponse(400, { error: "Solicitud inválida." }); }
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 100) : "";
    if (!title) return jsonResponse(400, { error: "Escribí un título para tu Live." });

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: existing, error: existingError } = await admin
      .from("zuno_live_streams")
      .select("id")
      .eq("host_id", user.id)
      .eq("status", "live")
      .limit(1)
      .maybeSingle();
    if (existingError) {
      console.error("zuno-live-start existing stream:", existingError);
      return jsonResponse(500, { error: "No se pudo comprobar si ya tenés un Live activo." });
    }
    if (existing) return jsonResponse(409, { error: "Ya tenés un Live activo. Finalizalo antes de iniciar otro." });

    roomName = `zuno_${crypto.randomUUID().replaceAll("-", "")}`;
    const roomService = new RoomServiceClient(livekitHttpUrl(livekitUrl), livekitApiKey, livekitApiSecret);
    await roomService.createRoom({
      name: roomName,
      emptyTimeout: 60,
      maxParticipants: 100,
    });
    roomCreated = true;

    const { data: stream, error: insertError } = await admin
      .from("zuno_live_streams")
      .insert({
        host_id: user.id,
        title,
        status: "live",
        provider: "livekit",
        room_name: roomName,
      })
      .select("id,title,started_at")
      .single();
    if (insertError || !stream) {
      console.error("zuno-live-start insert:", insertError);
      try { await roomService.deleteRoom(roomName); } catch (cleanupError) { console.error("zuno-live-start cleanup:", cleanupError); }
      roomCreated = false;
      return jsonResponse(500, { error: "No se pudo publicar tu Live. Intentá nuevamente." });
    }

    return jsonResponse(200, { stream_id: stream.id, title: stream.title, started_at: stream.started_at });
  } catch (error) {
    console.error("zuno-live-start:", error);
    if (roomCreated && roomName) {
      try {
        const url = Deno.env.get("LIVEKIT_URL") || "";
        const key = Deno.env.get("LIVEKIT_API_KEY") || "";
        const secret = Deno.env.get("LIVEKIT_API_SECRET") || "";
        if (url && key && secret) await new RoomServiceClient(livekitHttpUrl(url), key, secret).deleteRoom(roomName);
      } catch (cleanupError) { console.error("zuno-live-start cleanup:", cleanupError); }
    }
    return jsonResponse(500, { error: "No se pudo iniciar el Live. Revisá tu conexión e intentá nuevamente." });
  }
});
