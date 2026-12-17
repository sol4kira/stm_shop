import process from 'node:process'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  if (typeof env.VITE_API_URL !== 'string' || env.VITE_API_URL.trim() === '') {
    throw new Error(
      'VITE_API_URL is not set. Add it to Frontend/.env (use VITE_API_URL=/ with the dev proxy) or set it in the build environment.'
    )
  }

  return {
    plugins: [react()],
    server: {
      proxy: {
        // Same-origin API in dev so auth cookies work without CORS.
        '/api': {
          target: env.VITE_API_PROXY_TARGET || 'http://localhost:3000',
          changeOrigin: false,
        },
      },
    },
  }
})
