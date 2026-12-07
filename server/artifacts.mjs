import { execFile } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

const MAX_FILES = 2000
const MAX_DEPTH = 8
const TEXT_PREVIEW_LIMIT = 200 * 1024
const SKIP_DIRECTORIES = new Set(['node_modules', '.git', '.cache', '__pycache__'])
const TEXT_EXTENSIONS = new Set([
  '.md', '.markdown', '.txt', '.log', '.csv', '.tsv', '.json', '.jsonl', '.yaml', '.yml', '.toml', '.xml',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.css', '.scss', '.less', '.html', '.htm', '.vue', '.svelte',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h', '.cpp', '.hpp', '.cs', '.php', '.sh', '.zsh',
  '.bash', '.sql', '.env', '.ini', '.conf', '.cfg',
])
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.bmp', '.ico', '.svg'])
const PDF_EXTENSIONS = new Set(['.pdf'])
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg'])
const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v'])
const ARCHIVE_EXTENSIONS = new Set(['.zip', '.tar', '.gz', '.tgz', '.rar', '.7z'])

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jsonl': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.zip': 'application/zip',
}

function httpError(status, message, headers) {
  const error = new Error(message)
  error.statusCode = status
  error.headers = headers
  return error
}

function toPosixPath(value) {
  return value.split(sep).join('/')
}

export function defaultArtifactRoot() {
  const dataRoot = process.env.SAND_DATA_ROOT || join(homedir(), '.dsh-bots')
  return process.env.DSH_ARTIFACT_ROOT || join(dataRoot, 'box-workspace')
}

export function artifactKind(name) {
  const ext = extname(name).toLowerCase()
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (PDF_EXTENSIONS.has(ext)) return 'pdf'
  if (AUDIO_EXTENSIONS.has(ext)) return 'audio'
  if (VIDEO_EXTENSIONS.has(ext)) return 'video'
  if (ARCHIVE_EXTENSIONS.has(ext)) return 'archive'
  if (TEXT_EXTENSIONS.has(ext)) return 'text'
  return 'file'
}

export class ArtifactStore {
  constructor(root = defaultArtifactRoot()) {
    this.root = resolve(root)
    this.rootReal = null
  }

  async ensureRoot() {
    await mkdir(this.root, { recursive: true })
    this.rootReal = await realpath(this.root)
    return this.rootReal
  }

  async resolveFile(requested = '') {
    const rootReal = await this.ensureRoot()
    let raw = String(requested || '').trim()
    if (raw === '/workspace') raw = ''
    else if (raw.startsWith('/workspace/')) raw = raw.slice('/workspace/'.length)
    if (!raw || isAbsolute(raw)) throw httpError(400, '文件路径无效')

    const candidate = resolve(rootReal, raw)
    const relativePath = relative(rootReal, candidate)
    if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) {
      throw httpError(403, '只能访问产物文件夹内部')
    }

    let real
    try {
      real = await realpath(candidate)
    } catch {
      throw httpError(404, '文件不存在，可能已经被移动或删除')
    }
    const realRelative = relative(rootReal, real)
    if (realRelative.startsWith('..') || isAbsolute(realRelative)) {
      throw httpError(403, '不能访问产物文件夹之外的链接目标')
    }
    const info = await stat(real)
    if (!info.isFile()) throw httpError(400, '请选择一个文件')
    return { path: toPosixPath(realRelative), absolutePath: real, info }
  }

  async list() {
    const rootReal = await this.ensureRoot()
    const files = []
    let truncated = false

    const walk = async (directory, prefix = '', depth = 0) => {
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) {
        truncated = true
        return
      }
      let entries
      try {
        entries = await readdir(directory, { withFileTypes: true })
      } catch {
        return
      }
      entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
      for (const entry of entries) {
        if (files.length >= MAX_FILES) {
          truncated = true
          return
        }
        if (entry.name === '.DS_Store') continue
        const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) {
          if (SKIP_DIRECTORIES.has(entry.name)) continue
          await walk(join(directory, entry.name), relativePath, depth + 1)
        } else if (entry.isFile()) {
          try {
            const info = await stat(join(directory, entry.name))
            files.push({
              path: relativePath,
              name: entry.name,
              dir: dirname(relativePath) === '.' ? '' : dirname(relativePath),
              size: info.size,
              modifiedAt: info.mtimeMs,
              ext: extname(entry.name).replace('.', '').toUpperCase(),
              kind: artifactKind(entry.name),
            })
          } catch {
            // 文件可能在扫描时被移走，跳过即可
          }
        }
      }
    }

    await walk(rootReal)
    files.sort((a, b) => b.modifiedAt - a.modifiedAt || a.path.localeCompare(b.path, 'zh-CN'))
    return {
      root: this.root,
      workspace: '/workspace',
      files,
      count: files.length,
      truncated,
      limit: MAX_FILES,
    }
  }

  async preview(requested) {
    const file = await this.resolveFile(requested)
    const kind = artifactKind(file.path)
    const result = {
      path: file.path,
      name: basename(file.path),
      size: file.info.size,
      modifiedAt: file.info.mtimeMs,
      kind,
      text: null,
      truncated: false,
    }
    if (kind === 'text') {
      const handle = await import('node:fs/promises').then((fs) => fs.open(file.absolutePath, 'r'))
      try {
        const length = Math.min(file.info.size, TEXT_PREVIEW_LIMIT)
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buffer, 0, length, 0)
        result.text = buffer.subarray(0, bytesRead).toString('utf8')
        result.truncated = file.info.size > TEXT_PREVIEW_LIMIT
      } finally {
        await handle.close()
      }
    }
    return result
  }
}

