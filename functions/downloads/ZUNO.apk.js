export async function onRequest({ request }) {
  const upstreamUrl = 'https://github.com/manu2030suarez-hub/zuno/releases/download/zuno-android-latest/ZUNO.apk'
  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      redirect: 'follow',
      headers: { 'Accept': 'application/octet-stream' }
    })
    if (!upstream.ok) {
      return new Response('La última APK de ZUNO todavía no está publicada. Volvé a intentarlo en unos minutos.', {
        status: upstream.status === 404 ? 404 : 502,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      })
    }
    const headers = new Headers({
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': 'attachment; filename="ZUNO.apk"',
      'Cache-Control': 'public, max-age=300'
    })
    const length = upstream.headers.get('content-length')
    if (length) headers.set('Content-Length', length)
    return new Response(request.method === 'HEAD' ? null : upstream.body, {
      status: 200,
      headers
    })
  } catch {
    return new Response('No se pudo descargar la APK de ZUNO. Intentá nuevamente.', {
      status: 502,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
    })
  }
}
