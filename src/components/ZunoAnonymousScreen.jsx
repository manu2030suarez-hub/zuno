import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, AtSign, Check, Copy, Eye, EyeOff, Inbox, MessageCircle, Send, Settings, Share2, Sparkles, Trash2 } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { Share as NativeShare } from '@capacitor/share'
import { Directory, Filesystem } from '@capacitor/filesystem'

function getGuestQuestionToken() {
  const key = 'zuno-guest-question-token:v1'
  try {
    let token = localStorage.getItem(key)
    if (!token) {
      token = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID() + crypto.randomUUID()
        : Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join('')
      localStorage.setItem(key, token)
    }
    return token
  } catch {
    return typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID() + crypto.randomUUID()
      : Array.from({ length: 4 }, () => Math.random().toString(36).slice(2)).join('')
  }
}

async function drawZunoAppIcon(ctx, x, y, size) {
  // Dibujar el isotipo directamente en el canvas evita depender de SVG externos,
  // rutas BASE_URL o permisos CORS al compartir la historia desde Android.
  const gradient = ctx.createLinearGradient(x, y, x + size, y + size)
  gradient.addColorStop(0, '#ed4f9d')
  gradient.addColorStop(1, '#8d50ed')
  ctx.save()
  ctx.fillStyle = gradient
  ctx.beginPath()
  ctx.roundRect(x, y, size, size, size * .28)
  ctx.fill()
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `900 ${Math.round(size * .72)}px Arial, sans-serif`
  ctx.fillText('z', x + size / 2, y + size / 2 + size * .025)
  ctx.restore()
}

async function loadCardAvatar(url) {
  if (!url) return null
  return new Promise(resolve => {
    const avatar = new Image()
    avatar.crossOrigin = 'anonymous'
    avatar.onload = () => resolve(avatar)
    avatar.onerror = () => resolve(null)
    avatar.src = url
  })
}

async function getProfileAvatarUrl(supabase, userId, profile) {
  if (profile?.avatar_url || profile?.photo_url || profile?.avatar) {
    return profile.avatar_url || profile.photo_url || profile.avatar
  }
  if (!userId) return ''
  const { data, error } = await supabase.from('profile_photos')
    .select('storage_path').eq('user_id', userId).order('sort_order').limit(1).maybeSingle()
  if (error || !data?.storage_path) return ''
  const { data: signed, error: signedError } = await supabase.storage
    .from('zuno-profile-photos').createSignedUrl(data.storage_path, 3600)
  return signedError ? '' : (signed?.signedUrl || '')
}

