import { Capacitor } from '@capacitor/core'

async function saveDeviceToken(supabase, userId, token) {
  if (!token || !userId) return
  const { error } = await supabase.from('push_devices').upsert({
    user_id: userId,
    token,
    platform: Capacitor.getPlatform(),
    updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,token' })
  if (error) throw error
}

export async function registerPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return null

  const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
  const currentPermission = await FirebaseMessaging.checkPermissions()
  const permission = currentPermission.receive === 'granted'
    ? currentPermission
    : await FirebaseMessaging.requestPermissions()

  if (permission.receive !== 'granted') {
    console.info('ZUNO: el usuario no habilitó las notificaciones del dispositivo.')
    return null
  }

  await FirebaseMessaging.createChannel({
    id: 'zuno_default',
    name: 'Notificaciones de ZUNO',
    description: 'Avisos y actividad de ZUNO',
    importance: 4,
    sound: 'default'
  })

  const tokenListener = await FirebaseMessaging.addListener('tokenReceived', async event => {
    try {
      await saveDeviceToken(supabase, userId, event.token)
    } catch (error) {
      console.error('ZUNO: no se pudo actualizar el token de notificaciones.', error)
    }
  })

  let notificationListener = null
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    notificationListener = await FirebaseMessaging.addListener('notificationReceived', async event => {
      const title = event.notification?.title || 'ZUNO'
      const body = event.notification?.body || 'Tenés una nueva notificación.'
      try {
        await LocalNotifications.schedule({
          notifications: [{
            id: Math.floor(Date.now() % 2147483647),
            title,
            body,
            channelId: 'zuno_default',
            extra: event.data || {}
          }]
        })
      } catch (error) {
        console.warn('ZUNO: no se pudo mostrar la notificación en primer plano.', error)
      }
    })
  } catch (error) {
    console.warn('ZUNO: no se pudo activar la presentación de notificaciones en primer plano.', error)
  }

  try {
    const result = await FirebaseMessaging.getToken()
    await saveDeviceToken(supabase, userId, result.token)
  } catch (error) {
    await tokenListener.remove()
    await notificationListener?.remove()
    throw error
  }

  return async () => {
    await tokenListener.remove()
    await notificationListener?.remove()
  }
}

export async function unregisterPushNotifications(supabase, userId) {
  if (!Capacitor.isNativePlatform() || !userId || !supabase) return

  try {
    const { FirebaseMessaging } = await import('@capacitor-firebase/messaging')
    const result = await FirebaseMessaging.getToken()
    if (result.token) {
      await supabase.from('push_devices')
        .delete()
        .eq('user_id', userId)
        .eq('token', result.token)
    }
    await FirebaseMessaging.deleteToken()
  } catch (error) {
    console.warn('ZUNO: no se pudo cerrar el registro de notificaciones.', error)
  }
}
