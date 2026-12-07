import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeProfileDraft,
  groupMemberIds,
  removedMemberIds,
  findNewTaskReplies,
  taskReplyState,
  retryTaskNonce,
  cleanupDeletedAgent,
} from '../src/core/team.js'
import { Gateway } from '../src/core/gateway.js'

test('个人资料始终包含后台需要的 name 和 description', () => {
  const agent = { name: '阿岚', title: '主理人', description: '负责统筹' }
  assert.deepEqual(normalizeProfileDraft(agent, { name: ' 阿岚 ', title: '', description: undefined }), {
    name: '阿岚', title: '', description: '负责统筹',
  })
  assert.throws(() => normalizeProfileDraft(agent, { name: '   ' }), /名字不能为空/)
  assert.throws(() => normalizeProfileDraft(agent, { name: 'x'.repeat(25) }), /不能超过 24/)
})

test('群成员变更过滤不存在的人、去重并阻止空群', () => {
  const agents = [
    { id: 'a', name: '阿岚' },
    { id: 'b', name: '小野' },
    { id: 'g', name: '群', isGroup: true },
  ]
  assert.deepEqual(groupMemberIds(agents, ['a', 'a', 'b', 'missing']), ['a', 'b'])
  assert.throws(() => groupMemberIds(agents, []), /至少保留一位/)
  assert.deepEqual(removedMemberIds(['a', 'b', 'c'], ['a']), ['b', 'c'])
})

test('只把本次派活之后的新回复认定为任务交付', () => {
  const task = { id: 't', nonce: 'n2', sentAt: 2000 }
  const messages = [
    { id: 'old-a', role: 'assistant', ts: 1000 },
    { id: 'u1', role: 'user', nonce: 'n1', ts: 1500 },
    { id: 'old-reply', role: 'assistant', ts: 1800 },
    { id: 'u2', role: 'user', nonce: 'n2', ts: 2000 },
    { id: 'new-a', role: 'assistant', ts: 2500 },
  ]
  assert.deepEqual(findNewTaskReplies(messages, task).map((m) => m.id), ['new-a'])
  assert.deepEqual(findNewTaskReplies(messages, task, ['new-a']), [])
  assert.deepEqual(findNewTaskReplies(messages, { ...task, nonce: 'not-in-history' }), [])

  const laterChat = [
    ...messages,
    { id: 'u3', role: 'user', nonce: 'n3', ts: 2600 },
    { id: 'unrelated-a', role: 'assistant', ts: 2700 },
  ]
  assert.deepEqual(findNewTaskReplies(laterChat, task).map((m) => m.id), ['new-a'])
  assert.deepEqual(findNewTaskReplies(laterChat, task, ['new-a']), [])
  assert.equal(taskReplyState(laterChat, task).ambiguous, true)
  assert.equal(taskReplyState(laterChat, task).nextUserAt, 2600)
  const legacyState = taskReplyState(laterChat, { ...task, nonce: null })
  assert.deepEqual(legacyState.replies, [])
  assert.equal(legacyState.unreliable, true)
  assert.equal(legacyState.ambiguous, true)

  const lateReply = [
    ...messages,
    { id: 'u3', role: 'user', nonce: 'n3', ts: 2600 },
    { id: 'late-task-a', role: 'assistant', ts: 2700 },
  ]
  assert.deepEqual(findNewTaskReplies(lateReply, task).map((m) => m.id), ['new-a'])
  assert.deepEqual(findNewTaskReplies(lateReply, task, ['new-a']), [])
  assert.deepEqual(findNewTaskReplies(lateReply, task, ['new-a', 'late-task-a']), [])
  assert.equal(taskReplyState(lateReply, task).ambiguous, true)

  const byTime = { id: 't2', sentAt: 2000 }
  assert.deepEqual(findNewTaskReplies(messages, byTime), [])
  assert.equal(taskReplyState(messages, byTime).unreliable, true)
  assert.deepEqual(findNewTaskReplies(messages, { id: 't3' }), [])
  assert.deepEqual(findNewTaskReplies(messages, { id: 't4', sentAt: 0, createdAt: 0 }), [])
})

