import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { supabase } from '../lib/supabase'
import { ArrowUpRight, Download, Globe, Smartphone, X } from 'lucide-react'

const APK_URL = 'https://www.zuno.qd.je/downloads/ZUNO.apk'
const SITE_URL = 'https://www.zuno.qd.je/'

export default function ZunoEntryPrompt() {
  const [visible, setVisible] = useState(false)
  const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return
    try { if (window.sessionStorage.getItem('zuno-entry-choice') === 'done') return } catch {}
    const timer = window.setTimeout(() => setVisible(true), 650)
    return () => window.clearTimeout(timer)
  }, [])

  function continueWeb() {
    try { window.sessionStorage.setItem('zuno-entry-choice', 'done') } catch {}
    setVisible(false)
  }

  async function handleDownload(event) {
    event.preventDefault()
    let sessionId = ''
    try {
      sessionId = window.sessionStorage.getItem('zuno-download-session') || crypto.randomUUID()
      window.sessionStorage.setItem('zuno-download-session', sessionId)
    } catch { sessionId = `session-${Date.now()}` }
    const platform = isAndroid ? 'android_app' : 'web'
    try { await supabase.rpc('zuno_log_admin_apk_download_click', { p_session_id: sessionId, p_platform: platform }) }
    catch (error) { console.warn('No se pudo registrar el clic de descarga:', error?.message || error) }
    window.location.assign(APK_URL)
  }

  function openApp() {
    const current = window.location.href
    const fallback = encodeURIComponent(current)
    const relative = current.startsWith(SITE_URL) ? current.slice(SITE_URL.length) : current.replace(/^https?:\/\/[^/]+\/?/, '')
    const path = relative.replace(/^\//, '')
    window.location.href = `intent://www.zuno.qd.je/${path}#Intent;scheme=https;package=com.zuno.app;S.browser_fallback_url=${fallback};end`
    window.setTimeout(() => setVisible(false), 1200)
  }

  if (!visible) return null
  return (
    <div className="zuno-entry-overlay" role="dialog" aria-modal="true" aria-labelledby="zuno-entry-title">
      <section className="zuno-entry-card">
        <button type="button" className="zuno-entry-close" onClick={continueWeb} aria-label="Cerrar"><X size={19}/></button>
        <div className="zuno-entry-logo">z</div>
        <span className="zuno-entry-kicker">TU COMUNIDAD, A TU MANERA</span>
        <h2 id="zuno-entry-title">¿Cómo querés entrar a ZUNO?</h2>
        <p>Podés seguir desde el navegador o disfrutar de la experiencia desde nuestra aplicación Android.</p>
        {isAndroid && <button type="button" className="zuno-entry-primary" onClick={openApp}><Smartphone size={18}/> Abrir en la app <ArrowUpRight size={17}/></button>}
        <button type="button" className="zuno-entry-secondary" onClick={continueWeb}><Globe size={18}/> Seguir en la web</button>
        <a className="zuno-entry-download" href={APK_URL} onClick={handleDownload}><Download size={17}/> Descargar ZUNO para Android (APK)</a>
        <small>La versión web seguirá disponible aunque no instales la aplicación.</small>
      </section>
    </div>
  )
}
