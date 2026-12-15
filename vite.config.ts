import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        // Throwaway Neon sign-in test (docs/neon-migration-plan.md, Phase 1)
        neonTest: fileURLToPath(new URL('./neon-test.html', import.meta.url)),
      },
    },
  },
})
