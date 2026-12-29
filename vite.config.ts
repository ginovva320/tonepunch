import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const net = { host: process.env.HOST ?? 'localhost', port: 4410, strictPort: true, allowedHosts: ['server'] }

export default defineConfig({
  // Relative, so one build works at a subdomain root and under a GitHub Pages /repo/ path.
  base: './',
  plugins: [react()],
  server: net,
  preview: net,
})
