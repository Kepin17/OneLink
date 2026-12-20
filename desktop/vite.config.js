import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Hasil build tidak butuh skrip inline (hanya server dev), jadi CSP diperketat
const strictCsp = {
  name: 'strict-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'").replace(' ws://localhost:5173', ''),
};

// Komponen React Native dirender di web lewat alias react-native-web
export default defineConfig({
  base: './',
  plugins: [react(), strictCsp],
  resolve: { alias: { 'react-native': 'react-native-web' } },
  server: { port: 5173, strictPort: true, fs: { allow: ['..'] } },
});
