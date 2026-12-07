import http from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createArtifactRouter } from './server/artifacts.mjs'

const artifactRouter = createArtifactRouter()
const here = fileURLToPath(new URL('.', import.meta.url))
const dist = resolve(here, 'dist')
const port = Number(process.env.PORT || 5189)
const gateway = (process.env.DSH_GATEWAY_URL || 'http://127.0.0.1:7331').replace(/\/$/, '')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

if (!existsSync(join(dist, 'index.html'))) {
  console.error('还没有构建产物，先运行：npm run build')
  process.exit(1)
}

function proxy(req, res) {
  const target = new URL(gateway)
  const path = req.url.replace(/^\/gw/, '') || '/'
  const upstream = http.request(
    {
      hostname: target.hostname,
      port: target.port || 80,
      path,
      method: req.method,
      headers: { ...req.headers, host: target.host },
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers)
      up.pipe(res)
    },
  )
  upstream.on('error', (error) => {
    res.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: `本地网关没连上：${error.message}` }))
  })
  req.pipe(upstream)
}

function serveStatic(req, res) {
  if (req.url === '/gw' || req.url.startsWith('/gw/')) {
    proxy(req, res)
    return
  }

  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('请求地址编码无效')
    return
  }

  let file = join(dist, pathname)
  if (!file.startsWith(dist) || (existsSync(file) && statSync(file).isDirectory())) file = join(dist, 'index.html')
  if (!existsSync(file)) file = join(dist, 'index.html')
  res.writeHead(200, {
    'content-type': MIME[extname(file)] || 'application/octet-stream',
    'cache-control': 'no-cache',
  })
  const stream = createReadStream(file)
  stream.on('error', (error) => {
    if (res.headersSent) {
      res.destroy(error)
      return
    }
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('文件读取失败')
  })
  stream.pipe(res)
}

process.on('uncaughtException', (error) => {
  console.error('未捕获的本地服务异常：', error)
})
process.on('unhandledRejection', (reason) => {
  console.error('未处理的异步请求异常：', reason)
})

http
  .createServer((req, res) => {
    artifactRouter(req, res, () => {
      try {
        serveStatic(req, res)
      } catch (error) {
        console.error('请求处理失败：', error)
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('本地服务暂时无法处理该请求')
        } else {
          res.destroy()
        }
      }
    })
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`DHS OPC Office 已启动：http://127.0.0.1:${port}`)
    console.log(`网关代理：/gw -> ${gateway}`)
  })
