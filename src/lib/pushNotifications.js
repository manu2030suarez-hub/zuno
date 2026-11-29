import { Capacitor, registerPlugin } from '@capacitor/core'

const NativeNotificationSettings = registerPlugin('ZunoNotificationSettings')

async function saveDeviceToken(supabase, userId, token) {
  if (!token || !userId) throw new Error('Firebase no devolvió un token válido.')
  const { error } = await supabase.from('push_devices').upsert({
    user_id: userId, token, platform: Capacitor.getPlatform(), updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,token' })
  if (error) throw new Error('Supabase rechazó el registro del dispositivo: ' + error.message)
}

async function requestNotificationPermission() {
  let nativeStatus
  try {
    nativeStatus = await NativeNotificationSettings.getStatus()
  } catch (error) {
    console.error('ZUNO: no se pudo consultar el estado nativo de notificaciones.', error)
    throw new Error('No se pudo consultar el permiso de notificaciones de Android: ' + (error?.message || error))
  }

  if (Number(nativeStatus.sdkInt) >= 33) {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
    const permission = await FirebaseMessaging.checkPermissions()
    if (permission.receive !== 'granted') {
      const requested = await FirebaseMessaging.requestPermissions()
      if (requested.receive !== 'granted') {
        throw new Error('No se concedió el permiso de notificaciones.')
      }
    }
  }

  nativeStatus = await NativeNotificationSettings.getStatus()
  if (!nativeStatus.notificationsEnabled) {
    await NativeNotificationSettings.openSettings()
  }
  return nativeStatus.notificationsEnabled === true
}

export async function registerPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return null

  await requestNotificationPermission()

  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')

  // El registro principal de Firebase se completa antes de inicializar
  // cualquier complemento opcional de llamadas.
  await FirebaseMessaging.createChannel({
    id: 'zuno_alerts_v2',
    name: 'Notificaciones de ZUNO',
    description: 'Mensajes, avisos y actividad de ZUNO',
    importance: 4,
    sound: 'default'
  })

  const tokenListener = await FirebaseMessaging.addListener('tokenReceived', async event => {
    try { await saveDeviceToken(supabase, userId, event.token) }
    catch (error) {
      console.error('ZUNO: no se pudo actualizar el token push.', error)
      window.dispatchEvent(new CustomEvent('zuno-push-error', { detail: { message: error.message } }))
    }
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
      await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Date.now() % 2147483647), title, body, channelId: 'zuno_alerts_v2', extra: data }] })
    } catch (error) {
      console.error('ZUNO: no se pudo mostrar la notificación en primer plano.', error)
      window.dispatchEvent(new CustomEvent('zuno-push-error', { detail: { message: error.message || String(error) } }))
    }
  })

  try {
    const result = await FirebaseMessaging.getToken()
    await saveDeviceToken(supabase, userId, result?.token)
  } catch (error) {
    await tokenListener.remove()
    await notificationListener.remove()
    throw error
  }

  // Las llamadas son complementarias: nunca deben bloquear el registro push.
  let phoneCallPlugin = null
  let callDataListener = null
  try {
    const { PhoneCallPushNotification } = await import('@anuradev/capacitor-phone-call-push-notification')
    phoneCallPlugin = PhoneCallPushNotification
    await phoneCallPlugin.register({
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
    callDataListener = await phoneCallPlugin.addListener('onNewData', ({ data }) => {
      if (data?.type === 'incoming') window.dispatchEvent(new CustomEvent('zuno-native-call-received', { detail: data }))
    })
    const action = await phoneCallPlugin.getData()
    if (action?.callId && action?.response) {
      window.dispatchEvent(new CustomEvent('zuno-native-call-action', { detail: action }))
    }
  } catch (error) {
    console.error('ZUNO: el complemento de llamadas falló, pero las notificaciones push quedaron registradas.', error)
  }

  return async () => {
    await tokenListener.remove()
    await notificationListener.remove()
    await callDataListener?.remove()
  }
}

export async function unregisterPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return
  try {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
    const result = await FirebaseMessaging.getToken()
    if (result.token) await supabase.from('push_devices').delete().eq('user_id', userId).eq('token', result.token)
    await FirebaseMessaging.deleteToken()
    try {
      const { PhoneCallPushNotification } = await import('@anuradev/capacitor-phone-call-push-notification')
      await PhoneCallPushNotification.unregister()
    } catch (error) {
      console.warn('ZUNO: no se pudo cerrar el complemento de llamadas.', error)
    }
  } catch (error) { console.warn('ZUNO: no se pudo cerrar el registro de notificaciones.', error) }
}
