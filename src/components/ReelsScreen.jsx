import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Heart, MessageCircle, Send, Bookmark, Plus, X, Volume2, VolumeX, Film, Play, Pause, Gauge, LoaderCircle, Compass, Video, MapPin, EyeOff, Scissors, Music2, Type, Repeat2, Search, Users, Check, Share2, ImagePlus, MoreVertical, Archive, ArchiveRestore, Trash2, ChevronRight, ChevronLeft } from 'lucide-react'
import { renderReelVideo, captureReelCover } from '../lib/reels-editor'

const BUCKET = 'zuno-reels'
function formatReelTime(value){if(!Number.isFinite(value)||value<0)return '0:00';const total=Math.floor(value);return Math.floor(total/60)+':'+String(total%60).padStart(2,'0')}
function getReelDuration(video,fallback=0){
  if(Number.isFinite(video?.duration)&&video.duration>0)return video.duration
  if(Number.isFinite(fallback)&&fallback>0)return fallback
  try{if(video?.seekable?.length){const end=video.seekable.end(video.seekable.length-1);if(Number.isFinite(end)&&end>0)return end}}catch{}
  return 0
}
export default function ReelsScreen({ supabase, user, profile, onBack, onNavigate, onOpenProfile }) {
  const [items,setItems]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState('')
  const [createOpen,setCreateOpen]=useState(false),[reelsMenuOpen,setReelsMenuOpen]=useState(false),[file,setFile]=useState(null),[caption,setCaption]=useState(''),[visibility,setVisibility]=useState('public'),[busy,setBusy]=useState(false)
  const [videoDuration,setVideoDuration]=useState(0),[trimStart,setTrimStart]=useState(0),[trimEnd,setTrimEnd]=useState(0),[coverAt,setCoverAt]=useState(0),[overlayText,setOverlayText]=useState(''),[overlayPosition,setOverlayPosition]=useState({x:0.5,y:0.72}),[draggingText,setDraggingText]=useState(false),[editorPanel,setEditorPanel]=useState(''),[musicFile,setMusicFile]=useState(null),[originalVolume,setOriginalVolume]=useState(1),[musicVolume,setMusicVolume]=useState(0.65),[allowRemix,setAllowRemix]=useState(true),[allowComments,setAllowComments]=useState(true),[remixSource,setRemixSource]=useState(null),[exportProgress,setExportProgress]=useState(0),[draftsOpen,setDraftsOpen]=useState(false),[drafts,setDrafts]=useState([]),[draftBusy,setDraftBusy]=useState(false),[editingDraft,setEditingDraft]=useState(null),[savedOnly,setSavedOnly]=useState(false),[archivedOnly,setArchivedOnly]=useState(false),[ownerMenuFor,setOwnerMenuFor]=useState(null)
  const [muted,setMuted]=useState(false),[commentsFor,setCommentsFor]=useState(null),[comments,setComments]=useState([]),[draftComment,setDraftComment]=useState(''),[likesFor,setLikesFor]=useState(null),[reelLikes,setReelLikes]=useState([]),[likesLoading,setLikesLoading]=useState(false)
  const [playbackSpeed,setPlaybackSpeed]=useState(1),[playbackState,setPlaybackState]=useState({id:null,time:0,duration:0,playing:true}),[speedMenuFor,setSpeedMenuFor]=useState(null)
  const [shareFor,setShareFor]=useState(null),[shareChats,setShareChats]=useState([]),[shareSearch,setShareSearch]=useState(''),[shareUsers,setShareUsers]=useState([]),[shareBusy,setShareBusy]=useState(false),[shareLoading,setShareLoading]=useState(false),[heartBurst,setHeartBurst]=useState(null)
  const lastTap=useRef(0),scrubbing=useRef(false)
  const videos=useRef(new Map()),seen=useRef(new Set()),skipped=useRef(new Set()),lastWatch=useRef(new Map())
  const previewUrl=useMemo(()=>file?URL.createObjectURL(file):'', [file])
  const previewVideo=useRef(null)
  const [timelineFrames,setTimelineFrames]=useState([])
  const [coverPreview,setCoverPreview]=useState('')
  useEffect(()=>()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)},[previewUrl])
  useEffect(()=>{
    let cancelled=false
    setTimelineFrames([])
    if(!previewUrl||!videoDuration)return
    const source=document.createElement('video');source.src=previewUrl;source.muted=true;source.preload='auto';source.playsInline=true
    const build=async()=>{
      try{
        if(source.readyState<1)await new Promise((resolve,reject)=>{source.addEventListener('loadedmetadata',resolve,{once:true});source.addEventListener('error',reject,{once:true})})
        const frames=[]
        for(let i=0;i<12;i++){
          if(cancelled)break
          const at=Math.min(Math.max(0,videoDuration-0.05),videoDuration*(i/12))
          if(Math.abs(source.currentTime-at)>0.04)await new Promise((resolve,reject)=>{source.addEventListener('seeked',resolve,{once:true});source.addEventListener('error',reject,{once:true});source.currentTime=at})
          if(cancelled)break
          const canvas=document.createElement('canvas');canvas.width=96;canvas.height=72
          const ctx=canvas.getContext('2d');if(ctx&&source.videoWidth)ctx.drawImage(source,0,0,96,72)
          frames.push(canvas.toDataURL('image/jpeg',0.55));setTimelineFrames([...frames])
        }
      }catch(err){if(!cancelled)console.warn('No se pudieron generar miniaturas del recorte',err)}
    }
    build();return()=>{cancelled=true;source.pause();source.removeAttribute('src');source.load()}
  },[previewUrl,videoDuration])
  useEffect(()=>{
    let cancelled=false
    setCoverPreview('')
    if(!previewUrl||!videoDuration)return
    const source=document.createElement('video');source.src=previewUrl;source.muted=true;source.preload='auto';source.playsInline=true
    const capture=async()=>{
      try{
        if(source.readyState<1)await new Promise((resolve,reject)=>{source.addEventListener('loadedmetadata',resolve,{once:true});source.addEventListener('error',reject,{once:true})})
        const at=Math.min(Math.max(trimStart,coverAt),Math.max(trimStart,trimEnd-0.1),Math.max(0,videoDuration-0.05))
        if(Math.abs(source.currentTime-at)>0.04)await new Promise((resolve,reject)=>{source.addEventListener('seeked',resolve,{once:true});source.addEventListener('error',reject,{once:true});source.currentTime=at})
        if(cancelled||!source.videoWidth)return
        const scale=Math.min(1,180/Math.max(source.videoWidth,source.videoHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(2,Math.round(source.videoWidth*scale));canvas.height=Math.max(2,Math.round(source.videoHeight*scale))
        const ctx=canvas.getContext('2d');if(ctx){ctx.drawImage(source,0,0,canvas.width,canvas.height);setCoverPreview(canvas.toDataURL('image/jpeg',0.72))}
      }catch(err){if(!cancelled)console.warn('No se pudo actualizar la miniatura de portada',err)}
    }
    capture();return()=>{cancelled=true;source.pause();source.removeAttribute('src');source.load()}
  },[previewUrl,videoDuration,coverAt,trimStart,trimEnd])
  const load=useCallback(async()=>{
    if(!user?.id)return
    setLoading(true);setError('')
    try{
      let ids=[]
      if(archivedOnly){
        const {data:archivedRows,error:archivedError}=await supabase.from('zuno_reels').select('id').eq('user_id',user.id).eq('status','archived').order('published_at',{ascending:false}).limit(60)
        if(archivedError)throw archivedError
        ids=(archivedRows||[]).map(x=>x.id)
      }else if(savedOnly){
        const {data:savedRows,error:savedError}=await supabase.from('zuno_reel_saves').select('reel_id').eq('user_id',user.id).order('created_at',{ascending:false}).limit(60)
        if(savedError)throw savedError
        ids=(savedRows||[]).map(x=>x.reel_id)
      }else{
        const {data:ranked,error:rankError}=await supabase.rpc('zuno_reel_feed',{p_limit:30})
        if(rankError)throw rankError
        ids=(ranked||[]).map(x=>x.reel_id)
        // El ranking recomienda contenido de otras personas; añadimos los Reels propios
        // para que el creador también pueda ver sus publicaciones en su feed.
        const {data:ownRows,error:ownError}=await supabase.from('zuno_reels').select('id').eq('user_id',user.id).eq('status','published').order('published_at',{ascending:false}).limit(30)
        if(ownError)throw ownError
        ids=[...(ownRows||[]).map(x=>x.id),...ids]
      }
      ids=[...new Set(ids)]
      if(!ids.length){setItems([]);return}
      const {data:rows,error:rowError}=await supabase.from('zuno_reels').select('id,user_id,creator_bot_id,video_path,cover_path,caption,hashtags,duration_seconds,visibility,allow_comments,allow_remix,remix_of_reel_id,published_at').in('id',ids).eq('status',archivedOnly?'archived':'published')
      if(rowError)throw rowError
      const ordered=ids.map(id=>(rows||[]).find(x=>x.id===id)).filter(Boolean)
      const creatorIds=[...new Set(ordered.filter(x=>!x.creator_bot_id).map(x=>x.user_id))],botIds=[...new Set(ordered.map(x=>x.creator_bot_id).filter(Boolean))]
      const [{data:creators},{data:bots},media]=await Promise.all([
        creatorIds.length?supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',creatorIds):Promise.resolve({data:[]}),
        botIds.length?supabase.from('zuno_bots').select('id,slug,display_name,avatar_url').in('id',botIds):Promise.resolve({data:[]}),
        Promise.all([
          supabase.storage.from(BUCKET).createSignedUrls(ordered.map(x=>x.video_path),3600),
          supabase.storage.from(BUCKET).createSignedUrls(ordered.map(x=>x.cover_path).filter(Boolean),3600)
        ])
      ])
      const videoUrls=media?.[0]?.data||[],coverUrls=media?.[1]?.data||[]
      const videoByPath=Object.fromEntries(videoUrls.map(x=>[x.path,x.signedUrl||'']))
      const coverByPath=Object.fromEntries(coverUrls.map(x=>[x.path,x.signedUrl||'']))
      const people=Object.fromEntries((creators||[]).map(x=>[x.id,x])),botPeople=Object.fromEntries((bots||[]).map(x=>[x.id,{...x,username:x.slug,is_bot:true}]))
      const assets=Object.fromEntries(ordered.map(x=>[x.id,{videoUrl:videoByPath[x.video_path]||'',coverUrl:x.cover_path?coverByPath[x.cover_path]||'':''}]))
      const [{data:likes},{data:saves}]=await Promise.all([
        supabase.from('zuno_reel_likes').select('reel_id').eq('user_id',user.id).in('reel_id',ids),
        supabase.from('zuno_reel_saves').select('reel_id').eq('user_id',user.id).in('reel_id',ids)
      ])
      const liked=new Set((likes||[]).map(x=>x.reel_id)),saved=new Set((saves||[]).map(x=>x.reel_id))
      setItems(ordered.map(x=>({...x,creator:(x.creator_bot_id?botPeople[x.creator_bot_id]:people[x.user_id])||{},...(assets[x.id]||{}),liked:liked.has(x.id),saved:saved.has(x.id)})))
    }catch(e){setError(e?.message||'No se pudo cargar Reels.')}finally{setLoading(false)}
  },[supabase,user?.id,savedOnly,archivedOnly])
  useEffect(()=>{load()},[load])
  useEffect(()=>{
    if(!shareFor||shareSearch.trim().length<2){setShareUsers([]);return}
    let active=true
    const timer=window.setTimeout(async()=>{
      const term=shareSearch.trim().replace(/[,%()]/g,' ')
      const {data,error:e}=await supabase.from('profiles').select('id,username,display_name,avatar_url').or('username.ilike.%'+term+'%,display_name.ilike.%'+term+'%').neq('id',user.id).limit(20)
      if(active)setShareUsers(e?[]:(data||[]))
    },250)
    return()=>{active=false;window.clearTimeout(timer)}
  },[shareFor,shareSearch,supabase,user?.id])
  const track=useCallback((id,type,extra={})=>{if(user?.id)supabase.from('zuno_reel_events').insert({reel_id:id,viewer_id:user.id,event_type:type,...extra}).then(({error:e})=>e&&console.warn(e.message))},[supabase,user?.id])
  useEffect(()=>{
    if(!('IntersectionObserver' in window))return
    const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
      const video=entry.target,id=video?.dataset?.reelId
      if(!video || !id || !video.isConnected) return
      if(entry.isIntersecting&&entry.intersectionRatio>=.5){
        if(video.ended)video.currentTime=0
        video.playbackRate=playbackSpeed
        video.play().then(()=>setPlaybackState(s=>({...s,id,playing:true,time:video.currentTime,duration:video.duration||0}))).catch(()=>setPlaybackState(s=>({...s,id,playing:false,time:video.currentTime,duration:video.duration||0})))
        if(!seen.current.has(id)){seen.current.add(id);track(id,'impression')}
      }else{
        video.pause()
        setPlaybackState(s=>s.id===id?({...s,playing:false,time:video.currentTime,duration:video.duration||0}):s)
        if(seen.current.has(id)&&video.duration&&video.currentTime/video.duration<.25&&!skipped.current.has(id)){skipped.current.add(id);track(id,'skip')}
      }
    }),{threshold:[0,.25,.5,.65,1]})
    videos.current.forEach(v=>observer.observe(v))
    return()=>observer.disconnect()
  },[items,track,playbackSpeed])
  async function notInterested(item){
    if(!item||skipped.current.has('rejected-'+item.id))return
    skipped.current.add('rejected-'+item.id);track(item.id,'not_interested');setItems(a=>a.filter(x=>x.id!==item.id))
  }
  async function like(item){const next=!item.liked;setItems(a=>a.map(x=>x.id===item.id?{...x,liked:next}:x));const q=next?supabase.from('zuno_reel_likes').insert({reel_id:item.id,user_id:user.id}):supabase.from('zuno_reel_likes').delete().eq('reel_id',item.id).eq('user_id',user.id);const {error:e}=await q;if(e)setItems(a=>a.map(x=>x.id===item.id?{...x,liked:!next}:x));else if(next)track(item.id,'like')}
  async function save(item){const next=!item.saved;setItems(a=>a.map(x=>x.id===item.id?{...x,saved:next}:x));const q=next?supabase.from('zuno_reel_saves').insert({reel_id:item.id,user_id:user.id}):supabase.from('zuno_reel_saves').delete().eq('reel_id',item.id).eq('user_id',user.id);const {error:e}=await q;if(e)setItems(a=>a.map(x=>x.id===item.id?{...x,saved:!next}:x));else if(next)track(item.id,'save')}
  async function setReelArchived(item, archived){
    if(!item||item.user_id!==user.id||item.creator_bot_id)return
    setOwnerMenuFor(null)
    const {error:e}=await supabase.from('zuno_reels').update({status:archived?'archived':'published'}).eq('id',item.id).eq('user_id',user.id)
    if(e){setError(e.message||'No se pudo actualizar el Reel.');return}
    setItems(current=>current.filter(row=>row.id!==item.id))
  }
  async function deleteOwnReel(item){
    if(!item||item.user_id!==user.id||item.creator_bot_id)return
    setOwnerMenuFor(null)
    if(!window.confirm('¿Eliminar definitivamente este Reel? Esta acción no se puede deshacer.'))return
    const {error:e}=await supabase.from('zuno_reels').delete().eq('id',item.id).eq('user_id',user.id)
    if(e){setError(e.message||'No se pudo eliminar el Reel.');return}
    setItems(current=>current.filter(row=>row.id!==item.id))
    const paths=[item.video_path,item.cover_path].filter(Boolean)
    if(paths.length){const {error:storageError}=await supabase.storage.from(BUCKET).remove(paths);if(storageError)console.warn('No se pudieron borrar algunos archivos del Reel:',storageError.message)}
  }
  async function share(item){
    setShareFor(item);setShareSearch('');setShareUsers([]);setShareChats([]);setShareLoading(true)
    try{
      const {data:rows,error:e}=await supabase.from('conversations').select('id,member_one,member_two,last_message_at,deleted_by_one,deleted_by_two').or('member_one.eq.'+user.id+',member_two.eq.'+user.id).order('last_message_at',{ascending:false}).limit(100)
      if(e)throw e
      const visible=(rows||[]).filter(row=>row.member_one===user.id?!row.deleted_by_one:!row.deleted_by_two)
      const ids=[...new Set(visible.map(row=>row.member_one===user.id?row.member_two:row.member_one))]
      const {data:people,error:pe}=ids.length?await supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',ids):{data:[],error:null}
      if(pe)throw pe
      const byId=Object.fromEntries((people||[]).map(person=>[person.id,person]))
      setShareChats(visible.filter(row=>byId[row.member_one===user.id?row.member_two:row.member_one]).map(row=>({...row,person:byId[row.member_one===user.id?row.member_two:row.member_one]})))
    }catch(e){setError(e?.message||'No se pudieron cargar tus chats.')}
    finally{setShareLoading(false)}
  }
  async function shareToStory(){
    if(!shareFor||shareBusy)return
    setShareBusy(true)
    try{
      if(!shareFor.video_path)throw new Error('Este Reel no tiene un video disponible para compartir.')
      const {data:blob,error:downloadError}=await supabase.storage.from(BUCKET).download(shareFor.video_path)
      if(downloadError||!blob)throw new Error(downloadError?.message||'No se pudo descargar el video del Reel.')
      const pathExtension=String(shareFor.video_path).split('.').pop()?.toLowerCase()
      const mimeType=blob.type?.startsWith('video/')?blob.type:(pathExtension==='webm'?'video/webm':pathExtension==='mov'?'video/quicktime':'video/mp4')
      const extension=mimeType.includes('webm')?'webm':mimeType.includes('quicktime')?'mov':'mp4'
      const file=new File([blob],'zuno-reel-'+shareFor.id+'.'+extension,{type:mimeType})
      window.dispatchEvent(new CustomEvent('zuno:share-reel-to-story',{detail:{file,repost:{reel_id:shareFor.id,original_username:shareFor.creator?.username||shareFor.creator?.slug||'usuario',original_caption:shareFor.caption||'',original_creator_id:shareFor.user_id}}}))
      track(shareFor.id,'share');setShareFor(null)
    }catch(e){setError(e?.message||'No se pudo abrir el editor de historias.')}
    finally{setShareBusy(false)}
  }
  async function shareExternal(){
    if(!shareFor)return
    const url=location.origin+location.pathname+'#reel-'+shareFor.id
    try{if(navigator.share)await navigator.share({title:'Reel en ZUNO',text:shareFor.caption||'Mirá este Reel en ZUNO',url});else{await navigator.clipboard.writeText(url);alert('Enlace del Reel copiado.')}track(shareFor.id,'share')}
    catch(e){if(e.name!=='AbortError')console.warn(e)}
  }
  async function sendReelToPerson(person,conversation=null){
    if(!shareFor||!person?.id||shareBusy)return
    setShareBusy(true)
    try{
      let target=conversation
      if(!target){
        const ids=[user.id,person.id].sort()
        const {data,error:e}=await supabase.from('conversations').upsert({member_one:ids[0],member_two:ids[1]},{onConflict:'member_one,member_two'}).select('id').single()
        if(e)throw e
        target=data
      }
      const {error:e}=await supabase.from('messages').insert({conversation_id:target.id,sender_id:user.id,body:'🎬 #reel-'+shareFor.id,message_type:'text'})
      if(e)throw e
      track(shareFor.id,'share');setShareFor(null)
    }catch(e){setError(e?.message||'No se pudo enviar el Reel por chat.')}
    finally{setShareBusy(false)}
  }
  function seekReel(item,time){
    const video=videos.current.get(item.id)
    if(!video||!video.isConnected)return
    const duration=getReelDuration(video,item.duration_seconds)
    if(!Number.isFinite(duration)||duration<=0)return
    const target=Math.max(0,Math.min(duration,Number(time)||0))
    try{video.currentTime=target}catch(err){console.warn('No se pudo mover el Reel',err)}
    setPlaybackState(s=>({...s,id:item.id,time:target,duration,playing:!video.paused}))
  }
  function seekReelFromPointer(event,item){
    const rect=event.currentTarget.getBoundingClientRect()
    if(!rect.width)return
    const duration=getReelDuration(videos.current.get(item.id),item.duration_seconds)
    if(!Number.isFinite(duration)||duration<=0)return
    const ratio=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))
    seekReel(item,ratio*duration)
  }
  function handleReelTap(event,item){
    if(event.target.closest('button,a,input'))return
    const video=videos.current.get(item.id)
    if(video){
      if(video.paused)video.play().catch(()=>{})
      else video.pause()
    }
    const now=Date.now()
    if(now-lastTap.current<320){
      lastTap.current=0
      setHeartBurst(item.id);window.setTimeout(()=>setHeartBurst(current=>current===item.id?null:current),850)
      if(!item.liked)like(item)
    }else lastTap.current=now
  }
  async function openLikes(item){setLikesFor(item);setReelLikes([]);setLikesLoading(true);try{const {data,error:e}=await supabase.from('zuno_reel_likes').select('user_id,created_at').eq('reel_id',item.id).order('created_at',{ascending:false}).limit(200);if(e)throw e;const ids=[...new Set((data||[]).map(row=>row.user_id).filter(Boolean))];const [{data:people,error:pe},{data:bots,error:be}]=await Promise.all([ids.length?supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',ids):Promise.resolve({data:[],error:null}),ids.length?supabase.from('zuno_bots').select('id,slug,display_name,avatar_url').in('id',ids):Promise.resolve({data:[],error:null})]);if(pe)throw pe;if(be)throw be;const byId=Object.fromEntries([...(people||[]).map(person=>[person.id,person]),...(bots||[]).map(bot=>[bot.id,{...bot,username:bot.slug,isBot:true,is_bot:true}])]);setReelLikes((data||[]).map(row=>({...row,person:byId[row.user_id]})).filter(row=>row.person))}catch(e){setError(e?.message||'No se pudieron cargar los Me gusta.')}finally{setLikesLoading(false)}}
  async function openComments(item){setCommentsFor(item);setComments([]);if(!item.allow_comments)return;const {data,error:e}=await supabase.from('zuno_reel_comments').select('id,user_id,body,created_at').eq('reel_id',item.id).order('created_at').limit(100);if(e){setError(e.message);return}const ids=[...new Set((data||[]).map(x=>x.user_id).filter(Boolean))];const [{data:people,error:pe},{data:bots,error:be}]=await Promise.all([ids.length?supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',ids):Promise.resolve({data:[],error:null}),ids.length?supabase.from('zuno_bots').select('id,slug,display_name,avatar_url').in('id',ids):Promise.resolve({data:[],error:null})]);if(pe)throw pe;if(be)throw be;const map=Object.fromEntries([...(people||[]).map(person=>[person.id,person]),...(bots||[]).map(bot=>[bot.id,{...bot,username:bot.slug,isBot:true,is_bot:true}])]);setComments((data||[]).map(x=>({...x,person:map[x.user_id]||{}})))}
  function openPersonProfile(person){if(!person?.id)return;setLikesFor(null);setCommentsFor(null);onOpenProfile?.(person)}
  async function addComment(e){e.preventDefault();if(!draftComment.trim()||!commentsFor)return;const {data,error:e2}=await supabase.from('zuno_reel_comments').insert({reel_id:commentsFor.id,user_id:user.id,body:draftComment.trim()}).select('id,user_id,body,created_at').single();if(e2)setError(e2.message);else{setComments(a=>[...a,{...data,person:profile||{id:user.id}}]);setDraftComment('');track(commentsFor.id,'comment')}}
  async function openDrafts(){
    setDraftBusy(true);setError('')
    const {data,error:e}=await supabase.from('zuno_reels').select('id,video_path,cover_path,caption,duration_seconds,visibility,trim_start_seconds,trim_end_seconds,cover_at_seconds,overlay_text,soundtrack_path,soundtrack_name,allow_remix,allow_comments,remix_of_reel_id,created_at').eq('user_id',user.id).eq('status','draft').order('created_at',{ascending:false})
    if(e)setError(e.message);else{setDrafts(data||[]);setDraftsOpen(true)}
    setDraftBusy(false)
  }
  async function resumeDraft(draft){
    setDraftBusy(true);setError('')
    try{
      const {data,error:e}=await supabase.storage.from(BUCKET).download(draft.video_path);if(e)throw e
      const restored=new File([data],draft.video_path.split('/').pop()||'zuno-borrador.mp4',{type:data.type||'video/mp4'})
      let restoredMusic=null
      if(draft.soundtrack_path){const {data:audio,error:audioError}=await supabase.storage.from(BUCKET).download(draft.soundtrack_path);if(!audioError&&audio)restoredMusic=new File([audio],draft.soundtrack_name||'musica-audio',{type:audio.type||'audio/mpeg'})}
      let restoredRemix=null
      if(draft.remix_of_reel_id){
        const {data:source,error:sourceError}=await supabase.from('zuno_reels').select('id,user_id,creator_bot_id,visibility,allow_remix,video_path,caption').eq('id',draft.remix_of_reel_id).eq('status','published').eq('visibility','public').eq('allow_remix',true).maybeSingle()
        if(sourceError||!source)throw new Error('El Reel original de este Remix ya no está disponible.')
        const [{data:media},{data:bot},{data:person}]=await Promise.all([
          supabase.storage.from(BUCKET).createSignedUrl(source.video_path,3600),
          source.creator_bot_id?supabase.from('zuno_bots').select('display_name,slug').eq('id',source.creator_bot_id).maybeSingle():Promise.resolve({data:null}),
          !source.creator_bot_id?supabase.from('profiles').select('display_name,username').eq('id',source.user_id).maybeSingle():Promise.resolve({data:null})
        ])
        restoredRemix={...source,videoUrl:media?.signedUrl||'',creator:bot||person||{}}
        if(!restoredRemix.videoUrl)throw new Error('No se pudo recuperar el video original del Remix.')
      }
      setEditingDraft(draft);setFile(restored);setMusicFile(restoredMusic);setCaption(draft.caption||'');setVisibility(draft.visibility||'public');setTrimStart(Number(draft.trim_start_seconds)||0);setTrimEnd(Number(draft.trim_end_seconds)||Number(draft.duration_seconds)||0);setCoverAt(Number(draft.cover_at_seconds)||0);setOverlayText(draft.overlay_text||'');setEditorPanel('');setOverlayPosition({x:0.5,y:0.72});setAllowRemix(draft.allow_remix!==false);setAllowComments(draft.allow_comments!==false);setRemixSource(restoredRemix);setDraftsOpen(false);setCreateOpen(true)
    }catch(err){setError(err?.message||'No se pudo abrir el borrador.')}finally{setDraftBusy(false)}
  }
  async function saveDraft(){
    if(!file||busy||draftBusy)return
    if(!file.type.startsWith('video/')){setError('Elegí un archivo de video.');return}
    if(file.size>50*1024*1024){setError('El video de origen supera 50 MB.');return}
    if(musicFile&&musicFile.size>50*1024*1024){setError('El archivo de música supera 50 MB.');return}
    const duration=trimEnd-trimStart
    if(!Number.isFinite(duration)||duration<1||duration>180){setError('El recorte del borrador debe durar entre 1 segundo y 3 minutos.');return}
    setDraftBusy(true);setError('')
    let uploadedVideo='',uploadedMusic=''
    try{
      let videoPath=editingDraft?.video_path
      if(!videoPath){videoPath=user.id+'/'+crypto.randomUUID()+'-draft-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const {error:up}=await supabase.storage.from(BUCKET).upload(videoPath,file,{contentType:file.type,upsert:false});if(up)throw up;uploadedVideo=videoPath}
      let soundtrackPath=editingDraft?.soundtrack_path||null
      if(musicFile){soundtrackPath=user.id+'/'+crypto.randomUUID()+'-draft-audio-'+musicFile.name.replace(/[^a-zA-Z0-9._-]/g,'_');const {error:musicError}=await supabase.storage.from(BUCKET).upload(soundtrackPath,musicFile,{contentType:musicFile.type,upsert:false});if(musicError)throw musicError;uploadedMusic=soundtrackPath}
      const hashtags=[...new Set((caption.match(/#[\p{L}\p{N}_]+/gu)||[]).map(x=>x.slice(1).toLowerCase()))]
      const values={user_id:user.id,video_path:videoPath,caption:caption.trim(),hashtags,duration_seconds:Number(duration.toFixed(2)),visibility,status:'draft',published_at:null,allow_remix:allowRemix,allow_comments:allowComments,remix_of_reel_id:editingDraft?.remix_of_reel_id||remixSource?.id||null,trim_start_seconds:trimStart,trim_end_seconds:trimEnd,cover_at_seconds:coverAt,overlay_text:overlayText,soundtrack_path:soundtrackPath,soundtrack_name:musicFile?.name||editingDraft?.soundtrack_name||null}
      const result=editingDraft?await supabase.from('zuno_reels').update(values).eq('id',editingDraft.id).eq('user_id',user.id):await supabase.from('zuno_reels').insert(values)
      if(result.error)throw result.error
      if(editingDraft?.soundtrack_path&&musicFile&&editingDraft.soundtrack_path!==soundtrackPath)await supabase.storage.from(BUCKET).remove([editingDraft.soundtrack_path])
      setCreateOpen(false);setFile(null);setMusicFile(null);setEditingDraft(null);setRemixSource(null);setCaption('');setOverlayText('');setDraftsOpen(false)
    }catch(err){if(uploadedVideo)await supabase.storage.from(BUCKET).remove([uploadedVideo]);if(uploadedMusic)await supabase.storage.from(BUCKET).remove([uploadedMusic]);setError(err?.message||'No se pudo guardar el borrador.')}finally{setDraftBusy(false)}
  }
  async function deleteDraft(draft){
    setDraftBusy(true)
    const {error:e}=await supabase.from('zuno_reels').delete().eq('id',draft.id).eq('user_id',user.id)
    if(e)setError(e.message);else{const paths=[draft.video_path,draft.cover_path,draft.soundtrack_path].filter(Boolean);if(paths.length)await supabase.storage.from(BUCKET).remove(paths);setDrafts(a=>a.filter(x=>x.id!==draft.id))}
    setDraftBusy(false)
  }
  function startCreate(){setError('');setEditingDraft(null);setRemixSource(null);setFile(null);setMusicFile(null);setCaption('');setOverlayText('');setEditorPanel('');setOverlayPosition({x:0.5,y:0.72});setOriginalVolume(1);setMusicVolume(0.65);setAllowComments(true);setAllowRemix(true);setTrimStart(0);setTrimEnd(0);setCoverAt(0);setCreateOpen(true)}
  function startRemix(item){setEditingDraft(null);setRemixSource(item);setFile(null);setMusicFile(null);setCaption('');setOverlayText('');setEditorPanel('');setOverlayPosition({x:0.5,y:0.72});setOriginalVolume(1);setMusicVolume(0.65);setAllowComments(true);setAllowRemix(true);setTrimStart(0);setTrimEnd(0);setCoverAt(0);setCreateOpen(true);setError('')}
  async function publish(e){
    e.preventDefault();if(!file||busy)return
    if(!file.type.startsWith('video/')){setError('Elegí un archivo de video.');return}
    if(file.size>50*1024*1024){setError('El video supera 50 MB.');return}
    if(musicFile&&musicFile.size>50*1024*1024){setError('El archivo de música supera 50 MB.');return}
    setBusy(true);setError('');setExportProgress(0)
    let videoPath='',coverPath=''
    try{
      const duration=trimEnd-trimStart
      if(!Number.isFinite(duration)||duration<1||duration>180)throw new Error('El recorte debe durar entre 1 segundo y 3 minutos.')
      setCreateOpen(false);const edited=await renderReelVideo({file,trimStart,trimEnd,overlayText,overlayPosition,musicFile,originalVolume,musicVolume,remixSourceUrl:remixSource?.videoUrl,onProgress:setExportProgress})
      if(edited.size>50*1024*1024)throw new Error('El Reel editado supera 50 MB.')
      const ext=edited.type.includes('mp4')?'mp4':'webm'
      videoPath=user.id+'/'+crypto.randomUUID()+'.'+ext
      const {error:up}=await supabase.storage.from(BUCKET).upload(videoPath,edited,{contentType:edited.type,upsert:false});if(up)throw up
      const cover=await captureReelCover(edited,Math.max(0,coverAt-trimStart))
      coverPath=user.id+'/'+crypto.randomUUID()+'-cover.jpg'
      const {error:coverError}=await supabase.storage.from(BUCKET).upload(coverPath,cover,{contentType:'image/jpeg',upsert:false});if(coverError)throw coverError
      const hashtags=[...new Set((caption.match(/#[\p{L}\p{N}_]+/gu)||[]).map(x=>x.slice(1).toLowerCase()))]
      const values={user_id:user.id,video_path:videoPath,cover_path:coverPath,caption:caption.trim(),hashtags,duration_seconds:Number(duration.toFixed(2)),visibility,status:'published',published_at:new Date().toISOString(),allow_remix:allowRemix,allow_comments:allowComments,remix_of_reel_id:editingDraft?.remix_of_reel_id||remixSource?.id||null,trim_start_seconds:trimStart,trim_end_seconds:trimEnd,cover_at_seconds:coverAt,overlay_text:overlayText,soundtrack_path:null,soundtrack_name:musicFile?.name||editingDraft?.soundtrack_name||null}
      const result=editingDraft?await supabase.from('zuno_reels').update(values).eq('id',editingDraft.id).eq('user_id',user.id):await supabase.from('zuno_reels').insert(values)
      if(result.error)throw result.error
      if(editingDraft){const oldPaths=[editingDraft.video_path,editingDraft.cover_path,editingDraft.soundtrack_path].filter(Boolean);if(oldPaths.length)await supabase.storage.from(BUCKET).remove(oldPaths)}
      setFile(null);setMusicFile(null);setCaption('');setOverlayText('');setRemixSource(null);setEditingDraft(null);setEditorPanel('');setExportProgress(1);setSavedOnly(false);seen.current.clear();await load()
    }catch(err){if(videoPath)await supabase.storage.from(BUCKET).remove([videoPath]);if(coverPath)await supabase.storage.from(BUCKET).remove([coverPath]);setError(err?.message||'No se pudo publicar.')}finally{setBusy(false)}
  }
  return <main className="zuno-reels-screen">
    <div className="zuno-reels-floating-menu" onClick={event=>event.stopPropagation()}>
      <button type="button" className="zuno-reels-menu-toggle" onClick={()=>setReelsMenuOpen(open=>!open)} aria-label={reelsMenuOpen?'Cerrar menú de Reels':'Abrir menú de Reels'} aria-expanded={reelsMenuOpen}>{reelsMenuOpen?<ChevronLeft size={23}/>:<ChevronRight size={23}/>}</button>
      {reelsMenuOpen&&<div className="zuno-reels-menu-panel" role="menu">
        <button type="button" role="menuitem" className={savedOnly?'active':''} onClick={()=>{setArchivedOnly(false);setSavedOnly(value=>!value);setReelsMenuOpen(false)}}><Bookmark size={18}/> {savedOnly?'Volver a Reels':'Guardar'}</button>
        <button type="button" role="menuitem" className={archivedOnly?'active':''} onClick={()=>{setSavedOnly(false);setArchivedOnly(value=>!value);setReelsMenuOpen(false)}}><Archive size={18}/> {archivedOnly?'Volver a Reels':'Archivos'}</button>
        <button type="button" role="menuitem" onClick={()=>{openDrafts();setReelsMenuOpen(false)}} disabled={draftBusy}><Film size={18}/> Borradores</button>
        <button type="button" role="menuitem" onClick={()=>{startCreate();setReelsMenuOpen(false)}}><Plus size={19}/> Crear Reel</button>
      </div>}
    </div>
    {busy&&<div className="zuno-reels-background-status"><span><LoaderCircle size={15}/> Publicando tu Reel… {Math.round(exportProgress*100)}%</span><progress max="1" value={exportProgress}/></div>}{error&&<p className="zuno-reels-error">{error}</p>}
    {loading?<div className="zuno-reels-empty"><LoaderCircle/> Cargando Reels…</div>:!items.length?<div className="zuno-reels-empty"><Film size={44}/><h2>{savedOnly?'Todavía no guardaste Reels':'Descubrí Reels en ZUNO'}</h2><p>{savedOnly?'Los videos que guardes aparecerán en esta sección.':'Publicá el primer video y empezá a descubrir creadores.'}</p><button onClick={startCreate}>Crear Reel</button></div>:<div className="zuno-reels-feed">{items.map(item=><article className="zuno-reel" id={'reel-'+item.id} key={item.id} onClick={event=>handleReelTap(event,item)}>
      {item.videoUrl?<video ref={node=>{if(node){videos.current.set(item.id,node);node.playbackRate=playbackSpeed}else videos.current.delete(item.id)}} data-reel-id={item.id} src={item.videoUrl} poster={item.coverUrl||undefined} playsInline loop muted={muted} preload="none" onLoadedMetadata={e=>{const v=e.currentTarget;v.playbackRate=playbackSpeed;const duration=getReelDuration(v,item.duration_seconds);setPlaybackState(s=>s.id===item.id?({...s,duration}):s)}} onPlay={e=>{const v=e.currentTarget;setPlaybackState(s=>({...s,id:item.id,playing:true,time:v.currentTime,duration:getReelDuration(v,item.duration_seconds)}))}} onPause={e=>{const v=e.currentTarget;setPlaybackState(s=>({...s,id:item.id,playing:false,time:v.currentTime,duration:getReelDuration(v,item.duration_seconds)}))}} onTimeUpdate={e=>{const v=e.currentTarget;if(playbackState.id===item.id&&!scrubbing.current)setPlaybackState(s=>Math.abs(s.time-v.currentTime)>=0.25?({...s,time:v.currentTime,duration:getReelDuration(v,item.duration_seconds),playing:!v.paused}):s);if(v.currentTime<=0)return;const ratio=Math.min(1,v.currentTime/(v.duration||item.duration_seconds||1));const bucket=Math.floor(v.currentTime/5);const progress=lastWatch.current.get(item.id)||{bucket:-1,completed:false};if(bucket>=1&&bucket>progress.bucket){progress.bucket=bucket;track(item.id,'watch',{watch_ms:Math.round(v.currentTime*1000),completion_ratio:ratio})}if(ratio>=.85&&!progress.completed){progress.completed=true;track(item.id,'watch',{watch_ms:Math.round(v.currentTime*1000),completion_ratio:ratio})}lastWatch.current.set(item.id,progress)}}/>:<div className="zuno-reel-video-fallback">Video no disponible</div>}
      <div className="zuno-reel-shade"/>{item.user_id===user.id&&!item.creator_bot_id&&<div className="zuno-reel-owner-menu-wrap" style={{position:'absolute',right:12,top:12,zIndex:12}} onClick={event=>event.stopPropagation()}><button type="button" aria-label="Opciones de mi Reel" onClick={()=>setOwnerMenuFor(current=>current===item.id?null:item.id)} style={{display:'grid',placeItems:'center',width:38,height:38,border:'1px solid #ffffff50',borderRadius:'50%',background:'#0008',color:'#fff'}}><MoreVertical size={20}/></button>{ownerMenuFor===item.id&&<div className="zuno-reel-owner-menu" style={{position:'absolute',right:0,top:44,minWidth:176,padding:7,border:'1px solid #ffffff30',borderRadius:12,background:'#17131f',boxShadow:'0 10px 28px #0009',display:'flex',flexDirection:'column',gap:4}}>{archivedOnly?<button type="button" onClick={()=>setReelArchived(item,false)}><ArchiveRestore size={15}/> Desarchivar Reel</button>:<button type="button" onClick={()=>setReelArchived(item,true)}><Archive size={15}/> Archivar Reel</button>}<button type="button" onClick={()=>deleteOwnReel(item)}><Trash2 size={15}/> Eliminar Reel</button></div>}</div>}<div className="zuno-reel-playback-controls" onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
        <div className="zuno-reel-timeline"><input aria-label="Posición del Reel" type="range" min="0" max={Math.max(0,getReelDuration(videos.current.get(item.id),item.duration_seconds))} step="0.01" value={Math.min(playbackState.id===item.id?playbackState.time:0,Math.max(0,getReelDuration(videos.current.get(item.id),item.duration_seconds)))} onPointerDown={e=>{e.stopPropagation();scrubbing.current=true;e.currentTarget.setPointerCapture?.(e.pointerId);seekReelFromPointer(e,item)}} onPointerMove={e=>{if(scrubbing.current){e.stopPropagation();seekReelFromPointer(e,item)}}} onPointerUp={e=>{e.stopPropagation();if(scrubbing.current)seekReelFromPointer(e,item);scrubbing.current=false}} onPointerCancel={()=>{scrubbing.current=false}} onChange={e=>{e.stopPropagation();seekReel(item,Number(e.currentTarget.value))}} onClick={e=>e.stopPropagation()}/></div>      </div>{heartBurst===item.id&&<div className="zuno-reel-heart-burst" aria-hidden="true"><Heart fill="currentColor"/></div>}<div className="zuno-reel-info" style={{bottom:'30px',top:'auto',left:'16px',right:'76px',zIndex:6,padding:'0',borderRadius:'0',background:'transparent',textShadow:'0 1px 3px #000'}}><div className="zuno-reel-person"><span>{item.creator?.avatar_url?<img src={item.creator.avatar_url} alt=""/>:(item.creator?.display_name||item.creator?.username||'Z').slice(0,1).toUpperCase()}</span><b>{item.creator?.display_name||item.creator?.username||'ZUNO'}{item.creator?.username&&<small> @{item.creator.username}</small>}</b></div><p>{item.caption}</p>{item.hashtags?.length>0&&<small>{item.hashtags.map(x=>'#'+x).join(' ')}</small>}</div>
      <div className="zuno-reel-buttons"><button onClick={()=>like(item)}><Heart fill={item.liked?'currentColor':'none'}/><small role="button" tabIndex={0} onClick={event=>{event.stopPropagation();openLikes(item)}} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();openLikes(item)}}} style={{cursor:'pointer'}}>{item.liked?'Te gusta':'Me gusta'}</small></button><button onClick={()=>openComments(item)}><MessageCircle/><small>Comentar</small></button><button onClick={()=>share(item)}><Send/><small>Compartir</small></button><button onClick={()=>save(item)}><Bookmark fill={item.saved?'currentColor':'none'}/><small>Guardar</small></button><button onClick={()=>setMuted(x=>!x)}>{muted?<VolumeX/>:<Volume2/>}<small>Sonido</small></button><button onClick={()=>notInterested(item)}><EyeOff/><small>No me interesa</small></button>{item.allow_remix&&item.visibility==='public'&&<button onClick={()=>startRemix(item)}><Repeat2/><small>Remix</small></button>}</div>
    </article>)}</div>}
    {createOpen&&<div className="zuno-reels-modal"><form className="zuno-reels-editor" onSubmit={publish}><header><button type="button" onClick={()=>{setCreateOpen(false);setRemixSource(null)}}><X/></button><b>{remixSource?'Crear Remix':'Crear Reel'}</b><button type="submit" disabled={!file||videoDuration<=0||busy}>{busy?'Procesando…':'Compartir'}</button></header>
      {remixSource&&<div className="zuno-reels-remix-source"><Repeat2 size={17}/> Remix lado a lado de <b>{remixSource.creator?.display_name||remixSource.creator?.username||'este Reel'}</b> · se mezcla su audio original</div>}
      {!file&&<label className="zuno-reels-file zuno-reels-file-picker"><span className="zuno-reels-file-picker-icon"><Film size={27}/></span><strong>Elegí un video para tu Reel</strong><span className="zuno-reels-file-picker-hint">MP4, WebM o MOV · hasta 50 MB</span><span className="zuno-reels-file-picker-action">Seleccionar video</span><input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>{const next=e.target.files?.[0]||null;setFile(next);setMusicFile(null);setVideoDuration(0);setTrimStart(0);setTrimEnd(0);setCoverAt(0)}}/></label>}
      {file&&<><div className="zuno-reels-preview-wrap"><video ref={previewVideo} className="zuno-reels-preview" src={previewUrl} controls playsInline onLoadedMetadata={e=>{const d=e.currentTarget.duration;setVideoDuration(d);setTrimStart(editingDraft?Number(editingDraft.trim_start_seconds)||0:0);setTrimEnd(editingDraft?Math.min(d,Number(editingDraft.trim_end_seconds)||Math.min(d,180)):Math.min(d,180));setCoverAt(editingDraft?Number(editingDraft.cover_at_seconds)||0:0);if(editingDraft&&Number(editingDraft.trim_start_seconds)>0)e.currentTarget.currentTime=Number(editingDraft.trim_start_seconds)}} onTimeUpdate={e=>{const v=e.currentTarget;if(trimEnd>trimStart&&(v.currentTime>=trimEnd||v.currentTime<trimStart))v.currentTime=trimStart}}/>{overlayText.trim()&&<div className="zuno-reels-text-overlay" style={{left:`${overlayPosition.x*100}%`,top:`${overlayPosition.y*100}%`}} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setDraggingText(true)}} onPointerMove={e=>{if(!draggingText)return;const rect=e.currentTarget.parentElement.getBoundingClientRect();setOverlayPosition({x:Math.min(0.95,Math.max(0.05,(e.clientX-rect.left)/rect.width)),y:Math.min(0.95,Math.max(0.05,(e.clientY-rect.top)/rect.height))})}} onPointerUp={()=>setDraggingText(false)} onPointerCancel={()=>setDraggingText(false)}>{overlayText}</div>}</div>
        <section className="zuno-reels-edit-section zuno-reels-trim-section"><h4><Scissors size={16}/> Recortar video</h4><div className="zuno-reels-filmstrip" aria-label="Línea de tiempo del video"><div className="zuno-reels-filmstrip-frames">{Array.from({length:12},(_,i)=><span key={i}>{timelineFrames[i]?<img src={timelineFrames[i]} alt=""/>:<i/>}</span>)}</div><div className="zuno-reels-trim-selection" style={{left:`${videoDuration?trimStart/videoDuration*100:0}%`,right:`${videoDuration?100-trimEnd/videoDuration*100:0}%`}}/><input aria-label="Inicio del recorte" className="zuno-reels-trim-range zuno-reels-trim-start" type="range" min="0" max={Math.max(0,videoDuration-1)} step="0.1" value={Math.min(trimStart,Math.max(0,videoDuration-1))} onChange={e=>{const v=Math.min(Number(e.target.value),Math.max(0,trimEnd-1),Math.max(0,videoDuration-1));setTrimStart(v);setCoverAt(Math.max(v,Math.min(coverAt,trimEnd-0.1)));if(previewVideo.current)previewVideo.current.currentTime=v}}/><input aria-label="Final del recorte" className="zuno-reels-trim-range zuno-reels-trim-end" type="range" min={Math.min(videoDuration,1)} max={videoDuration} step="0.1" value={Math.max(Math.min(videoDuration,trimStart+1),Math.min(trimEnd,videoDuration))} onChange={e=>{const v=Math.min(Number(e.target.value),videoDuration,trimStart+180);setTrimEnd(Math.max(trimStart+1,v));setCoverAt(Math.min(Math.max(coverAt,trimStart),Math.max(trimStart,v-0.1)));if(previewVideo.current)previewVideo.current.currentTime=trimStart}}/></div><div className="zuno-reels-trim-times"><span>{trimStart.toFixed(1)} s</span><b>{Math.max(0,trimEnd-trimStart).toFixed(1)} s seleccionados</b><span>{trimEnd.toFixed(1)} s</span></div><small>Arrastrá los dos bordes de la tira para elegir el inicio y el final. Máximo 3 minutos.</small></section>
        <div className="zuno-reels-editor-tools"><button type="button" onClick={()=>setEditorPanel(editorPanel==='cover'?'':'cover')}>▣ Seleccionar portada</button><button type="button" onClick={()=>setEditorPanel(editorPanel==='text'?'':'text')}><Type size={16}/> Agregar texto al video</button><button type="button" onClick={()=>setEditorPanel(editorPanel==='music'?'':'music')}><Music2 size={16}/> Música</button></div>
        {editorPanel==='cover'&&<section className="zuno-reels-edit-section"><h4>Seleccionar portada</h4><div className="zuno-reels-cover-preview">{coverPreview?<img src={coverPreview} alt="Vista previa de la portada elegida"/>:<span>Vista previa</span>}<div><b>Miniatura seleccionada</b><small>Fotograma {coverAt.toFixed(1)} s del video original.</small></div></div><label>Elegir fotograma <input type="range" min={trimStart} max={Math.max(trimStart,trimEnd-0.1)} step="0.1" value={Math.min(coverAt,Math.max(trimStart,trimEnd-0.1))} onChange={e=>setCoverAt(Number(e.target.value))}/></label><small>La miniatura se actualiza mientras elegís el fotograma.</small></section>}
        {editorPanel==='text'&&<section className="zuno-reels-edit-section"><h4><Type size={16}/> Texto sobre el video</h4><input value={overlayText} onChange={e=>setOverlayText(e.target.value.slice(0,100))} maxLength={100} placeholder="Escribí el texto que aparecerá en pantalla"/><small>Arrastrá el texto directamente sobre el video para ubicarlo.</small></section>}
        {editorPanel==='music'&&<section className="zuno-reels-edit-section"><h4><Music2 size={16}/> Música y volumen</h4><label>Elegir música<input type="file" accept="audio/*" onChange={e=>setMusicFile(e.target.files?.[0]||null)}/></label><small>{musicFile?musicFile.name:'Elegí una pista de audio de tu dispositivo.'}</small><label>Volumen del video original: {Math.round(originalVolume*100)}%<input type="range" min="0" max="1" step="0.05" value={originalVolume} onChange={e=>setOriginalVolume(Number(e.target.value))}/></label><label>Volumen de la música añadida: {Math.round(musicVolume*100)}%<input type="range" min="0" max="1" step="0.05" value={musicVolume} onChange={e=>setMusicVolume(Number(e.target.value))}/></label></section>}
      </>}
      <label>Descripción<textarea value={caption} onChange={e=>setCaption(e.target.value)} maxLength={2200} placeholder="Contá algo sobre tu Reel… #hashtags"/></label>
      <label>Quién puede verlo<select value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="public">Todo ZUNO</option><option value="connections">Mis conexiones</option><option value="private">Solo yo</option></select></label>
      <label className="zuno-reels-remix-toggle"><input type="checkbox" checked={allowComments} onChange={e=>setAllowComments(e.target.checked)}/> Permitir comentarios</label><label className="zuno-reels-remix-toggle"><input type="checkbox" checked={allowRemix} onChange={e=>setAllowRemix(e.target.checked)}/> Permitir que otras personas hagan Remix</label>
      <div className="zuno-reels-draft-actions"><button type="button" disabled={!file||videoDuration<=0||busy||draftBusy} onClick={saveDraft}>{draftBusy?'Guardando…':'Guardar borrador'}</button></div>
      {busy&&<div className="zuno-reels-export-progress"><span>Preparando video… {Math.round(exportProgress*100)}%</span><progress max="1" value={exportProgress}/></div>}
      {error&&<p className="zuno-reels-error">{error}</p>}
    </form></div>}
    {draftsOpen&&<div className="zuno-reels-modal" onMouseDown={e=>{if(e.target===e.currentTarget)setDraftsOpen(false)}}><section className="zuno-reels-comments zuno-reels-drafts"><header><b>Mis borradores</b><button onClick={()=>setDraftsOpen(false)}><X/></button></header>{draftBusy?<p>Cargando borradores…</p>:!drafts.length?<p>Todavía no tenés borradores guardados.</p>:drafts.map(draft=><div className="zuno-reels-draft-row" key={draft.id}><div><b>{draft.caption||'Reel sin descripción'}</b><small>{new Date(draft.created_at).toLocaleString()} · {Number(draft.duration_seconds).toFixed(0)} s</small></div><button disabled={draftBusy} onClick={()=>resumeDraft(draft)}>Continuar</button><button disabled={draftBusy} onClick={()=>deleteDraft(draft)}>Eliminar</button></div>)}</section></div>}
    {shareFor&&<div className="zuno-reels-modal zuno-reels-share-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShareFor(null)}}><section className="zuno-reels-share-sheet" role="dialog" aria-modal="true" aria-label="Compartir Reel"><header><div><b>Compartir Reel</b><small>Enviáselo a alguien por ZUNO</small></div><button type="button" onClick={()=>setShareFor(null)} aria-label="Cerrar"><X/></button></header><label className="zuno-reels-share-search"><Search size={18}/><input value={shareSearch} onChange={e=>setShareSearch(e.target.value)} placeholder="Buscar personas por nombre o usuario"/></label>{shareSearch.trim().length>=2&&<div className="zuno-reels-share-list">{shareUsers.map(person=><button type="button" key={person.id} disabled={shareBusy} onClick={()=>sendReelToPerson(person)}><span className="zuno-reels-share-avatar">{person.avatar_url?<img src={person.avatar_url} alt=""/>:(person.display_name||person.username||'Z').slice(0,1).toUpperCase()}</span><span><b>{person.display_name||person.username}</b><small>@{person.username||'usuario'}</small></span><Send size={17}/></button>)}{!shareUsers.length&&<p>No encontramos usuarios con ese nombre.</p>}</div>}{shareSearch.trim().length<2&&<><strong className="zuno-reels-share-label"><Users size={16}/> Chats recientes</strong><div className="zuno-reels-share-list">{shareLoading?<p>Cargando tus chats…</p>:shareChats.map(chat=><button type="button" key={chat.id} disabled={shareBusy} onClick={()=>sendReelToPerson(chat.person,chat)}><span className="zuno-reels-share-avatar">{chat.person.avatar_url?<img src={chat.person.avatar_url} alt=""/>:(chat.person.display_name||chat.person.username||'Z').slice(0,1).toUpperCase()}</span><span><b>{chat.person.display_name||chat.person.username}</b><small>@{chat.person.username||'usuario'}</small></span>{shareBusy?<span>Enviando…</span>:<Send size={17}/>}</button>)}{!shareLoading&&!shareChats.length&&<p>Todavía no tenés chats con otras personas.</p>}</div></>}<button type="button" className="zuno-reels-share-external" onClick={shareToStory} disabled={shareBusy}><ImagePlus size={18}/> Compartir en mi historia</button><button type="button" className="zuno-reels-share-external" onClick={shareExternal}><Share2 size={18}/> Compartir en otras aplicaciones</button></section></div>}
    {likesFor&&<div className="zuno-reels-modal" onMouseDown={e=>{if(e.target===e.currentTarget)setLikesFor(null)}}><section className="zuno-reels-comments zuno-reels-likes-modal" role="dialog" aria-modal="true" aria-label="Personas a las que les gusta este Reel"><header><b>Me gusta</b><button type="button" onClick={()=>setLikesFor(null)} aria-label="Cerrar"><X/></button></header><div className="zuno-reels-comment-list">{likesLoading?<p>Cargando…</p>:reelLikes.length?reelLikes.map(row=><div className="zuno-reel-like-person" key={row.user_id}><button type="button" className="zuno-reel-person-avatar" onClick={()=>openPersonProfile(row.person)} aria-label={'Abrir perfil de '+(row.person.display_name||row.person.username||'usuario')}>{row.person.avatar_url?<img src={row.person.avatar_url} alt=""/>:(row.person.display_name||row.person.username||'Z').slice(0,1).toUpperCase()}</button><span className="zuno-reel-person-copy"><button type="button" className="zuno-reel-person-name" onClick={()=>openPersonProfile(row.person)}>{row.person.display_name||row.person.username||'Usuario'}</button><small>@{row.person.username||'usuario'}</small></span></div>):<p>Todavía no hay Me gusta en este Reel.</p>}</div></section></div>}
    {commentsFor&&<div className="zuno-reels-modal" onMouseDown={e=>{if(e.target===e.currentTarget)setCommentsFor(null)}}><section className="zuno-reels-comments"><header><b>Comentarios</b><button onClick={()=>setCommentsFor(null)}><X/></button></header>{commentsFor.allow_comments?<><div className="zuno-reels-comment-list zuno-reels-comment-rows">{comments.map(c=><article className="zuno-reel-comment-row" key={c.id}><button type="button" className="zuno-reel-person-avatar" onClick={()=>openPersonProfile(c.person)} aria-label={'Abrir perfil de '+(c.person?.display_name||c.person?.username||'usuario')}>{c.person?.avatar_url?<img src={c.person.avatar_url} alt=""/>:(c.person?.display_name||c.person?.username||'Z').slice(0,1).toUpperCase()}</button><div className="zuno-reel-comment-copy"><div><button type="button" className="zuno-reel-person-name" onClick={()=>openPersonProfile(c.person)}>{c.person?.display_name||c.person?.username||'Usuario'}</button>{c.person?.username&&<small>@{c.person.username}</small>}</div><p>{c.body}</p></div></article>)}</div><form onSubmit={addComment}><input value={draftComment} onChange={e=>setDraftComment(e.target.value)} placeholder="Escribí un comentario…" maxLength={1000}/><button disabled={!draftComment.trim()}>Enviar</button></form></>:<p>Los comentarios están desactivados.</p>}</section></div>}
    <style>{`
      .zuno-reels-floating-menu{position:absolute;z-index:30;top:14px;left:12px;display:flex;align-items:flex-start;gap:9px}
      .zuno-reels-menu-toggle{width:42px;height:42px;flex:none;display:grid;place-items:center;border:1px solid #ffffff55;border-radius:50%;background:#09090fc9;color:#fff;box-shadow:0 4px 18px #0008;backdrop-filter:blur(12px);cursor:pointer}
      .zuno-reels-menu-panel{min-width:164px;display:flex;flex-direction:column;gap:4px;padding:7px;border:1px solid #ffffff30;border-radius:15px;background:#111019eF;box-shadow:0 12px 34px #000a;backdrop-filter:blur(18px);animation:zunoReelsMenuIn .16s ease-out}
      .zuno-reels-menu-panel button{min-height:42px;display:flex;align-items:center;gap:10px;padding:0 11px;border:0;border-radius:10px;background:transparent;color:#fff;text-align:left;font-size:13px;font-weight:700;white-space:nowrap;cursor:pointer}
      .zuno-reels-menu-panel button:active,.zuno-reels-menu-panel button.active{background:#9333ea55}
      .zuno-reels-menu-panel button:disabled{opacity:.45;cursor:wait}
      @keyframes zunoReelsMenuIn{from{opacity:0;transform:translateX(-7px)}to{opacity:1;transform:translateX(0)}}
      .zuno-reels-screen{position:relative;inset:auto;z-index:auto;width:100%;max-width:100%;height:100%;min-height:0;flex:1 1 auto;overflow:hidden;background:#050509;color:#fff;display:flex;flex-direction:column}
      .zuno-reel-playback-controls{position:absolute;z-index:8;left:0;right:0;bottom:0;height:18px;display:flex;align-items:flex-end;pointer-events:none}.zuno-reel-center-play{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:58px;height:58px;border:1px solid #ffffff70;border-radius:50%;background:#0007;color:#fff;display:grid;place-items:center;backdrop-filter:blur(8px);pointer-events:auto}.zuno-reel-center-play svg{width:27px;height:27px}.zuno-reel-timeline{width:100%;height:18px;display:flex;align-items:flex-end;padding:0;margin:0;background:transparent;pointer-events:auto}.zuno-reel-timeline input[type=range]{appearance:none;-webkit-appearance:none;display:block;width:100%;min-width:0;flex:1;height:18px;margin:0;padding:0;background:transparent;cursor:pointer;touch-action:pan-x;pointer-events:auto}.zuno-reel-timeline input[type=range]::-webkit-slider-runnable-track{height:2px;background:#ffffff55;border-radius:2px}.zuno-reel-timeline input[type=range]::-moz-range-track{height:2px;background:#ffffff55;border-radius:2px}.zuno-reel-timeline input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:6px;height:6px;margin-top:-2px;border:0;border-radius:50%;background:#fff;box-shadow:0 0 2px #000}.zuno-reel-timeline input[type=range]::-moz-range-thumb{width:6px;height:6px;border:0;border-radius:50%;background:#fff;box-shadow:0 0 2px #000}.zuno-reel-speed-wrap{position:relative;flex:none}.zuno-reel-speed{border:0;border-radius:8px;padding:5px 7px;background:#ffffff20;color:#fff;font-size:11px;font-weight:800}.zuno-reel-speed-menu{position:absolute;right:0;bottom:calc(100% + 8px);display:flex;flex-direction:column;gap:2px;padding:5px;border:1px solid #ffffff25;border-radius:10px;background:#15151deF;box-shadow:0 5px 20px #0008}.zuno-reel-speed-menu button{border:0;border-radius:6px;padding:7px 12px;background:transparent;color:#ddd;font-size:12px}.zuno-reel-speed-menu button.active{background:#7c3aed;color:#fff;font-weight:800}.zuno-reel-info{bottom:30px}.zuno-reel-buttons{bottom:30px}
      .zuno-reels-feed{flex:1;min-height:0;height:100%;overflow-y:auto;scroll-snap-type:y mandatory;overscroll-behavior-y:contain;padding:0}.zuno-reel{height:100%;min-height:100%;position:relative;scroll-snap-align:start;background:#050505;overflow:hidden}.zuno-reel video{width:100%;height:100%;object-fit:cover;background:#050505}.zuno-reel-heart-burst{position:absolute;z-index:4;left:50%;top:50%;transform:translate(-50%,-50%);color:#ff3158;pointer-events:none;animation:zunoReelHeartPop .82s cubic-bezier(.16,.85,.3,1) both}.zuno-reel-heart-burst svg{width:112px;height:112px;filter:drop-shadow(0 5px 20px #0008)}@keyframes zunoReelHeartPop{0%{opacity:0;transform:translate(-50%,-50%) scale(.25) rotate(-22deg)}35%{opacity:1;transform:translate(-50%,-50%) scale(1.18) rotate(8deg)}65%{opacity:1;transform:translate(-50%,-50%) scale(.96) rotate(0)}100%{opacity:0;transform:translate(-50%,-50%) scale(1.08)}}.zuno-reels-share-backdrop{z-index:1200}.zuno-reels-share-sheet{width:min(460px,calc(100% - 28px));max-height:min(78dvh,680px);overflow:auto;background:#171720;color:#fff;border:1px solid #ffffff20;border-radius:22px;padding:18px;box-shadow:0 20px 70px #0009}.zuno-reels-share-sheet header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}.zuno-reels-share-sheet header div,.zuno-reels-share-list button>span:nth-child(2){display:flex;flex-direction:column;gap:3px}.zuno-reels-share-sheet header small,.zuno-reels-share-list small{color:#aaa;font-size:12px}.zuno-reels-share-sheet header button{border:0;background:#ffffff12;color:#fff;border-radius:50%;width:34px;height:34px}.zuno-reels-share-search{display:flex;align-items:center;gap:9px;padding:11px 13px;border-radius:13px;background:#ffffff12;margin-bottom:16px}.zuno-reels-share-search input{min-width:0;flex:1;border:0;outline:0;background:transparent;color:#fff}.zuno-reels-share-label{display:flex;align-items:center;gap:7px;font-size:13px;margin:5px 0 8px}.zuno-reels-share-list{display:flex;flex-direction:column;gap:4px;max-height:310px;overflow:auto}.zuno-reels-share-list>button{display:flex;align-items:center;gap:11px;padding:9px;border:0;border-radius:12px;background:transparent;color:#fff;text-align:left}.zuno-reels-share-list>button:active{background:#ffffff16}.zuno-reels-share-list>button>span:nth-child(2){flex:1}.zuno-reels-share-avatar{width:40px;height:40px;flex:none;border-radius:50%;display:grid;place-items:center;overflow:hidden;background:#6534a5;font-weight:800}.zuno-reels-share-avatar img{width:100%;height:100%;object-fit:cover}.zuno-reels-share-list p{color:#aaa;text-align:center;font-size:13px}.zuno-reel-like-person{display:flex;align-items:center;gap:12px;padding:10px 4px}.zuno-reel-like-person>span:last-child{display:flex;flex-direction:column;gap:2px}.zuno-reel-like-person small{color:#a1a1aa;font-size:12px}.zuno-reels-share-external{display:flex;align-items:center;justify-content:center;gap:9px;width:100%;margin-top:16px;padding:13px;border:0;border-radius:13px;background:#7c3aed;color:white;font-weight:700}.zuno-reel-shade{position:absolute;inset:35% 0 0;background:linear-gradient(transparent,#000b);pointer-events:none}.zuno-reel-info{position:absolute;left:16px;right:86px;bottom:25px;z-index:2;text-shadow:0 1px 4px #000}.zuno-reel-person{display:flex;align-items:center;gap:9px;margin-bottom:9px}.zuno-reel-person span{width:34px;height:34px;border-radius:50%;background:#9333ea;display:grid;place-items:center;overflow:hidden;font-weight:800}.zuno-reel-person img{width:100%;height:100%;object-fit:cover}.zuno-reel-info p{font-size:14px;white-space:pre-wrap;margin:0 0 6px}.zuno-reel-buttons{position:absolute;right:12px;bottom:28px;z-index:3;display:flex;flex-direction:column;gap:17px}.zuno-reel-buttons button{display:flex;flex-direction:column;align-items:center;gap:4px;border:0;background:transparent;color:white;text-shadow:0 1px 4px #000}.zuno-reel-buttons svg{width:26px;height:26px}.zuno-reel-buttons small{font-size:10px}.zuno-reels-bottom-nav{height:56px;flex:none;display:flex;justify-content:space-around;align-items:center;background:#09090f;border-top:1px solid #ffffff20;padding-bottom:env(safe-area-inset-bottom)}.zuno-reels-bottom-nav button{border:0;background:transparent;color:#bdbdc9;display:flex;flex-direction:column;align-items:center;gap:3px;font-size:10px}.zuno-reels-bottom-nav button.active{color:#fff}.zuno-reels-empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:28px;text-align:center;color:#ddd}.zuno-reels-empty h2{margin:0}.zuno-reels-empty p{max-width:340px;color:#aaa}.zuno-reels-empty button{border:0;border-radius:22px;padding:11px 18px;background:#9333ea;color:white;font-weight:800}.zuno-reels-error{margin:10px;padding:10px;background:#7f1d1d;color:#fecaca;border-radius:9px;font-size:12px}
      .zuno-reels-modal{position:fixed;inset:0;z-index:1100;background:#000b;display:flex;align-items:center;justify-content:center;padding:12px}.zuno-reels-editor,.zuno-reels-comments{width:min(100%,520px);max-height:92dvh;overflow:auto;background:#15151d;color:white;border:1px solid #ffffff20;border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:15px}.zuno-reels-editor header,.zuno-reels-comments header{display:flex;align-items:center;justify-content:space-between}.zuno-reels-editor header button,.zuno-reels-comments header button{background:transparent;color:white;border:0}.zuno-reels-editor header button[type=submit]{background:#9333ea;border-radius:18px;padding:9px 14px;font-weight:800}.zuno-reels-file{min-height:130px;border:1px dashed #777;border-radius:14px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:15px;text-align:center}.zuno-reels-file input{max-width:100%}.zuno-reels-file small{color:#aaa}.zuno-reels-file-picker{min-height:190px;width:100%;box-sizing:border-box;gap:10px;padding:22px 16px;border:1px dashed #7654a5;border-radius:16px;background:linear-gradient(145deg,#21182f 0%,#171720 68%);color:#fff;cursor:pointer;transition:border-color .18s,background .18s}.zuno-reels-file-picker:hover{border-color:#c084fc;background:linear-gradient(145deg,#2b1d3d 0%,#1b1b28 68%)}.zuno-reels-file-picker-icon{width:54px;height:54px;display:grid;place-items:center;border-radius:16px;background:#9333ea24;color:#d8b4fe}.zuno-reels-file-picker strong{font-size:15px}.zuno-reels-file-picker-hint{font-size:11px;color:#aaa}.zuno-reels-file-picker-action{margin-top:3px;padding:9px 17px;border-radius:22px;background:#9333ea;color:white;font-size:12px;font-weight:800}.zuno-reels-file-picker input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}.zuno-reels-trim-section{gap:10px}.zuno-reels-cover-preview{display:flex;align-items:center;gap:12px}.zuno-reels-cover-preview img{width:58px;height:76px;object-fit:cover;border-radius:8px;background:#252530;border:1px solid #ffffff30}.zuno-reels-cover-preview>span{width:58px;height:76px;display:grid;place-items:center;border-radius:8px;background:#252530;color:#aaa;font-size:10px}.zuno-reels-cover-preview div{display:flex;flex-direction:column;gap:4px}.zuno-reels-filmstrip{height:76px;position:relative;border-radius:9px;overflow:hidden;background:#252530;touch-action:pan-y}.zuno-reels-filmstrip-frames{position:absolute;inset:0;display:grid;grid-template-columns:repeat(12,1fr);gap:2px;opacity:.85}.zuno-reels-filmstrip-frames span{display:block;overflow:hidden;background:linear-gradient(145deg,#777 0%,#343440 45%,#161620 100%)}.zuno-reels-filmstrip-frames img{width:100%;height:100%;display:block;object-fit:cover}.zuno-reels-filmstrip-frames i{display:block;width:100%;height:100%;background:linear-gradient(145deg,#777,#252530)}.zuno-reels-trim-selection{position:absolute;top:0;bottom:0;border:2px solid #c084fc;border-radius:4px;pointer-events:none;background:#9333ea22;z-index:2}.zuno-reels-trim-range{position:absolute;inset:0;width:100%;height:100%;margin:0;appearance:none;-webkit-appearance:none;background:transparent;pointer-events:none;z-index:3}.zuno-reels-trim-range::-webkit-slider-runnable-track{height:100%;background:transparent;pointer-events:none}.zuno-reels-trim-range::-moz-range-track{height:100%;background:transparent;pointer-events:none}.zuno-reels-trim-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:15px;height:76px;border:2px solid white;border-radius:5px;background:#9333ea;box-shadow:0 0 0 2px #0008;pointer-events:auto;cursor:ew-resize}.zuno-reels-trim-range::-moz-range-thumb{width:12px;height:70px;border:2px solid white;border-radius:5px;background:#9333ea;box-shadow:0 0 0 2px #0008;pointer-events:auto;cursor:ew-resize}.zuno-reels-trim-range::-webkit-slider-thumb{pointer-events:auto}.zuno-reels-trim-range::-moz-range-thumb{pointer-events:auto}.zuno-reels-trim-start{z-index:5}.zuno-reels-trim-end{z-index:4}.zuno-reels-trim-times{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#cfcfd8}.zuno-reels-trim-times b{color:#d8b4fe}.zuno-reels-trim-section>small{color:#aaa;font-size:11px}.zuno-reels-preview-wrap{position:relative;width:100%;background:#000;touch-action:pan-y}.zuno-reels-preview{width:100%;max-height:35dvh;object-fit:contain;background:#000;display:block}.zuno-reels-text-overlay{position:absolute;z-index:4;transform:translate(-50%,-50%);max-width:85%;padding:5px 9px;color:#fff;font-weight:800;font-size:clamp(16px,4vw,25px);text-align:center;text-shadow:0 2px 5px #000,-1px -1px #000;cursor:grab;touch-action:none;user-select:none;white-space:pre-wrap}.zuno-reels-text-overlay:active{cursor:grabbing}.zuno-reels-editor-tools{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.zuno-reels-editor-tools button{min-height:42px;border:1px solid #ffffff30;border-radius:10px;background:#252530;color:#fff;display:flex;align-items:center;justify-content:center;gap:5px;padding:7px;font-size:11px;font-weight:700}.zuno-reels-background-status{margin:7px 12px;padding:9px 12px;border-radius:10px;background:#241a34;border:1px solid #ffffff20;display:flex;flex-direction:column;gap:5px;font-size:12px}.zuno-reels-background-status span{display:flex;align-items:center;gap:7px}.zuno-reels-background-status progress{width:100%;height:5px;accent-color:#a855f7}.zuno-reels-edit-section{border:1px solid #ffffff20;border-radius:12px;padding:11px;display:flex;flex-direction:column;gap:8px}.zuno-reels-edit-section h4{display:flex;align-items:center;gap:7px;margin:0;font-size:13px}.zuno-reels-edit-section small,.zuno-reels-edit-section label{color:#aaa;font-size:11px}.zuno-reels-edit-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.zuno-reels-edit-grid input,.zuno-reels-edit-section input:not([type=range]){width:100%;background:#252530;color:white;border:1px solid #454552;border-radius:8px;padding:9px}.zuno-reels-edit-section input[type=range]{width:100%}.zuno-reels-draft-actions{display:flex;justify-content:flex-end}.zuno-reels-draft-actions button,.zuno-reels-draft-row button{border:1px solid #ffffff35;border-radius:10px;background:#252530;color:#fff;padding:9px 12px;font-weight:700}.zuno-reels-drafts{height:min(75dvh,680px)}.zuno-reels-draft-row{display:flex;align-items:center;gap:7px;padding:10px 0;border-bottom:1px solid #ffffff20}.zuno-reels-draft-row div{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.zuno-reels-draft-row b{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.zuno-reels-draft-row small{font-size:10px;color:#aaa}.zuno-reels-draft-row button{font-size:11px;padding:7px}.zuno-reels-remix-source{display:flex;align-items:center;gap:7px;background:#29213a;padding:10px;border-radius:10px;font-size:12px}.zuno-reels-remix-toggle{display:flex!important;flex-direction:row!important;align-items:center;gap:9px}.zuno-reels-remix-toggle input{width:auto!important}.zuno-reels-export-progress{display:flex;flex-direction:column;gap:7px;font-size:12px}.zuno-reels-export-progress progress{width:100%;accent-color:#9333ea}.zuno-reels-editor label{display:flex;flex-direction:column;gap:7px;font-size:13px}.zuno-reels-editor textarea,.zuno-reels-editor select,.zuno-reels-comments input{width:100%;background:#252530;color:#fff;border:1px solid #454552;border-radius:10px;padding:11px;font:inherit}.zuno-reels-editor textarea{min-height:90px}.zuno-reels-comments{height:min(70dvh,650px)}.zuno-reels-comment-list{flex:1;overflow:auto}.zuno-reels-comment-list p{padding:9px 0;border-bottom:1px solid #ffffff14;font-size:13px}.zuno-reel-like-person{display:flex;align-items:center;gap:11px;padding:10px 0;border-bottom:1px solid #ffffff14}.zuno-reel-person-avatar{width:42px;height:42px;flex:none;border:0;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:#343443;color:#fff;font-weight:800;padding:0;cursor:pointer}.zuno-reel-person-avatar img{width:100%;height:100%;object-fit:cover}.zuno-reel-person-copy{display:flex;flex-direction:column;align-items:flex-start;gap:3px;min-width:0}.zuno-reel-person-copy small,.zuno-reel-comment-copy small{color:#aaa;font-size:11px}.zuno-reel-person-name{border:0;background:transparent;color:#fff;padding:0;font:inherit;font-size:13px;font-weight:800;text-align:left;cursor:pointer}.zuno-reels-comment-rows{display:flex;flex-direction:column;gap:0}.zuno-reel-comment-row{display:flex;align-items:flex-start;gap:10px;padding:12px 0;border-bottom:1px solid #ffffff14}.zuno-reel-comment-copy{min-width:0;flex:1}.zuno-reel-comment-copy>div{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}.zuno-reel-comment-copy p{margin:4px 0 0;padding:0;border:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.4}.zuno-reels-comments form{display:flex;gap:7px}.zuno-reels-comments form button{border:0;border-radius:9px;background:#9333ea;color:white;padding:0 13px;font-weight:700}
    `}</style>
  </main>
}