import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createRequire } from 'node:module'

// The root config is CommonJS; read it here (Node) and inject it as a literal
// so the browser bundle never imports the Node-only CJS bridge.
const require = createRequire(import.meta.url)
const site = require('../site.config.js')

export default defineConfig({
  define: {
    SITE_CONFIG: JSON.stringify(site),
  },
  plugins: [react()],
  build: {
    outDir: 'dist',
    // Performance optimizations
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        // Separate vendor chunk for better caching. vite 8 is rolldown-based:
        // manualChunks must be a FUNCTION (the object form vite <=7 accepted is
        // rejected), and minify defaults to oxc (esbuild is unbundled).
        manualChunks(id) {
          if (id.replace(/\\/g, '/').includes('node_modules/react')) return 'vendor'
        },
      },
    },
  },
  // Hint to browsers about preloaded resources
  optimizeDeps: {
    include: ['react', 'react-dom', 'react-router-dom'],
  },
})
