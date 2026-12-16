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

const safeHttpsUrl = (value: unknown) => {
  if (typeof value !== 'string') return ''
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : ''
  } catch {
    return ''
  }
}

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

    const whiteLabelUrl = Deno.env.get('CAM4_WHITELABEL_URL') || ''
    let whiteLabelOrigin = ''
    if (whiteLabelUrl) {
      try {
        const whiteLabel = new URL(whiteLabelUrl)
        if (whiteLabel.protocol === 'https:' && whiteLabel.hostname) whiteLabelOrigin = whiteLabel.origin
      } catch {
        return json({ error: 'CAM4_WHITELABEL_URL debe ser una URL HTTPS válida del dominio White Label aprobado.' }, 400)
      }
    }

    const parsedUrl = new URL(feedUrl)
    if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== 'api.cam4pays.com' ||
        !parsedUrl.pathname.startsWith('/api/v1/cams/online.')) {
      return json({ error: 'La URL configurada no corresponde al endpoint oficial de cámaras online de CAM4Pays.' }, 400)
    }

    const upstream = await fetch(parsedUrl.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    })
    if (!upstream.ok) return json({ error: 'CAM4 respondió con estado ' + upstream.status + '.' }, 502)

    const payload = await upstream.json()
    const rawCams = Array.isArray(payload) ? payload : Array.isArray(payload?.cams) ? payload.cams : []
    const cams = rawCams
      .filter((cam: Record<string, unknown>) => cam.private_room !== true && Number(cam.age) >= 18)
      .slice(0, 60)
      .map((cam: Record<string, unknown>) => ({
        id: cam.id ?? null,
        nickname: typeof cam.nickname === 'string' ? cam.nickname.slice(0, 80) : '',
        age: Number.isFinite(Number(cam.age)) ? Number(cam.age) : null,
        gender: typeof cam.gender === 'string' ? cam.gender.slice(0, 24) : '',
        country: typeof cam.country === 'string' ? cam.country.slice(0, 8) : '',
        viewers: Number.isFinite(Number(cam.viewers)) ? Number(cam.viewers) : null,
        thumb: safeHttpsUrl(cam.thumb),
        thumb_big: safeHttpsUrl(cam.thumb_big),
        profile_thumb: safeHttpsUrl(cam.profile_thumb),
        profile_thumb_sfw: safeHttpsUrl(cam.profile_thumb_sfw),
        languages: Array.isArray(cam.languages) ? cam.languages.filter((v): v is string => typeof v === 'string').slice(0, 8) : [],
        new_performer: cam.new_performer === true,
        link: safeHttpsUrl(cam.link),
        embed_url: whiteLabelOrigin && typeof cam.nickname === 'string' && cam.nickname
          ? `${whiteLabelOrigin}/es/embed/${encodeURIComponent(cam.nickname)}?noavs=1`
          : '',
      }))

    return json({ configured: true, cams, fetched_at: new Date().toISOString() })
  } catch (error) {
    console.error('cam4-live-feed:', error?.message || error)
    return json({ error: 'No se pudo consultar el feed de CAM4.' }, 500)
  }
})
