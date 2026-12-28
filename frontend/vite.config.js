import process from 'node:process';
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.API_PROXY_TARGET || 'http://127.0.0.1:5000'
  const ngrokHost = env.NGROK_HOST || 'handed-employer-radio.ngrok-free.dev'

  return {
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      allowedHosts: [ngrokHost],
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true },
        '/uploads': { target: apiTarget, changeOrigin: true },
      },
    },
  }
})
