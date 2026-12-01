import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Heart, MessageCircle, Send, Bookmark, Plus, X, Volume2, VolumeX, Film, LoaderCircle, Compass, MessageCircle, Video, MapPin } from 'lucide-react'

const BUCKET = 'zuno-reels'
export default function ReelsScreen({ supabase, user, profile, onBack, onNavigate }) {
  const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('')
  const [createOpen,setCreateOpen]=useState(false),[file,setFile]=useState(null),[caption,setCaption]=useState(''),[visibility,setVisibility]=useState('public'),[busy,setBusy]=useState(false)
  const [muted,setMuted]=useState(true),[commentsFor,setCommentsFor]=useState(null),[comments,setComments]=useState([]),[draftComment,setDraftComment]=useState('')
  const videos=useRef(new Map()),seen=useRef(new Set()),lastWatch=useRef(new Map())
  const previewUrl=useMemo(()=>file?URL.createObjectURL(file):'', [file])
  useEffect(()=>()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)},[previewUrl])
  const load=useCallback(async()=>{
    if(!user?.id)return
    setLoading(true);setError('')
    try{
      const {data:ranked,error:rankError}=await supabase.rpc('zuno_reel_feed',{p_limit:30})
      if(rankError)throw rankError
      const ids=(ranked||[]).map(x=>x.reel_id)
      if(!ids.length){setItems([]);return}
      const {data:rows,error:rowError}=await supabase.from('zuno_reels').select('id,user_id,video_path,cover_path,caption,hashtags,duration_seconds,visibility,allow_comments,published_at').in('id',ids).eq('status','published')
      if(rowError)throw rowError
      const ordered=ids.map(id=>(rows||[]).find(x=>x.id===id)).filter(Boolean)
      const creatorIds=[...new Set(ordered.map(x=>x.user_id))]
      const [{data:creators},media]=await Promise.all([
        supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',creatorIds),
        Promise.all(ordered.map(async x=>{const [{data:v},{data:c}]=await Promise.all([supabase.storage.from(BUCKET).createSignedUrl(x.video_path,3600),x.cover_path?supabase.storage.from(BUCKET).createSignedUrl(x.cover_path,3600):Promise.resolve({data:null})]);return [x.id,{videoUrl:v?.signedUrl||'',coverUrl:c?.signedUrl||''}]}))
      ])
      const people=Object.fromEntries((creators||[]).map(x=>[x.id,x])),assets=Object.fromEntries(media)
      const [{data:likes},{data:saves}]=await Promise.all([
        supabase.from('zuno_reel_likes').select('reel_id').eq('user_id',user.id).in('reel_id',ids),
        supabase.from('zuno_reel_saves').select('reel_id').eq('user_id',user.id).in('reel_id',ids)
      ])
      const liked=new Set((likes||[]).map(x=>x.reel_id)),saved=new Set((saves||[]).map(x=>x.reel_id))
      setItems(ordered.map(x=>({...x,creator:people[x.user_id]||{},...(assets[x.id]||{}),liked:liked.has(x.id),saved:saved.has(x.id)})))
    }catch(e){setError(e?.message||'No se pudo cargar Reels.')}finally{setLoading(false)}
  },[supabase,user?.id])
  useEffect(()=>{load()},[load])
  const track=useCallback((id,type,extra={})=>{if(user?.id)supabase.from('zuno_reel_events').insert({reel_id:id,viewer_id:user.id,event_type:type,...extra}).then(({error:e})=>e&&console.warn(e.message))},[supabase,user?.id])
  useEffect(()=>{
    if(!('IntersectionObserver' in window))return
    const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{const video=entry.target,id=video.dataset.reelId;if(entry.isIntersecting&&entry.intersectionRatio>=.65){video.play().catch(()=>{});if(!seen.current.has(id)){seen.current.add(id);track(id,'impression')}}else video.pause()}),{threshold:[0,.65,1]})
    videos.current.forEach(v=>observer.observe(v));return()=>observer.disconnect()
  },[items,track])
  async function like(item){const next=!item.liked;setItems(a=>a.map(x=>x.id===item.id?{...x,liked:next}:x));const q=next?supabase.from('zuno_reel_likes').insert({reel_id:item.id,user_id:user.id}):supabase.from('zuno_reel_likes').delete().eq('reel_id',item.id).eq('user_id',user.id);const {error:e}=await q;if(e)setItems(a=>a.map(x=>x.id===item.id?{...x,liked:!next}:x));else if(next)track(item.id,'like')}
  async function save(item){const next=!item.saved;setItems(a=>a.map(x=>x.id===item.id?{...x,saved:next}:x));const q=next?supabase.from('zuno_reel_saves').insert({reel_id:item.id,user_id:user.id}):supabase.from('zuno_reel_saves').delete().eq('reel_id',item.id).eq('user_id',user.id);const {error:e}=await q;if(e)setItems(a=>a.map(x=>x.id===item.id?{...x,saved:!next}:x));else if(next)track(item.id,'save')}
  async function share(item){const url=location.origin+location.pathname+'#reel-'+item.id;try{if(navigator.share)await navigator.share({title:'Reel en ZUNO',text:item.caption,url});else{await navigator.clipboard.writeText(url);alert('Enlace copiado.')}track(item.id,'share')}catch(e){if(e.name!=='AbortError')console.warn(e)}}
  async function openComments(item){setCommentsFor(item);setComments([]);if(!item.allow_comments)return;const {data,error:e}=await supabase.from('zuno_reel_comments').select('id,user_id,body,created_at').eq('reel_id',item.id).order('created_at').limit(100);if(e){setError(e.message);return}const ids=[...new Set((data||[]).map(x=>x.user_id))];const {data:people}=ids.length?await supabase.from('profiles').select('id,username,display_name').in('id',ids):{data:[]};const map=Object.fromEntries((people||[]).map(x=>[x.id,x]));setComments((data||[]).map(x=>({...x,person:map[x.user_id]||{}})))}
  async function addComment(e){e.preventDefault();if(!draftComment.trim()||!commentsFor)return;const {data,error:e2}=await supabase.from('zuno_reel_comments').insert({reel_id:commentsFor.id,user_id:user.id,body:draftComment.trim()}).select('id,user_id,body,created_at').single();if(e2)setError(e2.message);else{setComments(a=>[...a,{...data,person:profile||{}}]);setDraftComment('');track(commentsFor.id,'comment')}}
  async function publish(e){
    e.preventDefault();if(!file||busy)return
    if(!file.type.startsWith('video/')){setError('Elegí un archivo de video.');return}
    if(file.size>50*1024*1024){setError('El video supera 50 MB.');return}
    setBusy(true);setError('')
    let objectUrl=''
    try{
      objectUrl=URL.createObjectURL(file);const probe=document.createElement('video')
      const duration=await new Promise((resolve,reject)=>{probe.preload='metadata';probe.onloadedmetadata=()=>resolve(probe.duration);probe.onerror=()=>reject(new Error('No pudimos leer la duración del video.'));probe.src=objectUrl})
      if(!Number.isFinite(duration)||duration<=0||duration>1200)throw new Error('El Reel debe durar entre 1 segundo y 20 minutos.')
      const path=user.id+'/'+crypto.randomUUID()+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_')
      const {error:up}=await supabase.storage.from(BUCKET).upload(path,file,{contentType:file.type,upsert:false});if(up)throw up
      const hashtags=[...new Set((caption.match(/#[\p{L}\p{N}_]+/gu)||[]).map(x=>x.slice(1).toLowerCase()))]
      const {error:ins}=await supabase.from('zuno_reels').insert({user_id:user.id,video_path:path,caption:caption.trim(),hashtags,duration_seconds:Number(duration.toFixed(2)),visibility,status:'published',published_at:new Date().toISOString()})
      if(ins)throw ins
      setCreateOpen(false);setFile(null);setCaption('');seen.current.clear();await load()
    }catch(err){setError(err?.message||'No se pudo publicar.')}finally{if(objectUrl)URL.revokeObjectURL(objectUrl);setBusy(false)}
  }
  return <main className="zuno-reels-screen">
    <header className="zuno-reels-header"><button onClick={onBack}>‹</button><strong>Reels</strong><button onClick={()=>{setError('');setCreateOpen(true)}}><Plus size={20}/> Crear</button></header>
    {error&&<p className="zuno-reels-error">{error}</p>}
    {loading?<div className="zuno-reels-empty"><LoaderCircle/> Cargando Reels…</div>:!items.length?<div className="zuno-reels-empty"><Film size={44}/><h2>Descubrí Reels en ZUNO</h2><p>Publicá el primer video y empezá a descubrir creadores.</p><button onClick={()=>setCreateOpen(true)}>Crear Reel</button></div>:<div className="zuno-reels-feed">{items.map(item=><article className="zuno-reel" id={'reel-'+item.id} key={item.id}>
      {item.videoUrl?<video ref={node=>{if(node)videos.current.set(item.id,node);else videos.current.delete(item.id)}} data-reel-id={item.id} src={item.videoUrl} poster={item.coverUrl||undefined} playsInline loop muted={muted} preload="metadata" onTimeUpdate={e=>{const v=e.currentTarget;if(v.currentTime>0&&Math.floor(v.currentTime)%7===0&&lastWatch.current.get(item.id)!==Math.floor(v.currentTime/7)){lastWatch.current.set(item.id,Math.floor(v.currentTime/7));track(item.id,'watch',{watch_ms:Math.round(v.currentTime*1000),completion_ratio:Math.min(1,v.currentTime/(item.duration_seconds||1))})}}}/>:<div className="zuno-reel-video-fallback">Video no disponible</div>}
      <div className="zuno-reel-shade"/><div className="zuno-reel-info"><div className="zuno-reel-person"><span>{item.creator?.avatar_url?<img src={item.creator.avatar_url} alt=""/>:(item.creator?.display_name||item.creator?.username||'Z').slice(0,1).toUpperCase()}</span><b>@{item.creator?.username||item.creator?.display_name||'zuno'}</b></div><p>{item.caption}</p>{item.hashtags?.length>0&&<small>{item.hashtags.map(x=>'#'+x).join(' ')}</small>}</div>
      <div className="zuno-reel-buttons"><button onClick={()=>like(item)}><Heart fill={item.liked?'currentColor':'none'}/><small>{item.liked?'Te gusta':'Me gusta'}</small></button><button onClick={()=>openComments(item)}><MessageCircle/><small>Comentar</small></button><button onClick={()=>share(item)}><Send/><small>Compartir</small></button><button onClick={()=>save(item)}><Bookmark fill={item.saved?'currentColor':'none'}/><small>Guardar</small></button><button onClick={()=>setMuted(x=>!x)}>{muted?<VolumeX/>:<Volume2/>}<small>Sonido</small></button></div>
    </article>)}</div>}
    {createOpen&&<div className="zuno-reels-modal"><form className="zuno-reels-editor" onSubmit={publish}><header><button type="button" onClick={()=>setCreateOpen(false)}><X/></button><b>Crear Reel</b><button type="submit" disabled={!file||busy}>{busy?'Publicando…':'Compartir'}</button></header><label className="zuno-reels-file"><Film size={35}/><b>{file?file.name:'Seleccionar video'}</b><small>MP4, WebM o MOV · máximo 50 MB y 20 minutos</small><input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>{file&&<video className="zuno-reels-preview" src={previewUrl} controls playsInline/>}<label>Descripción<textarea value={caption} onChange={e=>setCaption(e.target.value)} maxLength={2200} placeholder="Contá algo sobre tu Reel… #hashtags"/></label><label>Quién puede verlo<select value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="public">Todo ZUNO</option><option value="connections">Mis conexiones</option><option value="private">Solo yo</option></select></label>{error&&<p className="zuno-reels-error">{error}</p>}</form></div>}
    <nav className="zuno-reels-bottom-nav"><button onClick={()=>onNavigate('home')}><Compass size={20}/>Descubrir</button><button onClick={()=>onNavigate('chats')}><MessageCircle size={20}/>Chats</button><button onClick={()=>onNavigate('lives')}><Video size={20}/>Lives</button><button className="active"><Film size={20}/>Reels</button><button onClick={()=>onNavigate('map')}><MapPin size={20}/>Mapa</button></nav>
    {commentsFor&&<div className="zuno-reels-modal" onMouseDown={e=>{if(e.target===e.currentTarget)setCommentsFor(null)}}><section className="zuno-reels-comments"><header><b>Comentarios</b><button onClick={()=>setCommentsFor(null)}><X/></button></header>{commentsFor.allow_comments?<><div className="zuno-reels-comment-list">{comments.map(c=><p key={c.id}><b>@{c.person?.username||c.person?.display_name||'usuario'}</b> {c.body}</p>)}</div><form onSubmit={addComment}><input value={draftComment} onChange={e=>setDraftComment(e.target.value)} placeholder="Escribí un comentario…" maxLength={1000}/><button disabled={!draftComment.trim()}>Enviar</button></form></>:<p>Los comentarios están desactivados.</p>}</section></div>}
    <style>{`
      .zuno-reels-screen{position:fixed;inset:0;z-index:1000;background:#050509;color:#fff;display:flex;flex-direction:column}.zuno-reels-header{height:56px;flex:none;display:flex;align-items:center;justify-content:space-between;padding:0 14px;background:#09090f;border-bottom:1px solid #ffffff18}.zuno-reels-header button{display:flex;align-items:center;gap:6px;background:transparent;color:#fff;border:0;font-weight:700}
      .zuno-reels-feed{flex:1;min-height:0;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior-y:contain}.zuno-reel{height:calc(100dvh - 112px);min-height:450px;position:relative;scroll-snap-align:start;background:#111;overflow:hidden}.zuno-reel video{width:100%;height:100%;object-fit:contain;background:#050505}.zuno-reel-shade{position:absolute;inset:35% 0 0;background:linear-gradient(transparent,#000b);pointer-events:none}.zuno-reel-info{position:absolute;left:16px;right:86px;bottom:25px;z-index:2;text-shadow:0 1px 4px #000}.zuno-reel-person{display:flex;align-items:center;gap:9px;margin-bottom:9px}.zuno-reel-person span{width:34px;height:34px;border-radius:50%;background:#9333ea;display:grid;place-items:center;overflow:hidden;font-weight:800}.zuno-reel-person img{width:100%;height:100%;object-fit:cover}.zuno-reel-info p{font-size:14px;white-space:pre-wrap;margin:0 0 6px}.zuno-reel-buttons{position:absolute;right:12px;bottom:28px;z-index:3;display:flex;flex-direction:column;gap:17px}.zuno-reel-buttons button{display:flex;flex-direction:column;align-items:center;gap:4px;border:0;background:transparent;color:white;text-shadow:0 1px 4px #000}.zuno-reel-buttons svg{width:26px;height:26px}.zuno-reel-buttons small{font-size:10px}.zuno-reels-bottom-nav{height:56px;flex:none;display:flex;justify-content:space-around;align-items:center;background:#09090f;border-top:1px solid #ffffff20;padding-bottom:env(safe-area-inset-bottom)}.zuno-reels-bottom-nav button{border:0;background:transparent;color:#bdbdc9;display:flex;flex-direction:column;align-items:center;gap:3px;font-size:10px}.zuno-reels-bottom-nav button.active{color:#fff}.zuno-reels-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:28px;text-align:center;color:#ddd}.zuno-reels-empty h2{margin:0}.zuno-reels-empty p{max-width:340px;color:#aaa}.zuno-reels-empty button{border:0;border-radius:22px;padding:11px 18px;background:#9333ea;color:white;font-weight:800}.zuno-reels-error{margin:10px;padding:10px;background:#7f1d1d;color:#fecaca;border-radius:9px;font-size:12px}
      .zuno-reels-modal{position:fixed;inset:0;z-index:1100;background:#000b;display:flex;align-items:center;justify-content:center;padding:12px}.zuno-reels-editor,.zuno-reels-comments{width:min(100%,520px);max-height:92dvh;overflow:auto;background:#15151d;color:white;border:1px solid #ffffff20;border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:15px}.zuno-reels-editor header,.zuno-reels-comments header{display:flex;align-items:center;justify-content:space-between}.zuno-reels-editor header button,.zuno-reels-comments header button{background:transparent;color:white;border:0}.zuno-reels-editor header button[type=submit]{background:#9333ea;border-radius:18px;padding:9px 14px;font-weight:800}.zuno-reels-file{min-height:130px;border:1px dashed #777;border-radius:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:15px;text-align:center}.zuno-reels-file input{max-width:100%}.zuno-reels-file small{color:#aaa}.zuno-reels-preview{width:100%;max-height:35dvh;object-fit:contain;background:#000}.zuno-reels-editor label{display:flex;flex-direction:column;gap:7px;font-size:13px}.zuno-reels-editor textarea,.zuno-reels-editor select,.zuno-reels-comments input{width:100%;background:#252530;color:#fff;border:1px solid #454552;border-radius:10px;padding:11px;font:inherit}.zuno-reels-editor textarea{min-height:90px}.zuno-reels-comments{height:min(70dvh,650px)}.zuno-reels-comment-list{flex:1;overflow:auto}.zuno-reels-comment-list p{padding:9px 0;border-bottom:1px solid #ffffff14;font-size:13px}.zuno-reels-comments form{display:flex;gap:7px}.zuno-reels-comments form button{border:0;border-radius:9px;background:#9333ea;color:white;padding:0 13px;font-weight:700}
    `}</style>
  </main>
}