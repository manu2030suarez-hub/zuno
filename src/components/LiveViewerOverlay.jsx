import { useEffect, useRef, useState } from 'react'
import { X, Send, Heart, Users, Share2, MoreHorizontal, MessageCircle, Gift, HelpCircle, UserPlus, StopCircle, MoreVertical, Mic, MicOff, Volume2, VolumeX, UserX } from 'lucide-react'

export default function LiveViewerOverlay({ stream, session, mediaRef, localVideoRef, hostRoom, isHost = false, status, error, onClose, onJoinAsGuest, onGuestRemoved, viewerRoom, supabase }) {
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
  const [guestRequests, setGuestRequests] = useState([])
  const [requestState, setRequestState] = useState(null)
  const [requestBusy, setRequestBusy] = useState(false)
  const [guestParticipants, setGuestParticipants] = useState([])
  const [guestMenuOpen, setGuestMenuOpen] = useState('')
  const [micMuted, setMicMuted] = useState(false)
  const [hostMuted, setHostMuted] = useState(false)
  const [speakerMuted, setSpeakerMuted] = useState({})
  const acceptedRequestHandledRef = useRef(null)
  const listRef = useRef(null)
  const host = stream?.host || {}
  const hostName = host.display_name || host.username || 'Usuario de ZUNO'
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isHost || !hostRoom || !localVideoRef?.current) return
    const container = localVideoRef.current.parentElement
    if (!container) return
    const attachGuestTrack = (track, publication, participant) => {
      if (track.kind === 'video' && container.querySelector('[data-live-track="' + track.sid + '"]')) return
      const element = track.attach()
      element.autoplay = true
      if (element instanceof HTMLVideoElement) {
        element.playsInline = true
        element.className = 'live-viewer-video live-viewer-guest-video'
        element.dataset.liveParticipant = participant?.identity || ''
        element.dataset.liveTrack = track.sid || ''
      } else { element.className = 'live-viewer-audio'; element.dataset.liveParticipant = participant?.identity || '' }
      container.appendChild(element)
    }
    const detachGuestTrack = track => track.detach().forEach(element => {
      if (element.parentNode === container) element.remove()
    })
    const handleGuestDisconnected = async participant => {
      const identity = participant?.identity || ''
      const guestId = String(identity).replace(/^u_/, '')
      if (!guestId) return
      // LiveKit puede no disparar trackUnsubscribed en todos los cierres abruptos:
      // retirar expresamente todas las pistas del invitado evita conservar la cuadrícula dividida.
      container.querySelectorAll('[data-live-participant="' + identity + '"]').forEach(element => {
        try { element.pause?.() } catch {}
        element.remove()
      })
      setGuestParticipants(current => current.filter(item => item.identity !== identity))
      setGuestMenuOpen(current => current === identity ? '' : current)
      const { data: person } = await supabase.from('profiles').select('display_name,username').eq('id', guestId).maybeSingle()
      const name = person?.display_name || person?.username || 'Un participante'
      setNotice(name + ' se desconectó del Live.')
      await supabase.from('zuno_live_guest_invites')
        .update({ status: 'cancelled', responded_at: new Date().toISOString() })
        .eq('stream_id', stream.id).eq('guest_id', guestId).eq('host_id', session.user.id).eq('status', 'accepted')
    }
    hostRoom.on('trackSubscribed', attachGuestTrack)
    hostRoom.on('trackUnsubscribed', detachGuestTrack)
    hostRoom.on('participantDisconnected', handleGuestDisconnected)
    for (const participant of hostRoom.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        if (publication.isSubscribed && publication.track) attachGuestTrack(publication.track, publication, participant)
      }
    }
    return () => {
      hostRoom.off('trackSubscribed', attachGuestTrack)
      hostRoom.off('trackUnsubscribed', detachGuestTrack)
      hostRoom.off('participantDisconnected', handleGuestDisconnected)
      container.querySelectorAll('.live-viewer-guest-video').forEach(element => element.remove())
    }
  }, [isHost, hostRoom, localVideoRef, stream?.id, session?.user?.id, supabase])

  useEffect(() => {
    const room = isHost ? hostRoom : viewerRoom
    if (!room) return
    const sync = async () => {
      const participants = [...room.remoteParticipants.values()]
      const ids = participants.map(p => String(p.identity || '').replace(/^u_/, '')).filter(Boolean)
      if (!ids.length) { setGuestParticipants([]); return }
      const [{ data }, { data: invites }] = await Promise.all([
        supabase.from('profiles').select('id,display_name,username,avatar_url').in('id', ids),
        isHost
          ? supabase.from('zuno_live_guest_invites').select('id,guest_id,host_muted').eq('stream_id', stream.id).eq('host_id', session.user.id).eq('status', 'accepted').in('guest_id', ids)
          : Promise.resolve({ data: [] })
      ])
      const byId = Object.fromEntries((data || []).map(p => [p.id, p]))
      const inviteById = Object.fromEntries((invites || []).map(item => [item.guest_id, item]))
      setGuestParticipants(participants.map(p => {
        const id = String(p.identity || '').replace(/^u_/, '')
        return { id, identity: p.identity, person: byId[id] || {}, invite_id: inviteById[id]?.id || null, host_muted: !!inviteById[id]?.host_muted }
      }))
    }
    sync()
    room.on('participantConnected', sync)
    room.on('participantDisconnected', sync)
    return () => {
      room.off('participantConnected', sync)
      room.off('participantDisconnected', sync)
    }
  }, [isHost, hostRoom, viewerRoom, supabase, stream?.id, session?.user?.id])

  useEffect(() => {
    if (isHost || !requestState?.id || !viewerRoom) return
    const channel = supabase.channel('zuno-live-guest-control-' + requestState.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'zuno_live_guest_invites', filter: 'id=eq.' + requestState.id }, async payload => {
        const row = payload.new
        if (row.status === 'cancelled') {
          await viewerRoom.localParticipant.setCameraEnabled(false).catch(() => {})
          await viewerRoom.localParticipant.setMicrophoneEnabled(false).catch(() => {})
          setNotice('El anfitrión te quitó de la transmisión. Volviste a ser espectador.')
          onGuestRemoved?.()
        } else if (typeof row.host_muted === 'boolean') {
          setHostMuted(!!row.host_muted)
          await viewerRoom.localParticipant.setMicrophoneEnabled(!row.host_muted && !micMuted).catch(() => {})
          setNotice(row.host_muted ? 'El anfitrión silenció tu audio para todos.' : 'El anfitrión reactivó tu audio.')
        }
      }).subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [isHost, requestState?.id, viewerRoom, supabase, onGuestRemoved, micMuted])

  const toggleOwnMic = async () => {
    const room = isHost ? hostRoom : viewerRoom
    if (!room?.localParticipant) return
    const next = !micMuted
    await room.localParticipant.setMicrophoneEnabled(!next && !(isHost ? false : hostMuted))
    setMicMuted(next)
  }

  const toggleSpeaker = identity => {
    const next = !speakerMuted[identity]
    setSpeakerMuted(current => ({ ...current, [identity]: next }))
    const root = isHost ? localVideoRef?.current?.parentElement : mediaRef?.current
    root?.querySelectorAll('[data-live-participant="' + identity + '"]').forEach(element => {
      if (element instanceof HTMLMediaElement) element.muted = next
    })
  }

  const moderateGuest = async (guest, action) => {
    const nextMuted = !guest.host_muted
    if (action === 'kick') {
      if (!guest.invite_id) { setNotice('No se encontró la invitación activa de este participante.'); setGuestMenuOpen(''); return }
      const { data: kicked, error } = await supabase.rpc('zuno_kick_live_guest', { p_invite_id: guest.invite_id })
      if (error) setNotice('No se pudo expulsar al participante: ' + error.message)
      else if (!kicked) setNotice('Este participante ya no estaba conectado al Live.')
      else {
        const root = localVideoRef?.current?.parentElement
        root?.querySelectorAll('[data-live-participant="' + guest.identity + '"]').forEach(element => { try { element.pause?.() } catch {}; element.remove() })
        setGuestParticipants(rows => rows.filter(row => row.id !== guest.id))
        setNotice('Participante expulsado de la transmisión.')
      }
      setGuestMenuOpen('')
      return
    }
    const { error } = await supabase.from('zuno_live_guest_invites').update({ host_muted: nextMuted })
      .eq('stream_id', stream.id).eq('host_id', session.user.id).eq('guest_id', guest.id).eq('status', 'accepted')
    if (error) setNotice(error.message)
    else {
      setGuestParticipants(rows => rows.map(row => row.id === guest.id ? { ...row, host_muted: nextMuted } : row))
      setNotice(nextMuted ? 'Audio silenciado para todos.' : 'Audio reactivado para todos.')
    }
    setGuestMenuOpen('')
  }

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
    const timer = window.setTimeout(() => onCloseRef.current?.(), 2200)
    return () => window.clearTimeout(timer)
  }, [liveEnded, isHost])

  useEffect(() => {
    if (!stream?.id || !session?.user?.id) return
    let active = true
    const loadRequests = async () => {
      if (!isHost) {
        const result = await supabase.from('zuno_live_guest_invites')
          .select('id,status').eq('stream_id', stream.id).eq('guest_id', session.user.id)
          .in('status', ['requested','accepted','rejected','cancelled']).order('created_at',{ascending:false}).limit(1)
        if (active) { setRequestState(result.data?.[0] || null); setHostMuted(false) }
        return
      }
      const { data } = await supabase.from('zuno_live_guest_invites')
        .select('id,guest_id,status,created_at').eq('stream_id', stream.id)
        .eq('host_id', session.user.id).eq('status','requested').order('created_at',{ascending:true})
      if (!active) return
      // Una sola solicitud visible por cuenta, incluso si quedaron registros duplicados de intentos anteriores.
      const latestByGuest = new Map()
      for (const row of data || []) {
        const current = latestByGuest.get(row.guest_id)
        if (!current || new Date(row.created_at).getTime() > new Date(current.created_at).getTime()) latestByGuest.set(row.guest_id, row)
      }
      const rows = [...latestByGuest.values()].sort((a,b)=>new Date(a.created_at)-new Date(b.created_at))
      const ids = rows.map(row=>row.guest_id)
      const { data: people } = ids.length ? await supabase.from('profiles')
        .select('id,display_name,username,avatar_url').in('id',ids) : {data:[]}
      const byId = Object.fromEntries((people||[]).map(person=>[person.id,person]))
      setGuestRequests(rows.map(row=>({...row,person:byId[row.guest_id]})))
    }
    loadRequests()
    const channel = supabase.channel('zuno-live-guest-requests-'+stream.id+'-'+session.user.id)
      .on('postgres_changes',{event:'*',schema:'public',table:'zuno_live_guest_invites',filter:'stream_id=eq.'+stream.id},()=>loadRequests())
      .subscribe()
    return ()=>{active=false;supabase.removeChannel(channel)}
  },[stream?.id,isHost,session?.user?.id,supabase])

  useEffect(() => {
    if (isHost || !requestState || requestState.status !== 'accepted') return
    if (acceptedRequestHandledRef.current === requestState.id) return
    acceptedRequestHandledRef.current = requestState.id
    onJoinAsGuest?.(requestState.id)
  }, [isHost,requestState?.id,requestState?.status])

  const requestToJoin = async () => {
    if (requestBusy) return
    if (requestState?.status === 'accepted') { setNotice('Ya estás participando en este Live.'); return }
    if (requestState?.status === 'requested') { setNotice('Ya enviaste una solicitud. Esperá la respuesta del anfitrión.'); return }
    setRequestBusy(true)
    const { data, error } = await supabase.from('zuno_live_guest_invites').insert({
      stream_id:stream.id,host_id:stream.host_id || stream.host?.id,guest_id:session.user.id,status:'requested'
    }).select('id,status').single()
    setRequestBusy(false)
    if (error) setNotice(error.message.includes('zuno_live_guest_invites')?'No se pudo enviar la solicitud. Actualizá ZUNO e intentá nuevamente.':error.message)
    else { setRequestState(data); setNotice('Solicitud enviada al anfitrión. Te avisaremos cuando responda.') }
  }

  const respondToRequest = async (request, decision) => {
    if (requestBusy) return
    setRequestBusy(true)
    const { error } = await supabase.from('zuno_live_guest_invites')
      .update({status:decision,responded_at:new Date().toISOString()})
      .eq('id',request.id).eq('host_id',session.user.id).eq('status','requested')
    setRequestBusy(false)
    if (error) setNotice(error.message.includes('maximum')?'El Live ya alcanzó el máximo de 4 participantes.':error.message)
    else {
      setGuestRequests(rows=>rows.filter(row=>row.id!==request.id))
      if (decision==='accepted') setNotice('Solicitud aceptada. El participante está conectándose…')
    }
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
    <div className="zuno-live-video-layer">
      <div className="zuno-live-track-mount" ref={isHost ? undefined : mediaRef}>
        {isHost && <video ref={localVideoRef} autoPlay playsInline muted className="live-viewer-video"/>}
      </div>
      {!isHost && <div className="live-viewer-placeholder"><span className="live-stage-spinner"/><strong>{error ? 'No se pudo reproducir' : status}</strong>{error && <small>{error}</small>}</div>}
    </div>
    {inviteOpen && isHost && <div className="zuno-live-viewers-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setInviteOpen(false)}}><section className="zuno-live-viewers-modal zuno-live-requests-modal" role="dialog" aria-modal="true" aria-label="Solicitudes para unirse"><header><div><h2>Solicitudes para unirse</h2><p>{guestRequests.length} solicitudes pendientes · máximo 4 personas en el Live</p></div><button type="button" onClick={()=>setInviteOpen(false)} aria-label="Cerrar"><X size={20}/></button></header><div className="zuno-live-viewers-list">{guestRequests.length ? guestRequests.map(request=><div className="zuno-live-viewer-row" key={request.id}><span className="zuno-live-viewer-avatar">{request.person?.avatar_url?<img src={request.person.avatar_url} alt=""/>:(request.person?.display_name||request.person?.username||'U').slice(0,1).toUpperCase()}</span><span><strong>{request.person?.display_name||request.person?.username||'Usuario'}</strong>{request.person?.username&&<small>@{request.person.username}</small>}</span><div className="zuno-live-request-actions"><button type="button" disabled={requestBusy} onClick={()=>respondToRequest(request,'accepted')}>Aceptar</button><button type="button" disabled={requestBusy} onClick={()=>respondToRequest(request,'rejected')}>Rechazar</button><button type="button" disabled={requestBusy} onClick={()=>respondToRequest(request,'cancelled')}>Ignorar</button></div></div>) : <p className="zuno-live-viewers-empty">Todavía no recibiste solicitudes para participar.</p>}</div></section></div>}
    {showViewers && <div className="zuno-live-viewers-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setShowViewers(false)}}><section className="zuno-live-viewers-modal" role="dialog" aria-modal="true" aria-label="Espectadores del Live"><header><div><h2>Espectadores</h2><p>{viewerCount} {viewerCount===1?'persona conectada':'personas conectadas'}</p></div><button type="button" onClick={()=>setShowViewers(false)} aria-label="Cerrar"><X size={20}/></button></header><div className="zuno-live-viewers-list">{liveViewers.length ? liveViewers.map(person=><div className="zuno-live-viewer-row" key={person.id}><span className="zuno-live-viewer-avatar">{person.avatar_url ? <img src={person.avatar_url} alt={person.display_name||person.username||'Foto de perfil'} onError={event=>{event.currentTarget.style.display='none'}}/> : <span>{(person.display_name||person.username||'U').slice(0,1).toUpperCase()}</span>}</span><span><strong>{person.display_name||person.username||'Usuario de ZUNO'}</strong>{person.username&&<small>@{person.username}</small>}</span><i>EN VIVO</i></div>) : <p className="zuno-live-viewers-empty">Todavía no hay espectadores conectados.</p>}</div></section></div>}
    {isHost && guestParticipants.map((guest, index) => <div className={'zuno-live-guest-menu-anchor guest-slot-' + index} key={guest.identity}>
      <button type="button" className="zuno-live-guest-dots" onClick={() => setGuestMenuOpen(guestMenuOpen === guest.identity ? '' : guest.identity)} aria-label={'Opciones de ' + (guest.person?.display_name || 'participante')}><MoreVertical size={18}/></button>
      {guestMenuOpen === guest.identity && <div className="zuno-live-guest-menu">
        <button type="button" onClick={() => moderateGuest(guest, 'kick')}><UserX size={15}/>Expulsar de la transmisión</button>
        <button type="button" onClick={() => moderateGuest(guest, 'mute')}>{guest.host_muted ? <Volume2 size={15}/> : <VolumeX size={15}/>}{guest.host_muted ? 'Reactivar audio para todos' : 'Silenciar para todos'}</button>
      </div>}
    </div>)}
    <div className="zuno-live-vignette"/>
    <header className="zuno-live-top">
      <span className="zuno-18plus-badge zuno-live-age-badge">18+</span>
      <div className="zuno-live-host-pill">
        <span className="zuno-live-avatar">{host.avatar_url ? <img src={host.avatar_url} alt=""/> : hostName.slice(0,1).toUpperCase()}</span>
        <span><strong>{hostName}</strong><small>{stream.title || 'Transmitiendo en ZUNO'}</small></span>
        <span className="zuno-live-live-tag"><i/> EN VIVO</span>
      </div>
      <div className="zuno-live-top-actions"><button type="button" className="zuno-live-viewers" onClick={()=>setShowViewers(true)} aria-label={`Ver ${viewerCount} espectadores`}><Users size={14}/>{viewerCount}</button>{isHost ? <button type="button" className="zuno-live-end-button" onClick={onClose}><StopCircle size={16}/> Finalizar</button> : <button type="button" onClick={onClose} aria-label="Cerrar Live"><X size={22}/></button>}</div>
    </header>
    <div className="zuno-live-audio-controls">
      <button type="button" onClick={toggleOwnMic} aria-label={micMuted ? 'Activar mi micrófono' : 'Silenciar mi micrófono'}>{micMuted ? <MicOff size={17}/> : <Mic size={17}/>}<span>{micMuted ? 'Micrófono apagado' : 'Mi micrófono'}</span></button>
      {guestParticipants.map(person => <button type="button" key={person.identity} onClick={() => toggleSpeaker(person.identity)}>{speakerMuted[person.identity] ? <VolumeX size={16}/> : <Volume2 size={16}/>}<span>{person.person?.display_name || person.person?.username || (person.identity === 'u_' + (stream.host_id || stream.host?.id) ? 'Anfitrión' : person.id.slice(0, 8))}</span></button>)}
    </div>
    <div className="zuno-live-side-actions">
      <button type="button" onClick={sendHeart} aria-label="Enviar corazón"><Heart size={27}/></button>
      <button type="button" onClick={shareLive} aria-label="Compartir Live"><Share2 size={22}/></button>
      <button type="button" onClick={()=>setNotice('Los regalos de ZUNO se habilitarán con el sistema de monedas.')} aria-label="Regalos"><Gift size={22}/></button>
      <button type="button" className="zuno-live-invite-trigger" onClick={()=>isHost ? setInviteOpen(true) : requestToJoin()} aria-label={isHost?'Ver solicitudes para unirse':'Solicitar unirme al Live'} disabled={!isHost && requestBusy}><UserPlus size={22}/>{isHost && guestRequests.length > 0 && <span className="zuno-live-invite-count">{guestRequests.length > 99 ? '99+' : guestRequests.length}</span>}</button>
      <button type="button" onClick={()=>setNotice('La sección de preguntas está en preparación.')} aria-label="Preguntas"><HelpCircle size={22}/></button>
    </div>
    <section className="zuno-live-chat-panel">
      <div className="zuno-live-chat-heading"><span><MessageCircle size={15}/> Comentarios</span><button type="button" onClick={()=>setNotice('Mostrando los comentarios más recientes.')} aria-label="Opciones"><MoreHorizontal size={19}/></button></div>
      <div className="zuno-live-comments" ref={listRef}>
        {comments.length ? comments.map(item => <div className="zuno-live-comment" key={item.id}><strong>{item.author?.display_name || item.author?.username || 'Usuario'}</strong><span>{item.body}</span></div>) : <p className="zuno-live-no-comments">¡Saludá a {hostName} y empezá la conversación!</p>}
      </div>
      {(requestState?.status==='requested' && !isHost) && <div className="zuno-live-request-status">Solicitud enviada · esperando respuesta</div>}{(requestState?.status==='rejected' && !isHost) && <div className="zuno-live-request-status">El anfitrión rechazó tu solicitud</div>}{notice && <button type="button" className="zuno-live-notice" onClick={()=>setNotice('')}>{notice} <X size={13}/></button>}
      <form className="zuno-live-compose" onSubmit={sendComment}><input value={draft} onChange={event=>setDraft(event.target.value)} maxLength={500} placeholder="Comentar…" aria-label="Escribir comentario"/><button type="submit" disabled={!draft.trim() || sending} aria-label="Enviar comentario"><Send size={18}/></button><button type="button" onClick={sendHeart} aria-label="Enviar corazón rápido"><Heart size={20}/></button></form>
    </section>
    <div className="zuno-live-heart-count"><Heart size={13} fill="currentColor"/> {hearts}</div>
  </div>
}