async function generateQuestionProfileCard(username, avatarUrl = '') {
      const canvas = document.createElement('canvas')
      canvas.width = 1080
      canvas.height = 1920
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('No se pudo preparar la historia.')
      const background = ctx.createLinearGradient(0, 0, 1080, 1920)
      background.addColorStop(0, '#29152f')
      background.addColorStop(.48, '#100d18')
      background.addColorStop(1, '#171020')
      ctx.fillStyle = background
      ctx.fillRect(0, 0, 1080, 1920)
      const glow = ctx.createRadialGradient(880, 300, 10, 880, 300, 700)
      glow.addColorStop(0, '#ed4f9d66')
      glow.addColorStop(1, '#ed4f9d00')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, 1080, 1100)
      const violet = ctx.createRadialGradient(120, 1650, 10, 120, 1650, 620)
      violet.addColorStop(0, '#8d50ed66')
      violet.addColorStop(1, '#8d50ed00')
      ctx.fillStyle = violet
      ctx.fillRect(0, 1000, 1080, 920)
      const rounded = (x, y, w, h, r) => {
        ctx.beginPath()
        ctx.roundRect(x, y, w, h, r)
      }
      ctx.textAlign = 'left'
      ctx.fillStyle = '#fff'
      await drawZunoAppIcon(ctx, 88, 100, 70)
      ctx.font = '800 76px Manrope, Arial, sans-serif'
      ctx.fillText('zuno', 178, 170)
      ctx.fillStyle = '#e69acb'
      ctx.font = '700 25px Arial, sans-serif'
      ctx.fillText('PREGUNTAS QUE CONECTAN', 182, 222)
      ctx.fillStyle = '#fff'
      ctx.font = '800 78px Manrope, Arial, sans-serif'
      ctx.fillText('Preguntame', 88, 590)
      ctx.fillText('lo que quieras.', 88, 690)
      rounded(72, 790, 936, 420, 38)
      ctx.fillStyle = '#211a2b'
      ctx.fill()
      ctx.strokeStyle = '#ffffff35'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = '#f18ac2'
      ctx.font = '700 27px Arial, sans-serif'
      ctx.fillText('DE FORMA ANÓNIMA O CON TU PERFIL', 120, 885)
      const profileAvatar = await loadCardAvatar(avatarUrl)
      if (profileAvatar) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(180, 1010, 62, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(profileAvatar, 118, 948, 124, 124)
        ctx.restore()
        ctx.strokeStyle = '#f18ac2'
        ctx.lineWidth = 5
        ctx.beginPath()
        ctx.arc(180, 1010, 64, 0, Math.PI * 2)
        ctx.stroke()
      } else {
        ctx.fillStyle = '#8d50ed'
        ctx.beginPath()
        ctx.arc(180, 1010, 62, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.font = '800 48px Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText((username || 'z').slice(0, 1).toUpperCase(), 180, 1027)
        ctx.textAlign = 'left'
      }
      ctx.fillStyle = '#fff'
      ctx.font = '600 49px Manrope, Arial, sans-serif'
      ctx.fillText('@' + username, 285, 995)
      ctx.fillStyle = '#c9bdcf'
      ctx.font = '400 30px Arial, sans-serif'
      ctx.fillText('Estoy esperando tu pregunta en ZUNO.', 285, 1060)
      ctx.textAlign = 'center'
      ctx.fillStyle = '#fff'
      ctx.font = '800 38px Manrope, Arial, sans-serif'
      ctx.fillText('ENCONTRAME EN ZUNO', 540, 1400)
      ctx.fillStyle = '#f2b0d7'
      ctx.font = '600 26px Arial, sans-serif'
      ctx.fillText('@' + username + ' · Preguntas anónimas', 540, 1460)
      rounded(110, 1540, 860, 104, 28)
      const cta = ctx.createLinearGradient(110, 0, 970, 0)
      cta.addColorStop(0, '#df579f')
      cta.addColorStop(1, '#9258dc')
      ctx.fillStyle = cta
      ctx.fill()
      ctx.fillStyle = '#fff'
      ctx.font = '800 34px Manrope, Arial, sans-serif'
      ctx.fillText('HACÉ TU PREGUNTA', 540, 1605)
      ctx.fillStyle = '#d9cddd'
      ctx.font = '500 22px Arial, sans-serif'
      ctx.fillText('Agregá el sticker de enlace de Instagram', 540, 1720)
      ctx.fillText('con el link que copiaste desde ZUNO', 540, 1758)
      const rule = ctx.createLinearGradient(90, 0, 990, 0)
      rule.addColorStop(0, '#ed4f9d')
      rule.addColorStop(1, '#8d50ed')
      ctx.fillStyle = rule
      rounded(90, 1810, 900, 8, 4)
      ctx.fill()
      ctx.fillStyle = '#fff'
      ctx.font = '800 25px Manrope, Arial, sans-serif'
      ctx.fillText('BE YOURSELF. FIND YOUR CONNECTION.', 540, 1870)
      return canvas.toDataURL('image/png')
}

