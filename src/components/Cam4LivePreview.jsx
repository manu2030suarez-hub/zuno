import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { RefreshCw, Video, ExternalLink, ShieldCheck, Radio, X, Maximize2, Play, LockKeyhole } from 'lucide-react'

export default function Cam4LivePreview() {
  const [cams, setCams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [configured, setConfigured] = useState(true)
  const [updatedAt, setUpdatedAt] = useState(null)
  const [selectedCam, setSelectedCam] = useState(null)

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
  useEffect(() => {
    if (!selectedCam) return
    const onKeyDown = event => { if (event.key === 'Escape') setSelectedCam(null) }
    document.addEventListener('keydown', onKeyDown)
    document.body.classList.add('cam4-player-open')
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.classList.remove('cam4-player-open')
    }
  }, [selectedCam])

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
          <button type="button" className="cam4-model-open" onClick={() => setSelectedCam(cam)} aria-label={'Abrir reproductor de ' + (cam.nickname || 'modelo CAM4')}>
            <div className="cam4-model-photo">
              {cam.profile_thumb_sfw || cam.thumb || cam.thumb_big || cam.profile_thumb ? <img src={cam.profile_thumb_sfw || cam.thumb || cam.thumb_big || cam.profile_thumb} alt="" loading="lazy"/> : <span><Video size={28}/></span>}
              <b><i/> EN VIVO</b>
              {Number.isFinite(Number(cam.viewers)) && <small>{Number(cam.viewers).toLocaleString('es-UY')} mirando</small>}
              <span className="cam4-model-play"><Play size={24} fill="currentColor"/></span>
            </div>
          </button>
          <div className="cam4-model-info">
            <strong>{cam.nickname || 'Modelo CAM4'}</strong>
            <span>{[cam.country?.toUpperCase(), cam.age ? cam.age + ' años' : null, cam.gender].filter(Boolean).join(' · ') || 'CAM4'}</span>
            {cam.languages?.length > 0 && <small>Idiomas: {cam.languages.join(', ').toUpperCase()}</small>}
            {cam.new_performer && <small>Nuevo perfil</small>}
            <button type="button" className="cam4-model-watch" onClick={() => setSelectedCam(cam)}><Play size={14}/> Ver LIVE en ZUNO</button>
            {cam.link ? <a href={cam.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Abrir sala oficial CAM4</a> : <small>Enlace de sala no disponible</small>}
          </div>
        </article>)}
      </div>}
      {updatedAt && <p className="cam4-preview-updated">Última actualización: {updatedAt.toLocaleTimeString('es-UY')}</p>}
      <p className="cam4-preview-footnote">Listado obtenido del feed oficial de CAM4Pays. El reproductor integrado está preparado visualmente, pero la reproducción de vídeo permanece bloqueada hasta que CAM4 confirme por escrito el método autorizado para web y Android.</p>

      {selectedCam && <div className="cam4-player-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedCam(null) }}>
        <section className="cam4-player-dialog" role="dialog" aria-modal="true" aria-label={'LIVE de ' + (selectedCam.nickname || 'CAM4')}>
          <header className="cam4-player-header">
            <div><span className="cam4-player-live-dot"/> <strong>{selectedCam.nickname || 'CAM4 LIVE'}</strong><small>Transmisión externa · CAM4</small></div>
            <button type="button" className="cam4-player-close" onClick={() => setSelectedCam(null)} aria-label="Cerrar reproductor"><X size={22}/></button>
          </header>
          <div className="cam4-player-stage">
            <div className="cam4-player-poster">
              {selectedCam.profile_thumb_sfw || selectedCam.thumb_big || selectedCam.thumb ? <img src={selectedCam.profile_thumb_sfw || selectedCam.thumb_big || selectedCam.thumb} alt=""/> : <Video size={42}/>}
              <div className="cam4-player-lock"><LockKeyhole size={22}/></div>
              <strong>Reproductor ZUNO</strong>
              <p>Estamos preparando la reproducción integrada.</p>
              <span>Esperando confirmación técnica de CAM4</span>
            </div>
          </div>
          <footer className="cam4-player-footer">
            <div><strong>{selectedCam.nickname || 'Modelo CAM4'}</strong><small>{[selectedCam.country?.toUpperCase(), selectedCam.age ? selectedCam.age + ' años' : null].filter(Boolean).join(' · ')}</small></div>
            {selectedCam.link && <a href={selectedCam.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Abrir en CAM4</a>}
          </footer>
          <p className="cam4-player-approval-note">La señal de vídeo no se carga hasta recibir autorización expresa y el método oficial de reproducción. La vista está integrada en ZUNO y se habilitará sin rediseñar esta pantalla.</p>
        </section>
      </div>}
    </section>
  )
}
