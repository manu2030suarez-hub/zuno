import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { RefreshCw, Video, ExternalLink, ShieldCheck, Radio, X, Play, Ban, Flag, Search, SlidersHorizontal } from 'lucide-react'

const BLOCKED_KEY = 'zuno_cam4_blocked_profiles_v1'
const REPORTS_KEY = 'zuno_cam4_review_queue_v1'

function readList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}


function Cam4Thumbnail({ cam, alt = '', sfwOnly = true }) {
  // En modo SFW nunca se usa una miniatura general como fallback.
  const sources = sfwOnly
    ? [cam.profile_thumb_sfw]
    : [cam.thumb, cam.thumb_big, cam.profile_thumb, cam.profile_thumb_sfw]
  const candidates = [...new Set(sources.filter(url => typeof url === 'string' && /^https:\/\//i.test(url)))]
  const [index, setIndex] = useState(0)
  if (!candidates[index]) return <span className="cam4-thumb-fallback"><Video size={28}/><small>Imagen no disponible</small></span>
  return <img src={candidates[index]} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setIndex(current => current + 1)} />
}

export default function Cam4LivePreview() {
  const [cams, setCams] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [configured, setConfigured] = useState(true)
  const [updatedAt, setUpdatedAt] = useState(null)
  const [selectedCam, setSelectedCam] = useState(null)
  const [blocked, setBlocked] = useState(() => readList(BLOCKED_KEY))
  const [reports, setReports] = useState(() => readList(REPORTS_KEY))
  const [search, setSearch] = useState('')
  const [sfwOnly, setSfwOnly] = useState(true)
  const [language, setLanguage] = useState('all')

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
    localStorage.setItem(BLOCKED_KEY, JSON.stringify(blocked))
  }, [blocked])
  useEffect(() => {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(reports))
  }, [reports])
  useEffect(() => {
    if (!selectedCam) return
    const onKeyDown = event => { if (event.key === 'Escape') setSelectedCam(null) }
    const onMessage = event => {
      try {
        const expectedOrigin = new URL(selectedCam.embed_url).origin
        if (event.origin !== expectedOrigin) return
        const data = event.data || {}
        if (data?.event === 'room_offline' || data?.type === 'room_offline' || data?.message === 'room_offline') {
          setError('Esta sala CAM4 terminó su transmisión o ya está desconectada.')
          setSelectedCam(null)
        }
      } catch {}
    }
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('message', onMessage)
    document.body.classList.add('cam4-player-open')
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('message', onMessage)
      document.body.classList.remove('cam4-player-open')
    }
  }, [selectedCam])

  const languages = useMemo(() => [...new Set(cams.flatMap(cam => cam.languages || []).filter(Boolean))].sort(), [cams])
  const visibleCams = useMemo(() => cams.filter(cam => {
    const nickname = String(cam.nickname || '').toLowerCase()
    if (blocked.includes(nickname)) return false
    if (search && !nickname.includes(search.toLowerCase())) return false
    if (sfwOnly && !cam.profile_thumb_sfw) return false
    if (language !== 'all' && !(cam.languages || []).includes(language)) return false
    return true
  }), [cams, blocked, search, sfwOnly, language])

  const blockCam = cam => {
    const nickname = String(cam.nickname || '').toLowerCase()
    if (!nickname) return
    setBlocked(current => current.includes(nickname) ? current : [...current, nickname])
    if (selectedCam?.nickname === cam.nickname) setSelectedCam(null)
  }

  const reportCam = cam => {
    const report = { nickname: cam.nickname || 'Modelo CAM4', id: cam.id || null, created_at: new Date().toISOString(), status: 'pendiente_revision' }
    setReports(current => [report, ...current].slice(0, 100))
    window.alert('Reporte guardado en la cola local de revisión de esta sesión de administración.')
  }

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
        <strong>Falta configurar la dirección del feed oficial.</strong>
        <p>Guardá la URL de CAM4Pays como secreto CAM4_FEED_URL en Supabase. No se incluye en el código web ni en el APK.</p>
      </div>}
      {error && <div className="notice error" role="alert">{error}</div>}
      {!loading && configured && cams.length > 0 && <div className="cam4-moderation-tools">
        <div className="cam4-filter-title"><SlidersHorizontal size={17}/> Filtros y moderación de prueba</div>
        <div className="cam4-filter-controls">
          <label className="cam4-search"><Search size={16}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar modelo…"/></label>
          <label className="cam4-filter-check"><input type="checkbox" checked={sfwOnly} onChange={event => setSfwOnly(event.target.checked)}/> Solo miniaturas SFW</label>
          <label className="cam4-filter-select"><span>Idioma</span>
            <select value={language} onChange={event => setLanguage(event.target.value)}>
              <option value="all">Todos los idiomas</option>
              {languages.map(item => <option key={item} value={item}>{item.toUpperCase()}</option>)}
            </select>
          </label>
        </div>
        <div className="cam4-moderation-counts"><span>{visibleCams.length} visibles de {cams.length}</span><span>{blocked.length} bloqueados</span><span>{reports.length} reportes locales</span></div>
        <p className="cam4-filter-warning">CAM4 confirmó que autoriza mostrar estas miniaturas SFW en las tarjetas. Esto no convierte las salas en contenido moderado: el vídeo sigue siendo para adultos. Los reportes y bloqueos de esta versión se guardan solo en este dispositivo de administración.</p>
      </div>}
      {loading && <div className="lives-empty"><span className="lives-spinner"/><strong>Conectando con CAM4…</strong></div>}
      {!loading && configured && !error && cams.length === 0 && <div className="lives-empty"><span className="lives-empty-icon"><Video size={30}/></span><strong>No hay modelos en línea en este momento</strong><p>El feed respondió correctamente, pero no devolvió transmisiones públicas activas.</p></div>}
      {!loading && cams.length > 0 && visibleCams.length === 0 && <div className="lives-empty"><strong>No hay resultados con estos filtros</strong><p>Probá cambiar el idioma, la búsqueda o el filtro de miniaturas.</p></div>}
      {!loading && visibleCams.length > 0 && <div className="cam4-model-grid">
        {visibleCams.map((cam, index) => <article className="cam4-model-card" key={cam.id || cam.nickname || index}>
          <button type="button" className="cam4-model-open" onClick={() => setSelectedCam(cam)} aria-label={'Abrir reproductor de ' + (cam.nickname || 'modelo CAM4')}>
            <div className="cam4-model-photo">
              <Cam4Thumbnail cam={cam} sfwOnly={sfwOnly} />
              <b><i/> EN VIVO</b>
              {Number.isFinite(Number(cam.viewers)) && <small>{Number(cam.viewers).toLocaleString('es-UY')} mirando</small>}
              <span className="cam4-model-play"><Play size={24} fill="currentColor"/></span>
            </div>
          </button>
          <div className="cam4-model-info">
            <strong>{cam.nickname || 'Modelo CAM4'}</strong>
            <span>{[cam.country?.toUpperCase(), cam.age ? cam.age + ' años' : null, cam.gender].filter(Boolean).join(' · ') || 'CAM4'}</span>
            {cam.languages?.length > 0 && <small>Idiomas: {cam.languages.join(', ').toUpperCase()}</small>}
            <button type="button" className="cam4-model-watch" onClick={() => setSelectedCam(cam)}><Play size={14}/> Ver LIVE en ZUNO</button>
            <div className="cam4-model-moderation">
              <button type="button" onClick={() => blockCam(cam)}><Ban size={14}/> Bloquear</button>
              <button type="button" onClick={() => reportCam(cam)}><Flag size={14}/> Reportar</button>
            </div>
            {cam.link && <a href={cam.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Abrir sala oficial CAM4</a>}
          </div>
        </article>)}
      </div>}
      {updatedAt && <p className="cam4-preview-updated">Última actualización: {updatedAt.toLocaleTimeString('es-UY')}</p>}
      <p className="cam4-preview-footnote">Listado y reproductor oficial de CAM4Pays. La transmisión se carga directamente desde el White Label de CAM4, sin descargar ni retransmitir el vídeo.</p>

      {selectedCam && <div className="cam4-player-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedCam(null) }}>
        <section className="cam4-player-dialog" role="dialog" aria-modal="true" aria-label={'LIVE de ' + (selectedCam.nickname || 'CAM4')}>
          <header className="cam4-player-header">
            <div><span className="cam4-player-live-dot"/> <strong>{selectedCam.nickname || 'CAM4 LIVE'}</strong><small>Transmisión externa · CAM4</small></div>
            <button type="button" className="cam4-player-close" onClick={() => setSelectedCam(null)} aria-label="Cerrar reproductor"><X size={22}/></button>
          </header>
          <div className="cam4-player-stage">
            {selectedCam.embed_url ? (
              <iframe
                key={selectedCam.embed_url}
                title={'Sala CAM4 de ' + (selectedCam.nickname || 'modelo')}
                src={selectedCam.embed_url}
                allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                style={{ width: '100%', height: '100%', minHeight: 480, border: 0, display: 'block', background: '#000' }}
              />
            ) : (
              <div className="cam4-player-poster">
                <Cam4Thumbnail cam={selectedCam} alt="" sfwOnly={sfwOnly} />
                <div className="cam4-player-lock"><ShieldCheck size={22}/></div>
                <strong>Falta configurar el dominio White Label de CAM4Pays</strong>
                <p>El feed está conectado, pero CAM4 requiere el dominio White Label aprobado para abrir el reproductor oficial.</p>
                <span>Configuración necesaria: secreto CAM4_WHITELABEL_URL en Supabase.</span>
              </div>
            )}
          </div>
          <footer className="cam4-player-footer">
            <div><strong>{selectedCam.nickname || 'Modelo CAM4'}</strong><small>{[selectedCam.country?.toUpperCase(), selectedCam.age ? selectedCam.age + ' años' : null].filter(Boolean).join(' · ')}</small></div>
            <div className="cam4-player-actions">
              <button type="button" onClick={() => reportCam(selectedCam)}><Flag size={14}/> Reportar</button>
              <button type="button" onClick={() => blockCam(selectedCam)}><Ban size={14}/> Bloquear</button>
              {selectedCam.link && <a href={selectedCam.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> Sala oficial</a>}
            </div>
          </footer>
          <p className="cam4-player-approval-note">Reproductor oficial CAM4Pays en iframe. Se abre como invitado, sin compras ni inicio de sesión CAM4; ZUNO mantiene el acceso restringido a su cuenta de prueba.</p>
        </section>
      </div>}
    </section>
  )
}
