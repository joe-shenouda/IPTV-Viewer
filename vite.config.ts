import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  // Relative base so the built site works under any path (GitHub Pages project URL, custom domain, ...).
  base: './',
  plugins: [react()],
})
