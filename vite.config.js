import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Libraries go into their own files: they change rarely, so browsers keep them
// cached across app updates, and they download in parallel.
const vendor = [
  { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
  { name: 'map', test: /node_modules[\\/](leaflet|react-leaflet|@react-leaflet)[\\/]/ },
  { name: 'icons', test: /node_modules[\\/]@phosphor-icons[\\/]/ },
  { name: 'dnd', test: /node_modules[\\/]@dnd-kit[\\/]/ },
]

export default defineConfig({
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: { advancedChunks: { groups: vendor } },
    },
  },
  test: {
    include: ['tests/**/*.test.js'],
  },
})
