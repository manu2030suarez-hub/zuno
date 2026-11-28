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

  try {
    const result = await FirebaseMessaging.getToken()
    await saveDeviceToken(supabase, userId, result.token)
  } catch (error) {
    await tokenListener.remove()
    throw error
  }

  return async () => {
    await tokenListener.remove()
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
