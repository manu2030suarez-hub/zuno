import { Capacitor } from '@capacitor/core'

async function saveDeviceToken(supabase, userId, token) {
  if (!token || !userId) return
  const { error } = await supabase.from('push_devices').upsert({
    user_id: userId, token, platform: Capacitor.getPlatform(), updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,token' })
  if (error) throw error
}

export async function registerPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return null
  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
  const { IncomingCallKit } = await import('@capgo/capacitor-incoming-call-kit')
  const currentPermission = await FirebaseMessaging.checkPermissions()
  const permission = currentPermission.receive === 'granted' ? currentPermission : await FirebaseMessaging.requestPermissions()
  if (permission.receive !== 'granted') return null

  await FirebaseMessaging.createChannel({ id: 'zuno_default', name: 'Notificaciones de ZUNO', description: 'Avisos y actividad de ZUNO', importance: 4, sound: 'default' })
  await FirebaseMessaging.createChannel({ id: 'zuno_calls', name: 'Llamadas entrantes', description: 'Llamadas de voz y videollamadas', importance: 5, sound: 'default' })
  try {
    await IncomingCallKit.requestPermissions()
    await IncomingCallKit.requestFullScreenIntentPermission()
  } catch (error) { console.warn('ZUNO: no se pudo verificar el permiso de pantalla completa.', error) }

  const tokenListener = await FirebaseMessaging.addListener('tokenReceived', async event => {
    try { await saveDeviceToken(supabase, userId, event.token) }
    catch (error) { console.error('ZUNO: no se pudo actualizar el token push.', error) }
  })
  const notificationListener = await FirebaseMessaging.addListener('notificationReceived', async event => {
    const data = event.notification?.data || event.data || {}
    if (data.notification_type === 'incoming_call' && data.call_id) {
      try {
        await IncomingCallKit.showIncomingCall({
          callId: String(data.call_id), callerName: String(data.caller_name || 'Alguien te está llamando'),
          appName: 'ZUNO', hasVideo: data.call_type === 'video', timeoutMs: 45000,
          extra: { callId: String(data.call_id), callType: String(data.call_type || 'audio') },
          android: { channelId: 'zuno_calls', channelName: 'Llamadas entrantes', showFullScreen: true, isHighPriority: true }
        })
      } catch (error) { console.error('ZUNO: no se pudo mostrar la llamada entrante.', error) }
      return
    }
    const title = event.notification?.title || 'ZUNO'
    const body = event.notification?.body || 'Tenés una nueva notificación.'
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications')
      await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Date.now() % 2147483647), title, body, channelId: 'zuno_default', extra: data }] })
    } catch (error) { console.warn('ZUNO: no se pudo mostrar la notificación en primer plano.', error) }
  })

  const acceptedListener = await IncomingCallKit.addListener('callAccepted', async ({ call }) => {
    window.dispatchEvent(new CustomEvent('zuno-native-call-accepted', { detail: call }))
  })
  const declinedListener = await IncomingCallKit.addListener('callDeclined', async ({ call }) => {
    const callId = call?.callId || call?.extra?.callId
    if (callId) await supabase.from('call_sessions').update({ status: 'rejected', ended_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', callId).eq('callee_id', userId).eq('status', 'ringing')
  })
  const endedListener = await IncomingCallKit.addListener('callEnded', async ({ call }) => {
    const callId = call?.callId || call?.extra?.callId
    if (callId) await supabase.from('call_sessions').update({ status: 'ended', ended_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', callId).eq('callee_id', userId).eq('status', 'ringing')
  })

  try {
    const result = await FirebaseMessaging.getToken()
    await saveDeviceToken(supabase, userId, result.token)
  } catch (error) {
    await tokenListener.remove(); await notificationListener.remove()
    await acceptedListener.remove(); await declinedListener.remove(); await endedListener.remove()
    throw error
  }
  return async () => {
    await tokenListener.remove(); await notificationListener.remove()
    await acceptedListener.remove(); await declinedListener.remove(); await endedListener.remove()
  }
}

export async function unregisterPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return
  try {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
    const result = await FirebaseMessaging.getToken()
    if (result.token) await supabase.from('push_devices').delete().eq('user_id', userId).eq('token', result.token)
    await FirebaseMessaging.deleteToken()
  } catch (error) { console.warn('ZUNO: no se pudo cerrar el registro de notificaciones.', error) }
}