function sendJSON(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

function readBody(req, limit = 8192) {
  return new Promise((resolveBody, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(httpError(413, '请求内容过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) return resolveBody({})
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(httpError(400, '请求格式不正确'))
      }
    })
    req.on('error', reject)
  })
}

function defaultOpenCommand(args) {
  return new Promise((resolveOpen, reject) => {
    execFile('open', args, (error) => {
      if (error) reject(httpError(500, `无法打开：${error.message}`))
      else resolveOpen()
    })
  })
}

export function createArtifactRouter(options = {}) {
  const store = options.store || new ArtifactStore(options.root)
  const openCommand = options.openCommand || defaultOpenCommand

  return async function artifactRouter(req, res, next = () => {}) {
    try {
      decodeURIComponent(req.url || '')
    } catch {
      sendJSON(res, 400, { error: '请求地址编码无效' })
      return
    }

    let url
    try {
      url = new URL(req.url, 'http://127.0.0.1')
    } catch {
      sendJSON(res, 400, { error: '请求地址无效' })
      return
    }
    if (!url.pathname.startsWith('/api/artifacts')) return next()

    try {
      const host = String(req.headers.host || '')
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
        throw httpError(403, '只允许本机访问产物服务')
      }
      if (req.headers.origin) {
        const origin = new URL(req.headers.origin)
        if (!['127.0.0.1', 'localhost'].includes(origin.hostname) || origin.host !== host) {
          throw httpError(403, '拒绝跨来源访问')
        }
      }

      if (url.pathname === '/api/artifacts' && req.method === 'GET') {
        sendJSON(res, 200, await store.list())
        return
      }

      if (url.pathname === '/api/artifacts/preview' && req.method === 'GET') {
        sendJSON(res, 200, await store.preview(url.searchParams.get('path') || ''))
        return
      }

      if (url.pathname === '/api/artifacts/raw' && (req.method === 'GET' || req.method === 'HEAD')) {
        const file = await store.resolveFile(url.searchParams.get('path') || '')
        const ext = extname(file.path).toLowerCase()
        const mime = MIME[ext] || 'application/octet-stream'
        const download = url.searchParams.get('download') === '1'
        const disposition = `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(basename(file.path))}`
        const headers = {
          'content-type': mime,
          'content-length': file.info.size,
          'content-disposition': disposition,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
          'accept-ranges': 'bytes',
        }

        let start = 0
        let end = file.info.size - 1
        let status = 200
        if (req.headers.range !== undefined) {
          const match = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range).trim())
          if (!match || (!match[1] && !match[2])) {
            throw httpError(416, '无效的范围请求', { 'content-range': `bytes */${file.info.size}` })
          }

          if (file.info.size === 0) {
            throw httpError(416, '空文件没有可读取的范围', { 'content-range': 'bytes */0' })
          }

          if (match[1]) {
            start = Number(match[1])
            const requestedEnd = match[2] ? Number(match[2]) : file.info.size - 1
            if (!Number.isSafeInteger(start) || start >= file.info.size || requestedEnd < start) {
              throw httpError(416, '请求范围无效或超出文件大小', { 'content-range': `bytes */${file.info.size}` })
            }
            end = Math.min(requestedEnd, file.info.size - 1)
          } else {
            const suffixLength = Number(match[2])
            if (suffixLength <= 0) {
              throw httpError(416, '无效的范围请求', { 'content-range': `bytes */${file.info.size}` })
            }
            start = Math.max(0, file.info.size - suffixLength)
            end = file.info.size - 1
          }

          status = 206
          headers['content-range'] = `bytes ${start}-${end}/${file.info.size}`
          headers['content-length'] = end - start + 1
        }

        res.writeHead(status, headers)
        if (req.method === 'HEAD') {
          res.end()
          return
        }
        createReadStream(file.absolutePath, status === 206 ? { start, end } : undefined).pipe(res)
        return
      }

      if (url.pathname === '/api/artifacts/open' && req.method === 'POST') {
        if (process.platform !== 'darwin' && !options.openCommand) {
          throw httpError(400, '当前系统不支持在 Finder 中打开')
        }
        const body = await readBody(req)
        const action = body.action || 'open'
        if (action === 'folder') {
          const rootReal = await store.ensureRoot()
          await openCommand([rootReal])
        } else {
          const file = await store.resolveFile(body.path || '')
          if (action === 'reveal') await openCommand(['-R', file.absolutePath])
          else if (action === 'open') await openCommand([file.absolutePath])
          else throw httpError(400, '不支持的打开方式')
        }
        sendJSON(res, 200, { ok: true })
        return
      }

      throw httpError(404, '产物接口不存在')
    } catch (error) {
      if (res.headersSent) {
        res.destroy()
        return
      }
      if (error.statusCode === 416) {
        res.writeHead(416, {
          ...(error.headers || {}),
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        })
        res.end(JSON.stringify({ error: error.message || '范围请求无效' }))
        return
      }
      sendJSON(res, error.statusCode || 500, { error: error.message || '产物服务异常' })
    }
  }
}
