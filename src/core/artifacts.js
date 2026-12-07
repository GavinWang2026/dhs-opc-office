async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { 'content-type': 'application/json' },
    ...options,
  })
  let data = null
  try {
    data = await response.json()
  } catch {
    throw new Error('产物服务暂不可用，请重启办公室后再试')
  }
  if (!response.ok) throw new Error(data?.error || `请求失败（${response.status}）`)
  return data
}

export function listArtifacts() {
  return request('/api/artifacts')
}

export function previewArtifact(path) {
  return request(`/api/artifacts/preview?path=${encodeURIComponent(path)}`)
}

export function openArtifact(path, action = 'open') {
  return request('/api/artifacts/open', {
    method: 'POST',
    body: JSON.stringify({ path, action }),
  })
}

export function artifactRawUrl(path, download = false) {
  return `/api/artifacts/raw?path=${encodeURIComponent(path)}${download ? '&download=1' : ''}`
}

export function formatBytes(bytes = 0) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, bytes)} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = units[0]
  for (let i = 1; i < units.length && value >= 1024; i += 1) {
    value /= 1024
    unit = units[i]
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${unit}`
}

export function formatArtifactTime(timestamp) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  return date.toLocaleString('zh-CN', {
    month: sameDay ? undefined : 'numeric',
    day: sameDay ? undefined : 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
