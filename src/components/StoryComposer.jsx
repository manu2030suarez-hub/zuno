import { useEffect, useRef, useState } from 'react'
import { X, Type, MapPin, Clock3, CalendarDays, Smile, Hash, AtSign, MessageCircle, Send, Plus, RotateCcw, Trash2, Music2 } from 'lucide-react'

const STICKER_PRESETS = [
  { type: 'time', label: 'Hora', icon: Clock3 },
  { type: 'date', label: 'Fecha', icon: CalendarDays },
  { type: 'location', label: 'Ubicación', icon: MapPin },
  { type: 'emoji', label: 'Emoji', icon: Smile },
  { type: 'hashtag', label: 'Hashtag', icon: Hash },
  { type: 'mention', label: 'Mención', icon: AtSign },
  { type: 'question', label: 'Pregunta', icon: MessageCircle },
  { type: 'poll', label: 'Encuesta', icon: Send },
  { type: 'text', label: 'Texto', icon: Type }
]

export default function StoryComposer({ onPublish, onClose, busy = false }) {
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [stickers, setStickers] = useState([])
  const [sheetOpen, setSheetOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [activeId, setActiveId] = useState(null)
  const [locationBusy, setLocationBusy] = useState(false)
  const [locationError, setLocationError] = useState('')
  const [caption, setCaption] = useState('')
  const [drag, setDrag] = useState(null)
  const inputRef = useRef(null)
  const stageRef = useRef(null)
  const touchStart = useRef(null)

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function chooseFile(next) {
    if (!next) return
    const allowed = ['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime']
    if (!allowed.includes(next.type) || next.size > 50 * 1024 * 1024) {
      setLocationError('Elegí una foto o video compatible de hasta 50 MB.')
      return
    }
    setFile(next); setStickers([]); setCaption(''); setLocationError('')
  }

  function addSticker(type) {
    const id = crypto.randomUUID()
    let value = ''
    if (type === 'time') value = new Date().toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' })
    if (type === 'date') value = new Date().toLocaleDateString('es-UY', { day: 'numeric', month: 'long' })
    if (type === 'location') value = '📍 Mi ubicación'
    if (type === 'emoji') value = '❤️'
    if (type === 'hashtag') value = '#'
    if (type === 'mention') value = '@'
    if (type === 'question') value = 'Preguntame algo'
    if (type === 'poll') value = '¿Qué preferís?  Sí  ·  No'
    if (type === 'text') value = 'Escribí algo…'
    setStickers(current => [...current, { id, type, value, x: 50, y: 48 }])
    setActiveId(id)
    setDraft(value)
    if (type === 'location') requestLocation(id)
    if (type === 'text' || type === 'hashtag' || type === 'mention' || type === 'question' || type === 'poll' || type === 'emoji') setSheetOpen(false)
  }

  async function requestLocation(id) {
    if (!navigator.geolocation) { setLocationError('Este dispositivo no permite obtener la ubicación.'); return }
    setLocationBusy(true); setLocationError('')
    navigator.geolocation.getCurrentPosition(
      position => {
        const value = '📍 ' + position.coords.latitude.toFixed(3) + ', ' + position.coords.longitude.toFixed(3)
        setStickers(current => current.map(item => item.id === id ? { ...item, value, latitude: position.coords.latitude, longitude: position.coords.longitude } : item))
        setLocationBusy(false)
      },
      () => { setLocationError('No se autorizó la ubicación. Podés agregar la ciudad manualmente.'); setLocationBusy(false) },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    )
  }

  function updateSticker(id, value) {
    setStickers(current => current.map(item => item.id === id ? { ...item, value } : item))
  }

  function pointerDown(event, item) {
    event.preventDefault(); event.stopPropagation()
    const rect = stageRef.current.getBoundingClientRect()
    setActiveId(item.id)
    setDrag({ id: item.id, pointerId: event.pointerId, rect })
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function pointerMove(event) {
    if (!drag || drag.pointerId !== event.pointerId) return
    const x = Math.max(5, Math.min(95, ((event.clientX - drag.rect.left) / drag.rect.width) * 100))
    const y = Math.max(7, Math.min(93, ((event.clientY - drag.rect.top) / drag.rect.height) * 100))
    setStickers(current => current.map(item => item.id === drag.id ? { ...item, x, y } : item))
  }

  function finish() { setDrag(null) }

  async function publish() {
    if (!file || busy) return
    const payload = { version: 1, caption, stickers: stickers.map(({ id, type, value, x, y, latitude, longitude }) => ({ id, type, value, x, y, latitude, longitude })) }
    await onPublish(file, 'zuno_story_v1:' + JSON.stringify(payload))
  }

  const active = stickers.find(item => item.id === activeId)
  const isVideo = file?.type.startsWith('video/')

  return <div className="zuno-story-composer-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="zuno-story-composer" role="dialog" aria-modal="true" aria-label="Crear historia">
      <header className="zuno-story-composer-header">
        <button type="button" onClick={onClose} aria-label="Cerrar"><X size={22}/></button>
        <strong>Crear historia</strong>
        <button type="button" onClick={() => { setStickers([]); setCaption('') }} aria-label="Reiniciar edición"><RotateCcw size={18}/></button>
      </header>
      {!file ? <button type="button" className="zuno-story-pick" onClick={() => inputRef.current?.click()}>
        <span><Plus size={30}/></span><strong>Elegí una foto o video</strong><small>Hasta 50 MB · JPG, PNG, WEBP, MP4</small>
      </button> : <>
        <div className="zuno-story-stage" ref={stageRef} onPointerMove={pointerMove} onPointerUp={finish} onPointerCancel={finish}
          onTouchStart={event => { touchStart.current = event.touches[0].clientY }}
          onTouchEnd={event => { if (touchStart.current != null && touchStart.current - event.changedTouches[0].clientY > 45) setSheetOpen(true); touchStart.current = null }}>
          {isVideo ? <video src={preview} className="zuno-story-media" controls playsInline/> : <img src={preview} className="zuno-story-media" alt="Vista previa de historia"/>}
          {stickers.map(item => <button type="button" key={item.id} className={'zuno-story-sticker'+(activeId === item.id ? ' active' : '')} style={{ left: item.x+'%', top: item.y+'%' }} onPointerDown={event => pointerDown(event, item)} onClick={() => { setActiveId(item.id); setDraft(item.value) }}>{item.value}</button>)}
          <div className="zuno-story-stage-hint" onClick={() => setSheetOpen(true)}>Deslizá hacia arriba para agregar stickers ↑</div>
        </div>
        <div className="zuno-story-editor-tools">
          <button type="button" onClick={() => { setDraft(''); setSheetOpen(true) }}><Smile/> Stickers</button>
          <button type="button" onClick={() => addSticker('text')}><Type/> Texto</button>
          <button type="button" onClick={() => addSticker('location')}><MapPin/> Ubicación</button>
          <button type="button" onClick={() => addSticker('time')}><Clock3/> Hora</button>
        </div>
        {active && <div className="zuno-story-sticker-edit">
          <input value={draft} onChange={event => { setDraft(event.target.value); updateSticker(active.id, event.target.value) }} aria-label="Editar sticker" placeholder="Editar sticker"/>
          <button type="button" onClick={() => { setStickers(current => current.filter(item => item.id !== active.id)); setActiveId(null) }} aria-label="Eliminar sticker"><Trash2 size={18}/></button>
        </div>}
        <input className="zuno-story-caption" value={caption} onChange={event => setCaption(event.target.value)} maxLength={500} placeholder="Agregá un texto..." aria-label="Texto de la historia"/>
        {locationError && <p className="zuno-story-error">{locationError}</p>}
        {locationBusy && <p className="zuno-story-error">Obteniendo ubicación…</p>}
        <button type="button" className="zuno-story-publish" disabled={busy} onClick={publish}>{busy ? 'Publicando…' : 'Compartir en tu historia'}</button>
      </>}
      <input ref={inputRef} type="file" hidden accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }}/>
      {sheetOpen && <div className="zuno-story-sticker-sheet" onClick={() => setSheetOpen(false)}>
        <div className="zuno-story-sheet-grip"/>
        <strong>Stickers</strong>
        <div className="zuno-story-sticker-grid">{STICKER_PRESETS.map(item => { const Icon = item.icon; return <button type="button" key={item.type} onClick={event => { event.stopPropagation(); addSticker(item.type) }}><Icon size={22}/><span>{item.label}</span></button> })}</div>
        <small>Elegí un sticker y arrastralo para ubicarlo en tu historia.</small>
      </div>}
    </section>
    <style>{`
      .zuno-story-composer-backdrop{position:fixed;inset:0;z-index:10050;background:rgba(4,6,12,.88);display:flex;align-items:center;justify-content:center;padding:12px}
      .zuno-story-composer{position:relative;width:min(100%,480px);height:min(94dvh,900px);background:#10131b;color:#fff;border:1px solid #303644;border-radius:22px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 90px #0009}
      .zuno-story-composer-header{height:54px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 14px;border-bottom:1px solid #ffffff18}
      .zuno-story-composer-header button,.zuno-story-sticker-edit button{background:transparent;color:#fff;border:0;padding:8px;display:grid;place-items:center}
      .zuno-story-pick{margin:auto;border:1px dashed #737d91;border-radius:20px;background:#1a2030;color:#fff;padding:38px 24px;display:flex;flex-direction:column;align-items:center;gap:12px}
      .zuno-story-pick span{width:62px;height:62px;border-radius:50%;background:#8b5cf6;display:grid;place-items:center}.zuno-story-pick small{color:#aeb7c8}
      .zuno-story-stage{position:relative;flex:1;min-height:0;margin:10px 12px 0;border-radius:16px;overflow:hidden;background:#080a10;touch-action:pan-y}
      .zuno-story-media{width:100%;height:100%;object-fit:contain;display:block}
      .zuno-story-sticker{position:absolute;transform:translate(-50%,-50%);max-width:85%;border:0;border-radius:9px;padding:7px 11px;background:rgba(255,255,255,.94);color:#171923;font-weight:700;font-size:16px;white-space:pre-wrap;touch-action:none;user-select:none}
      .zuno-story-sticker.active{outline:2px solid #a78bfa;outline-offset:3px}
      .zuno-story-stage-hint{position:absolute;bottom:10px;left:50%;transform:translateX(-50%);background:#0009;padding:7px 12px;border-radius:20px;font-size:11px;white-space:nowrap;color:#fff}
      .zuno-story-editor-tools{display:flex;justify-content:space-around;padding:12px 4px 6px;gap:4px}.zuno-story-editor-tools button{background:#202635;border:1px solid #343d50;color:#fff;border-radius:12px;padding:9px 10px;display:flex;align-items:center;gap:5px;font-size:12px}.zuno-story-editor-tools svg{width:16px;height:16px}
      .zuno-story-sticker-edit{display:flex;gap:8px;padding:0 12px 8px}.zuno-story-sticker-edit input,.zuno-story-caption{background:#202635;color:#fff;border:1px solid #394255;border-radius:10px;padding:11px;min-width:0;flex:1}
      .zuno-story-caption{margin:0 12px 10px}.zuno-story-publish{margin:0 12px 12px;padding:13px;border:0;border-radius:13px;background:linear-gradient(100deg,#7c3aed,#db2777);color:white;font-weight:800}.zuno-story-publish:disabled{opacity:.6}
      .zuno-story-error{color:#fda4af;font-size:12px;margin:0 14px 8px}
      .zuno-story-sticker-sheet{position:absolute;left:0;right:0;bottom:0;background:#171c28;border-radius:22px 22px 0 0;padding:13px 16px 22px;box-shadow:0 -14px 45px #0008;z-index:3}
      .zuno-story-sheet-grip{width:42px;height:4px;border-radius:5px;background:#737d91;margin:0 auto 13px}.zuno-story-sticker-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin:15px 0}.zuno-story-sticker-grid button{min-height:70px;border:1px solid #343d50;background:#222a3a;color:white;border-radius:13px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}.zuno-story-sticker-grid span{font-size:12px}.zuno-story-sticker-sheet small{color:#aeb7c8}
      @media(max-width:520px){.zuno-story-composer-backdrop{padding:0}.zuno-story-composer{width:100%;height:100dvh;border-radius:0;border:0}.zuno-story-editor-tools button{padding:8px 7px;font-size:11px}}
    `}</style>
  </div>
}
