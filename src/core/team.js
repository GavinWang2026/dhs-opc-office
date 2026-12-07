export function normalizeName(value, label = '名称', max = 24) {
  const name = String(value || '').trim()
  if (!name) throw new Error(`${label}不能为空`)
  if (name.length > max) throw new Error(`${label}不能超过 ${max} 个字符`)
  return name
}

export function normalizeProfileDraft(agent, { name, title, description } = {}) {
  const nextName = normalizeName(name ?? agent?.name, '同事名字', 24)
  const nextTitle = String(title ?? agent?.title ?? '').trim().slice(0, 80)
  const nextDescription = String(description ?? agent?.description ?? '').trim().slice(0, 500)
  return {
    name: nextName,
    title: nextTitle,
    description: nextDescription,
  }
}

export function groupMemberIds(allAgents, selectedIds) {
  const people = (allAgents || []).filter((agent) => agent && !agent.isGroup && agent.id)
  const available = new Set(people.map((agent) => agent.id))
  const selected = [...new Set((selectedIds || []).filter((id) => available.has(id)))]
  if (!selected.length) throw new Error('团队至少保留一位成员')
  return selected
}

export function removedMemberIds(currentIds, nextIds) {
  const next = new Set(nextIds)
  return (currentIds || []).filter((id) => !next.has(id))
}

export function taskReplyState(messages, task, baselineIds = []) {
  const list = Array.isArray(messages) ? messages : []
  const baseline = new Set(baselineIds || [])
  const nonce = task?.nonce || null
  let dispatchIndex = nonce
    ? list.findIndex((message) => message.role === 'user' && message.nonce === nonce)
    : -1
  const sentAt = Number(task?.sentAt) || 0
  const fallbackAt = sentAt || Number(task?.updatedAt) || Number(task?.createdAt) || 0

  // 没有真实发送编号的旧任务无法可靠对应某次提问。时间接近不等于同一次派活，
  // 因此不自动判定完成，保留 doing 并由用户在看板手动确认。
  if (dispatchIndex < 0 && !nonce) {
    return { replies: [], ambiguous: !!fallbackAt, nextUserAt: 0, unreliable: true }
  }
  // 新任务的回显可能尚未加载，先继续等待；不能改用其他用户消息猜测。
  if (dispatchIndex < 0 && nonce) {
    return { replies: [], ambiguous: false, nextUserAt: 0, unreliable: false }
  }
  if (!fallbackAt) return { replies: [], ambiguous: false, nextUserAt: 0, unreliable: false }

  const start = dispatchIndex >= 0 ? dispatchIndex : 0
  const nextUserIndex = list.findIndex((message, index) => index > start && message.role === 'user')
  const end = nextUserIndex >= 0 ? nextUserIndex : list.length
  const candidates = list.slice(start + 1, end)
  const replies = candidates.filter((message) => {
    if (message.role !== 'assistant' || !message.id || baseline.has(message.id)) return false
    if (dispatchIndex >= 0) return true
    return (Number(message.ts) || 0) >= fallbackAt
  })
  return {
    replies,
    ambiguous: nextUserIndex >= 0,
    nextUserAt: nextUserIndex >= 0 ? Number(list[nextUserIndex].ts) || 0 : 0,
    unreliable: false,
  }
}

export function retryTaskNonce(task, { confirmedPossibleDuplicate = false, createNonce } = {}) {
  if (!task) throw new Error('缺少任务')
  if (task.nonce) return task.nonce
  if (task.sentAt && !confirmedPossibleDuplicate) return null
  if (typeof createNonce !== 'function') throw new Error('缺少编号生成器')
  return createNonce()
}

export function findNewTaskReplies(messages, task, baselineIds = []) {
  return taskReplyState(messages, task, baselineIds).replies
}

export function cleanupDeletedAgent(state, agentId, { teamId = null, deleteGroup = false } = {}) {
  if (!state || !agentId) return { stoppedKeys: [], removedConversationKeys: [], stoppedTaskWatchers: [] }
  const stoppedKeys = []
  const removedConversationKeys = []
  const stoppedTaskWatchers = []

  if (typeof state.stopPolling === 'function') {
    for (const key of [...(state.pollers?.keys() || [])]) {
      if (key === agentId || key === teamId || (deleteGroup && key === teamId)) {
        state.stopPolling(key)
        stoppedKeys.push(key)
      }
    }
  }

  if (typeof state.stopTaskWatcher === 'function') {
    for (const task of state.tasks || []) {
      if (task?.assigneeId !== agentId) continue
      if (!state.taskWatchers?.has(task.id)) continue
      state.stopTaskWatcher(task.id)
      stoppedTaskWatchers.push(task.id)
    }
  }

  state.conversations?.delete(agentId)
  state.loaded?.delete(agentId)
  state.conversationLoads?.delete(agentId)
  state.baselines?.delete(agentId)
  state.typing?.delete(agentId)
  state.typingMembers?.delete(agentId)
  removedConversationKeys.push(agentId)

  for (const [floorId, target] of [...(state.targets || [])]) {
    if (target === agentId || (deleteGroup && floorId === teamId)) state.targets.delete(floorId)
  }

  // 本地任务与纪要是用户的工作档案，不因为删除远端 Agent 而级联删除。
  return { stoppedKeys, removedConversationKeys, stoppedTaskWatchers }
}

export function mergeAgentSummary(existing, profile) {
  return {
    ...existing,
    ...profile,
    title: profile.title ?? existing?.title ?? '',
    description: profile.description ?? existing?.description ?? '',
  }
}
