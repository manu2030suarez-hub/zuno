import { createClient } from "npm:@supabase/supabase-js@2";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "npm:@aws-sdk/client-s3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

// A tiny, transparent 1x1 PNG used only for this connectivity check.
const TEST_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Método no permitido." });
  }

  try {
    const authorization = request.headers.get("Authorization") || "";
    const accessToken = authorization.replace(/^Bearer\s+/i, "").trim();
    if (!accessToken) {
      return jsonResponse(401, { error: "Iniciá sesión para ejecutar la prueba." });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) {
      return jsonResponse(503, { error: "Falta la configuración de autenticación de Supabase." });
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(accessToken);
    if (authError || !authData.user) {
      return jsonResponse(401, { error: "La sesión no es válida." });
    }

    const accessKeyId = Deno.env.get("TIGRIS_ACCESS_KEY_ID");
    const secretAccessKey = Deno.env.get("TIGRIS_SECRET_ACCESS_KEY");
    const endpoint = Deno.env.get("TIGRIS_ENDPOINT")?.replace(/\/+$/, "");
    const bucket = Deno.env.get("TIGRIS_BUCKET");
    if (!accessKeyId || !secretAccessKey || !endpoint || !bucket) {
      return jsonResponse(503, { error: "Faltan secretos de conexión de Tigris." });
    }

    const s3 = new S3Client({
      region: "auto",
      endpoint,
      forcePathStyle: false,
      credentials: { accessKeyId, secretAccessKey },
    });

    const key = `diagnostics/connectivity-${crypto.randomUUID()}.png`;
    const pngBytes = Uint8Array.from(atob(TEST_PNG_BASE64), (char) => char.charCodeAt(0));
    let uploaded = false;
    let downloaded = false;
    let deleted = false;
    let cleanupError = false;

    try {
      await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: pngBytes,
        ContentType: "image/png",
      }));
      uploaded = true;

      const result = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const downloadedBytes = result.Body
        ? await result.Body.transformToByteArray()
        : new Uint8Array();
      downloaded =
        result.ContentType === "image/png" &&
        downloadedBytes.length === pngBytes.length &&
        downloadedBytes.every((value, index) => value === pngBytes[index]);

      if (!downloaded) {
        throw new Error("La imagen recuperada no coincide con la imagen de prueba.");
      }
    } finally {
      if (uploaded) {
        try {
          await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
          deleted = true;
        } catch (error) {
          cleanupError = true;
          console.error("zuno-tigris-test cleanup failed:", error);
        }
      }
    }

    if (!uploaded || !downloaded || !deleted || cleanupError) {
      return jsonResponse(502, {
        ok: false,
        uploaded,
        downloaded,
        deleted,
        error: "La prueba de almacenamiento no se completó correctamente.",
      });
    }

    return jsonResponse(200, {
      ok: true,
      provider: "tigris",
      bucket,
      uploaded,
      downloaded,
      deleted,
      message: "La imagen de prueba se subió, se recuperó correctamente y se eliminó.",
    });
  } catch (error) {
    console.error("zuno-tigris-test:", error);
    return jsonResponse(502, {
      ok: false,
      error: "No se pudo completar la prueba de conexión con Tigris. Revisá los secretos y permisos.",
    });
  }
});
