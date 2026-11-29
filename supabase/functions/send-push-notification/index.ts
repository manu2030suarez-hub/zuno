import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function base64Url(value: Uint8Array | string) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function pemToArrayBuffer(pem: string) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

async function getFirebaseAccessToken(serviceAccount: any) {
  const now = Math.floor(Date.now() / 1000)
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64Url(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))
  const unsigned = header + '.' + claims
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = new Uint8Array(await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned),
  ))
  const assertion = unsigned + '.' + base64Url(signature)
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  })
  const result = await response.json()
  if (!response.ok || !result.access_token) {
    throw new Error(result.error_description || result.error || 'No se pudo autenticar con Firebase.')
  }
  return result.access_token as string
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })

  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const webhookSecret = Deno.env.get('ZUNO_PUSH_WEBHOOK_SECRET')
  const receivedSecret = request.headers.get('x-zuno-push-secret')

  if (!serviceRoleKey) {
    console.error('ZUNO push auth check: SUPABASE_SERVICE_ROLE_KEY is missing.')
    return new Response('Server configuration error: missing Supabase service role key.', { status: 500, headers: corsHeaders })
  }
  if (!webhookSecret) {
    console.error('ZUNO push auth check: ZUNO_PUSH_WEBHOOK_SECRET is missing.')
    return new Response('Server configuration error: missing webhook secret.', { status: 500, headers: corsHeaders })
  }
  if (receivedSecret !== webhookSecret) {
    console.error('ZUNO push auth check: webhook secret header does not match the configured secret.')
    return new Response('Unauthorized: webhook secret mismatch.', { status: 401, headers: corsHeaders })
  }

  try {
    const payload = await request.json()
    const notification = payload?.record
    if (!notification?.recipient_id || !notification?.title || !notification?.body) {
      return new Response(JSON.stringify({ ignored: true, reason: 'No notification record' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const projectId = Deno.env.get('FIREBASE_PROJECT_ID') || 'zuno-ab1c2'
    const serviceAccountRaw = Deno.env.get('FIREBASE_SERVICE_ACCOUNT')
    if (!serviceAccountRaw) throw new Error('Falta configurar FIREBASE_SERVICE_ACCOUNT en Supabase Secrets.')
    const serviceAccount = JSON.parse(serviceAccountRaw)
    if (serviceAccount.project_id !== projectId) throw new Error('La cuenta de servicio no corresponde al proyecto Firebase de ZUNO.')

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    if (!supabaseUrl) throw new Error('Falta SUPABASE_URL.')
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: devices, error } = await supabase
      .from('push_devices')
      .select('id,token')
      .eq('user_id', notification.recipient_id)
    if (error) throw error
    if (!devices?.length) {
      return new Response(JSON.stringify({ sent: 0, reason: 'No registered devices' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const accessToken = await getFirebaseAccessToken(serviceAccount)
    const results = await Promise.all(devices.map(async (device: { id: string; token: string }) => {
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: device.token,
            ...(notification.notification_type === 'incoming_call' ? {} : {
              notification: { title: notification.title, body: notification.body },
            }),
            data: {
              notification_id: String(notification.id || ''),
              notification_type: String(notification.notification_type || ''),
              title: String(notification.title || 'ZUNO'),
              body: String(notification.body || 'Tenés una nueva notificación.'),
              call_id: String(notification.notification_type === 'incoming_call' ? (notification.entity_id || '') : ''),
              call_type: String(notification.metadata?.call_type || 'audio'),
              caller_name: String(notification.metadata?.caller_name || 'Alguien'),
              ...(notification.notification_type === 'incoming_call' ? {
                type: 'incoming',
                from_name: String(notification.metadata?.caller_name || 'Alguien'),
                from_number: String(notification.metadata?.call_type === 'video' ? 'Videollamada' : 'Llamada de voz'),
                'call-id': String(notification.entity_id || ''),
              } : {}),
            },
            android: {
              priority: 'HIGH',
              ...(notification.notification_type === 'incoming_call' ? {} : {
                notification: { channel_id: 'zuno_alerts_v2' },
              }),
            },
          },
        }),
      })
      if (!response.ok) {
        const details = await response.text()
        console.error('ZUNO FCM rejected device:', JSON.stringify({
          device_id: device.id,
          status: response.status,
          details: details.slice(0, 1000),
        }))
        if (response.status === 404 || details.includes('UNREGISTERED')) {
          await supabase.from('push_devices').delete().eq('id', device.id)
        }
        return { ok: false, status: response.status, details: details.slice(0, 1000) }
      }
      const accepted = await response.json()
      console.log('ZUNO FCM accepted device:', JSON.stringify({
        device_id: device.id,
        message_name: accepted.name || null,
      }))
      return { ok: true, message_name: accepted.name || null }
    }))

    const sent = results.filter(result => result.ok).length
    return new Response(JSON.stringify({ sent, total: devices.length, results }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    console.error('ZUNO push delivery error:', error)
    return new Response(JSON.stringify({ error: error?.message || 'Push delivery failed' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
