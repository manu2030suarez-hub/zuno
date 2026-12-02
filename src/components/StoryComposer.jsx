import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Type, MapPin, Clock3, CalendarDays, Smile, Hash, AtSign, MessageCircle, Send, Plus, RotateCcw, Trash2, Music2, ImagePlus, Camera, Pencil, Sticker, Check, ChevronDown, Undo2, Palette, Pipette, Search, Move, Sparkles, Link2 } from 'lucide-react'

const STICKERS = [
  { type: 'time', label: 'Hora', icon: Clock3 },
  { type: 'date', label: 'Fecha', icon: CalendarDays },
  { type: 'location', label: 'Ubicación', icon: MapPin },
  { type: 'emoji', label: 'Emoji', icon: Smile },
  { type: 'hashtag', label: 'Hashtag', icon: Hash },
  { type: 'mention', label: 'Mención', icon: AtSign },
  { type: 'question', label: 'Preguntas', icon: MessageCircle },
  { type: 'poll', label: 'Encuesta', icon: Send },
  { type: 'link', label: 'Enlace', icon: Link2 },
  { type: 'text', label: 'Texto', icon: Type }
]
const COLORS = ['#ffffff','#f5f5f5','#d9d9d9','#a3a3a3','#525252','#111827','#7f1d1d','#ef4444','#f97316','#facc15','#84cc16','#22c55e','#14b8a6','#06b6d4','#3b82f6','#6366f1','#8b5cf6','#d946ef','#ec4899','#f9a8d4']

