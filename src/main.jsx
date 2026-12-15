import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import ZunoEntryPrompt from './components/ZunoEntryPrompt.jsx';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

if (Capacitor.isNativePlatform()) document.documentElement.dataset.zunoNative = 'true';

// Canonicalizar todas las visitas públicas en el dominio HTTPS seguro con www.
if (typeof window !== 'undefined' && window.location.hostname === 'zuno.qd.je') {
  const canonicalUrl = new URL(window.location.href);
  canonicalUrl.hostname = 'www.zuno.qd.je';
  window.location.replace(canonicalUrl.toString());
}

if (Capacitor.isNativePlatform()) {
  CapacitorApp.addListener('appUrlOpen', ({ url }) => {
    try {
      const incoming = new URL(url);
      if (incoming.hostname === 'www.zuno.qd.je' || incoming.hostname === 'zuno.qd.je') {
        window.history.replaceState({}, '', incoming.pathname + incoming.search + incoming.hash);
        window.location.reload();
      }
    } catch (error) { console.warn('No se pudo procesar el enlace de ZUNO:', error); }
  });
}
import './styles.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /><ZunoEntryPrompt /></React.StrictMode>
);
