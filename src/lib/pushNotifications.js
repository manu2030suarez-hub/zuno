import { Capacitor } from '@capacitor/core'

async function saveDeviceToken(supabase, userId, token) {
  if (!token || !userId) return
  const { error } = await supabase.from('push_devices').upsert({
    user_id: userId, token, platform: Capacitor.getPlatform(), updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,token' })
  if (error) throw error
}

async function requestNotificationPermission() {
  // LocalNotifications usa la API nativa POST_NOTIFICATIONS de Android 13+.
  // FirebaseMessaging se consulta después para confirmar el permiso de FCM.
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  let localPermission = await LocalNotifications.checkPermissions()
  if (localPermission.display !== 'granted') {
    localPermission = await LocalNotifications.requestPermissions()
  }
  if (localPermission.display !== 'granted') {
    console.warn('ZUNO: Android no concedió el permiso de notificaciones.')
    return false
  }

  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
  let pushPermission = await FirebaseMessaging.checkPermissions()
  if (pushPermission.receive !== 'granted') {
    pushPermission = await FirebaseMessaging.requestPermissions()
  }
  if (pushPermission.receive !== 'granted') {
    console.warn('ZUNO: Firebase Messaging no tiene permiso para recibir notificaciones.')
    return false
  }
  return true
}

export async function registerPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return null

  const allowed = await requestNotificationPermission()
  if (!allowed) return null

  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
  const { PhoneCallPushNotification } = await import('@anuradev/capacitor-phone-call-push-notification')

  await FirebaseMessaging.createChannel({
    id: 'zuno_default',
    name: 'Notificaciones de ZUNO',
    description: 'Mensajes, avisos y actividad de ZUNO',
    importance: 4,
    sound: 'default'
  })

  await PhoneCallPushNotification.register({
    channelName: 'ZUNO - Llamadas',
    channelDescription: 'Llamadas entrantes de ZUNO',
    typeKey: 'type',
    incomingSessionTypeValue: 'incoming',
    callingNameKey: 'from_name',
    callingNumberKey: 'from_number',
    answerButtonText: 'Aceptar',
    declineButtonText: 'Rechazar',
    color: '#17112B',
    answerButtonColor: '#20A66A',
    declineButtonColor: '#D94A55'
  })

  const tokenListener = await FirebaseMessaging.addListener('tokenReceived', async event => {
    try { await saveDeviceToken(supabase, userId, event.token) }
    catch (error) { console.error('ZUNO: no se pudo actualizar el token push.', error) }
  })
  const notificationListener = await FirebaseMessaging.addListener('notificationReceived', async event => {
    const data = event.notification?.data || event.data || {}
    if (data.notification_type === 'incoming_call') {
      window.dispatchEvent(new CustomEvent('zuno-native-call-received', { detail: data }))
      return
    }
    const title = event.notification?.title || 'ZUNO'
    const body = event.notification?.body || 'Tenés una nueva notificación.'
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications')
      await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Date.now() % 2147483647), title, body, channelId: 'zuno_default', extra: data }] })
    } catch (error) { console.warn('ZUNO: no se pudo mostrar la notificación en primer plano.', error) }
  })
  const callDataListener = await PhoneCallPushNotification.addListener('onNewData', ({ data }) => {
    if (data?.type === 'incoming') window.dispatchEvent(new CustomEvent('zuno-native-call-received', { detail: data }))
  })

  try {
    const result = await FirebaseMessaging.getToken()
    await saveDeviceToken(supabase, userId, result.token)
    const action = await PhoneCallPushNotification.getData()
    if (action?.callId && action?.response) {
      window.dispatchEvent(new CustomEvent('zuno-native-call-action', { detail: action }))
    }
  } catch (error) {
    await tokenListener.remove()
    await notificationListener.remove()
    await callDataListener.remove()
    throw error
  }
  return async () => {
    await tokenListener.remove()
    await notificationListener.remove()
    await callDataListener.remove()
  }
}

export async function unregisterPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return
  try {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
    const { PhoneCallPushNotification } = await import('@anuradev/capacitor-phone-call-push-notification')
    const result = await FirebaseMessaging.getToken()
    if (result.token) await supabase.from('push_devices').delete().eq('user_id', userId).eq('token', result.token)
    await PhoneCallPushNotification.unregister()
    await FirebaseMessaging.deleteToken()
  } catch (error) { console.warn('ZUNO: no se pudo cerrar el registro de notificaciones.', error) }
}
