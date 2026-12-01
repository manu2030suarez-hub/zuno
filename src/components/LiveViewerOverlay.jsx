import { useEffect, useRef, useState } from 'react'
import { X, Send, Heart, Users, Share2, MoreHorizontal, MessageCircle, Gift, HelpCircle, UserPlus, StopCircle } from 'lucide-react'

export default function LiveViewerOverlay({ stream, session, mediaRef, localVideoRef, hostRoom, isHost = false, status, error, onClose, supabase }) {
  const [comments, setComments] = useState([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [hearts, setHearts] = useState(0)
  const [viewerCount, setViewerCount] = useState(0)
  const [liveViewers, setLiveViewers] = useState([])
  const [showViewers, setShowViewers] = useState(false)
  const [notice, setNotice] = useState('')
  const [liveEnded, setLiveEnded] = useState(false)
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invitePeople, setInvitePeople] = useState([])
  const [inviteSelected, setInviteSelected] = useState('')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteLoading, setInviteLoading] = useState(false)
  const listRef = useRef(null)
  const host = stream?.host || {}
  const hostName = host.display_name || host.username || 'Usuario de ZUNO'

  useEffect(() => {
    if (!isHost || !hostRoom || !localVideoRef?.current) return
    const container = localVideoRef.current.parentElement
    if (!container) return
    const attachGuestTrack = track => {
      const element = track.attach()
      element.autoplay = true
      if (element instanceof HTMLVideoElement) { element.playsInline = true; element.className = 'live-viewer-video live-viewer-guest-video' }
      else element.className = 'live-viewer-audio'
      container.appendChild(element)
    }
    const detachGuestTrack = track => track.detach().forEach(element => {
      if (element.classList?.contains('live-viewer-guest-video')) element.remove()
    })
    hostRoom.on('trackSubscribed', attachGuestTrack)
    hostRoom.on('trackUnsubscribed', detachGuestTrack)
    for (const participant of hostRoom.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        if (publication.isSubscribed && publication.track) attachGuestTrack(publication.track)
      }
    }
    return () => {
      hostRoom.off('trackSubscribed', attachGuestTrack)
      hostRoom.off('trackUnsubscribed', detachGuestTrack)
      container.querySelectorAll('.live-viewer-guest-video').forEach(element => element.remove())
    }
  }, [isHost, hostRoom, localVideoRef])

  useEffect(() => {
    if (!stream?.id) return
    let alive = true
    const load = async () => {
      const { data, error: loadError } = await supabase.from('zuno_live_interactions')
        .select('id,interaction_type,body,created_at,author_id')
        .eq('stream_id', stream.id).order('created_at', { ascending: true }).limit(80)
      if (alive && !loadError) {
        const rows = data || []
        const ids = [...new Set(rows.filter(item => item.interaction_type === 'comment').map(item => item.author_id))]
        const { data: people } = ids.length ? await supabase.from('profiles').select('id,display_name,username,avatar_url').in('id', ids) : { data: [] }
        const byId = Object.fromEntries((people || []).map(person => [person.id, person]))
        setComments(rows.filter(item => item.interaction_type === 'comment').map(item => ({ ...item, author: byId[item.author_id] })))
        setHearts((data || []).filter(item => item.interaction_type === 'heart').length)
      }
    }
    load()
    const presence = supabase.channel('zuno-live-presence-' + stream.id, { config: { presence: { key: session.user.id } } })
    const syncViewers = async () => {
      const state = presence.presenceState()
      const ids = [...new Set(Object.entries(state).flatMap(([key, metas]) => (metas || []).map(meta => meta.user_id || key)).filter(id => id && id !== (stream.host_id || stream.host?.id)))]
      if (!alive) return
      setViewerCount(ids.length)
      if (!ids.length) { setLiveViewers([]); return }
      const { data: people } = await supabase.from('profiles').select('id,display_name,username,avatar_url').in('id', ids)
      if (alive) setLiveViewers((people || []).sort((x, y) => (x.display_name || x.username || '').localeCompare(y.display_name || y.username || '')))
    }
    presence.on('presence', { event: 'sync' }, syncViewers)
    presence.subscribe(async state => {
      if (state === 'SUBSCRIBED') {
        await presence.track({ user_id: session.user.id, joined_at: new Date().toISOString() })
        await syncViewers()
      }
    })
    const channel = supabase.channel('zuno-live-interactions-' + stream.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'zuno_live_interactions', filter: 'stream_id=eq.' + stream.id }, payload => {
        const item = payload.new
        if (item.interaction_type === 'heart') setHearts(value => value + 1)
        if (item.interaction_type === 'comment') {
          supabase.from('profiles').select('display_name,username,avatar_url').eq('id', item.author_id).maybeSingle().then(({ data: author }) => {
            if (alive) setComments(current => [...current, { ...item, author }].slice(-80))
          })
        }
      })
      .subscribe()
    return () => { alive = false; supabase.removeChannel(channel); supabase.removeChannel(presence) }
  }, [stream?.id, supabase])

  useEffect(() => {
    if (!stream?.id || isHost) return
    let active = true
    const checkEnded = async () => {
      const { data } = await supabase.from('zuno_live_streams').select('status').eq('id', stream.id).maybeSingle()
      if (active && data?.status === 'ended') setLiveEnded(true)
    }
    const channel = supabase.channel('zuno-live-ended-' + stream.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'zuno_live_streams', filter: 'id=eq.' + stream.id }, payload => {
        if (active && payload.new?.status === 'ended') setLiveEnded(true)
      })
      .subscribe()
    const poll = window.setInterval(checkEnded, 1500)
    checkEnded()
    return () => { active = false; window.clearInterval(poll); supabase.removeChannel(channel) }
  }, [stream?.id, isHost, supabase])

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [comments])

  useEffect(() => {
    if (!liveEnded || isHost) return
    const timer = window.setTimeout(() => onClose?.(), 3500)
    return () => window.clearTimeout(timer)
  }, [liveEnded, isHost, onClose])

  useEffect(() => {
    if (!inviteOpen || !isHost || !session?.user?.id) return
    let active = true
    const loadInvitePeople = async () => {
      setInviteLoading(true)
      const filter = 'sender_id.eq.' + session.user.id + ',receiver_id.eq.' + session.user.id
      const { data: links, error } = await supabase.from('connection_requests').select('sender_id,receiver_id').eq('status','accepted').or(filter)
      if (error) { if (active) setNotice('No se pudieron cargar tus conexiones.'); setInviteLoading(false); return }
      const ids = [...new Set((links || []).map(row => row.sender_id === session.user.id ? row.receiver_id : row.sender_id).filter(Boolean))]
      if (!ids.length) { if (active) setInvitePeople([]); setInviteLoading(false); return }
      const { data: people } = await supabase.from('profiles').select('id,display_name,username,avatar_url').in('id',ids)
      if (active) setInvitePeople(people || [])
      setInviteLoading(false)
    }
    loadInvitePeople()
    return () => { active = false }
  }, [inviteOpen, isHost, session?.user?.id, supabase])

  const sendGuestInvite = async () => {
    if (!inviteSelected || inviteBusy) return
    setInviteBusy(true)
    const { error } = await supabase.from('zuno_live_guest_invites').insert({ stream_id: stream.id, host_id: session.user.id, guest_id: inviteSelected })
    setInviteBusy(false)
    if (error) setNotice('No se pudo enviar la invitación: ' + error.message)
    else { setInviteOpen(false); setInviteSelected(''); setNotice('Invitación enviada. Esperando que la acepte…') }
  }

  const sendComment = async event => {
    event?.preventDefault()
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    const { error: insertError } = await supabase.from('zuno_live_interactions').insert({
      stream_id: stream.id, author_id: session.user.id, interaction_type: 'comment', body
    })
    if (insertError) setNotice('No se pudo enviar el comentario. Revisá la migración de Live.')
    else setDraft('')
    setSending(false)
  }

  const sendHeart = async () => {
    const { error: insertError } = await supabase.from('zuno_live_interactions').insert({
      stream_id: stream.id, author_id: session.user.id, interaction_type: 'heart', body: ''
    })
    if (insertError) setNotice('No se pudo enviar la reacción todavía.')
  }

  const shareLive = async () => {
    const url = window.location.origin + window.location.pathname + '?live=' + stream.id
    try {
      if (navigator.share) await navigator.share({ title: stream.title || 'Live de ZUNO', url })
      else { await navigator.clipboard.writeText(url); setNotice('Enlace del Live copiado') }
    } catch {}
  }

  if (liveEnded) return <div className="zuno-live-stage zuno-live-ended-stage" role="dialog" aria-modal="true" aria-label="Live Finalizado"><div className="zuno-live-ended-card"><span className="zuno-live-ended-icon"><StopCircle size={34}/></span><h2>Live Finalizado</h2><p>Esta transmisión ya terminó. ¡Gracias por acompañar! Volviendo a Todos los Lives…</p><button type="button" onClick={onClose}>Volver a Todos los Lives</button></div></div>

  return <div className="zuno-live-stage" role="dialog" aria-modal="true" aria-label="Live de ZUNO">
    <div className="zuno-live-video-layer" ref={isHost ? undefined : mediaRef}>
      {isHost ? <video ref={localVideoRef} autoPlay playsInline muted className="live-viewer-video"/> : <div className="live-viewer-placeholder"><span className="live-stage-spinner"/><strong>{error ? 'No se pudo reproducir' : status}</strong>{error && <small>{error}</small>}</div>}
    </div>
    {inviteOpen && isHost && <div className="zuno-live-viewers-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setInviteOpen(false)}}><section className="zuno-live-viewers-modal" role="dialog" aria-modal="true" aria-label="Invitar a participar"><header><div><h2>Invitar a unirse al Live</h2><p>La persona podrá aceptar o rechazar participar con cámara y micrófono</p></div><button type="button" onClick={()=>setInviteOpen(false)} aria-label="Cerrar"><X size={20}/></button></header><div className="zuno-live-viewers-list">{inviteLoading ? <p className="zuno-live-viewers-empty">Cargando conexiones…</p> : invitePeople.length ? invitePeople.map(person=><label className="zuno-live-viewer-row" key={person.id}><input type="radio" name="zuno-live-invite-person" checked={inviteSelected===person.id} onChange={()=>setInviteSelected(person.id)}/><span className="zuno-live-viewer-avatar">{person.avatar_url?<img src={person.avatar_url} alt=""/>:(person.display_name||person.username||'U').slice(0,1).toUpperCase()}</span><span><strong>{person.display_name||person.username||'Usuario'}</strong>{person.username&&<small>@{person.username}</small>}</span></label>) : <p className="zuno-live-viewers-empty">Todavía no tenés conexiones aceptadas para invitar.</p>}</div><button type="button" className="lives-start-button" disabled={!inviteSelected||inviteBusy||inviteLoading} onClick={sendGuestInvite}>{inviteBusy?'Enviando…':'Enviar invitación'}</button></section></div>}
    {showViewers && <div className="zuno-live-viewers-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setShowViewers(false)}}><section className="zuno-live-viewers-modal" role="dialog" aria-modal="true" aria-label="Espectadores del Live"><header><div><h2>Espectadores</h2><p>{viewerCount} {viewerCount===1?'persona conectada':'personas conectadas'}</p></div><button type="button" onClick={()=>setShowViewers(false)} aria-label="Cerrar"><X size={20}/></button></header><div className="zuno-live-viewers-list">{liveViewers.length ? liveViewers.map(person=><div className="zuno-live-viewer-row" key={person.id}><span className="zuno-live-viewer-avatar"><span>{(person.display_name||person.username||'U').slice(0,1).toUpperCase()}</span>{person.avatar_url&&<img src={person.avatar_url} alt={person.display_name||person.username||'Foto de perfil'} onError={event=>{event.currentTarget.style.display='none'}}/>}</span><span><strong>{person.display_name||person.username||'Usuario de ZUNO'}</strong>{person.username&&<small>@{person.username}</small>}</span><i>EN VIVO</i></div>) : <p className="zuno-live-viewers-empty">Todavía no hay espectadores conectados.</p>}</div></section></div>}
    <div className="zuno-live-vignette"/>
    <header className="zuno-live-top">
      <div className="zuno-live-host-pill">
        <span className="zuno-live-avatar">{host.avatar_url ? <img src={host.avatar_url} alt=""/> : hostName.slice(0,1).toUpperCase()}</span>
        <span><strong>{hostName}</strong><small>{stream.title || 'Transmitiendo en ZUNO'}</small></span>
        <span className="zuno-live-live-tag"><i/> EN VIVO</span>
      </div>
      <div className="zuno-live-top-actions"><button type="button" className="zuno-live-viewers" onClick={()=>setShowViewers(true)} aria-label={`Ver ${viewerCount} espectadores`}><Users size={14}/>{viewerCount}</button>{isHost ? <button type="button" className="zuno-live-end-button" onClick={onClose}><StopCircle size={16}/> Finalizar</button> : <button type="button" onClick={onClose} aria-label="Cerrar Live"><X size={22}/></button>}</div>
    </header>
    <div className="zuno-live-side-actions">
      <button type="button" onClick={sendHeart} aria-label="Enviar corazón"><Heart size={27}/></button>
      <button type="button" onClick={shareLive} aria-label="Compartir Live"><Share2 size={22}/></button>
      <button type="button" onClick={()=>setNotice('Los regalos de ZUNO se habilitarán con el sistema de monedas.')} aria-label="Regalos"><Gift size={22}/></button>
      <button type="button" onClick={()=>isHost ? setInviteOpen(true) : setNotice('Solo el anfitrión puede invitar participantes.')} aria-label="Invitar a unirse al Live"><UserPlus size={22}/></button>
      <button type="button" onClick={()=>setNotice('La sección de preguntas está en preparación.')} aria-label="Preguntas"><HelpCircle size={22}/></button>
    </div>
    <section className="zuno-live-chat-panel">
      <div className="zuno-live-chat-heading"><span><MessageCircle size={15}/> Comentarios</span><button type="button" onClick={()=>setNotice('Mostrando los comentarios más recientes.')} aria-label="Opciones"><MoreHorizontal size={19}/></button></div>
      <div className="zuno-live-comments" ref={listRef}>
        {comments.length ? comments.map(item => <div className="zuno-live-comment" key={item.id}><strong>{item.author?.display_name || item.author?.username || 'Usuario'}</strong><span>{item.body}</span></div>) : <p className="zuno-live-no-comments">¡Saludá a {hostName} y empezá la conversación!</p>}
      </div>
      {notice && <button type="button" className="zuno-live-notice" onClick={()=>setNotice('')}>{notice} <X size={13}/></button>}
      <form className="zuno-live-compose" onSubmit={sendComment}><input value={draft} onChange={event=>setDraft(event.target.value)} maxLength={500} placeholder="Comentar…" aria-label="Escribir comentario"/><button type="submit" disabled={!draft.trim() || sending} aria-label="Enviar comentario"><Send size={18}/></button><button type="button" onClick={sendHeart} aria-label="Enviar corazón rápido"><Heart size={20}/></button></form>
    </section>
    <div className="zuno-live-heart-count"><Heart size={13} fill="currentColor"/> {hearts}</div>
  </div>
}
