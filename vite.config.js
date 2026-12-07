import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths work on both the project Pages URL (/zuno/)
  // and a custom domain root (/) without breaking Capacitor builds.
  base: './',
});
