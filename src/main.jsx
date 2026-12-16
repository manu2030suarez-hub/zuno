import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ZunoEntryPrompt from './components/ZunoEntryPrompt.jsx';
import ZunoAndroidUpdater from './components/ZunoAndroidUpdater.jsx';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { supabase } from './lib/supabase.js';

if (Capacitor.isNativePlatform()) document.documentElement.dataset.zunoNative = 'true';

// Canonicalizar todas las visitas públicas en el dominio HTTPS seguro con www.
if (typeof window !== 'undefined' && window.location.hostname === 'zuno.qd.je') {
  const canonicalUrl = new URL(window.location.href);
  canonicalUrl.hostname = 'www.zuno.qd.je';
  window.location.replace(canonicalUrl.toString());
}

if (Capacitor.isNativePlatform()) {
  CapacitorApp.addListener('appUrlOpen', async ({ url }) => {
    try {
      const incoming = new URL(url);
      if (incoming.protocol === 'zuno:' && incoming.hostname === 'auth') {
        const params = new URLSearchParams(incoming.hash.replace(/^#/, ''));
        const accessToken = params.get('access_token');
        const refreshToken = params.get('refresh_token');
        const authError = params.get('error_description') || params.get('error');
        if (authError) throw new Error(authError);
        if (accessToken && refreshToken && supabase) {
          const { error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (error) throw error;
          await Browser.close().catch(() => {});
          window.history.replaceState({}, document.title, '/');
        }
      } else if (incoming.hostname === 'www.zuno.qd.je' || incoming.hostname === 'zuno.qd.je') {
        window.history.replaceState({}, '', incoming.pathname + incoming.search + incoming.hash);
        window.location.reload();
      }
    } catch (error) {
      console.warn('No se pudo procesar el enlace de ZUNO:', error);
      await Browser.close().catch(() => {});
    }
  });
}
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /><ZunoEntryPrompt /><ZunoAndroidUpdater /></React.StrictMode>
);
