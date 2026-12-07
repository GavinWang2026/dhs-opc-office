import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import { ArtifactStore, artifactKind, createArtifactRouter } from '../server/artifacts.mjs'

test('识别常见产物类型', () => {
  assert.equal(artifactKind('报告.md'), 'text')
  assert.equal(artifactKind('首页.HTML'), 'text')
  assert.equal(artifactKind('预览.PNG'), 'image')
  assert.equal(artifactKind('说明.pdf'), 'pdf')
  assert.equal(artifactKind('打包.zip'), 'archive')
})

test('递归列出工作区文件并读取文本预览', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'opc-artifacts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'report'))
  await writeFile(join(root, 'report', '结论.md'), '# 结论\n已完成。', 'utf8')
  await writeFile(join(root, '首页.html'), '<h1>Hello</h1>', 'utf8')

  const store = new ArtifactStore(root)
  const list = await store.list()
  assert.equal(list.count, 2)
  assert.deepEqual(list.files.map((file) => file.path).sort(), ['report/结论.md', '首页.html'])
  assert.equal(list.files.find((file) => file.path === 'report/结论.md').dir, 'report')

  const preview = await store.preview('/workspace/report/结论.md')
  assert.equal(preview.kind, 'text')
  assert.match(preview.text, /已完成/)
  const file = await store.resolveFile('首页.html')
  assert.ok(file.absolutePath.endsWith('首页.html'))
})

test('拒绝绝对路径、路径穿越和跳出工作区的符号链接', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'opc-artifacts-'))
  const outside = await mkdtemp(join(tmpdir(), 'opc-outside-'))
  t.after(async () => {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  })
  await writeFile(join(outside, 'secret.txt'), 'outside', 'utf8')
  await symlink(join(outside, 'secret.txt'), join(root, 'link.txt'))

  const store = new ArtifactStore(root)
  await assert.rejects(() => store.resolveFile('../secret.txt'), /产物文件夹内部/)
  await assert.rejects(() => store.resolveFile('/etc/passwd'), /路径无效/)
  await assert.rejects(() => store.resolveFile('link.txt'), /之外的链接目标/)
})

test('打开操作只接受约定动作并传递校验后的文件', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'opc-artifacts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'result.txt'), 'done', 'utf8')
  const opened = []
  const server = createTestServer(root, async (args) => opened.push(args))
  t.after(() => new Promise((resolve) => server.close(resolve)))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`

  const response = await fetch(`${base}/api/artifacts/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: new URL(base).host },
    body: JSON.stringify({ path: 'result.txt', action: 'reveal' }),
  })
  assert.equal(response.status, 200)
  assert.equal(opened.length, 1)
  assert.deepEqual(opened[0].slice(0, 1), ['-R'])
  assert.match(opened[0][1], /result\.txt$/)

  const invalid = await fetch(`${base}/api/artifacts/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', host: new URL(base).host },
    body: JSON.stringify({ path: '../secret.txt', action: 'open' }),
  })
  assert.equal(invalid.status, 403)
})

test('raw 文件接口支持 HEAD、单段 Range 和 416 错误', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'opc-artifacts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const content = Buffer.from('0123456789')
  await writeFile(join(root, 'sample.txt'), content)
  const server = createTestServer(root)
  t.after(() => new Promise((resolve) => server.close(resolve)))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const rawUrl = `${base}/api/artifacts/raw?path=sample.txt`

  const full = await fetch(`${rawUrl}&download=1`)
  assert.equal(full.status, 200)
  assert.deepEqual(Buffer.from(await full.arrayBuffer()), content)
  assert.equal(full.headers.get('content-type'), 'text/plain; charset=utf-8')
  assert.equal(full.headers.get('content-length'), '10')
  assert.equal(full.headers.get('accept-ranges'), 'bytes')
  assert.match(full.headers.get('content-disposition'), /^attachment;/)
  assert.equal(full.headers.get('x-content-type-options'), 'nosniff')
  assert.match(full.headers.get('content-security-policy'), /sandbox/)

  const head = await fetch(rawUrl, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
  assert.equal(head.headers.get('content-length'), '10')
  assert.equal(head.headers.get('accept-ranges'), 'bytes')

  const partial = await fetch(rawUrl, { headers: { range: 'bytes=2-5' } })
  assert.equal(partial.status, 206)
  assert.equal(await partial.text(), '2345')
  assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10')
  assert.equal(partial.headers.get('content-length'), '4')
  assert.equal(partial.headers.get('accept-ranges'), 'bytes')

  const openEnded = await fetch(rawUrl, { headers: { range: 'bytes=7-' } })
  assert.equal(openEnded.status, 206)
  assert.equal(await openEnded.text(), '789')
  assert.equal(openEnded.headers.get('content-range'), 'bytes 7-9/10')

  const suffix = await fetch(rawUrl, { headers: { range: 'bytes=-3' } })
  assert.equal(suffix.status, 206)
  assert.equal(await suffix.text(), '789')
  assert.equal(suffix.headers.get('content-range'), 'bytes 7-9/10')

  const clamped = await fetch(rawUrl, { headers: { range: 'bytes=8-100' } })
  assert.equal(clamped.status, 206)
  assert.equal(await clamped.text(), '89')
  assert.equal(clamped.headers.get('content-range'), 'bytes 8-9/10')

  const headPartial = await fetch(rawUrl, { method: 'HEAD', headers: { range: 'bytes=2-5' } })
  assert.equal(headPartial.status, 206)
  assert.equal(await headPartial.text(), '')
  assert.equal(headPartial.headers.get('content-range'), 'bytes 2-5/10')
  assert.equal(headPartial.headers.get('content-length'), '4')

  for (const range of ['items=0-1', 'bytes=', 'bytes=5-2', 'bytes=10-19', 'bytes=-0']) {
    const invalid = await fetch(rawUrl, { headers: { range } })
    assert.equal(invalid.status, 416, range)
    assert.equal(invalid.headers.get('content-range'), 'bytes */10', range)
  }

  const traversal = await fetch(`${base}/api/artifacts/raw?path=..%2Fsecret.txt`)
  assert.equal(traversal.status, 403)
})

test('畸形 URL 返回 400 且后续请求仍可处理', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'opc-artifacts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const server = createTestServer(root)
  t.after(() => new Promise((resolve) => server.close(resolve)))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`

  const malformed = await fetch(`${base}/api/artifacts/%E0%A4%A`)
  assert.equal(malformed.status, 400)
  const health = await fetch(`${base}/api/artifacts`)
  assert.equal(health.status, 200)
})

function createTestServer(root, openCommand) {
  const router = createArtifactRouter({ root, openCommand })
  return http.createServer((req, res) => router(req, res, () => {
    res.writeHead(404)
    res.end()
  }))
}
