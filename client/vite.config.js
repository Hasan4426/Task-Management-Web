import { defineConfig } from 'vite'

export default defineConfig({
  server: { headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' } },
  preview: { headers: { 'Referrer-Policy': 'no-referrer-when-downgrade' } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    restoreMocks: true,
  },
})
