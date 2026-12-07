import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTeams, parseTranscript } from '../src/core/gateway.js'

const alice = { id: 'a', name: '阿岚', title: '主理人', isGroup: false, memberIds: [] }
const bob = { id: 'b', name: '林一', title: '产品', isGroup: false, memberIds: [] }
const carol = { id: 'c', name: '小野', title: '工程', isGroup: false, memberIds: [] }
const group = { id: 'g', name: 'OPC 团队', isGroup: true, memberIds: ['a', 'b'] }

test('没有群聊时把所有同事放进一个虚拟团队', () => {
  const teams = buildTeams([alice, bob, carol])
  assert.equal(teams.length, 1)
  assert.equal(teams[0].id, 'virtual:opc')
  assert.equal(teams[0].members.length, 3)
})

test('有群聊时群成员成组，未入群同事单独一层', () => {
  const teams = buildTeams([alice, bob, carol, group])
  assert.equal(teams.length, 2)
  assert.equal(teams[0].id, 'g')
  assert.deepEqual(
    teams[0].members.map((member) => member.id),
    ['a', 'b'],
  )
  assert.equal(teams[1].name, '独立同事')
  assert.deepEqual(
    teams[1].members.map((member) => member.id),
    ['c'],
  )
})

test('群聊里已删除的成员会被过滤掉', () => {
  const teams = buildTeams([alice, { ...group, memberIds: ['a', 'ghost'] }])
  assert.equal(teams.length, 1)
  assert.equal(teams[0].members.length, 1)
})

test('解析对话记录里的用户与同事消息', () => {
  const messages = parseTranscript(
    [
      { kind: 'message', id: 'u1', role: 'user', content: '先把首页改一版', timestampMs: 1000 },
      {
        kind: 'message',
        id: 'a1',
        role: 'assistant',
        content: [{ type: 'text', text: '收到，我来出方案。' }],
        timestampMs: 2000,
        agentName: '阿岚',
      },
      { kind: 'send-message', id: 's1', message: { type: 'text', content: '明天给第一版。' }, timestampMs: 3000 },
    ],
    { members: [{ id: 'a', name: '阿岚' }] },
  )
  assert.equal(messages.length, 3)
  assert.equal(messages[0].role, 'user')
  assert.equal(messages[0].text, '先把首页改一版')
  assert.equal(messages[1].name, '阿岚')
  assert.equal(messages[1].text, '收到，我来出方案。')
  assert.equal(messages[2].text, '明天给第一版。')
})

test('忽略非文本消息', () => {
  const messages = parseTranscript(
    [
      { kind: 'send-message', id: 's1', message: { type: 'image', content: 'x' }, timestampMs: 1 },
      { kind: 'send-message', id: 's2', message: { type: 'text', content: '' }, timestampMs: 2 },
    ],
    { members: [] },
  )
  assert.equal(messages.length, 0)
})