export default function ZunoAnonymousScreen({ supabase, profile, session, askUsername = '', targetIsBot = false, guestMode = false, onGetProfile, onBack, onOpenProfile, bottomNav = null }) {
  const [tab, setTab] = useState(askUsername ? 'ask' : 'inbox')
  const [targetUsername, setTargetUsername] = useState(askUsername.replace(/^@/, ''))
  const [targetDisplayName, setTargetDisplayName] = useState('')
  const [question, setQuestion] = useState('')
  const [questionSent, setQuestionSent] = useState(false)
  const [anonymous, setAnonymous] = useState(true)
  const [questionLocation, setQuestionLocation] = useState(null)
  const [answerDrafts, setAnswerDrafts] = useState({})
  const [questions, setQuestions] = useState([])
  const [publicAnswers, setPublicAnswers] = useState([])
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [feedback, setFeedback] = useState('')
  const [linkCopied, setLinkCopied] = useState(false)
  const [error, setError] = useState('')
  const [profileAvatarUrl, setProfileAvatarUrl] = useState('')
  const [profileAvatarLoaded, setProfileAvatarLoaded] = useState(false)

  const loadInbox = useCallback(async () => {
    if (!session?.user?.id) return
    setLoading(true)
    const [{ data, error: inboxError }, { data: profileData, error: profileError }] = await Promise.all([
      supabase.rpc('zuno_get_question_inbox'),
      supabase.from('profiles').select('anonymous_questions_enabled').eq('id', session.user.id).maybeSingle()
    ])
    if (inboxError) setError(inboxError.message)
    else {
      const rows = Array.isArray(data) ? data : []
      const senderIds = [...new Set(rows.filter(item => !item.is_anonymous && item.sender?.id).map(item => item.sender.id))]
      let photosBySender = {}
      if (senderIds.length) {
        const { data: photoRows, error: photoError } = await supabase.from('profile_photos').select('user_id,storage_path,sort_order').in('user_id', senderIds).order('sort_order')
        if (!photoError) {
          const firstPhoto = {}
          for (const photo of photoRows || []) if (!firstPhoto[photo.user_id]) firstPhoto[photo.user_id] = photo
          photosBySender = Object.fromEntries(await Promise.all(Object.entries(firstPhoto).map(async ([userId, photo]) => {
            const { data: signed, error: signedError } = await supabase.storage.from('zuno-profile-photos').createSignedUrl(photo.storage_path, 3600)
            return [userId, signedError ? '' : (signed?.signedUrl || '')]
          })))
        }
      }
      setQuestions(rows.map(item => item.is_anonymous || !item.sender ? item : ({
        ...item,
        sender: { ...item.sender, avatar_url: photosBySender[item.sender.id] || item.sender.avatar_url || '' }
      })))
    }
    if (!profileError && profileData) setEnabled(profileData.anonymous_questions_enabled !== false)
    setLoading(false)
  }, [supabase, session?.user?.id])

  useEffect(() => { loadInbox() }, [loadInbox])

  useEffect(() => {
    let active = true
    if (!askUsername) return () => { active = false }
    supabase.rpc('zuno_get_public_answers', { p_username: askUsername.replace(/^@/, '') }).then(({ data, error: publicError }) => {
      if (!active) return
      if (publicError) setError(publicError.message)
      else {
        setTargetDisplayName(String(data?.profile?.display_name || '').trim())
        setPublicAnswers(Array.isArray(data?.answers) ? data.answers : [])
      }
    })
    return () => { active = false }
  }, [supabase, askUsername])

  const pendingCount = useMemo(() => questions.filter(item => item.status === 'pending').length, [questions])
  const linkedUsername = (username, label) => username
    ? <button type="button" className="zuno-anon-profile-link" onClick={() => onOpenProfile?.(username)}>@{label || username}</button>
    : <span>{label || 'miembro'}</span>
  useEffect(() => {
    let active = true
    setProfileAvatarLoaded(false)
    getProfileAvatarUrl(supabase, session?.user?.id, profile).then(url => {
      if (active) { setProfileAvatarUrl(url || ''); setProfileAvatarLoaded(true) }
    }).catch(() => { if (active) { setProfileAvatarUrl(''); setProfileAvatarLoaded(true) } })
    return () => { active = false }
  }, [supabase, session?.user?.id, profile?.avatar_url, profile?.photo_url, profile?.avatar])

  useEffect(() => {
    const username = profile?.username
    if (!username || !profileAvatarLoaded || typeof window === 'undefined') return
    const cacheKey = 'zuno-question-profile-card:v2:' + username
    let active = true
    generateQuestionProfileCard(username, profileAvatarUrl).then(dataUrl => {
      if (active) localStorage.setItem(cacheKey, dataUrl)
    }).catch(() => {})
    return () => { active = false }
  }, [profile?.username, profileAvatarUrl, profileAvatarLoaded])

  const shareUrl = useMemo(() => {
    if (!profile?.username || typeof window === 'undefined') return ''
    const url = new URL('https://www.zuno.qd.je/')
    url.searchParams.set('ask', profile.username)
    return url.toString()
  }, [profile?.username])

  async function copyShareLink() {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setLinkCopied(true)
      window.setTimeout(() => setLinkCopied(false), 1800)
      setFeedback('¡URL copiada! Ya podés compartir tu enlace.')
      setError('')
    } catch {
      setError('No se pudo copiar automáticamente. Copiá este enlace: ' + shareUrl)
    }
  }

  async function shareQuestionLinkToInstagram() {
    if (!shareUrl || !profile?.username) return
    setBusy('instagram')
    setError('')
    setFeedback('')
    try {
      const cacheKey = 'zuno-question-profile-card:v2:' + profile.username
      let imageDataUrl = localStorage.getItem(cacheKey)
      if (!imageDataUrl) {
        imageDataUrl = await generateQuestionProfileCard(profile.username, profileAvatarUrl)
        localStorage.setItem(cacheKey, imageDataUrl)
      }
      const blob = await (await fetch(imageDataUrl)).blob()

      const file = new File([blob], 'zuno-preguntas-instagram.png', { type: 'image/png' })
      const caption = '¡Mandame una pregunta en ZUNO! Podés hacerlo de forma anónima o con tu perfil. @' + profile.username
      if (Capacitor.isNativePlatform()) {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
          reader.onerror = () => reject(new Error('No se pudo preparar la imagen para compartir.'))
          reader.readAsDataURL(blob)
        })
        const saved = await Filesystem.writeFile({
          path: 'zuno-preguntas-instagram.png',
          data: base64,
          directory: Directory.Cache,
          recursive: true
        })
        await NativeShare.share({
          title: 'Preguntas anónimas en ZUNO',
          text: caption,
          files: [saved.uri],
          dialogTitle: 'Compartir historia de ZUNO'
        })
        setFeedback('Elegí Instagram en la ventana de compartir. Después agregá el sticker con tu enlace para que puedan enviarte preguntas.')
      } else if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Preguntas anónimas en ZUNO', text: caption })
        setFeedback('Elegí Instagram para publicar la historia y agregá el sticker con tu enlace.')
      } else {
        const objectUrl = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = objectUrl
        link.download = file.name
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(objectUrl)
        setFeedback('Plantilla descargada. Subila a tu historia de Instagram y agregá el sticker de enlace con el link de ZUNO.')
      }
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') setError(shareError?.message || 'No se pudo compartir la historia.')
    } finally {
      setBusy('')
    }
  }

  async function sendQuestion(event) {
    event.preventDefault()
    if (!targetUsername.trim() || !question.trim()) return
    setBusy('send')
    setError('')
    setFeedback('')
    let senderLatitude = questionLocation?.latitude ?? null
    let senderLongitude = questionLocation?.longitude ?? null
    // La ubicación se solicita únicamente cuando la persona pulsa "Enviar pregunta".
    // La ubicación es opcional: rechazarla nunca impide enviar la pregunta.
    if (navigator.geolocation && (senderLatitude === null || senderLongitude === null)) {
      try {
        const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }))
        senderLatitude = position.coords.latitude
        senderLongitude = position.coords.longitude
        setQuestionLocation({ latitude: senderLatitude, longitude: senderLongitude })
      } catch (locationError) {
        // La pregunta puede enviarse igualmente sin ubicación si el usuario no concede el permiso.
        setQuestionLocation(null)
      }
    }
    const { error: sendError } = await supabase.rpc('zuno_submit_question', {
      p_recipient_username: targetUsername.trim().replace(/^@/, ''),
      p_body: question.trim(),
      p_is_anonymous: session?.user?.id ? anonymous : true,
      p_sender_latitude: senderLatitude,
      p_sender_longitude: senderLongitude,
      p_guest_token: session?.user?.id ? null : getGuestQuestionToken()
    })
    if (sendError) setError(sendError.message)
    else {
      setQuestionSent(true)
      setQuestion('')
    }
    setBusy('')
  }

  async function saveAnswer(questionId) {
    const answer = (answerDrafts[questionId] || '').trim()
    if (!answer) return
    setBusy(questionId)
    setError('')
    const { error: answerError } = await supabase.rpc('zuno_answer_question', {
      p_question_id: questionId,
      p_answer: answer
    })
    if (answerError) setError(answerError.message)
    else {
      setAnswerDrafts(current => ({ ...current, [questionId]: '' }))
      setFeedback('Respuesta guardada. Ahora podés compartirla cuando quieras.')
      await loadInbox()
    }
    setBusy('')
  }

  async function createStoryCard(item) {
    setBusy('story-' + item.id)
    setError('')
    try {
      const canvas = document.createElement('canvas')
      canvas.width = 1080
      canvas.height = 1920
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('No se pudo preparar la tarjeta.')
      const bg = ctx.createLinearGradient(0, 0, 1080, 1920)
      bg.addColorStop(0, '#25162f')
      bg.addColorStop(0.48, '#0c0b10')
      bg.addColorStop(1, '#171020')
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, 1080, 1920)
      const glow = ctx.createRadialGradient(850, 260, 20, 850, 260, 620)
      glow.addColorStop(0, '#ed4f9d55')
      glow.addColorStop(1, '#ed4f9d00')
      ctx.fillStyle = glow
      ctx.fillRect(0, 0, 1080, 1100)
      const purple = ctx.createRadialGradient(80, 1700, 20, 80, 1700, 560)
      purple.addColorStop(0, '#8d50ed55')
      purple.addColorStop(1, '#8d50ed00')
      ctx.fillStyle = purple
      ctx.fillRect(0, 1000, 1080, 920)
      const rounded = (x,y,w,h,r) => { ctx.beginPath(); ctx.roundRect(x,y,w,h,r) }
      let senderAvatar = null
      if (!item.is_anonymous && item.sender?.avatar_url) {
        senderAvatar = await new Promise(resolve => {
          const avatar = new Image()
          avatar.crossOrigin = 'anonymous'
          avatar.onload = () => resolve(avatar)
          avatar.onerror = () => resolve(null)
          avatar.src = item.sender.avatar_url
        })
      }
      const drawWrapped = (text, x, y, maxWidth, lineHeight, maxLines = 8) => {
        const words = String(text || '').split(/\s+/)
        let line = ''
        let lines = []
        for (const word of words) {
          const test = line ? line + ' ' + word : word
          if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word }
          else line = test
        }
        if (line) lines.push(line)
        if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = lines[maxLines - 1].replace(/[.,;:!?]?$/, '…') }
        lines.forEach((value,index)=>ctx.fillText(value,x,y+index*lineHeight))
        return y + lines.length * lineHeight
      }
      ctx.textAlign = 'left'
      ctx.fillStyle = '#ffffff'
      await drawZunoAppIcon(ctx, 92, 82, 60)
      ctx.font = '800 64px Manrope, Arial, sans-serif'
      ctx.fillText('zuno', 170, 150)
      ctx.fillStyle = '#d98ac3'
      ctx.font = '700 22px Arial, sans-serif'
      ctx.fillText('PREGUNTAS QUE CONECTAN', 172, 205)
      ctx.fillStyle = '#ffffff'
      ctx.font = '800 76px Manrope, Arial, sans-serif'
      ctx.fillText('Me preguntaron…', 92, 475)
      rounded(76, 545, 928, 480, 34)
      ctx.fillStyle = '#211a2b'
      ctx.fill()
      ctx.strokeStyle = '#ffffff2b'
      ctx.lineWidth = 2
      ctx.stroke()
      ctx.fillStyle = '#f18ac2'
      ctx.font = '700 24px Arial, sans-serif'
      ctx.fillText(item.is_anonymous ? 'PREGUNTA ANÓNIMA' : 'PREGUNTA DE LA COMUNIDAD', 124, 625)
      let questionStartY = 710
      if (!item.is_anonymous && item.sender) {
        if (senderAvatar) {
          ctx.save()
          ctx.beginPath()
          ctx.arc(151, 682, 24, 0, Math.PI * 2)
          ctx.clip()
          ctx.drawImage(senderAvatar, 127, 658, 48, 48)
          ctx.restore()
        } else {
          ctx.beginPath()
          ctx.arc(151, 682, 24, 0, Math.PI * 2)
          ctx.fillStyle = '#8d50ed'
          ctx.fill()
        }
        ctx.fillStyle = '#ffffff'
        ctx.font = '700 28px Manrope, Arial, sans-serif'
        ctx.fillText('@' + (item.sender.username || 'miembro'), 192, 692)
        questionStartY = 770
      }
      ctx.fillStyle = '#ffffff'
      ctx.font = '500 43px Manrope, Arial, sans-serif'
      drawWrapped(item.body, 124, questionStartY, 820, 66, 5)
      ctx.fillStyle = '#d98ac3'
      ctx.font = '700 24px Arial, sans-serif'
      ctx.fillText('MI RESPUESTA', 94, 1150)
      ctx.fillStyle = '#ffffff'
      ctx.font = '600 44px Manrope, Arial, sans-serif'
      drawWrapped(item.answer, 94, 1230, 880, 68, 7)
      const ownerAvatar = await loadCardAvatar(profileAvatarUrl)
      if (ownerAvatar) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(125, 1704, 29, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(ownerAvatar, 96, 1675, 58, 58)
        ctx.restore()
        ctx.strokeStyle = '#f18ac2'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(125, 1704, 30, 0, Math.PI * 2)
        ctx.stroke()
      } else {
        ctx.fillStyle = '#8d50ed'
        ctx.beginPath()
        ctx.arc(125, 1704, 29, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff'
        ctx.font = '800 24px Arial, sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText((profile?.username || 'z').slice(0, 1).toUpperCase(), 125, 1712)
        ctx.textAlign = 'left'
      }
      ctx.fillStyle = '#a99ead'
      ctx.font = '500 22px Arial, sans-serif'
      ctx.fillText('Respuesta de @' + (profile?.username || 'zuno'), 170, 1715)
      ctx.fillStyle = '#f1b0d7'
      ctx.font = '700 25px Manrope, Arial, sans-serif'
      ctx.fillText('Hacé tu pregunta en ZUNO · link en mi bio', 94, 1770)
      const line = ctx.createLinearGradient(94, 0, 986, 0)
      line.addColorStop(0, '#ed4f9d')
      line.addColorStop(1, '#8d50ed')
      ctx.fillStyle = line
      rounded(94, 1800, 892, 8, 4)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = '800 27px Manrope, Arial, sans-serif'
      ctx.fillText('BE YOURSELF. FIND YOUR CONNECTION.', 94, 1860)
      const blob = await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('No se pudo generar la imagen.')),'image/png'))
      const file = new File([blob], 'zuno-respuesta.png', { type: 'image/png' })
      if (Capacitor.isNativePlatform()) {
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
          reader.onerror = () => reject(new Error('No se pudo preparar la imagen para Instagram.'))
          reader.readAsDataURL(blob)
        })
        const saved = await Filesystem.writeFile({
          path: 'zuno-respuesta.png',
          data: base64,
          directory: Directory.Cache,
          recursive: true
        })
        await NativeShare.share({
          title: 'Mi respuesta en ZUNO',
          files: [saved.uri],
          dialogTitle: 'Compartir respuesta de ZUNO'
        })
        setFeedback('Elegí Instagram para publicar tu respuesta en una historia.')
      } else if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Mi respuesta en ZUNO' })
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = file.name
        document.body.appendChild(link)
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
        setFeedback('La tarjeta se descargó. En este navegador, compartila desde Instagram.')
      }
    } catch (shareError) {
      if (shareError?.name !== 'AbortError') setError(shareError?.message || 'No se pudo crear la tarjeta.')
    } finally {
      setBusy('')
    }
  }

  async function setQuestionPublic(questionId, nextValue) {
    setBusy('public-' + questionId)
    setError('')
    const { error: visibilityError } = await supabase.rpc('zuno_set_question_public', {
      p_question_id: questionId,
      p_is_public: nextValue
    })
    if (visibilityError) setError(visibilityError.message)
    else {
      setQuestions(current => current.map(item => item.id === questionId ? { ...item, is_public: nextValue } : item))
      setFeedback(nextValue ? 'La respuesta ahora aparece en tu perfil público.' : 'La respuesta quedó privada.')
    }
    setBusy('')
  }

  async function deleteQuestion(questionId) {
    if (!window.confirm('¿Eliminar esta pregunta? No se puede deshacer.')) return
    setBusy(questionId)
    const { error: deleteError } = await supabase.rpc('zuno_delete_question', { p_question_id: questionId })
    if (deleteError) setError(deleteError.message)
    else { setQuestions(current => current.filter(item => item.id !== questionId)); setFeedback('Pregunta eliminada.') }
    setBusy('')
  }

  async function toggleReceiving(nextValue) {
    setBusy('settings')
    setError('')
    const { error: updateError } = await supabase.from('profiles')
      .update({ anonymous_questions_enabled: nextValue }).eq('id', session.user.id)
    if (updateError) setError(updateError.message)
    else { setEnabled(nextValue); setFeedback(nextValue ? 'Volviste a recibir preguntas.' : 'Pausaste la recepción de preguntas.') }
    setBusy('')
  }

  return (
    <main className="app-shell zuno-anon-shell">
      <header className="topbar zuno-anon-topbar">
        <button type="button" className="logout-btn" onClick={onBack}><ArrowLeft size={16}/> Volver a ZUNO</button>
        <a className="brand" href="#"><span className="brand-mark">z</span> zuno</a>
        <span className="zuno-anon-top-label">PREGUNTAS</span>
      </header>
      <section className="zuno-anon-page">
        <div className="zuno-anon-hero">
          <span className="eyebrow"><Sparkles size={14}/> UNA NUEVA FORMA DE CONECTAR</span>
          <h1>ZUNO <span>Anónimo.</span></h1>
          <p>Recibí preguntas, respondelas a tu manera y compartí tus respuestas en tus historias.</p>
        </div>

        {askUsername ? (
          <section className="zuno-anon-card zuno-anon-ask-card">
            <div className="zuno-anon-card-heading"><span className="zuno-anon-icon"><MessageCircle size={21}/></span><div><h2>Preguntale a {linkedUsername(targetUsername, targetDisplayName || targetUsername)}</h2><p>{targetIsBot ? "Este perfil es un bot de ZUNO y todavía no recibe preguntas por esta función." : "Tu pregunta llegará a su bandeja de ZUNO."}</p></div></div>
            {!targetIsBot && <form onSubmit={sendQuestion}>
              <div className="zuno-anon-question-label-row" style={{display:"flex",alignItems:"center",gap:10,marginBottom:8}}><label htmlFor="zuno-anon-question" style={{margin:0}}>Tu pregunta</label>{questionSent&&<span className="zuno-anon-sent-status" style={{display:"inline-flex",alignItems:"center",gap:4,color:"#22c55e",fontSize:13,fontWeight:700}}><Check size={14}/> Enviada</span>}</div>
              <textarea id="zuno-anon-question" rows={5} maxLength={500} value={question} onChange={event=>{setQuestion(event.target.value);setQuestionSent(false)}} placeholder="Escribí lo que siempre quisiste preguntar…" required/>
              <div className="zuno-anon-char-count">{question.length}/500</div>
              <div className="zuno-anon-privacy-choice">
                <button type="button" className={anonymous?'active':''} onClick={()=>setAnonymous(true)}><EyeOff size={17}/><span><strong>Anónima</strong><small>No verá tu identidad</small></span>{anonymous&&<Check size={17}/>}</button>
                {session?.user?.id && <button type="button" className={!anonymous?'active':''} onClick={()=>setAnonymous(false)}><Eye size={17}/><span><strong>Con mi identidad</strong><small>Verá tu perfil de ZUNO</small></span>{!anonymous&&<Check size={17}/>}</button>}
              </div>
              <button className="zuno-anon-primary" type="submit" disabled={busy==='send'||!question.trim()}><Send size={17}/>{busy==='send'?'Enviando…':'Enviar pregunta'}</button>
              
            </form>}
            <section className="zuno-anon-public-answers">
              <div className="zuno-anon-card-heading"><span className="zuno-anon-icon"><MessageCircle size={21}/></span><div><h2>Preguntas y respuestas públicas</h2><p>Respuestas que {linkedUsername(targetUsername, targetDisplayName || targetUsername)} decidió compartir en su perfil.</p></div></div>
              {publicAnswers.length ? publicAnswers.map(item => <article className="zuno-anon-question" key={item.id}>
                <div className="zuno-anon-question-meta"><span>{item.is_anonymous ? 'Pregunta anónima' : linkedUsername(item.sender?.username)}</span><time>{new Date(item.answered_at || item.created_at).toLocaleDateString('es-UY',{day:'numeric',month:'short'})}</time></div>
                <p className="zuno-anon-question-body">{item.body}</p>
                <div className="zuno-anon-answer"><span>Respuesta de {linkedUsername(targetUsername)}</span><p>{item.answer}</p></div>
              </article>) : <div className="zuno-anon-empty">Todavía no hay respuestas públicas.</div>}
            </section>
          </section>
        ) : (
          <>
            <section className="zuno-anon-share-card">
              <div><span className="zuno-anon-share-kicker"><Share2 size={14}/> TU ENLACE PERSONAL</span><h2>Que empiecen las preguntas.</h2><p>Compartí tu enlace en Instagram y recibí preguntas de la comunidad ZUNO.</p></div>
              <div className="zuno-anon-share-link"><span>{shareUrl || 'Completá tu nombre de usuario para crear el enlace'}</span><button type="button" className={linkCopied?'is-copied':''} onClick={copyShareLink} disabled={!shareUrl}>{linkCopied?<Check size={16}/>:<Copy size={16}/>} {linkCopied?'¡URL copiada!':'Copiar'}</button><button type="button" className="zuno-anon-instagram-button" onClick={shareQuestionLinkToInstagram} disabled={!shareUrl||busy==='instagram'}><Share2 size={16}/>{busy==='instagram'?'Preparando…':'Instagram'}</button></div>
            </section>
            <div className="zuno-anon-tabs" role="tablist" aria-label="Preguntas"><button type="button" className={tab==='inbox'?'active':''} onClick={()=>setTab('inbox')}><Inbox size={16}/> Mi bandeja <span>{pendingCount}</span></button><button type="button" className={tab==='settings'?'active':''} onClick={()=>setTab('settings')}><Settings size={16}/> Configuración</button></div>
            {tab==='settings' ? <section className="zuno-anon-card zuno-anon-settings-card"><div className="zuno-anon-card-heading"><span className="zuno-anon-icon"><Settings size={21}/></span><div><h2>Recepción de preguntas</h2><p>Vos decidís cuándo querés recibir preguntas.</p></div></div><label className="zuno-anon-toggle"><span><strong>{enabled?'Recibiendo preguntas':'Preguntas pausadas'}</strong><small>{enabled?'Tu enlace está activo y otras personas pueden enviarte preguntas.':'Tu enlace no permitirá nuevos envíos.'}</small></span><input type="checkbox" checked={enabled} disabled={busy==='settings'} onChange={event=>toggleReceiving(event.target.checked)}/></label></section> :
              <div className="zuno-anon-inbox">
                {loading ? <div className="zuno-anon-empty">Cargando tu bandeja…</div> : questions.length ? questions.map(item=><article className="zuno-anon-question" key={item.id}>
                  <div className="zuno-anon-question-meta"><span>{item.is_anonymous?<><EyeOff size={14}/> Pregunta anónima</>:<><AtSign size={14}/> {linkedUsername(item.sender?.username, item.sender?.username || item.sender?.display_name || 'miembro')}</>}</span><time>{new Date(item.created_at).toLocaleDateString('es-UY',{day:'numeric',month:'short'})}</time></div>
                  <p className="zuno-anon-question-body">{item.body}</p>
                  {item.status==='answered' ? <div className="zuno-anon-answer"><span>Tu respuesta</span><p>{item.answer}</p><label className="zuno-anon-public-toggle"><input type="checkbox" checked={item.is_public === true} disabled={busy==='public-'+item.id} onChange={event=>setQuestionPublic(item.id,event.target.checked)}/><span>Mostrar esta respuesta en mi perfil público</span></label><button type="button" className="zuno-anon-story-button" onClick={()=>createStoryCard(item)} disabled={busy==='story-'+item.id}>{busy==='story-'+item.id?'Abriendo Instagram…':<><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="18" cy="6" r="0.8" fill="currentColor" stroke="none"/></svg> Compartir con Instagram</>}</button></div> : <div className="zuno-anon-answer-form"><textarea rows={3} maxLength={1000} value={answerDrafts[item.id]||''} onChange={event=>setAnswerDrafts(current=>({...current,[item.id]:event.target.value}))} placeholder="Escribí tu respuesta…"/><button type="button" onClick={()=>saveAnswer(item.id)} disabled={busy===item.id||!(answerDrafts[item.id]||'').trim()}>{busy===item.id?'Guardando…':'Responder'}</button></div>}
                  <button type="button" className="zuno-anon-delete" onClick={()=>deleteQuestion(item.id)} disabled={busy===item.id} aria-label="Eliminar pregunta"><Trash2 size={15}/></button>
                </article>) : <div className="zuno-anon-empty"><span className="zuno-anon-empty-icon"><MessageCircle size={27}/></span><h2>Tu bandeja está esperando.</h2><p>Compartí tu enlace para recibir las primeras preguntas.</p><button type="button" className={linkCopied?'is-copied':''} onClick={copyShareLink}>{linkCopied?<Check size={16}/>:<Copy size={16}/>} {linkCopied?'¡URL copiada!':'Copiar mi enlace'}</button></div>}
              </div>}
          </>
        )}
        {feedback&&<p className="zuno-anon-feedback" role="status">{feedback}</p>}
        {error&&<p className="zuno-anon-error" role="alert">{error}</p>}
        <p className="zuno-anon-footnote">Las preguntas anónimas ocultan la identidad al destinatario. ZUNO conserva controles internos para prevenir spam y abusos.</p>
      </section>
      {bottomNav}
    </main>
  )
}
