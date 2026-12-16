import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Download, Sparkles, X } from 'lucide-react';

const RELEASE_API = 'https://api.github.com/repos/manu2030suarez-hub/zuno/releases/tags/zuno-android-latest';
const BRANDED_APK_URL = 'https://www.zuno.qd.je/downloads/ZUNO.apk';

function compareVersions(left, right) {
  const a = String(left || '0').split('.').map(value => Number.parseInt(value, 10) || 0);
  const b = String(right || '0').split('.').map(value => Number.parseInt(value, 10) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export default function ZunoAndroidUpdater() {
  const [update, setUpdate] = useState(null);
  const [opening, setOpening] = useState(false);
  const pendingDownload = useRef(false);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return undefined;
    let active = true;
    let appStateListener;

    const checkForUpdate = async () => {
      try {
        const [installed, response] = await Promise.all([
          CapacitorApp.getInfo(),
          fetch(RELEASE_API, {
            headers: { Accept: 'application/vnd.github+json' },
            cache: 'no-store',
          }),
        ]);
        if (!response.ok) return;
        const release = await response.json();
        const body = release.body || '';
        const version = body.match(/^ZUNO_VERSION=(.+)$/m)?.[1]?.trim();
        if (!version || compareVersions(version, installed.version) <= 0) return;
        const mandatory = /^ZUNO_MANDATORY=true$/mi.test(body);
        try {
          if (!mandatory && localStorage.getItem('zuno_update_dismissed') === version) return;
        } catch {}
        const apk = release.assets?.find(asset => asset.name === 'ZUNO.apk');
        if (!apk?.browser_download_url || !active) return;
        const notes = body
          .split('\n')
          .filter(line => line.trim() && !/^ZUNO_(VERSION|MANDATORY)=/i.test(line))
          .join('\n')
          .trim();
        setUpdate({ version, mandatory, notes: notes || 'Mejoras y correcciones para ZUNO.', url: BRANDED_APK_URL });
      } catch (error) {
        console.info('No se pudo comprobar si hay una actualización de ZUNO:', error?.message || error);
      }
    };

    checkForUpdate();
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        if (pendingDownload.current) {
          pendingDownload.current = false;
          setOpening(false);
        }
        checkForUpdate();
      }
    }).then(listener => {
      appStateListener = listener;
      if (!active) listener.remove();
    }).catch(() => {});

    return () => {
      active = false;
      appStateListener?.remove();
    };
  }, []);

  const dismiss = () => {
    if (!update || update.mandatory) return;
    try { localStorage.setItem('zuno_update_dismissed', update.version); } catch {}
    setUpdate(null);
  };

  const download = async () => {
    if (!update?.url || opening) return;
    setOpening(true);
    pendingDownload.current = true;
    try {
      await Browser.open({ url: update.url, presentationStyle: 'popover' });
    } catch (error) {
      console.warn('No se pudo abrir la descarga de ZUNO:', error);
      try {
        const opened = window.open(update.url, '_system');
        if (!opened) throw error;
      } catch (fallbackError) {
        pendingDownload.current = false;
        setOpening(false);
        console.error('No se pudo iniciar la descarga de ZUNO:', fallbackError);
      }
    }
  };

  if (!update) return null;

  return (
    <>
    <style>{'@keyframes zuno-download-spin { to { transform: rotate(360deg); } }'}</style>
    <div role="presentation" style={{ position: 'fixed', inset: 0, zIndex: 100000, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(5, 3, 12, .78)', backdropFilter: 'blur(9px)' }}>
      <section role="dialog" aria-modal="true" aria-labelledby="zuno-update-title" style={{ position: 'relative', width: 'min(100%, 390px)', boxSizing: 'border-box', padding: 25, borderRadius: 24, color: '#fff', background: 'linear-gradient(145deg, #21152f, #100d1b 72%)', border: '1px solid rgba(190, 117, 255, .35)', boxShadow: '0 24px 80px rgba(0,0,0,.55)', textAlign: 'center' }}>
        {!update.mandatory && !opening && <button type="button" onClick={dismiss} aria-label="Ahora no" style={{ position: 'absolute', top: 13, right: 13, display: 'grid', placeItems: 'center', width: 34, height: 34, border: 0, borderRadius: 99, color: '#c9bfd6', background: 'rgba(255,255,255,.08)' }}><X size={18}/></button>}
        <div style={{ width: 66, height: 66, margin: '0 auto 16px', display: 'grid', placeItems: 'center', borderRadius: 20, color: '#e5b8ff', background: 'rgba(171, 91, 255, .16)' }}><Sparkles size={31}/></div>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 2, color: '#c99bff', textTransform: 'uppercase' }}>ZUNO · ACTUALIZACIÓN</div>
        <h2 id="zuno-update-title" style={{ margin: '9px 0 8px', fontSize: 24, lineHeight: 1.2 }}>¡Hay una nueva versión!</h2>
        <div style={{ display: 'inline-block', margin: '3px 0 13px', padding: '6px 12px', borderRadius: 99, background: 'rgba(255,255,255,.09)', color: '#e7d5ff', fontSize: 13, fontWeight: 700 }}>Versión {update.version}</div>
        <p style={{ margin: '0 0 20px', color: '#c9c1d2', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-line' }}>{update.notes}</p>
        <button type="button" onClick={download} disabled={opening} style={{ width: '100%', minHeight: 49, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 9, border: 0, borderRadius: 14, color: '#170d20', background: 'linear-gradient(90deg, #e6b5ff, #b78aff)', fontSize: 15, fontWeight: 800, opacity: opening ? .7 : 1 }}>
          {opening ? <span aria-hidden="true" style={{ width: 17, height: 17, border: '2px solid rgba(23,13,32,.35)', borderTopColor: '#170d20', borderRadius: '50%', animation: 'zuno-download-spin .75s linear infinite' }} /> : <Download size={18} />}{opening ? 'Descargando…' : 'Actualizar ZUNO'}
        </button>
        <p style={{ margin: '12px 0 0', color: '#9d93a9', fontSize: 11, lineHeight: 1.45 }}>Descarga oficial desde ZUNO. Android te pedirá confirmar la instalación. Tus datos y tu cuenta se conservan.</p>
        {update.mandatory && <div style={{ marginTop: 12, color: '#ffcf8a', fontSize: 12, fontWeight: 700 }}>Esta actualización es obligatoria.</div>}
      </section>
    </div>
    </>
  );
}
