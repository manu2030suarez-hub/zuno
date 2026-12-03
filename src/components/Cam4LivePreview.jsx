import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { RefreshCw, Video, ExternalLink, ShieldCheck, Radio } from 'lucide-react'

export default function Cam4LivePreview() {
  const [cams, setCams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [configured, setConfigured] = useState(true)
  const [updatedAt, setUpdatedAt] = useState(null)

  const loadFeed = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const { data, error: invokeError } = await supabase.functions.invoke('cam4-live-feed')
      if (invokeError) {
        const message = invokeError.message || 'No se pudo consultar el feed.'
        if (/CAM4_FEED_URL|no está configurado|not configured/i.test(message)) setConfigured(false)
        throw new Error(message)
      }
      if (data?.configured === false) {
        setConfigured(false)
        setCams([])
        return
      }
      setConfigured(true)
      setCams(Array.isArray(data?.cams) ? data.cams : [])
      setUpdatedAt(data?.fetched_at ? new Date(data.fetched_at) : new Date())
    } catch (err) {
      setError(err?.message || 'No se pudo cargar CAM4.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { loadFeed() }, [loadFeed])

  return (
    <section className="cam4-preview">
      <div className="cam4-preview-heading">
        <div>
          <span className="cam4-preview-kicker"><ShieldCheck size={14}/> ACCESO PRIVADO · SOLO ADMINISTRADOR PRINCIPAL</span>
          <h2><Radio size={22}/> CAM4 <span>LIVE</span></h2>
          <p>Vista de prueba privada. No aparece para el resto de las cuentas.</p>
        </div>
        <button type="button" className="lives-start-button" onClick={loadFeed} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'cam4-spinning' : ''}/> {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      </div>

      {!configured && <div className="cam4-setup-note">
        <strong>La API oficial ya está identificada; falta guardar la dirección del feed.</strong>
        <p>El enlace de CAM4Pays debe guardarse como secreto CAM4_FEED_URL en Supabase. No se incluye en el código web ni en el APK.</p>
      </div>}
      {error && <div className="notice error" role="alert">{error}</div>}
      {loading && <div className="lives-empty"><span className="lives-spinner"/><strong>Conectando con CAM4…</strong></div>}
      {!loading && configured && !error && cams.length === 0 && <div className="lives-empty"><span className="lives-empty-icon"><Video size={30}/></span><strong>No hay modelos en línea en este momento</strong><p>El feed respondió correctamente, pero no devolvió transmisiones públicas activas.</p></div>}
      {!loading && cams.length > 0 && <div className="cam4-model-grid">
        {cams.map((cam, index) => <article className="cam4-model-card" key={cam.id || cam.nickname || index}>
          <div className="cam4-model-photo">
            {cam.profile_thumb_sfw || cam.thumb || cam.thumb_big || cam.profile_thumb ? <img src={cam.profile_thumb_sfw || cam.thumb || cam.thumb_big || cam.profile_thumb} alt="" loading="lazy"/> : <span><Video size={28}/></span>}
            <b><i/> EN VIVO</b>
            {Number.isFinite(Number(cam.viewers)) && <small>{Number(cam.viewers).toLocaleString('es-UY')} mirando</small>}
          </div>
          <div className="cam4-model-info">
            <strong>{cam.nickname || 'Modelo CAM4'}</strong>
            <span>{[cam.country?.toUpperCase(), cam.age ? cam.age + ' años' : null, cam.gender].filter(Boolean).join(' · ') || 'CAM4'}</span>
            {cam.languages?.length > 0 && <small>Idiomas: {cam.languages.join(', ').toUpperCase()}</small>}
            {cam.new_performer && <small>Nuevo perfil</small>}
            {cam.link ? <a href={cam.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Abrir sala en CAM4</a> : <small>Enlace de sala no disponible</small>}
          </div>
        </article>)}
      </div>}
      {updatedAt && <p className="cam4-preview-updated">Última actualización: {updatedAt.toLocaleTimeString('es-UY')}</p>}
      <p className="cam4-preview-footnote">Listado obtenido del feed oficial de CAM4Pays. ZUNO no reproduce ni almacena las transmisiones; los enlaces abren la sala oficial de CAM4. La reproducción integrada queda desactivada hasta recibir autorización expresa.</p>
    </section>
  )
}
