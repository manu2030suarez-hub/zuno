const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
function readDefaultKey(pluralName: string, legacyName: string): string | null {
  const plural = Deno.env.get(pluralName);
  if (plural) {
    try {
      const keys = JSON.parse(plural);
      if (typeof keys.default === "string" && keys.default) return keys.default;
    } catch { console.error("No se pudo interpretar " + pluralName + "."); }
  }
  return Deno.env.get(legacyName) || null;
}
async function rest(url: string, secret: string, path: string, init: RequestInit = {}) {
  return await fetch(url + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: secret,
      Authorization: "Bearer " + secret,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}
function isBotOnline(botId: string, frequency: number, now = Date.now()): boolean {
  const percent = Math.max(0, Math.min(100, Number(frequency ?? 70)));
  if (percent <= 0) return false;
  if (percent >= 100) return true;
  const slot = Math.floor(now / 900000);
  let hash = 2166136261;
  const seed = String(botId) + ":" + String(slot);
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 100 < percent;
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);
  try {
    const authorization = req.headers.get("Authorization") || "";
    const suppliedSecret = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    const workerSecret = Deno.env.get("BOT_REPLY_WORKER_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = readDefaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
    if (!workerSecret || !supabaseUrl || !serviceKey) {
      console.error("Falta configurar BOT_REPLY_WORKER_SECRET o las credenciales de Supabase.");
      return json({ error: "El trabajador de respuestas no está configurado." }, 503);
    }
    if (!suppliedSecret || suppliedSecret !== workerSecret) return json({ error: "Acceso interno no autorizado." }, 401);

    const claim = await rest(supabaseUrl, serviceKey, "rpc/claim_zuno_bot_reply_job", {
      method: "POST",
      body: "{}",
    });
    if (!claim.ok) {
      console.error("No se pudo reclamar un trabajo:", claim.status, (await claim.text()).slice(0, 500));
      return json({ error: "No se pudo consultar la cola." }, 502);
    }
    const claimed = await claim.json();
    const job = Array.isArray(claimed) ? claimed[0] : claimed;
    if (!job?.id) return json({ processed: false, reason: "empty_queue" });

    const botResponse = await rest(
      supabaseUrl,
      serviceKey,
      "zuno_bots?select=id,is_active,online_frequency&id=eq." + encodeURIComponent(job.bot_id) + "&limit=1",
    );
    if (!botResponse.ok) throw new Error("No se pudo consultar el estado del bot.");
    const bots = await botResponse.json();
    const bot = bots?.[0];
    if (!bot || bot.is_active !== true) {
      await rest(supabaseUrl, serviceKey, "zuno_bot_reply_jobs?id=eq." + encodeURIComponent(job.id), {
        method: "PATCH",
        body: JSON.stringify({ status: "failed", locked_at: null }),
      });
      return json({ processed: false, reason: "bot_unavailable" });
    }

    if (!isBotOnline(String(bot.id), Number(bot.online_frequency ?? 70))) {
      await rest(supabaseUrl, serviceKey, "zuno_bot_reply_jobs?id=eq." + encodeURIComponent(job.id), {
        method: "PATCH",
        body: JSON.stringify({
          status: "pending",
          locked_at: null,
          typing_started_at: null,
          run_after: new Date(Date.now() + 60000).toISOString(),
          attempts: Math.max(0, Number(job.attempts || 1) - 1),
        }),
      });
      return json({ processed: false, reason: "bot_offline" });
    }

    const replyResponse = await fetch(supabaseUrl + "/functions/v1/zuno-bot-reply", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: "Bearer " + workerSecret,
      },
      body: JSON.stringify({ job_id: job.id }),
    });
    const responseText = await replyResponse.text();
    if (!replyResponse.ok) {
      const attempts = Number(job.attempts || 1);
      await rest(supabaseUrl, serviceKey, "zuno_bot_reply_jobs?id=eq." + encodeURIComponent(job.id), {
        method: "PATCH",
        body: JSON.stringify({
          status: attempts >= 8 ? "failed" : "pending",
          locked_at: null,
          typing_started_at: null,
          run_after: new Date(Date.now() + 120000).toISOString(),
        }),
      });
      console.error("La función de respuesta falló:", replyResponse.status, responseText.slice(0, 700));
      return json({ processed: false, error: "La respuesta del bot no pudo completarse." }, 502);
    }
    return json({ processed: true, job_id: job.id, result: responseText ? JSON.parse(responseText) : null });
  } catch (error) {
    console.error("Error en zuno-bot-reply-worker:", error);
    return json({ error: error instanceof Error ? error.message : "Error interno del trabajador." }, 500);
  }
});