export default function StoryComposer({ onPublish, onClose, onOpenDiscover, onSearchUsers, initialDraft = null, openCameraOnStart = false, busy = false }) {
  const [file, setFile] = useState(null)
  const [repost, setRepost] = useState(null)
  const [preview, setPreview] = useState('')
  const [stickers, setStickers] = useState([])
  const [panel, setPanel] = useState('')
  const [caption, setCaption] = useState('')
  const [publishDestination, setPublishDestination] = useState('story')
  const [activeId, setActiveId] = useState(null)
  const [draft, setDraft] = useState('')
  const [color, setColor] = useState('#ffffff')
  const [locationError, setLocationError] = useState('')
  const [locationQuery, setLocationQuery] = useState('')
  const [locationResults, setLocationResults] = useState([])
  const [locationLoading, setLocationLoading] = useState(false)
  const [locationCoordinates, setLocationCoordinates] = useState(null)
  const [publishError, setPublishError] = useState('')
  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraRecording, setCameraRecording] = useState(false)
  const [cameraFacing, setCameraFacing] = useState('environment')
  const cameraStreamRef = useRef(null)
  const cameraVideoRef = useRef(null)
  const recorderRef = useRef(null)
  const recordedChunksRef = useRef([])
  const cameraDiscardRef = useRef(false)
  const [mentionResults, setMentionResults] = useState([])
  const [mentionLoading, setMentionLoading] = useState(false)
  const [mentionQuery, setMentionQuery] = useState(null)
  const [mentionRange, setMentionRange] = useState(null)
  const [drawMode, setDrawMode] = useState(false)
  const [brushColor, setBrushColor] = useState('#ffffff')
  const [brushSize, setBrushSize] = useState(5)
  const [paths, setPaths] = useState([])
  const [musicQuery, setMusicQuery] = useState('')
  const [music, setMusic] = useState(null)
  const [musicResults, setMusicResults] = useState([])
  const [musicLoading, setMusicLoading] = useState(false)
  const [musicError, setMusicError] = useState('')
  const [videoDuration, setVideoDuration] = useState(0)
  const [videoStart, setVideoStart] = useState(0)
  const [videoEnd, setVideoEnd] = useState(0)
  const [musicTrackDuration, setMusicTrackDuration] = useState(0)
  const [musicPlaying, setMusicPlaying] = useState(false)
  const [musicPosition, setMusicPosition] = useState({ x: 18, y: 88 })
  const [dragOverTrash, setDragOverTrash] = useState(false)
  const musicPreviewRef = useRef(null)
  const trashRef = useRef(null)
  const [mediaTransform, setMediaTransform] = useState({ scale: 1, rotation: 0, x: 0, y: 0 })
  const mediaPointersRef = useRef(new Map())
  const mediaGestureRef = useRef(null)
  const [imageOverlays, setImageOverlays] = useState([])
  const [showColorPalette, setShowColorPalette] = useState(false)
  const colorInputRef = useRef(null)
  const overlayInputRef = useRef(null)
  const overlayPointersRef = useRef(new Map())
  const overlayGestureRef = useRef(null)
  const overlayDragRef = useRef(null)
  const stickerPointersRef = useRef(new Map())
  const stickerGestureRef = useRef(null)
  const [drag, setDrag] = useState(null)
  const inputRef = useRef(null)
  const cameraRef = useRef(null)
  const cameraSwipeRef = useRef(null)
  const stageRef = useRef(null)
  const canvasRef = useRef(null)
  const touchStart = useRef(null)
  const activePath = useRef(null)
  const mentionSearchRef = useRef(onSearchUsers)
  useEffect(() => { mentionSearchRef.current = onSearchUsers }, [onSearchUsers])
  useEffect(() => () => { cameraStreamRef.current?.getTracks().forEach(track => track.stop()) }, [])

  function stopCamera() {
    cameraDiscardRef.current = true
    if (recorderRef.current?.state === 'recording') { try { recorderRef.current.stop() } catch {} }
    cameraStreamRef.current?.getTracks().forEach(track => track.stop())
    cameraStreamRef.current = null
    if (cameraVideoRef.current) cameraVideoRef.current.srcObject = null
    setCameraReady(false); setCameraRecording(false); setCameraOpen(false)
  }

  async function openCamera() {
    setLocationError('')
    if (!navigator.mediaDevices?.getUserMedia) { setLocationError('Este navegador no permite abrir la cámara. Usá Galería o probá desde HTTPS en un navegador compatible.'); return }
    setCameraOpen(true)
    try {
      let stream
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cameraFacing } }, audio: true }) }
      catch { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: cameraFacing } }, audio: false }) }
      cameraStreamRef.current = stream
      if (cameraVideoRef.current) { cameraVideoRef.current.srcObject = stream; await cameraVideoRef.current.play().catch(() => {}) }
      setCameraReady(true)
    } catch (error) {
      setCameraOpen(false)
      setLocationError(error?.name === 'NotAllowedError' ? 'Necesitás permitir el acceso a la cámara en el navegador.' : error?.name === 'NotFoundError' ? 'No encontramos una cámara conectada a este dispositivo.' : 'No se pudo iniciar la cámara. Revisá los permisos del navegador.')
    }
  }

  useEffect(() => { if (openCameraOnStart) openCamera() }, [openCameraOnStart])

  async function switchCamera() {
    const next = cameraFacing === 'environment' ? 'user' : 'environment'
    setCameraFacing(next)
    cameraStreamRef.current?.getTracks().forEach(track => track.stop())
    cameraStreamRef.current = null
    setCameraReady(false)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: next } }, audio: true })
      cameraStreamRef.current = stream
      if (cameraVideoRef.current) { cameraVideoRef.current.srcObject = stream; await cameraVideoRef.current.play().catch(() => {}) }
      setCameraReady(true)
    } catch { setLocationError('No se pudo cambiar de cámara.') }
  }

  function capturePhoto() {
    const video = cameraVideoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth; canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(blob => { if (blob) { const photo = new File([blob], 'zuno-historia-' + Date.now() + '.jpg', { type: 'image/jpeg' }); stopCamera(); chooseFile(photo) } }, 'image/jpeg', 0.94)
  }

  function toggleRecording() {
    const stream = cameraStreamRef.current
    if (!stream) return
    if (recorderRef.current?.state === 'recording') { recorderRef.current.stop(); return }
    if (!window.MediaRecorder) { setLocationError('Este navegador no permite grabar video desde la cámara.'); return }
    const mimeType = ['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(type => MediaRecorder.isTypeSupported(type)) || ''
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    recorderRef.current = recorder; recordedChunksRef.current = []; cameraDiscardRef.current = false
    recorder.ondataavailable = event => { if (event.data?.size) recordedChunksRef.current.push(event.data) }
    recorder.onstop = () => {
      if (cameraDiscardRef.current) return
      const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'video/webm' })
      if (blob.size) { cameraDiscardRef.current = true; const videoFile = new File([blob], 'zuno-historia-' + Date.now() + '.webm', { type: 'video/webm' }); stopCamera(); chooseFile(videoFile) }
    }
    recorder.start(250); setCameraRecording(true)
  }

  useEffect(() => {
    if (!initialDraft?.file) return
    setFile(initialDraft.file)
    setRepost(initialDraft.repost || null)
    setPublishDestination('story')
    setStickers([])
    setCaption('')
    setPaths([])
    setMusic(null)
    setMusicPlaying(false); setMusicPosition({ x: 18, y: 88 }); setDragOverTrash(false)
    setVideoDuration(0); setVideoStart(0); setVideoEnd(0); setMusicTrackDuration(0)
    setMediaTransform({ scale: 1, rotation: 0, x: 0, y: 0 })
    setPanel('')
    setPublishError('')
  }, [initialDraft])

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  useEffect(() => {
    const canvas = canvasRef.current
    const stage = stageRef.current
    if (!canvas || !stage) return
    const rect = stage.getBoundingClientRect()
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(rect.width * ratio)
    canvas.height = Math.round(rect.height * ratio)
    canvas.style.width = rect.width + 'px'
    canvas.style.height = rect.height + 'px'
    const ctx = canvas.getContext('2d')
    ctx.scale(ratio, ratio)
    for (const path of paths) {
      if (!path.points.length) continue
      ctx.beginPath()
      ctx.strokeStyle = path.color
      ctx.lineWidth = path.size
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      path.points.forEach((p, i) => i ? ctx.lineTo(p.x * rect.width, p.y * rect.height) : ctx.moveTo(p.x * rect.width, p.y * rect.height))
      ctx.stroke()
    }
  }, [paths, file, drawMode])

  useEffect(() => {
    if (panel !== 'music') return
    const query = musicQuery.trim()
    if (query.length < 2) { setMusicResults([]); setMusicLoading(false); setMusicError(''); return }
    let active = true
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setMusicLoading(true); setMusicError('')
      try {
        const params = new URLSearchParams({ q: query, page: '1', page_size: '20', license_type: 'commercial', category: 'music', mature: 'false', filter_dead: 'true' })
        const response = await fetch('https://api.openverse.org/v1/audio/?' + params.toString(), { signal: controller.signal, headers: { Accept: 'application/json' } })
        if (!response.ok) throw new Error(response.status === 429 ? 'Demasiadas búsquedas. Esperá unos segundos.' : 'No se pudo buscar música (' + response.status + ').')
        const payload = await response.json()
        if (active) setMusicResults((payload.results || []).filter(track => track.url && track.license && ['cc0','by','by-sa','pdm'].includes(String(track.license).toLowerCase())))
      } catch (error) {
        if (active && error?.name !== 'AbortError') { setMusicResults([]); setMusicError(error?.message || 'No se pudo conectar con el catálogo musical.') }
      } finally { if (active) setMusicLoading(false) }
    }, 350)
    return () => { active = false; window.clearTimeout(timer); controller.abort() }
  }, [musicQuery, panel])

  useEffect(() => {
    if (panel !== 'location' || locationCoordinates || !navigator.geolocation) return
    let active = true
    navigator.geolocation.getCurrentPosition(
      position => {
        if (active) setLocationCoordinates({ lat: position.coords.latitude, lon: position.coords.longitude })
      },
      error => {
        if (!active) return
        setLocationError(error.code === 1
          ? 'Permití el acceso a tu ubicación para ver lugares cercanos. También podés buscar un lugar por nombre.'
          : 'No pudimos obtener tu ubicación. Podés buscar un lugar por nombre.')
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    )
    return () => { active = false }
  }, [panel, locationCoordinates])

  useEffect(() => {
    if (panel !== 'location') return
    let active = true
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLocationLoading(true)
      setLocationError('')
      try {
        const params = new URLSearchParams({ limit: '18', lang: 'en' })
        let endpoint = 'https://photon.komoot.io/api/'
        if (locationCoordinates) {
          params.set('lat', String(locationCoordinates.lat))
          params.set('lon', String(locationCoordinates.lon))
        }
        if (locationQuery.trim().length >= 2) {
          params.set('q', locationQuery.trim())
        } else if (locationCoordinates) {
          endpoint = 'https://photon.komoot.io/reverse'
          params.set('radius', '5')
          params.set('distance_sort', 'true')
          ;['amenity', 'leisure', 'tourism', 'historic', 'shop', 'place', 'natural'].forEach(tag => params.append('osm_tag', tag))
        } else {
          setLocationResults([])
          setLocationLoading(false)
          return
        }
        const response = await fetch(endpoint + '?' + params.toString(), {
          signal: controller.signal,
          headers: { Accept: 'application/json' }
        })
        if (!response.ok) { const detail = await response.text().catch(() => ''); throw new Error('El buscador de lugares no está disponible (' + response.status + ').' + (detail ? ' ' + detail.slice(0, 120) : '')) }
        const payload = await response.json()
        const results = (payload.features || []).map(feature => {
          const properties = feature.properties || {}
          const name = properties.name || properties.street || properties.locality || properties.city
          if (!name) return null
          const locality = [properties.district, properties.city, properties.state].filter(Boolean)
          const uniqueLocality = [...new Set(locality)].filter(value => value !== name)
          return {
            id: String(properties.osm_type || '') + ':' + String(properties.osm_id || properties.name || name),
            name,
            label: [name, uniqueLocality[0]].filter(Boolean).join(', '),
            lat: feature.geometry?.coordinates?.[1],
            lon: feature.geometry?.coordinates?.[0],
            osmId: properties.osm_id || null,
            osmType: properties.osm_type || null
          }
        }).filter(Boolean)
        if (active) setLocationResults(results)
      } catch (error) {
        if (active && error?.name !== 'AbortError') {
          setLocationResults([])
          setLocationError(error?.message || 'No se pudieron buscar lugares cercanos.')
        }
      } finally {
        if (active) setLocationLoading(false)
      }
    }, locationQuery.trim().length >= 2 ? 350 : 0)
    return () => { active = false; window.clearTimeout(timer); controller.abort() }
  }, [panel, locationQuery, locationCoordinates])

  useEffect(() => {
  useEffect(() => {
    if (!activeId || mentionQuery == null || !mentionSearchRef.current) { setMentionResults([]); setMentionLoading(false); return }
    let active = true
    const timer = window.setTimeout(async () => {
      setMentionLoading(true)
      try {
        const results = await mentionSearchRef.current(mentionQuery)
        if (active) setMentionResults(Array.isArray(results) ? results : [])
      } catch { if (active) setMentionResults([]) }
      finally { if (active) setMentionLoading(false) }
    }, 180)
    return () => { active = false; window.clearTimeout(timer) }
  }, [mentionQuery, panel, activeId])

  function chooseMention(person) {
    if (!person?.id || !mentionRange) return
    const safeUsername = String(person.username || ('zuno_' + String(person.id).replace(/-/g, '').slice(0, 8))).toLowerCase()
    const nextValue = draft.slice(0, mentionRange.start) + '@' + safeUsername + ' ' + draft.slice(mentionRange.end)
    const active = stickers.find(item => item.id === activeId)
    const mentions = [...(active?.mentions || []).filter(item => item.user_id !== person.id), { user_id: person.id, username: safeUsername, display_name: person.display_name || safeUsername }]
    setDraft(nextValue)
    updateSticker(activeId, { value: nextValue, mentions })
    setMentionQuery(null); setMentionRange(null); setMentionResults([])
  }

  function chooseFile(next) {
    if (!next) return
    const allowed = ['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime']
    if (!allowed.includes(next.type) || next.size > 50 * 1024 * 1024) {
      setLocationError('Elegí una foto o video compatible de hasta 50 MB.')
      return
    }
    setFile(next); setRepost(null); setPublishDestination('story'); setImageOverlays([]); setStickers([]); setCaption(''); setPaths([]); setPanel(''); setLocationError(''); setVideoDuration(0); setVideoStart(0); setVideoEnd(0); setMusic(null); setMusicTrackDuration(0); setMusicPlaying(false); setMusicPosition({ x: 18, y: 88 }); setMediaTransform({ scale: 1, rotation: 0, x: 0, y: 0 }); mediaPointersRef.current.clear(); mediaGestureRef.current = null
  }

  function addSticker(type, valueOverride, place = null) {
    if (type === 'location' && !place) {
      setLocationQuery('')
      setLocationResults([])
      setLocationError('')
      setPanel('location')
      return
    }
    let value = valueOverride || ''
    if (type === 'time') value = new Date().toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' })
    if (type === 'date') value = new Date().toLocaleDateString('es-UY', { day: 'numeric', month: 'long' })
    if (type === 'emoji') value = '❤️'
    if (type === 'hashtag') value = '#'
    if (type === 'mention') value = '@'
    if (type === 'question') value = 'Haceme una pregunta'
    if (type === 'poll') value = '¿Qué preferís?'
    if (type === 'link') value = 'https://'
    if (type === 'text') value = 'Escribí algo…'
    const item = { id: crypto.randomUUID(), type, value, ...(type === 'poll' ? { options: ['Opción 1', 'Opción 2'] } : {}), x: 50, y: 48, scale: 1, rotation: 0, color, ...(place ? { place } : {}) }
    setStickers(items => [...items, item])
    setActiveId(item.id)
    setDraft(value)
    setPanel('')
    setShowColorPalette(false)
  }

  function updateSticker(id, patch) {
    setStickers(items => items.map(item => item.id === id ? { ...item, ...patch } : item))
  }

  function pointerDown(event, item) {
    if (drawMode) return
    event.preventDefault()
    event.stopPropagation()
    const rect = stageRef.current.getBoundingClientRect()
    setActiveId(item.id)
    setDraft(item.value)
    stickerPointersRef.current.set(event.pointerId,{x:event.clientX,y:event.clientY,id:item.id})
    const points=[...stickerPointersRef.current.values()].filter(point=>point.id===item.id)
    if(points.length>=2){const [a,b]=points;stickerGestureRef.current={id:item.id,distance:Math.hypot(b.x-a.x,b.y-a.y),angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI,scale:item.scale||1,rotation:item.rotation||0};setDrag(null)}else setDrag({id:item.id,rect,pointerId:event.pointerId,overTrash:false})
    setDragOverTrash(false)
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  function pointerMove(event) {
    if (drawMode && activePath.current) {
      const rect = stageRef.current.getBoundingClientRect()
      const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
      activePath.current.points.push(point)
      setPaths(current => [...current.slice(0, -1), { ...activePath.current, points: [...activePath.current.points] }])
      return
    }
    if(stickerPointersRef.current.has(event.pointerId)){stickerPointersRef.current.set(event.pointerId,{...stickerPointersRef.current.get(event.pointerId),x:event.clientX,y:event.clientY});const gesture=stickerGestureRef.current;const points=[...stickerPointersRef.current.values()].filter(point=>point.id===stickerPointersRef.current.get(event.pointerId)?.id);if(gesture&&points.length>=2&&gesture.id===stickerPointersRef.current.get(event.pointerId)?.id){const [a,b]=points;updateSticker(gesture.id,{scale:Math.max(.5,Math.min(4,gesture.scale*Math.hypot(b.x-a.x,b.y-a.y)/Math.max(1,gesture.distance))),rotation:gesture.rotation+Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI-gesture.angle});return}}
    if (!drag || drag.pointerId !== event.pointerId) return
    const x = Math.max(4, Math.min(96, ((event.clientX - drag.rect.left) / drag.rect.width) * 100))
    const y = Math.max(4, Math.min(96, ((event.clientY - drag.rect.top) / drag.rect.height) * 100))
    const trashRect = trashRef.current?.getBoundingClientRect()
    const overTrash = !!trashRect && event.clientX >= trashRect.left - 12 && event.clientX <= trashRect.right + 12 && event.clientY >= trashRect.top - 12 && event.clientY <= trashRect.bottom + 12
    setDrag(current => current ? { ...current, overTrash } : current)
    setDragOverTrash(overTrash)
    if (drag.id === '__music__') setMusicPosition({ x, y })
    else updateSticker(drag.id, { x, y })
  }

  function startDraw(event) {
    if (!drawMode) return
    event.preventDefault()
    const rect = stageRef.current.getBoundingClientRect()
    const point = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
    activePath.current = { color: brushColor, size: brushSize, points: [point] }
    setPaths(current => [...current, activePath.current])
  }

  function finishPointer(event) {
    if(event?.pointerId!=null)stickerPointersRef.current.delete(event.pointerId)
    stickerGestureRef.current=null
    if (drag && event?.type !== 'pointercancel' && drag.overTrash) {
      if (drag.id === '__music__') setMusic(null)
      else setStickers(items => items.filter(item => item.id !== drag.id))
      setActiveId(null); setPanel('')
    }
    setDrag(null); setDragOverTrash(false); activePath.current = null
  }

  function mediaPointerDown(event) {
    if (drawMode) return
    event.preventDefault()
    event.stopPropagation()
    try { event.currentTarget.setPointerCapture(event.pointerId) } catch {}
    mediaPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const points = [...mediaPointersRef.current.values()]
    if (points.length >= 2) {
      const [a,b] = points
      mediaGestureRef.current = {
        mode: 'pinch',
        distance: Math.hypot(b.x-a.x,b.y-a.y),
        angle: Math.atan2(b.y-a.y,b.x-a.x) * 180 / Math.PI,
        centerX: (a.x+b.x)/2,
        centerY: (a.y+b.y)/2,
        transform: { ...mediaTransform }
      }
    } else {
      // Un dedo no mueve el fondo: se reserva el gesto para stickers y herramientas.
      mediaGestureRef.current = null
    }
  }

  function mediaPointerMove(event) {
    if (!mediaPointersRef.current.has(event.pointerId)) return
    event.preventDefault()
    event.stopPropagation()
    mediaPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const points = [...mediaPointersRef.current.values()]
    const gesture = mediaGestureRef.current
    if (!gesture) return
    if (points.length >= 2 && gesture.mode === 'pinch') {
      const [a,b] = points
      const distance = Math.hypot(b.x-a.x,b.y-a.y)
      const angle = Math.atan2(b.y-a.y,b.x-a.x) * 180 / Math.PI
      const scale = Math.max(.5, Math.min(4, gesture.transform.scale * (distance / Math.max(1, gesture.distance))))
      const rotation = gesture.transform.rotation + angle - gesture.angle
      const centerX = (a.x+b.x)/2, centerY = (a.y+b.y)/2
      setMediaTransform({ ...gesture.transform, scale, rotation, x: gesture.transform.x + centerX - gesture.centerX, y: gesture.transform.y + centerY - gesture.centerY })
    }
  }

  function mediaPointerUp(event) {
    if (!mediaPointersRef.current.has(event.pointerId)) return
    event.preventDefault()
    event.stopPropagation()
    mediaPointersRef.current.delete(event.pointerId)
    const remaining = [...mediaPointersRef.current.values()]
    // Si queda un dedo, no se convierte en arrastre: el fondo solo responde a dos dedos.
    mediaGestureRef.current = null
  }

  async function addImageOverlay(next){if(!next)return;if(!['image/jpeg','image/png','image/webp'].includes(next.type)){setLocationError('Solo podés agregar fotografías JPG, PNG o WebP como capa.');return}if(next.size>20*1024*1024){setLocationError('La fotografía superpuesta debe pesar hasta 20 MB.');return}try{const bitmap=await createImageBitmap(next);const ratio=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*ratio);canvas.height=Math.round(bitmap.height*ratio);canvas.getContext('2d')?.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();const src=canvas.toDataURL('image/jpeg',.82);setImageOverlays(items=>[...items,{id:crypto.randomUUID(),src,x:50,y:50,scale:1,rotation:0}].slice(-5));setLocationError('')}catch{setLocationError('No se pudo preparar la fotografía. Probá con otra imagen.')}}
  function overlayPointerDown(event,item){event.preventDefault();event.stopPropagation();try{event.currentTarget.setPointerCapture(event.pointerId)}catch{}overlayPointersRef.current.set(event.pointerId,{x:event.clientX,y:event.clientY});const points=[...overlayPointersRef.current.values()];const rect=stageRef.current.getBoundingClientRect();if(points.length>=2){const [a,b]=points;overlayGestureRef.current={id:item.id,distance:Math.hypot(b.x-a.x,b.y-a.y),angle:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI,centerX:(a.x+b.x)/2,centerY:(a.y+b.y)/2,rect,transform:{x:item.x,y:item.y,scale:item.scale,rotation:item.rotation}};overlayDragRef.current=null}else overlayDragRef.current={id:item.id,rect,pointerId:event.pointerId}}
  function overlayPointerMove(event){if(!overlayPointersRef.current.has(event.pointerId))return;event.preventDefault();event.stopPropagation();overlayPointersRef.current.set(event.pointerId,{x:event.clientX,y:event.clientY});const points=[...overlayPointersRef.current.values()];const gesture=overlayGestureRef.current;if(gesture&&points.length>=2){const [a,b]=points;const distance=Math.hypot(b.x-a.x,b.y-a.y);const angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;const centerX=(a.x+b.x)/2,centerY=(a.y+b.y)/2;setImageOverlays(items=>items.map(item=>item.id===gesture.id?{...item,scale:Math.max(.2,Math.min(4,gesture.transform.scale*distance/Math.max(1,gesture.distance))),rotation:gesture.transform.rotation+angle-gesture.angle,x:Math.max(0,Math.min(100,gesture.transform.x+(centerX-gesture.centerX)/gesture.rect.width*100)),y:Math.max(0,Math.min(100,gesture.transform.y+(centerY-gesture.centerY)/gesture.rect.height*100))}:item));return}const drag=overlayDragRef.current;if(drag&&drag.pointerId===event.pointerId){const x=Math.max(4,Math.min(96,((event.clientX-drag.rect.left)/drag.rect.width)*100)),y=Math.max(4,Math.min(96,((event.clientY-drag.rect.top)/drag.rect.height)*100));setImageOverlays(items=>items.map(item=>item.id===drag.id?{...item,x,y}:item))}}
  function overlayPointerUp(event){overlayPointersRef.current.delete(event.pointerId);overlayGestureRef.current=null;overlayDragRef.current=null}

  async function publish() {
    if (!file || busy) return
    setPublishError('')
    const invalidInteractive = stickers.find(item => item.type === 'question' && !String(item.value || '').trim() || item.type === 'poll' && (!String(item.value || '').trim() || !Array.isArray(item.options) || item.options.length !== 2 || item.options.some(option => !String(option || '').trim())))
    if (invalidInteractive) {
      setPublishError(invalidInteractive.type === 'poll' ? 'Completá la pregunta y las dos opciones de la encuesta.' : 'Escribí la pregunta antes de publicar.')
      return
    }
    const invalidLink = stickers.find(item => {
      if (item.type !== 'link') return false
      try { const url = new URL(String(item.value || '').trim()); return url.protocol !== 'https:' || !url.hostname.includes('.') }
      catch { return true }
    })
    if (invalidLink) {
      setPublishError('Revisá el enlace: debe ser una dirección completa que empiece con https://.')
      setActiveId(invalidLink.id)
      setDraft(invalidLink.value || '')
      setPanel('edit')
      return
    }
    const mentionMap = new Map(stickers.flatMap(item => item.mentions || []).map(person => [person.user_id, { user_id: person.user_id, username: person.username }]))
    const payload = { version: 5, caption, publishDestination, imageOverlays, music: music ? { ...music, start: Math.max(0, Number(music.start) || 0), duration: Math.min(isVideo ? 60 : 15, Math.max(1, Number(music.duration) || 15)) } : null, ...(isVideo ? { videoStart, videoEnd: Math.min(videoEnd || 60, videoStart + 60) } : {}), mediaTransform, ...(repost ? { repost } : {}), mentions: [...mentionMap.values()], stickers: stickers.map(({ id, type, value, options, x, y, scale, rotation, color, place, mentions }) => ({ id, type, value, ...(Array.isArray(options) ? { options } : {}), x, y, scale, rotation, color, ...(place ? { place } : {}), ...(mentions?.length ? { mentions } : {}) })), drawings: paths }
    try {
      const result = await onPublish(file, 'zuno_story_v1:' + JSON.stringify(payload))
      if (!result?.ok) setPublishError(result?.message || 'No se pudo publicar la historia. Revisá tu conexión e intentá nuevamente.')
    } catch (error) {
      setPublishError(error?.message || 'Ocurrió un error inesperado al publicar.')
    }
  }

  const active = stickers.find(item => item.id === activeId)
  const isVideo = file?.type.startsWith('video/')

  return createPortal(<div className="zuno-story-composer-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="zuno-story-composer" role="dialog" aria-modal="true" aria-label="Crear historia">
      {!file ? <>
        <header className="zuno-story-start-header"><button onClick={onClose} aria-label="Cerrar"><X/></button><strong>Nueva historia</strong><span/></header>
        <div className="zuno-story-start-body">
          <div className="zuno-story-start-preview"><Sparkles size={38}/><strong>Compartí un momento</strong><small>Elegí una foto o video para empezar</small></div>
          <div className="zuno-story-source-grid">
            <button onClick={() => inputRef.current?.click()}><ImagePlus/><strong>Galería</strong><small>Elegir una foto o video</small></button>
            <button onClick={openCamera}><Camera/><strong>Cámara</strong><small>Tomar una foto o grabar</small></button>
          </div>
        </div>
        <input ref={inputRef} type="file" hidden accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }}/>

        {cameraOpen && <div className="zuno-story-camera-backdrop"><section className="zuno-story-camera" role="dialog" aria-modal="true" aria-label="Cámara de historia"><header><button type="button" onClick={stopCamera} aria-label="Cerrar cámara"><X/></button><strong>Cámara de historia</strong><button type="button" onClick={switchCamera} disabled={!cameraReady || cameraRecording} aria-label="Cambiar cámara"><RotateCcw/></button></header><div className="zuno-story-camera-preview" onTouchStart={event => { const touch=event.touches[0]; cameraSwipeRef.current=touch?{x:touch.clientX,y:touch.clientY}:null }} onTouchEnd={event => { const start=cameraSwipeRef.current; cameraSwipeRef.current=null; const touch=event.changedTouches?.[0]; if(!start||!touch)return; const dx=touch.clientX-start.x,dy=touch.clientY-start.y; if(dy < -75 && Math.abs(dx) < Math.max(65,Math.abs(dy)*0.65)){ stopCamera(); inputRef.current?.click(); return } if(dx < -75 && Math.abs(dy) < Math.max(65,Math.abs(dx)*0.65)){ stopCamera(); onOpenDiscover?.() } }}><video ref={cameraVideoRef} autoPlay muted playsInline/><span className="zuno-story-camera-status">{cameraRecording ? '● Grabando video…' : cameraReady ? 'Cámara lista' : 'Iniciando cámara…'}</span></div><footer><button type="button" onClick={capturePhoto} disabled={!cameraReady || cameraRecording} aria-label="Tomar foto"><span className="zuno-story-camera-shutter"/></button><button type="button" className={cameraRecording ? 'recording' : ''} onClick={toggleRecording} disabled={!cameraReady} aria-label={cameraRecording ? 'Detener grabación' : 'Grabar video'}>{cameraRecording ? 'Detener' : 'Grabar video'}</button></footer></section></div>}
      </> : <>
        <header className="zuno-story-topbar">
          <button className="zuno-story-close" onClick={onClose} aria-label="Cerrar"><X/></button>
          <div className="zuno-story-top-actions">
            <button onClick={() => { setDrawMode(v => !v); setPanel('') }} className={drawMode ? 'selected' : ''} aria-label="Dibujar"><Pencil/></button>
            <button onClick={() => addSticker('text')} aria-label="Texto"><Type/></button>
            {active && <button className={showColorPalette?'selected':''} onClick={()=>setShowColorPalette(value=>!value)} aria-label="Color del texto"><Palette/></button>}
            <button onClick={() => setPanel(panel === 'stickers' ? '' : 'stickers')} aria-label="Stickers"><Sticker/></button>
            <button onClick={() => setPanel(panel === 'music' ? '' : 'music')} aria-label="Música"><Music2/></button>
            <button ref={trashRef} type="button" className={'zuno-story-trash'+(dragOverTrash ? ' over' : '')+(drag ? ' dragging' : '')} onClick={() => { if (activeId) setStickers(items => items.filter(item => item.id !== activeId)); else if (music) setMusic(null); setActiveId(null); setPanel('') }} aria-label="Eliminar elemento"><Trash2/></button>
            <button onClick={() => { setStickers([]); setPaths([]); setCaption(''); setMusic(null); setActiveId(null) }} aria-label="Reiniciar"><RotateCcw/></button>
          </div>
        </header>
        <div className="zuno-story-stage-wrap">
          <div className="zuno-story-stage" ref={stageRef} onClick={event => { if (drawMode || event.target.closest(".zuno-story-sticker,.zuno-story-music-chip,button,input,textarea,select,a")) return; if(activeId){setStickers(items=>items.filter(item=>item.id!==activeId||String(item.value||"").trim()));setActiveId(null);setMentionQuery(null);setMentionRange(null);setMentionResults([])} const rect=stageRef.current?.getBoundingClientRect(); if (!rect) return; const item={id:crypto.randomUUID(),type:"text",value:"",x:Math.max(5,Math.min(95,((event.clientX-rect.left)/rect.width)*100)),y:Math.max(5,Math.min(95,((event.clientY-rect.top)/rect.height)*100)),scale:1,rotation:0,color}; setStickers(items=>[...items,item]); setActiveId(item.id); setDraft(""); setPanel("") }} onPointerDown={startDraw} onPointerMove={pointerMove} onPointerUp={finishPointer} onPointerCancel={finishPointer}
            onTouchStart={event => { touchStart.current = event.touches[0].clientY }}
            onTouchEnd={event => { if (touchStart.current != null && touchStart.current - event.changedTouches[0].clientY > 45) setPanel('stickers'); touchStart.current = null }} style={{ touchAction: drawMode ? 'none' : 'pan-y' }}>
            {isVideo ? <video src={preview} className="zuno-story-media" controls playsInline onLoadedMetadata={event => { const duration = event.currentTarget.duration || 0; setVideoDuration(duration); setVideoStart(0); setVideoEnd(Math.min(duration, 60)); }} style={{ transform: `translate(${mediaTransform.x}px, ${mediaTransform.y}px) scale(${mediaTransform.scale}) rotate(${mediaTransform.rotation}deg)`, touchAction:'none', objectFit:'contain', background:'#000' }} onPointerDown={mediaPointerDown} onPointerMove={mediaPointerMove} onPointerUp={mediaPointerUp} onPointerCancel={mediaPointerUp}/> : <img src={preview} className="zuno-story-media" alt="Vista previa de historia" style={{ transform: `translate(${mediaTransform.x}px, ${mediaTransform.y}px) scale(${mediaTransform.scale}) rotate(${mediaTransform.rotation}deg)`, touchAction:'none', objectFit:'contain', background:'#000' }} onPointerDown={mediaPointerDown} onPointerMove={mediaPointerMove} onPointerUp={mediaPointerUp} onPointerCancel={mediaPointerUp}/>}
            <canvas ref={canvasRef} className="zuno-story-drawing" style={{ pointerEvents: drawMode ? 'auto' : 'none' }}/>
            {imageOverlays.map(item=><img key={item.id} src={item.src} alt="Fotografía superpuesta" className="zuno-story-image-overlay" draggable="false" style={{left:item.x+'%',top:item.y+'%',transform:'translate(-50%,-50%) scale('+item.scale+') rotate('+item.rotation+'deg)'}} onPointerDown={event=>overlayPointerDown(event,item)} onPointerMove={overlayPointerMove} onPointerUp={overlayPointerUp} onPointerCancel={overlayPointerUp}/>)}
            {stickers.map(item => { const editing = activeId === item.id && ['text','hashtag','mention','question','link'].includes(item.type); if (editing && !item.value.trim()) return null; return <button type="button" key={item.id} className={'zuno-story-sticker'+(activeId === item.id ? ' active' : '')+(['question','poll'].includes(item.type) ? ' story-interactive-sticker zuno-story-sticker-interactive story-editor-'+item.type : '')} style={{ left: item.x+'%', top: item.y+'%', color: item.color, transform: 'translate(-50%,-50%) scale('+item.scale+') rotate('+item.rotation+'deg)' }} onPointerDown={event => pointerDown(event, item)} onClick={() => { setActiveId(item.id); setDraft(item.value); setShowColorPalette(false) }}>{item.type === 'question' ? <><strong className="story-interactive-prompt">{item.value}</strong><div className="story-question-answer story-editor-question-preview"><span>Escribí tu respuesta…</span><b>Enviar</b></div></> : item.type === 'poll' ? <><strong className="story-interactive-prompt">{item.value}</strong><div className="story-poll-options story-editor-poll-preview">{(item.options || ['Opción 1','Opción 2']).map((option,index) => <span key={index}><b>{option}</b></span>)}</div></> : editing ? null : item.value}</button> })}
            {!stickers.length && !drawMode && <div className="zuno-story-stage-hint" onClick={() => setPanel('stickers')}>Deslizá hacia arriba para agregar stickers ↑</div>}
            {music && <div className={'zuno-story-music-chip'+(drag?.id === '__music__' ? ' active' : '')} style={{ left: musicPosition.x+'%', top: musicPosition.y+'%' }} onPointerDown={event => pointerDown(event, { id: '__music__', value: music.title })}><Music2 size={14}/><span>{music.title}</span><small>{music.duration || 15}s</small></div>}
          </div>
        </div>
        {isVideo && videoDuration > 0 && <div className="zuno-story-video-trim"><strong>Recortar video · máximo 60 segundos</strong><label>Desde {videoStart.toFixed(1)} s</label><input type="range" min="0" max={Math.max(0,Math.min(videoDuration-1,videoEnd-1))} step="0.1" value={videoStart} onChange={event => { const value=Number(event.target.value); setVideoStart(value); setVideoEnd(current => Math.max(value+1,Math.min(current,value+60,videoDuration))) }}/><label>Hasta {videoEnd.toFixed(1)} s</label><input type="range" min={Math.min(videoDuration,videoStart+1)} max={Math.min(videoDuration,videoStart+60)} step="0.1" value={Math.max(videoStart+1,videoEnd)} onChange={event => { const value=Number(event.target.value); setVideoEnd(value); setMusic(current => current ? {...current,duration:Math.min(current.duration||15,value-videoStart)} : current) }}/><small>Duración elegida: {Math.max(0,videoEnd-videoStart).toFixed(1)} s</small></div>}
        {drawMode && <div className="zuno-story-draw-tools"><span>Dibujar</span>{COLORS.map(c => <button key={c} aria-label={'Color '+c} className={brushColor===c?'active':''} style={{background:c}} onClick={() => setBrushColor(c)}/>)}<input aria-label="Grosor del trazo" type="range" min="2" max="18" value={brushSize} onChange={e => setBrushSize(Number(e.target.value))}/><button onClick={() => setPaths(p => p.slice(0,-1))}><Undo2 size={17}/></button></div>}
        {active && ['text','hashtag','mention','question','poll','link'].includes(active.type) && <div className="zuno-story-inline-editor" style={{left:active.x+'%',top:active.y+'%'}} onPointerDown={event=>event.stopPropagation()}>
          {active.type==='poll'?<div className="zuno-story-inline-card"><input autoFocus value={draft} maxLength={120} onChange={event=>{setDraft(event.target.value);updateSticker(active.id,{value:event.target.value})}} placeholder="Escribí tu pregunta"/>{(active.options||['Opción 1','Opción 2']).map((option,index)=><input key={index} value={option} maxLength={40} onChange={event=>updateSticker(active.id,{options:(active.options||['Opción 1','Opción 2']).map((value,i)=>i===index?event.target.value:value)})} placeholder={'Opción '+(index+1)}/>)}</div>:<input autoFocus value={draft} maxLength={active.type==='question'?120:240} type={active.type==='link'?'url':'text'} inputMode={active.type==='link'?'url':'text'} onChange={event=>{const value=event.target.value;const caret=event.target.selectionStart??value.length;const match=value.slice(0,caret).match(/@([a-zA-Z0-9._]*)$/);const validNames=[...value.matchAll(/@([a-zA-Z0-9._]{1,30})/g)].map(match=>match[1].toLowerCase());setDraft(value);updateSticker(active.id,{value,mentions:(active.mentions||[]).filter(person=>validNames.includes(String(person.username).toLowerCase()))});if(match){setMentionQuery(match[1]);setMentionRange({start:caret-match[0].length,end:caret})}else{setMentionQuery(null);setMentionRange(null);setMentionResults([])}}} onBlur={event=>{if(!event.relatedTarget?.closest?.('.zuno-story-mention-suggestions')&&!event.currentTarget.value.trim()){setStickers(items=>items.filter(item=>item.id!==active.id));setActiveId(null);setMentionQuery(null);setMentionResults([])}}} aria-label="Editar texto de historia" placeholder={active.type==='mention'?'Escribí @ para mencionar a alguien':active.type==='hashtag'?'Escribí un #hashtag':active.type==='link'?'https://tusitio.com':active.type==='question'?'Escribí tu pregunta':'Escribí algo…'}/>}
          {(mentionLoading||mentionResults.length>0)&&<div className="zuno-story-mention-suggestions">{mentionLoading&&<small>Buscando personas…</small>}{mentionResults.map(person=><button type="button" key={person.id} onPointerDown={event=>event.stopPropagation()} onClick={()=>chooseMention(person)}><span className="zuno-story-mention-avatar">{person.avatar_url?<img src={person.avatar_url} alt=""/>:(person.display_name||person.username||'?').slice(0,1).toUpperCase()}</span><span><strong>{person.display_name||person.username}</strong><small>@{person.username}</small></span></button>)}</div>}
        </div>}
        {active && showColorPalette && <div className="zuno-story-color-palette">{COLORS.map(colorValue=><button key={colorValue} type="button" aria-label={'Color '+colorValue} className={active.color===colorValue?'active':''} style={{background:colorValue}} onContextMenu={event=>{event.preventDefault();colorInputRef.current?.click()}} onClick={()=>updateSticker(active.id,{color:colorValue})}/>)}<button type="button" className="zuno-story-eyedropper" aria-label="Tomar color de la foto" title="Tomar color de la foto" onClick={async()=>{if(window.EyeDropper){try{const picked=await new window.EyeDropper().open();updateSticker(active.id,{color:picked.sRGBHex})}catch{}}else colorInputRef.current?.click()}}><Pipette size={15}/></button><label className="zuno-story-custom-color" title="Elegir cualquier color"><Palette size={15}/><input ref={colorInputRef} type="color" aria-label="Elegir color personalizado" value={active.color||'#ffffff'} onChange={event=>updateSticker(active.id,{color:event.target.value})}/></label></div>}
        {panel === 'stickers' && <div className="zuno-story-bottom-sheet">
          <div className="zuno-story-sheet-head"><span/><strong>Stickers</strong><button onClick={() => setPanel('')}><X size={18}/></button></div>
          <div className="zuno-story-sticker-grid">{STICKERS.map(item => { const Icon=item.icon; return <button type="button" key={item.type} onClick={() => addSticker(item.type)}><Icon/><span>{item.label}</span></button> })}</div>
          
        </div>}
        {panel === 'location' && <div className="zuno-story-bottom-sheet zuno-story-location-sheet">
          <div className="zuno-story-sheet-head"><span/><strong>Agregar ubicación</strong><button type="button" onClick={() => setPanel('stickers')} aria-label="Cerrar ubicaciones"><X size={18}/></button></div>
          <div className="zuno-story-location-search"><Search size={18}/><input autoFocus value={locationQuery} onChange={event => setLocationQuery(event.target.value)} placeholder="Buscar lugares cercanos…"/></div>
          <small className="zuno-story-location-note">{locationCoordinates ? 'Lugares sugeridos cerca de tu ubicación' : 'Activá la ubicación del dispositivo para ver sugerencias cercanas, o buscá un lugar por nombre.'}</small><small className="zuno-story-location-attribution">Lugares de OpenStreetMap · © colaboradores</small>
          {locationLoading && <p className="zuno-story-location-status">Buscando lugares…</p>}
          {locationError && <p className="zuno-story-location-error">{locationError}</p>}
          <div className="zuno-story-location-results">
            {locationResults.map(place => <button type="button" className="zuno-story-location-result" key={place.id} onClick={() => {
              addSticker('location', '📍 ' + place.name, { name: place.name, label: place.label, latitude: place.lat, longitude: place.lon, osmId: place.osmId, osmType: place.osmType })
            }}>
              <span className="zuno-story-location-pin"><MapPin size={17}/></span>
              <span><strong>{place.name}</strong><small>{place.label}</small></span>
              <Plus size={17}/>
            </button>)}
            {!locationLoading && !locationError && !locationResults.length && <p className="zuno-story-location-status">{locationQuery.trim().length >= 2 ? 'No encontramos ese lugar. Probá con otro nombre.' : locationCoordinates ? 'No encontramos lugares cercanos en este momento.' : 'Esperando permiso de ubicación…'}</p>}
          </div>
        </div>}
        {panel === 'music' && <div className="zuno-story-bottom-sheet">
          <div className="zuno-story-sheet-head"><span/><strong>Agregar música</strong><button onClick={() => setPanel('')}><X size={18}/></button></div>
          <div className="zuno-story-music-search"><Search size={18}/><input value={musicQuery} onChange={e => setMusicQuery(e.target.value)} placeholder="Buscar una canción"/></div>
          <small className="zuno-story-music-note">Buscá audio con licencias Creative Commons disponibles para reutilización. Se mostrará la atribución correspondiente.</small>
          {musicLoading && <p className="zuno-story-music-note">Buscando canciones…</p>}{musicError && <p className="zuno-story-music-note">{musicError}</p>}
          {musicResults.map(track => <button className={'zuno-story-track'+(music?.url===track.url?' selected':'')} key={track.id} onClick={() => { const limit=Math.min(isVideo ? 60 : 15, isVideo && videoEnd > videoStart ? videoEnd-videoStart : 15); setMusic({ title: track.title, artist: track.creator || '', url: track.url, license: track.license, attribution: track.attribution || '', landingUrl: track.foreign_landing_url || '', thumbnail: track.thumbnail || track.thumbnail_url || '', start: 0, duration: limit }); setMusicTrackDuration(Number(track.duration)||0); setMusicPlaying(false); setPanel('music-clip') }}><span><Music2/></span><span className="zuno-story-track-copy"><strong>{track.title}</strong><small>{track.creator || 'Artista'} · {track.license}</small></span><Plus size={17}/></button>)}
          {!musicLoading && musicQuery.trim().length >= 2 && !musicResults.length && !musicError && <p className="zuno-story-music-note">No encontramos canciones con esa búsqueda.</p>}
          
        </div>}
        {panel === 'music-clip' && <div className="zuno-story-bottom-sheet">
          <div className="zuno-story-sheet-head"><button type="button" onClick={() => { setPanel('music'); setMusicPlaying(false); musicPreviewRef.current?.pause() }}>‹</button><strong>Elegí el fragmento</strong><button type="button" onClick={() => { setPanel(''); setMusic(null); setMusicPlaying(false); musicPreviewRef.current?.pause() }}>Cancelar</button></div>
          {music && <div className="zuno-story-selected-music"><div className="zuno-story-music-picked"><span className="zuno-story-music-art">{music.thumbnail ? <img src={music.thumbnail} alt=""/> : <Music2/>}</span><span><strong>{music.title}</strong><small>{music.artist || 'Artista'}</small></span><button type="button" onClick={() => { setMusic(null); setMusicPlaying(false) }}>Quitar</button></div><audio ref={musicPreviewRef} preload="metadata" src={music.url} onLoadedMetadata={event => { const duration=event.currentTarget.duration||0; setMusicTrackDuration(duration); setMusic(current => current ? {...current,start:Math.min(Number(current.start)||0,Math.max(0,duration-(current.duration||15)))} : current) }} onTimeUpdate={event => { const audio=event.currentTarget; if(audio.currentTime >= (Number(music?.start)||0)+(Number(music?.duration)||15)){audio.pause();audio.currentTime=(Number(music?.start)||0);setMusicPlaying(false)}}} onPause={() => setMusicPlaying(false)}/><button type="button" className="zuno-story-preview-play" onClick={() => { const audio=musicPreviewRef.current; if(!audio)return; if(audio.paused){audio.currentTime=Number(music.start)||0;audio.play().then(()=>setMusicPlaying(true)).catch(()=>setMusicPlaying(false))}else audio.pause() }}>{musicPlaying ? 'Pausar vista previa' : '▶ Escuchar fragmento'}</button><label>Elegí el momento de la canción <strong>{(music.start||0).toFixed(1)} s</strong></label><div className="zuno-story-waveform" aria-hidden="true">{Array.from({length:44},(_,i)=><i key={i} style={{height:(8+Math.abs(Math.sin(i*2.37)*Math.cos(i*.43))*24)+'px'}}/>)}</div><input className="zuno-story-clip-range" aria-label="Mover fragmento musical" type="range" min="0" max={Math.max(0,musicTrackDuration-(music.duration||15))} step="0.1" value={Math.min(music.start||0,Math.max(0,musicTrackDuration-(music.duration||15)))} onChange={event => {const start=Number(event.target.value);setMusic(current=>({...current,start}));if(musicPreviewRef.current){musicPreviewRef.current.currentTime=start;if(!musicPreviewRef.current.paused)musicPreviewRef.current.play().catch(()=>{})}}}/><label>Duración del fragmento <strong>{music.duration||15} s</strong></label><input className="zuno-story-clip-range" aria-label="Duración musical" type="range" min="5" max={Math.max(5,Math.min(isVideo?60:15,videoDuration?Math.max(5,videoEnd-videoStart):(isVideo?60:15),musicTrackDuration||60))} step="1" value={Math.min(music.duration||15,Math.max(5,Math.min(isVideo?60:15,videoDuration?Math.max(5,videoEnd-videoStart):(isVideo?60:15),musicTrackDuration||60)))} onChange={event=>setMusic(current=>({...current,duration:Number(event.target.value)}))}/><small>{music.attribution}</small><button type="button" className="zuno-story-music-done" onClick={() => { setPanel(''); setMusicPlaying(false); musicPreviewRef.current?.pause() }}>Listo</button></div>}
        </div>}
        <div className="zuno-story-bottom-controls">
          <button className="zuno-story-gallery-mini" onClick={() => overlayInputRef.current?.click()} aria-label="Agregar foto superpuesta"><ImagePlus/></button>
          <input className="zuno-story-caption" value={caption} onChange={event => setCaption(event.target.value)} maxLength={240} placeholder="Agregá un texto..."/>
          <div className="zuno-story-publish-actions"><select aria-label="Dónde publicar la historia" value={publishDestination} onChange={event=>setPublishDestination(event.target.value)} disabled={busy}><option value="story">Solo historia</option><option value="story_and_album" disabled={isVideo}>Historia y álbum privado</option></select><button className="zuno-story-share" disabled={busy || (publishDestination==='story_and_album' && isVideo)} onClick={publish}>{busy ? 'Publicando…' : 'Tu historia'} <Send size={16}/></button></div>
        </div>
        {publishError && <p className="zuno-story-publish-error" role="alert">{publishError}</p>}
        {locationError && <p className="zuno-story-error">{locationError}</p>}
        <input ref={overlayInputRef} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={event=>{addImageOverlay(event.target.files?.[0]);event.target.value=''}}/>
        <input ref={inputRef} type="file" hidden accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={event => { chooseFile(event.target.files?.[0]); event.target.value = '' }}/>
      </>}
    </section>
    <style>{`
       .zuno-story-composer-backdrop{position:fixed;inset:0;z-index:2147483000;background:#05060a;display:flex;align-items:center;justify-content:center;padding:0}
      .zuno-story-composer{position:relative;width:min(100%,560px);height:100dvh;max-height:980px;background:#090a0f;color:#fff;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 90px #0009}
      .zuno-story-start-header{height:58px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 18px;border-bottom:1px solid #ffffff18}
      .zuno-story-start-header button,.zuno-story-topbar button{background:#ffffff18;color:#fff;border:0;width:38px;height:38px;border-radius:50%;display:grid;place-items:center}
      .zuno-story-start-body{flex:1;display:flex;flex-direction:column;justify-content:center;padding:22px;gap:22px}
      .zuno-story-start-preview{min-height:300px;border-radius:24px;background:radial-gradient(circle at 25% 25%,#6d28d9 0,#252044 35%,#111827 78%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px}
      .zuno-story-start-preview strong{font-size:22px}.zuno-story-start-preview small{color:#c4c4d2}
      .zuno-story-source-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
      .zuno-story-source-grid button{background:#1b1d27;color:white;border:1px solid #383b49;border-radius:18px;padding:20px 12px;display:flex;align-items:center;flex-direction:column;gap:8px}
      .zuno-story-source-grid svg{width:27px;height:27px;color:#d8b4fe}.zuno-story-source-grid small{font-size:11px;color:#a9aaba}
      .zuno-story-topbar{height:58px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 12px;gap:10px}
      .zuno-story-top-actions{display:flex;align-items:center;gap:7px}.zuno-story-top-actions button{width:36px;height:36px}.zuno-story-top-actions button.selected{background:#9333ea}.zuno-story-top-actions .zuno-story-trash{background:#ffffff18;color:#fff;transition:background .15s,transform .15s}.zuno-story-top-actions .zuno-story-trash.dragging{background:#e5484d;color:#fff;transform:scale(1.08)}.zuno-story-top-actions .zuno-story-trash.over{background:#ff334f;color:#fff;transform:scale(1.2);box-shadow:0 0 0 5px #ff334f44}
      .zuno-story-stage-wrap{flex:1;min-height:0;display:flex;justify-content:center;padding:0 10px}
      .zuno-story-stage{position:relative;width:100%;height:100%;max-width:480px;overflow:hidden;border-radius:16px;background:#101116;touch-action:pan-y}
      .zuno-story-media{width:100%;height:100%;object-fit:contain!important;display:block;transform-origin:center center;touch-action:none;user-select:none;background:#000}
      .zuno-story-drawing{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
      .zuno-story-sticker{position:absolute;z-index:2;max-width:85%;border:0;border-radius:8px;padding:7px 11px;background:rgba(15,15,20,.48);font-weight:750;font-size:19px;white-space:pre-wrap;text-shadow:0 1px 4px #0008;touch-action:none;user-select:none}
      .zuno-story-sticker.active{outline:1px dashed #fff;outline-offset:5px}
      .zuno-story-stage-hint{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);background:#0009;padding:8px 14px;border-radius:22px;font-size:12px;white-space:nowrap;color:#fff}
      .zuno-story-music-chip{position:absolute;top:14px;left:14px;display:flex;align-items:center;gap:7px;padding:8px 12px;background:#171923d9;border-radius:10px;font-size:12px}
      .zuno-story-bottom-controls{flex:none;display:flex;align-items:center;gap:9px;padding:12px 14px max(14px,env(safe-area-inset-bottom))}
      .zuno-story-gallery-mini{width:42px;height:42px;flex:none;border:1px solid #414452;border-radius:50%;background:#20222d;color:#fff;display:grid;place-items:center}
      .zuno-story-caption{background:#20222d;color:#fff;border:1px solid #414452;border-radius:24px;padding:12px 15px;min-width:0;flex:1}
      .zuno-story-publish-actions{display:flex;align-items:center;gap:7px;min-width:0}.zuno-story-publish-actions select{max-width:145px;min-width:0;background:#20212b;color:#fff;border:1px solid #ffffff30;border-radius:12px;padding:9px 7px;font-size:11px}.zuno-story-publish-actions select:disabled{opacity:.55}.zuno-story-share{border:0;border-radius:24px;padding:12px 15px;background:#fff;color:#17131f;font-weight:800;display:flex;align-items:center;gap:7px;white-space:nowrap}.zuno-story-share:disabled{opacity:.6}
      .zuno-story-bottom-sheet{position:absolute;z-index:5;left:0;right:0;bottom:0;max-height:58%;overflow:auto;background:#1b1c25;border-radius:22px 22px 0 0;padding:10px 16px max(18px,env(safe-area-inset-bottom));box-shadow:0 -14px 45px #0008}
      .zuno-story-sheet-head{height:34px;display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.zuno-story-sheet-head>span{width:34px}.zuno-story-sheet-head button{border:0;background:transparent;color:white}
      .zuno-story-sticker-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      .zuno-story-sticker-grid button{min-height:74px;border:1px solid #3a3c49;border-radius:13px;background:#282a36;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px}.zuno-story-sticker-grid svg{width:23px;height:23px}.zuno-story-sticker-grid span{font-size:12px}
      .zuno-story-emoji-row{display:flex;justify-content:space-between;gap:5px;padding-top:14px}.zuno-story-emoji-row button{font-size:24px;border:0;background:transparent}
      .zuno-story-mention-suggestions{position:relative;z-index:8;display:flex;flex-direction:column;max-height:190px;overflow:auto;margin-top:7px;border:1px solid #ffffff20;border-radius:12px;background:#252733;box-shadow:0 12px 30px #0008}.zuno-story-mention-suggestions>button{display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;border-bottom:1px solid #ffffff12;background:transparent;color:#fff;text-align:left}.zuno-story-mention-suggestions>button>span:last-child{display:flex;flex-direction:column;gap:2px}.zuno-story-mention-suggestions strong{font-size:12px}.zuno-story-mention-suggestions small{font-size:10px;color:#b7b8c5}.zuno-story-mention-avatar{width:34px;height:34px;flex:none;display:grid;place-items:center;border-radius:50%;overflow:hidden;background:#454052;font-size:12px;font-weight:800}.zuno-story-mention-avatar img{width:100%;height:100%;object-fit:cover}.zuno-story-mention-suggestions>small{padding:10px;color:#c4c4ce;font-size:11px}
      .zuno-story-edit-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:9px}.zuno-story-edit-controls>button:not(:last-child){width:18px;height:18px;border-radius:50%;border:1px solid #fff5}.zuno-story-edit-controls>button.active{outline:2px solid white;outline-offset:2px}.zuno-story-edit-controls label{display:flex;align-items:center;gap:4px;font-size:10px;color:#ddd}.zuno-story-edit-controls input{width:65px}.zuno-story-edit-controls button:last-child{background:#9333ea;color:#fff;border:0;border-radius:50%;width:30px;height:30px;display:grid;place-items:center}
      .zuno-story-draw-tools{flex:none;display:flex;align-items:center;justify-content:center;gap:9px;padding:10px;background:#191b25}.zuno-story-draw-tools>button:not(:last-child){width:20px;height:20px;border-radius:50%;border:1px solid #fff7}.zuno-story-draw-tools>button.active{outline:2px solid white;outline-offset:2px}.zuno-story-draw-tools span{font-size:12px}.zuno-story-draw-tools input{width:70px}
      .zuno-story-music-sheet{max-height:76%;background:#171820;border:1px solid #ffffff12}.zuno-story-music-search{display:flex;align-items:center;gap:9px;background:#292b35;border:1px solid #ffffff12;border-radius:14px;padding:12px}.zuno-story-music-search input{background:transparent;border:0;outline:0;color:#fff;flex:1;min-width:0;font-size:14px}
      .zuno-story-music-note{display:block;color:#b6b7c3;margin:10px 2px;font-size:11px;line-height:1.4}
      .zuno-story-track{width:100%;display:flex;align-items:center;gap:12px;padding:11px 5px;background:transparent;color:#fff;border:0;border-bottom:1px solid #ffffff12;text-align:left}.zuno-story-track>span:first-child{width:44px;height:44px;flex:none;border-radius:9px;background:linear-gradient(135deg,#9333ea,#ec4899);display:grid;place-items:center}.zuno-story-track-copy{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}.zuno-story-track-copy strong{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.zuno-story-track-copy small{font-size:10px;color:#b6b7c3}.zuno-story-track>svg:last-child{margin-left:auto;flex:none}.zuno-story-selected-music{display:grid;gap:9px;margin-top:10px;padding:12px;background:#292b35;border:1px solid #ffffff18;border-radius:14px;font-size:12px}.zuno-story-selected-music audio{display:none}.zuno-story-selected-music small{color:#c3c4ce}.zuno-story-selected-music label{display:flex;justify-content:space-between;font-size:11px;color:#ddd}.zuno-story-selected-music input,.zuno-story-video-trim input{width:100%;accent-color:#d946ef}.zuno-story-music-picked{display:flex;align-items:center;gap:10px}.zuno-story-music-picked>span:nth-child(2){display:flex;flex-direction:column;gap:3px;min-width:0;flex:1}.zuno-story-music-picked strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.zuno-story-music-picked small{color:#aaa}.zuno-story-music-picked button{border:0;border-radius:18px;background:#454754;color:white;padding:7px 11px;font-size:11px}.zuno-story-music-art{width:42px;height:42px;border-radius:7px;overflow:hidden;background:linear-gradient(135deg,#9333ea,#ec4899);display:grid;place-items:center;flex:none}.zuno-story-music-art img{width:100%;height:100%;object-fit:cover}.zuno-story-preview-play,.zuno-story-music-done{width:100%;border:0;border-radius:22px;padding:10px 14px;background:#fff;color:#171820;font-weight:750}.zuno-story-waveform{height:43px;display:flex;align-items:center;justify-content:space-between;gap:2px;padding:0 3px;overflow:hidden}.zuno-story-waveform i{display:block;flex:1;min-width:2px;border-radius:4px;background:linear-gradient(180deg,#e879f9,#9333ea)}.zuno-story-clip-range{margin-top:-6px}.zuno-story-selected-music .zuno-story-music-done{margin-top:5px}.zuno-story-music-chip{position:absolute;z-index:4;display:flex;align-items:center;gap:7px;padding:8px 12px;background:#171923d9;border-radius:10px;font-size:12px;max-width:85%;touch-action:none;user-select:none}.zuno-story-music-chip.active{outline:1px dashed #fff;outline-offset:4px}.zuno-story-stage-wrap{position:relative}
      .zuno-story-image-overlay{position:absolute;z-index:3;width:min(48%,220px);max-height:58%;object-fit:contain;border-radius:5px;touch-action:none;user-select:none;cursor:grab;filter:drop-shadow(0 3px 8px #0008)}
      .zuno-story-inline-editor{position:absolute;z-index:12;transform:translate(-50%,-50%);width:min(86%,360px);pointer-events:auto}
      .zuno-story-inline-editor>input,.zuno-story-inline-card input{display:block;width:100%;box-sizing:border-box;padding:9px 12px;border:1px solid #ffffff55;border-radius:10px;background:#111827d9;color:#fff;text-align:center;font-size:18px;font-weight:600;outline:0;box-shadow:0 4px 18px #0007}
      .zuno-story-inline-card{display:grid;gap:6px;padding:9px;border-radius:13px;background:#171923ef;border:1px solid #ffffff30}
      .zuno-story-inline-card input{font-size:14px;text-align:left}
      .zuno-story-color-palette{position:absolute;z-index:14;left:50%;bottom:84px;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:8px;width:min(92%,390px);padding:10px 12px;border:1px solid #ffffff28;border-radius:22px;background:#15151bdc;backdrop-filter:blur(18px);box-shadow:0 8px 30px #0009}
      .zuno-story-color-palette button{width:23px;height:23px;border:2px solid #ffffff65;border-radius:50%;padding:0;cursor:pointer}
      .zuno-story-color-palette button.active{outline:2px solid #fff;outline-offset:2px}.zuno-story-eyedropper{display:grid;place-items:center;width:25px;height:25px;border:1px solid #ffffff70;border-radius:50%;background:#252733;color:#fff;cursor:pointer}.zuno-story-custom-color{position:relative;display:grid;place-items:center;width:25px;height:25px;border:1px solid #ffffff70;border-radius:50%;overflow:hidden;color:#fff}.zuno-story-custom-color input{position:absolute;inset:-5px;width:36px;height:36px;opacity:0;cursor:pointer}
      .zuno-story-video-trim{position:absolute;z-index:9;left:14px;right:14px;bottom:10px;display:grid;gap:5px;margin:0;padding:10px 13px;background:rgba(20,21,29,.88);border:1px solid #ffffff2b;border-radius:14px;backdrop-filter:blur(14px);box-shadow:0 8px 28px #0008}
      .zuno-story-video-trim strong{font-size:11px}
      .zuno-story-video-trim label,.zuno-story-video-trim small{font-size:10px;color:#f1f1f5}
      .zuno-story-video-trim input{height:18px;margin:0;accent-color:#fff}
      .zuno-story-video-trim input[type=range]{touch-action:pan-x}.zuno-story-video-trim strong{font-size:12px}.zuno-story-video-trim label,.zuno-story-video-trim small{font-size:11px;color:#c4c4ce}
      .zuno-story-error{color:#fda4af;font-size:12px;margin:0 14px 8px}
      .zuno-story-location-search{display:flex;align-items:center;gap:9px;background:#30313c;border:1px solid #ffffff20;border-radius:12px;padding:11px 12px}
      .zuno-story-location-search input{flex:1;min-width:0;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:14px}
      .zuno-story-location-note,.zuno-story-location-status,.zuno-story-location-attribution{display:block;margin:9px 2px;color:#b6b7c3;font-size:11px;line-height:1.45}
      .zuno-story-location-attribution{margin:5px 2px;color:#858596;font-size:9px}.zuno-story-location-error{margin:9px 2px;color:#fda4af;font-size:11px;line-height:1.45}
      .zuno-story-location-results{display:flex;flex-direction:column;max-height:36vh;overflow-y:auto}
      .zuno-story-location-result{display:flex;align-items:center;gap:11px;width:100%;padding:11px 3px;border:0;border-bottom:1px solid #ffffff12;background:transparent;color:#fff;text-align:left}
      .zuno-story-location-result>span:nth-child(2){display:flex;flex:1;min-width:0;flex-direction:column;gap:3px}
      .zuno-story-location-result strong{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .zuno-story-location-result small{font-size:10px;color:#b6b7c3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .zuno-story-location-pin{display:grid;place-items:center;width:36px;height:36px;flex:none;border-radius:11px;background:#9333ea2b;color:#d8b4fe}
      .zuno-story-publish-error{margin:0 14px 10px;padding:10px 12px;border:1px solid #f871714d;border-radius:10px;background:#7f1d1d33;color:#fecaca;font-size:12px;line-height:1.45}
      .zuno-story-camera-backdrop{position:fixed!important;inset:0!important;top:0!important;left:0!important;right:0!important;bottom:0!important;z-index:2147483647!important;width:100vw;height:100dvh;min-height:100%;background:#000;display:flex;align-items:stretch;justify-content:stretch;padding:0!important;margin:0!important}
      .zuno-story-camera{position:fixed!important;inset:0!important;top:0!important;left:0!important;width:100vw!important;height:100dvh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;background:#000;color:#fff;display:flex;flex-direction:column;overflow:hidden;box-shadow:none!important}
      .zuno-story-camera>header{position:absolute;z-index:3;top:0;left:0;right:0;height:calc(62px + env(safe-area-inset-top));padding:env(safe-area-inset-top) 16px 0;display:flex;align-items:center;justify-content:space-between;background:linear-gradient(#000b,transparent);color:#fff}
      .zuno-story-camera>header button{width:42px;height:42px;border:0;border-radius:50%;background:#ffffff24;color:#fff;display:grid;place-items:center}
      .zuno-story-camera-preview{position:absolute;inset:0;width:100vw;height:100dvh;min-height:100%;background:#000;display:flex;align-items:center;justify-content:center;overflow:hidden}
      .zuno-story-camera-preview video{position:absolute!important;inset:0!important;top:0!important;left:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;object-fit:cover!important;display:block!important;background:#000}
      .zuno-story-camera-status{position:absolute;z-index:2;top:calc(74px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);padding:7px 12px;border-radius:18px;background:#0008;color:#fff;font-size:12px;white-space:nowrap}
      .zuno-story-camera>footer{position:absolute;z-index:3;left:0;right:0;bottom:0;min-height:138px;padding:20px 24px calc(24px + env(safe-area-inset-bottom));display:flex;align-items:center;justify-content:center;gap:30px;background:linear-gradient(transparent,#000b);color:#fff}
      .zuno-story-camera>footer>button{min-width:54px;min-height:54px;border:0;border-radius:28px;background:#ffffff24;color:#fff;font-weight:700}
      .zuno-story-camera>footer>button:first-child{width:76px;height:76px;border:4px solid #fff;border-radius:50%;background:#ffffff30;display:grid;place-items:center}
      .zuno-story-camera-shutter{width:58px;height:58px;border-radius:50%;background:#fff;display:block}
      .zuno-story-camera>footer>button.recording{background:#dc2626}
      @media(min-width:700px){.zuno-story-composer{height:min(94dvh,900px);border-radius:22px;border:1px solid #ffffff24}.zuno-story-composer-backdrop{background:#000c;padding:18px}.zuno-story-stage-wrap{padding-bottom:8px}}

      /* ZUNO Stories: editor inmersivo, responsive y centrado en el contenido */
      .zuno-story-composer-backdrop{background:rgba(0,0,0,.96);padding:24px;backdrop-filter:blur(18px)}
      .zuno-story-composer{width:min(100%,1180px);height:min(94dvh,940px);max-height:none;border:1px solid #ffffff1c;border-radius:18px;background:#08090d;box-shadow:0 30px 110px #000b}
      .zuno-story-start-header{height:66px;padding:0 24px;border-bottom:1px solid #ffffff16}
      .zuno-story-start-header strong{font-size:16px;letter-spacing:.1px}
      .zuno-story-start-body{width:min(100%,760px);align-self:center;justify-content:center;gap:28px;padding:32px}
      .zuno-story-start-preview{min-height:clamp(280px,48vh,510px);border:1px solid #ffffff20;border-radius:18px;background:radial-gradient(ellipse at 50% 0%,#49305c 0,#17141f 45%,#0d0e13 100%);position:relative;overflow:hidden}
      .zuno-story-start-preview:before{content:"";position:absolute;inset:12px;border:1px solid #ffffff14;border-radius:13px;pointer-events:none}
      .zuno-story-start-preview svg{color:#f1a5d5;filter:drop-shadow(0 4px 18px #ec489955)}
      .zuno-story-start-preview strong{font:700 24px Manrope,sans-serif;letter-spacing:-.6px}
      .zuno-story-start-preview small{font-size:13px;color:#c9c1d1}
      .zuno-story-source-grid{grid-template-columns:1fr 1fr;gap:14px}
      .zuno-story-source-grid button{min-height:100px;flex-direction:row;justify-content:flex-start;text-align:left;padding:18px 22px;border-radius:14px;background:#171820;border-color:#ffffff20;transition:background .18s,border-color .18s,transform .18s}
      .zuno-story-source-grid button:hover{background:#24212d;border-color:#d98acb;transform:translateY(-2px)}
      .zuno-story-source-grid button svg{width:25px;height:25px;flex:none;color:#f0a2d5}
      .zuno-story-source-grid button strong{font-size:14px}
      .zuno-story-source-grid button small{grid-column:2;font-size:11px}
      .zuno-story-topbar{height:68px;padding:0 20px;border-bottom:1px solid #ffffff12}
      .zuno-story-top-actions{gap:10px}
      .zuno-story-top-actions button,.zuno-story-start-header button{width:40px;height:40px;border:1px solid #ffffff12;background:#1a1b22;transition:background .18s,transform .18s}
      .zuno-story-top-actions button:hover,.zuno-story-start-header button:hover{background:#34303c;transform:translateY(-1px)}
      .zuno-story-top-actions button.selected{background:#8b3e78;border-color:#d98acb}
      .zuno-story-stage-wrap{padding:14px 20px 8px;min-height:0}
      .zuno-story-stage{width:auto;height:100%;max-width:min(100%,520px);aspect-ratio:9/16;border-radius:12px;background:#111}
      .zuno-story-bottom-controls{padding:14px 22px max(18px,env(safe-area-inset-bottom));border-top:1px solid #ffffff12;background:#0b0c11}
      .zuno-story-gallery-mini{border-color:#ffffff24;background:#1a1b22}
      .zuno-story-caption{background:#191a22;border-color:#ffffff20}
      .zuno-story-publish-actions select{background:#191a22;border-color:#ffffff20}
      .zuno-story-share{background:linear-gradient(110deg,#f0a2d5,#c68af2);color:#17101b;padding:12px 20px}
      .zuno-story-bottom-sheet{background:#171820;border:1px solid #ffffff1b;border-bottom:0;box-shadow:0 -20px 70px #000b}
      .zuno-story-sticker-grid button{background:#22232d;border-color:#ffffff18}
      .zuno-story-music-sheet{background:#111219}
      @media(max-width:699px){
        .zuno-story-composer-backdrop{padding:0;background:#000}
        .zuno-story-composer{width:100vw;height:100dvh;max-height:none;border:0;border-radius:0}
        .zuno-story-start-header{height:calc(58px + env(safe-area-inset-top));padding:env(safe-area-inset-top) 16px 0}
        .zuno-story-start-body{width:100%;padding:18px;gap:18px}
        .zuno-story-start-preview{min-height:clamp(280px,52dvh,520px);border-radius:16px}
        .zuno-story-source-grid{gap:10px}
        .zuno-story-source-grid button{min-height:90px;padding:13px 10px;gap:8px;flex-direction:column;align-items:center;text-align:center}
        .zuno-story-source-grid button small{font-size:10px}
        .zuno-story-topbar{height:calc(58px + env(safe-area-inset-top));padding:env(safe-area-inset-top) 10px 0;gap:6px}
        .zuno-story-top-actions{gap:5px}
        .zuno-story-top-actions button{width:34px;height:34px}
        .zuno-story-top-actions button svg{width:17px;height:17px}
        .zuno-story-stage-wrap{padding:0 10px 8px}
        .zuno-story-stage{width:100%;height:100%;max-width:100%;aspect-ratio:auto;border-radius:10px}
        .zuno-story-bottom-controls{padding:10px 10px max(12px,env(safe-area-inset-bottom));gap:7px}
        .zuno-story-publish-actions select{max-width:104px;font-size:10px}
        .zuno-story-share{padding:11px 13px;font-size:12px}
      }
      @media(min-width:700px) and (max-height:720px){
        .zuno-story-composer{height:98dvh}
        .zuno-story-stage-wrap{padding-top:5px;padding-bottom:5px}
        .zuno-story-topbar{height:54px}
        .zuno-story-bottom-controls{padding-top:8px;padding-bottom:8px}
      }
\n
      /* Ajustes de interacción y encuadre de historias */
      .zuno-story-stage{isolation:isolate}
      .zuno-story-media{max-width:100%;max-height:100%}
      .zuno-story-media:is(video){object-fit:contain!important;background:#000}
      @media(max-width:699px){
        .zuno-story-stage-wrap{justify-content:center;align-items:center}
        .zuno-story-stage{width:auto;height:100%;max-width:100%;aspect-ratio:9/16;flex:0 1 auto}
      }
    `}</style>
  </div>, document.body)
}