test('任务重试优先复用原 nonce，只有明确确认重复风险才换号', () => {
  let generated = 0
  const createNonce = () => `new-${++generated}`
  assert.equal(retryTaskNonce({ nonce: 'same' }, { createNonce }), 'same')
  assert.equal(retryTaskNonce({ nonce: 'same', sentAt: 1 }, { confirmedPossibleDuplicate: true, createNonce }), 'same')
  assert.equal(retryTaskNonce({ sentAt: 123 }, { createNonce }), null)
  assert.equal(retryTaskNonce({ sentAt: 123 }, { confirmedPossibleDuplicate: true, createNonce }), 'new-1')
  assert.equal(retryTaskNonce({}, { createNonce }), 'new-2')
  assert.equal(generated, 2)
})

test('删除同事只清理对应会话，不级联删除任务档案', () => {
  const calls = []
  const state = {
    pollers: new Map([['a', {}], ['b', {}]]),
    conversations: new Map([['a', []], ['b', []]]),
    loaded: new Set(['a', 'b']),
    baselines: new Map([['a', new Set()]]),
    typing: new Set(['a']),
    targets: new Map([['floor1', 'a'], ['floor2', 'b']]),
    tasks: [{ id: 'task1', assigneeId: 'a' }, { id: 'task2', assigneeId: 'b' }],
    taskWatchers: new Map([['task1', {}], ['task2', {}]]),
    stopPolling: (key) => calls.push(key),
    stopTaskWatcher: (id) => calls.push(id),
  }
  const result = cleanupDeletedAgent(state, 'a')
  assert.deepEqual(calls, ['a', 'task1'])
  assert.deepEqual(result.stoppedTaskWatchers, ['task1'])
  assert.equal(state.taskWatchers.has('task2'), true)
  assert.equal(state.conversations.has('a'), false)
  assert.equal(state.targets.get('floor1'), undefined)
  assert.equal(state.targets.get('floor2'), 'b')
  assert.equal(state.tasks.length, 2)
})

test('Gateway 写请求不自动重试，读请求可重试并最终超时', async () => {
  const originalFetch = globalThis.fetch
  try {
    let calls = 0
    globalThis.fetch = async (url, options) => {
      calls += 1
      if (options?.signal) {
        const error = new Error('aborted')
        error.name = 'AbortError'
        throw error
      }
      throw new TypeError('offline')
    }
    const gateway = new Gateway('/gw')
    await assert.rejects(() => gateway.call('deleteAgent', { id: 'x' }), /超时/)
    assert.equal(calls, 1)

    calls = 0
    globalThis.fetch = async () => { calls += 1; throw new TypeError('offline') }
    await assert.rejects(() => gateway.listAgents(), /offline/)
    assert.equal(calls, 3)

    calls = 0
    globalThis.fetch = async () => {
      calls += 1
      const error = new Error('aborted')
      error.name = 'AbortError'
      throw error
    }
    await assert.rejects(() => gateway.request('/api/listAgents', { method: 'POST', body: '{}' }, 0, 15), /超时/)
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('sendPrompt 可复用 clientNonce 防止重试重复派活', async () => {
  const originalFetch = globalThis.fetch
  try {
    const bodies = []
    globalThis.fetch = async (url, options) => {
      bodies.push(JSON.parse(options.body))
      return { ok: true, json: async () => ({ accepted: true }) }
    }
    const gateway = new Gateway('/gw')
    await gateway.sendPrompt('a', '任务', 'fixed-nonce')
    await gateway.sendPrompt('a', '任务', 'fixed-nonce')
    assert.equal(bodies[0].clientNonce, 'fixed-nonce')
    assert.equal(bodies[1].clientNonce, 'fixed-nonce')
    assert.equal(bodies[0].prompt, '任务')
  } finally {
    globalThis.fetch = originalFetch
  }
})
