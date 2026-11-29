import { Capacitor, registerPlugin } from '@capacitor/core'

const NativeNotificationSettings = registerPlugin('ZunoNotificationSettings')

async function saveDeviceToken(supabase, userId, token) {
  if (!token || !userId) return
  const { error } = await supabase.from('push_devices').upsert({
    user_id: userId, token, platform: Capacitor.getPlatform(), updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,token' })
  if (error) throw error
}

async function requestNotificationPermission() {
  let nativeStatus = { notificationsEnabled: true, sdkInt: 0 }
  try { nativeStatus = await NativeNotificationSettings.getStatus() }
  catch (error) { console.warn('ZUNO: no se pudo consultar el estado nativo de notificaciones.', error) }

  // Android 13+ exige permiso runtime. Android 11/12 no tienen ese diálogo:
  // se comprueba el interruptor real de notificaciones y se abre su pantalla si está apagado.
  if (Number(nativeStatus.sdkInt) >= 33) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications')
      let localPermission = await LocalNotifications.checkPermissions()
      if (localPermission.display !== 'granted') {
        localPermission = await LocalNotifications.requestPermissions()
      }
    } catch (error) {
      console.warn('ZUNO: falló la solicitud nativa de notificaciones locales.', error)
    }

    try {
      const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
      let pushPermission = await FirebaseMessaging.checkPermissions()
      if (pushPermission.receive !== 'granted') {
        await FirebaseMessaging.requestPermissions()
      }
    } catch (error) {
      console.warn('ZUNO: falló la solicitud de permiso de Firebase Messaging.', error)
    }
  }

  try {
    nativeStatus = await NativeNotificationSettings.getStatus()
    if (!nativeStatus.notificationsEnabled) {
      console.info('ZUNO: las notificaciones están desactivadas; abriendo ajustes específicos de ZUNO.')
      await NativeNotificationSettings.openSettings()
    }
  } catch (error) {
    console.warn('ZUNO: no se pudo abrir la configuración de notificaciones.', error)
  }
  return nativeStatus.notificationsEnabled === true
}

export async function registerPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return null

  // Aunque las notificaciones estén apagadas en Ajustes, registramos el token.
  // Así queda listo para recibir mensajes en cuanto el usuario las habilite.
  await requestNotificationPermission()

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
