import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('@mediapipe')) return 'mediapipe'
            if (id.includes('chart.js') || id.includes('react-chartjs-2')) return 'charts'
            if (id.includes('html2canvas')) return 'html2canvas'
            if (id.includes('jspdf')) return 'jspdf'
            if (id.includes('motion')) return 'motion'
            if (id.includes('react/') || id.includes('react-dom/')) return 'vendor'
          }
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
})


