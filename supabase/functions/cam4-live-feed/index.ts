import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
})

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const authorization = req.headers.get('Authorization') || ''
    if (!authorization.startsWith('Bearer ')) return json({ error: 'Sesión requerida.' }, 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: 'Configuración interna incompleta.' }, 500)

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const token = authorization.slice('Bearer '.length)
    const { data: authData, error: authError } = await userClient.auth.getUser(token)
    if (authError || !authData?.user) return json({ error: 'Sesión no válida.' }, 401)

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: profile, error: profileError } = await adminClient
      .from('profiles')
      .select('username')
      .eq('id', authData.user.id)
      .maybeSingle()

    if (profileError || profile?.username !== 'manu.german') {
      return json({ error: 'Esta vista de prueba es privada.' }, 403)
    }

    const feedUrl = Deno.env.get('CAM4_FEED_URL')
    if (!feedUrl) return json({ configured: false, cams: [] })

    const parsedUrl = new URL(feedUrl)
    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'api.cam4pays.com') {
      return json({ error: 'La URL configurada no pertenece al API oficial de CAM4Pays.' }, 400)
    }

    const upstream = await fetch(parsedUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    })
    if (!upstream.ok) return json({ error: 'CAM4 respondió con estado ' + upstream.status + '.' }, 502)

    const payload = await upstream.json()
    const rawCams = Array.isArray(payload) ? payload : Array.isArray(payload?.cams) ? payload.cams : []
    const cams = rawCams.slice(0, 60).map((cam: Record<string, unknown>) => ({
      id: cam.id ?? null,
      nickname: typeof cam.nickname === 'string' ? cam.nickname.slice(0, 80) : '',
      age: Number.isFinite(Number(cam.age)) ? Number(cam.age) : null,
      country: typeof cam.country === 'string' ? cam.country.slice(0, 8) : '',
      viewers: Number.isFinite(Number(cam.viewers)) ? Number(cam.viewers) : null,
      thumb: typeof cam.thumb === 'string' ? cam.thumb : '',
      thumb_big: typeof cam.thumb_big === 'string' ? cam.thumb_big : '',
      profile_thumb: typeof cam.profile_thumb === 'string' ? cam.profile_thumb : '',
      link: typeof cam.link === 'string' ? cam.link : '',
    }))

    return json({ configured: true, cams, fetched_at: new Date().toISOString() })
  } catch (error) {
    console.error('cam4-live-feed:', error?.message || error)
    return json({ error: 'No se pudo consultar el feed de CAM4.' }, 500)
  }
})
