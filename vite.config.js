// vite.config.js
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: true },
  build: { outDir: 'dist', rollupOptions: { input: { main: resolve('index.html'), lager: resolve('lager-app/index.html'), regie: resolve('regie-app/index.html') } } }
})
