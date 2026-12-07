import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BACKUP_MAX_BYTES,
  validateBackup,
  parseBackupText,
  mergeBackup,
  normalizeStoredRecords,
  safeStorageGet,
} from '../src/core/backup.js'

const now = Date.parse('2026-12-07T10:00:00.000Z')

function task(overrides = {}) {
  return {
    id: 'task-1',
    teamId: 'team-1',
    assigneeId: 'agent-1',
    assigneeName: '小助',
    title: '完成备份',
    detail: '只允许写入两个新文件',
    remindAt: null,
    status: 'doing',
    createdAt: now,
    updatedAt: now,
    reminderSet: false,
    ...overrides,
  }
}

function minute(overrides = {}) {
  return {
    id: 'min-1',
    teamId: 'team-1',
    at: now,
    text: '结论：完成备份模块。\n待办：补充测试。',
    ...overrides,
  }
}

test('BACKUP_MAX_BYTES 为 2MB', () => {
  assert.equal(BACKUP_MAX_BYTES, 2 * 1024 * 1024)
})

test('校验并规范化完整 v1 备份，兼容 at 与 ISO 时间', () => {
  const data = {
    version: 1,
    tasks: [task({
      remindAt: '2026-12-08T01:00:00.000Z',
      createdAt: '2026-12-07T09:00:00.000Z',
      updatedAt: '2026-12-07T10:00:00.000Z',
      reminderSet: true,
    })],
    minutes: [minute({
      at: undefined,
      createdAt: '2026-12-07T09:30:00.000Z',
    })],
  }

  const result = validateBackup(data)
  assert.equal(result.counts.tasks, 1)
  assert.equal(result.counts.minutes, 1)
  assert.equal(result.tasks[0].createdAt, Date.parse('2026-12-07T09:00:00.000Z'))
  assert.equal(result.tasks[0].remindAt, Date.parse('2026-12-08T01:00:00.000Z'))
  assert.equal(result.tasks[0].reminderSet, true)
  assert.equal(result.minutes[0].at, Date.parse('2026-12-07T09:30:00.000Z'))
  assert.equal(result.minutes[0].createdAt, Date.parse('2026-12-07T09:30:00.000Z'))
})

test('宽容旧版本和缺失可选字段，至少允许一个数组', () => {
  const tasksOnly = validateBackup({ tasks: [{ id: 'old-1', title: '旧任务' }] })
  assert.equal(tasksOnly.minutes.length, 0)
  assert.equal(tasksOnly.tasks[0].status, 'todo')
  assert.equal(tasksOnly.tasks[0].assigneeName, '同事')
  assert.equal(tasksOnly.tasks[0].detail, '')
  assert.equal(tasksOnly.tasks[0].remindAt, null)
  assert.equal(tasksOnly.tasks[0].reminderSet, false)
  assert.ok(tasksOnly.tasks[0].createdAt > 0)
  assert.equal(tasksOnly.tasks[0].updatedAt, tasksOnly.tasks[0].createdAt)

  const minutesOnly = validateBackup({
    minutes: [{ id: 'old-min', teamId: 'team-old', text: '旧纪要' }],
  })
  assert.equal(minutesOnly.tasks.length, 0)
  assert.ok(minutesOnly.minutes[0].at > 0)
})

test('拒绝非对象、空备份、错误数组和不支持的版本', () => {
  for (const value of [null, [], 'text', 42]) {
    assert.throws(() => validateBackup(value), /备份文件无效/)
  }
  assert.throws(() => validateBackup({ version: 1 }), /至少需要包含/)
  assert.throws(() => validateBackup({ tasks: {} }), /tasks 必须是数组/)
  assert.throws(() => validateBackup({ minutes: null }), /minutes 必须是数组/)
  assert.throws(() => validateBackup({ version: 2, tasks: [] }), /version/)
})

test('parseBackupText 解析合法 JSON，并报告损坏 JSON', () => {
  const result = parseBackupText(JSON.stringify({ tasks: [task()] }))
  assert.equal(result.tasks[0].id, 'task-1')
  assert.throws(() => parseBackupText('{not json'), /不是有效的 JSON/)
  assert.throws(() => parseBackupText('null'), /必须是 JSON 对象/)
})

test('拒绝超过 2MB 的备份（按声明大小和实际 UTF-8 大小）', () => {
  assert.throws(
    () => validateBackup({ tasks: [] }, BACKUP_MAX_BYTES + 1),
    /文件过大/,
  )
  const oversized = `{"tasks":[],"padding":"${'x'.repeat(BACKUP_MAX_BYTES)}"}`
  assert.throws(() => parseBackupText(oversized), /文件过大/)
})

test('拒绝无效任务 id、title、对象注入和超长字段', () => {
  assert.throws(() => validateBackup({ tasks: [task({ id: '' })] }), /id不能为空/)
  assert.throws(() => validateBackup({ tasks: [task({ id: { value: 'x' } })] }), /id必须是字符串/)
  assert.throws(() => validateBackup({ tasks: [task({ title: '   ' })] }), /title不能为空/)
  assert.throws(() => validateBackup({ tasks: [task({ title: { toString: () => 'x' } })] }), /title必须是字符串/)
  assert.throws(() => validateBackup({ tasks: [task({ title: 'x'.repeat(121) })] }), /title不能超过 120/)
  assert.throws(() => validateBackup({ tasks: [task({ detail: 'x'.repeat(4001) })] }), /detail不能超过 4000/)
})

