/**
 * DeepSeek Bot（dsh-bots）本地网关的最小客户端。
 * 走 Vite 代理 /gw -> 127.0.0.1:7331，避免浏览器跨域。
 * 网关协议：POST /api/<method>，body 直接是参数对象。
 */

const GROUP_HINTS = ['isGroup', 'kind', 'type']

export class Gateway {
  constructor(base = '/gw') {
    this.base = base.replace(/\/$/, '')
  }

  async request(path, options = {}, retries = 0, timeout = 12_000) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    try {
      const res = await fetch(`${this.base}${path}`, {
        headers: { 'content-type': 'application/json' },
        ...options,
        signal: controller.signal,
      })
      if (!res.ok) {
        let detail = ''
        try {
          const body = await res.json()
          detail = body?.error || body?.message || ''
        } catch {
          detail = await res.text().catch(() => '')
        }
        if (res.status >= 500 && retries > 0) {
          await new Promise((resolve) => setTimeout(resolve, 420))
          return this.request(path, options, retries - 1, timeout)
        }
        throw new Error(detail || `网关返回 ${res.status}`)
      }
      return res.json()
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('网关响应超时，请检查 DS-Bot 是否仍在运行')
      const isNetwork = error instanceof TypeError || /fetch|network/i.test(error.message)
      if (isNetwork && retries > 0) {
        await new Promise((resolve) => setTimeout(resolve, 420))
        return this.request(path, options, retries - 1, timeout)
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  health(timeout = 2500) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    return fetch(`${this.base}/health`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .catch((error) => {
        if (error.name === 'AbortError') throw new Error('网关健康检查超时')
        throw error
      })
      .finally(() => clearTimeout(timer))
  }

  call(method, args = {}) {
    const retries = ['listAgents', 'getAgentTranscript', 'getAgentMemories', 'getAgentAutomations'].includes(method)
      ? 2
      : 0
    return this.request(
      `/api/${method}`,
      {
        method: 'POST',
        body: JSON.stringify(args),
      },
      retries,
    )
  }

  listAgents() {
    return this.call('listAgents')
  }

  getTranscript(agentId) {
    return this.call('getAgentTranscript', { id: agentId })
  }

  sendPrompt(agentId, prompt, clientNonce = null) {
    return this.call('sendPrompt', {
      agentId,
      prompt,
      clientNonce: clientNonce || `opc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    })
  }

  createAgent({ name, title, description, clientNonce }) {
    return this.call('createAgent', {
      name,
      title,
      description,
      clientNonce: clientNonce || `opc-agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      isIntroductionSuppressed: true,
      isKickstartRequested: false,
    })
  }

  createGroup({ name, description = '', memberAgentIds = [] }) {
    return this.call('createGroup', { name, description, memberAgentIds })
  }

  setGroupMembers(groupId, memberAgentIds) {
    return this.call('setGroupMembers', { id: groupId, memberAgentIds })
  }

  deleteAgent(agentId) {
    return this.call('deleteAgent', { id: agentId })
  }

  updateAgent(agentId, profile) {
    return this.call('updateAgent', { id: agentId, profile })
  }

  createAgentAutomation(agentId, spec) {
    return this.call('createAgentAutomation', { id: agentId, spec })
  }
}

function isGroup(agent) {
  return Boolean(
    agent?.isGroup ||
    agent?.kind === 'group' ||
    (Array.isArray(agent?.memberIds) && agent.memberIds.length > 0 && GROUP_HINTS.some((k) => k in agent)),
  )
}

function toMember(agent) {
  return {
    id: agent.id,
    agentId: agent.id,
    name: agent.name || '未命名同事',
    role: agent.title || agent.description || 'AI 同事',
    color: agent.avatarColor || null,
  }
}

export function buildTeams(agents) {
  const people = (agents || []).filter((a) => a && !isGroup(a))
  const groups = (agents || []).filter((a) => a && isGroup(a))
  const byId = new Map(people.map((a) => [a.id, a]))

  const teams = groups
    .map((group) => {
      const members = (group.memberIds || [])
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map(toMember)
      return {
        id: group.id,
        name: group.name || '未命名团队',
        members,
        isGroup: true,
        virtual: false,
      }
    })
    .filter((team) => team.members.length > 0)

  if (teams.length === 0) {
    if (people.length > 0) {
      teams.push({
        id: 'virtual:opc',
        name: 'OPC 团队',
        members: people.map(toMember),
        isGroup: false,
        virtual: true,
      })
    }
    return teams
  }

  const groupedIds = new Set(groups.flatMap((group) => group.memberIds || []))
  const solo = people.filter((agent) => !groupedIds.has(agent.id))
  if (solo.length > 0) {
    teams.push({
      id: 'virtual:solo',
      name: '独立同事',
      members: solo.map(toMember),
      isGroup: false,
      virtual: true,
    })
  }
  return teams
}

function textOf(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : part?.text || part?.content || ''))
      .join('')
  }
  if (content && typeof content === 'object') return content.text || content.content || ''
  return ''
}

export function parseTranscript(entries, team) {
  const memberMap = new Map((team?.members || []).map((m) => [m.id, m]))
  const messages = []
  let fallbackIndex = 0

  for (const entry of entries || []) {
    if (!entry || typeof entry !== 'object') continue

    if (entry.kind === 'message' && entry.role === 'user') {
      const text = textOf(entry.content)
      if (!text) continue
      messages.push({
        id: entry.id || `u-${entry.timestampMs}-${messages.length}`,
        role: 'user',
        name: '你',
        text,
        ts: entry.timestampMs || Date.now(),
        nonce: entry.clientNonce || null,
      })
      continue
    }

    if (entry.kind === 'message' && entry.role === 'assistant') {
      const text = textOf(entry.content)
      if (!text) continue
      messages.push({
        id: entry.id || `a-${entry.timestampMs}-${messages.length}`,
        role: 'assistant',
        name: entry.agentName || entry.authorName || '同事',
        text,
        ts: entry.timestampMs || Date.now(),
      })
      continue
    }

    if (entry.kind === 'send-message') {
      const message = entry.message || {}
      if (message.type && message.type !== 'text') continue
      const text = textOf(message.content ?? message.text)
      if (!text) continue
      const agentId =
        entry.agentId ||
        entry.authorAgentId ||
        entry.fromAgentId ||
        message.agentId ||
        message.authorAgentId ||
        entry.agent?.id ||
        entry.author?.id ||
        null
      let member = agentId ? memberMap.get(agentId) : null
      if (!member && team?.members?.length) {
        member = team.members[fallbackIndex % team.members.length]
        fallbackIndex += 1
      }
      messages.push({
        id: entry.id || `s-${entry.timestampMs}-${messages.length}`,
        role: 'assistant',
        name: entry.agentName || entry.authorName || member?.name || '同事',
        memberId: member?.id || agentId || null,
        text,
        ts: entry.timestampMs || Date.now(),
        nonce: entry.clientNonce || message.clientNonce || null,
      })
      continue
    }

    if (entry.kind === 'text' && entry.content) {
      messages.push({
        id: entry.id || `t-${entry.timestampMs}-${messages.length}`,
        role: 'assistant',
        name: entry.agentName || '同事',
        text: textOf(entry.content),
        ts: entry.timestampMs || Date.now(),
      })
    }
  }

  return messages
}
