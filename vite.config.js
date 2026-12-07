import { defineConfig } from 'vite'
import { createArtifactRouter } from './server/artifacts.mjs'

const artifactRouter = createArtifactRouter()
const artifacts = {
  name: 'opc-artifacts',
  configureServer(server) {
    server.middlewares.use(artifactRouter)
  },
  configurePreviewServer(server) {
    server.middlewares.use(artifactRouter)
  },
}

const gateway = process.env.DSH_GATEWAY_URL || 'http://127.0.0.1:7331'
const token = process.env.DSH_GATEWAY_TOKEN || ''

const proxy = {
  '/gw': {
    target: gateway,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/gw/, ''),
    configure(proxyServer) {
      proxyServer.on('proxyReq', (proxyReq) => {
        if (token) proxyReq.setHeader('authorization', `Bearer ${token}`)
      })
    },
  },
}

export default defineConfig({
  plugins: [artifacts],
  server: {
    port: 5188,
    strictPort: true,
    proxy,
  },
  preview: {
    port: 5188,
    strictPort: true,
    proxy,
  },
  build: {
    chunkSizeWarningLimit: 1600,
  },
})
