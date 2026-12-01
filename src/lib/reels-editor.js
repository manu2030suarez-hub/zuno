const waitFor = (target, successEvent, failureEvent = 'error') => new Promise((resolve, reject) => {
  target.addEventListener(successEvent, resolve, { once: true })
  target.addEventListener(failureEvent, () => reject(new Error('No se pudo procesar el video.')), { once: true })
})

const waitForMedia = (target, eventName, readyState) => target.readyState >= readyState ? Promise.resolve() : waitFor(target, eventName)

const chooseRecorderType = () => {
  const choices = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4'
  ]
  return choices.find(type => window.MediaRecorder?.isTypeSupported?.(type)) || ''
}

export async function renderReelVideo({ file, trimStart = 0, trimEnd, overlayText = '', overlayPosition = { x: 0.5, y: 0.72 }, musicFile, originalVolume = 1, musicVolume = 0.65, remixSourceUrl, onProgress = () => {} }) {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
    throw new Error('Este navegador no permite exportar el Reel editado. Probá con un navegador actualizado compatible.')
  }

  const sourceUrl = URL.createObjectURL(file)
  const musicUrl = musicFile ? URL.createObjectURL(musicFile) : ''
  let remixUrl = ''
  if (remixSourceUrl) {
    const response = await fetch(remixSourceUrl)
    if (!response.ok) throw new Error('No se pudo cargar el Reel original para el Remix.')
    remixUrl = URL.createObjectURL(await response.blob())
  }
  const remixVideo = remixUrl ? document.createElement('video') : null
  const video = document.createElement('video')
  video.src = sourceUrl
  video.preload = 'auto'
  video.playsInline = true
  video.muted = false
  video.crossOrigin = 'anonymous'

  let audioContext
  let recorder
  let animationFrame = 0
  let canvasStream
  let outputStream
  let music
  try {
    await waitForMedia(video, 'loadedmetadata', 1)
    if (remixVideo) { remixVideo.src = remixUrl; remixVideo.preload = 'auto'; remixVideo.playsInline = true; remixVideo.loop = true; await waitForMedia(remixVideo, 'loadedmetadata', 1); await waitForMedia(remixVideo, 'canplay', 3) }
    const end = Math.min(Number(trimEnd) || video.duration, video.duration)
    const start = Math.max(0, Math.min(Number(trimStart) || 0, end - 1))
    if (!Number.isFinite(end) || end - start < 1) throw new Error('El recorte debe durar al menos un segundo.')

    const ratio = Math.min(1, 1080 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(2, Math.round(video.videoWidth * ratio / 2) * 2)
    canvas.height = Math.max(2, Math.round(video.videoHeight * ratio / 2) * 2)
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('No se pudo preparar el editor de video.')

    canvasStream = canvas.captureStream(30)
    const AudioContextClass = window.AudioContext || window.webkitAudioContext
    if (!AudioContextClass) throw new Error('El navegador no permite mezclar audio para exportar.')
    audioContext = new AudioContextClass()
    const mix = audioContext.createMediaStreamDestination()
    const originalVideoGain = audioContext.createGain(); originalVideoGain.gain.value = (remixVideo ? 0.55 : 1) * Math.max(0,Math.min(1,Number(originalVolume)))
    audioContext.createMediaElementSource(video).connect(originalVideoGain).connect(mix)
    if (remixVideo) { const remixGain = audioContext.createGain(); remixGain.gain.value = 0.45 * Math.max(0,Math.min(1,Number(originalVolume))); audioContext.createMediaElementSource(remixVideo).connect(remixGain).connect(mix) }

    if (musicUrl) {
      music = document.createElement('audio')
      music.src = musicUrl
      music.loop = true
      music.volume = 0.8
      await waitForMedia(music, 'canplay', 3)
      const musicGain = audioContext.createGain(); musicGain.gain.value = Math.max(0,Math.min(1,Number(musicVolume)))
      audioContext.createMediaElementSource(music).connect(musicGain).connect(mix)
    }

    outputStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...mix.stream.getAudioTracks()
    ])
    const mimeType = chooseRecorderType()
    recorder = new MediaRecorder(outputStream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: 1800000,
      audioBitsPerSecond: 96000
    })

    const chunks = []
    const result = new Promise((resolve, reject) => {
      recorder.ondataavailable = event => {
        if (event.data?.size) chunks.push(event.data)
      }
      recorder.onerror = () => reject(new Error('Falló la exportación del Reel.'))
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' })
        if (!blob.size) reject(new Error('El editor no generó un video.'))
        else resolve(new File([blob], 'zuno-reel-editado.webm', { type: blob.type }))
      }
    })

    if (start > 0.01) {
      await new Promise((resolve, reject) => {
        video.addEventListener('seeked', resolve, { once: true })
        video.addEventListener('error', () => reject(new Error('No se pudo abrir el video.')), { once: true })
        video.currentTime = start
      })
    }
    await audioContext.resume()
    recorder.start(500)

    const draw = () => {
      if (video.readyState >= 2) {
        if (remixVideo) {
          const half = Math.floor(canvas.width / 2)
          const drawCover = (source, x, width) => { const scale = Math.max(width / source.videoWidth, canvas.height / source.videoHeight); const sw = width / scale, sh = canvas.height / scale; const sx = (source.videoWidth - sw) / 2, sy = (source.videoHeight - sh) / 2; context.drawImage(source, sx, sy, sw, sh, x, 0, width, canvas.height) }
          drawCover(remixVideo, 0, half); drawCover(video, half, canvas.width - half)
        } else context.drawImage(video, 0, 0, canvas.width, canvas.height)
        if (overlayText.trim()) {
          const lines = []
          const words = overlayText.trim().split(/\s+/)
          const maxWidth = canvas.width * 0.82
          context.font = `700 ${Math.max(22, Math.round(canvas.width * 0.055))}px system-ui, sans-serif`
          let line = ''
          for (const word of words) {
            const candidate = line ? line + ' ' + word : word
            if (context.measureText(candidate).width > maxWidth && line) {
              lines.push(line)
              line = word
            } else line = candidate
          }
          if (line) lines.push(line)
          const lineHeight = Math.round(canvas.width * 0.07)
          const y = canvas.height * Math.max(0.05,Math.min(0.95,Number(overlayPosition?.y)||0.72)) - ((lines.length - 1) * lineHeight) / 2
          context.textAlign = 'center'
          context.textBaseline = 'middle'
          context.lineJoin = 'round'
          context.lineWidth = Math.max(4, canvas.width * 0.009)
          context.strokeStyle = 'rgba(0,0,0,.8)'
          context.fillStyle = '#fff'
          lines.slice(0, 4).forEach((text, index) => {
            const lineY = y + index * lineHeight
            context.strokeText(text, canvas.width * Math.max(0.05,Math.min(0.95,Number(overlayPosition?.x)||0.5)), lineY, maxWidth)
            context.fillText(text, canvas.width * Math.max(0.05,Math.min(0.95,Number(overlayPosition?.x)||0.5)), lineY, maxWidth)
          })
        }
      }
      const progress = Math.min(1, Math.max(0, (video.currentTime - start) / (end - start)))
      if (progress >= (draw.lastProgress || 0) + 0.05 || progress >= 1) { draw.lastProgress = progress; onProgress(progress) }
      if (video.currentTime >= end || video.ended) {
        if (recorder.state !== 'inactive') recorder.stop()
        video.pause()
        music?.pause()
        return
      }
      animationFrame = requestAnimationFrame(draw)
    }

    await video.play()
    if (remixVideo) await remixVideo.play()
    if (music) await music.play()
    draw()
    const output = await result
    if (output.size > 50 * 1024 * 1024) throw new Error('El video editado supera el límite de 50 MB. Acortalo o elegí otro archivo.')
    return output
  } finally {
    cancelAnimationFrame(animationFrame)
    if (recorder?.state && recorder.state !== 'inactive') recorder.stop()
    video.pause()
    remixVideo?.pause()
    music?.pause()
    canvasStream?.getTracks().forEach(track => track.stop())
    outputStream?.getTracks().forEach(track => track.stop())
    if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => {})
    URL.revokeObjectURL(sourceUrl)
    if (remixUrl) URL.revokeObjectURL(remixUrl)
    if (musicUrl) URL.revokeObjectURL(musicUrl)
  }
}

export async function captureReelCover(file, atSeconds = 0) {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.src = url
  video.preload = 'auto'
  video.muted = true
  try {
    await waitForMedia(video, 'loadedmetadata', 1)
    const target = Math.min(Math.max(0, atSeconds), Math.max(0, video.duration - 0.1))
    if (target > 0.01) {
      await new Promise((resolve, reject) => {
        video.addEventListener('seeked', resolve, { once: true })
        video.addEventListener('error', () => reject(new Error('No se pudo generar la portada.')), { once: true })
        video.currentTime = target
      })
    }
    if (video.readyState < 2) await waitForMedia(video, 'loadeddata', 2)
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 1080 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(2, Math.round(video.videoWidth * ratio))
    canvas.height = Math.max(2, Math.round(video.videoHeight * ratio))
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
    if (!blob) throw new Error('No se pudo generar la portada.')
    return blob
  } finally {
    video.pause()
    URL.revokeObjectURL(url)
  }
}
