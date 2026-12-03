import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { readSupabaseConfig } from './src/lib/supabase-config.ts'

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const authOrigin = readSupabaseConfig(env, false)?.url
  if (command === 'build' && (env.VITE_SUPABASE_URL || env.VITE_SUPABASE_PUBLISHABLE_KEY) && !authOrigin) {
    throw new Error('Configure a hosted Supabase URL and browser-safe publishable key for Pages builds.')
  }

  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    authOrigin ? `connect-src ${authOrigin}` : "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')

  return {
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: { groups: [{ name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ }] },
        },
      },
    },
    plugins: [
      react(),
      tailwind(),
      {
        name: 'pages-security-headers',
        apply: 'build',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: '_headers',
            source: [
              '/*',
              `  Content-Security-Policy: ${csp}`,
              '  X-Content-Type-Options: nosniff',
              '  Referrer-Policy: no-referrer',
              '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
              '  X-Robots-Tag: noindex, nofollow',
              '',
            ].join('\n'),
          })
        },
      },
    ],
  }
})