test('拒绝非法 status、时间和 reminderSet，且不因坏记录丢弃其他记录', () => {
  assert.throws(() => validateBackup({ tasks: [task({ status: 'blocked' })] }), /status 非法/)
  assert.throws(() => validateBackup({ tasks: [task({ status: { value: 'done' } })] }), /status 非法/)
  assert.throws(() => validateBackup({ tasks: [task({ createdAt: 'not-a-date' })] }), /createdAt不是有效时间/)
  assert.throws(() => validateBackup({ tasks: [task({ remindAt: -1 })] }), /remindAt不是有效时间/)
  assert.throws(() => validateBackup({ tasks: [task({ updatedAt: {} })] }), /updatedAt不是有效时间/)
  assert.throws(() => validateBackup({ tasks: [task({ reminderSet: 'yes' })] }), /reminderSet 必须是布尔值/)
  assert.throws(
    () => validateBackup({ tasks: [task(), task({ id: 'bad', title: '' })] }),
    /第 2 条任务/,
  )
})

test('拒绝非法 minutes，并兼容 createdAt 旧字段', () => {
  assert.throws(() => validateBackup({ minutes: [minute({ id: '' })] }), /id不能为空/)
  assert.throws(() => validateBackup({ minutes: [minute({ teamId: null })] }), /teamId必须是字符串/)
  assert.throws(() => validateBackup({ minutes: [minute({ text: { value: '纪要' } })] }), /text必须是字符串/)
  assert.throws(() => validateBackup({ minutes: [minute({ at: 'invalid' })] }), /at不是有效时间/)
  assert.throws(
    () => validateBackup({ minutes: [minute(), minute({ id: 'bad', teamId: 'team-1', text: '' })] }),
    /第 2 条纪要/,
  )

  const oldMinute = validateBackup({
    minutes: [{ id: 'min-old', teamId: 'team-1', text: '旧结构', createdAt: now }],
  }).minutes[0]
  assert.equal(oldMinute.at, now)
  assert.equal(oldMinute.createdAt, now)
})

test('mergeBackup 按 id 新增和覆盖，保留未导入数据及顺序', () => {
  const existingTasks = [task(), task({ id: 'task-2', title: '保留任务' })]
  const existingMinutes = [minute()]
  const imported = {
    tasks: [
      task({ title: '已覆盖任务', status: 'done', updatedAt: now + 1000 }),
      task({ id: 'task-3', title: '新增任务' }),
    ],
    minutes: [
      minute({ text: '已覆盖纪要' }),
      minute({ id: 'min-2', text: '新增纪要' }),
    ],
  }

  const result = mergeBackup(existingTasks, existingMinutes, imported)
  assert.deepEqual(result.tasks.map((item) => item.id), ['task-1', 'task-2', 'task-3'])
  assert.equal(result.tasks[0].title, '已覆盖任务')
  assert.equal(result.tasks[0].status, 'done')
  assert.equal(result.tasks[1].title, '保留任务')
  assert.deepEqual(result.minutes.map((item) => item.id), ['min-1', 'min-2'])
  assert.equal(result.minutes[0].text, '已覆盖纪要')
  assert.deepEqual(
    {
      addedTasks: result.addedTasks,
      updatedTasks: result.updatedTasks,
      addedMinutes: result.addedMinutes,
      updatedMinutes: result.updatedMinutes,
    },
    { addedTasks: 1, updatedTasks: 1, addedMinutes: 1, updatedMinutes: 1 },
  )
  assert.equal(existingTasks[0].title, '完成备份')
})

test('设置存储读取被拒绝时使用安全默认值', () => {
  const blocked = { getItem() { throw new Error('SecurityError') } }
  assert.equal(safeStorageGet(blocked, 'opc:light', 'auto'), 'auto')
  assert.equal(safeStorageGet(() => { throw new Error('SecurityError') }, 'opc:light', 'auto'), 'auto')
  assert.equal(safeStorageGet(null, 'opc:light', 'auto'), 'auto')
  assert.equal(safeStorageGet({ getItem: () => 'night' }, 'opc:light', 'auto'), 'night')
})

test('启动存档逐条隔离 null 和错误字段，保留合法记录', () => {
  const result = normalizeStoredRecords([
    null,
    task({ id: 'good' }),
    { id: 'bad-status', title: '坏状态', status: 'unknown' },
    { id: 'bad-time', title: '坏时间', createdAt: 'not-a-date' },
  ], 'tasks')
  assert.deepEqual(result.records.map((item) => item.id), ['good'])
  assert.equal(result.records[0].nonce, null)
  const legacy = normalizeStoredRecords([task({ id: 'legacy', nonce: 'opc-task-legacy' })], 'tasks')
  assert.equal(legacy.records[0].nonce, null)
  const real = normalizeStoredRecords([task({ id: 'new', nonce: 'opc-task-1700-real' })], 'tasks')
  assert.equal(real.records[0].nonce, 'opc-task-1700-real')
  assert.equal(result.invalid.length, 3)
  assert.match(result.invalid[0].error, /必须是对象/)
  assert.throws(() => normalizeStoredRecords(null, 'tasks'), /存档不是数组/)

  const minutes = normalizeStoredRecords([
    { id: 'm1', teamId: 'g', text: '合法纪要', at: now },
    { id: 'm2', teamId: 'g' },
  ], 'minutes')
  assert.deepEqual(minutes.records.map((item) => item.id), ['m1'])
  assert.equal(minutes.invalid.length, 1)
})

test('mergeBackup 接受 validateBackup 的结果并支持只导入一类数据', () => {
  const imported = validateBackup({ tasks: [task({ id: 'new-task' })] })
  const result = mergeBackup([], [], imported)
  assert.equal(result.addedTasks, 1)
  assert.equal(result.addedMinutes, 0)
  assert.deepEqual(result.minutes, [])
  assert.throws(() => mergeBackup([], [], {}), /没有可合并/)
  assert.throws(() => mergeBackup([{}], [], imported), /现有任务.*有效 id/)
})
