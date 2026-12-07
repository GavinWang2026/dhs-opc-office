export const BACKUP_MAX_BYTES = 2 * 1024 * 1024

const TASK_STATUSES = new Set(['todo', 'doing', 'review', 'done'])
const MAX_ID_LENGTH = 128
const MAX_NAME_LENGTH = 80
const MAX_TITLE_LENGTH = 120
const MAX_DETAIL_LENGTH = 4000
const MAX_MINUTES_TEXT_LENGTH = 20_000
const MAX_DATE_MS = 8_640_000_000_000_000
const hasOwn = Object.prototype.hasOwnProperty
const encoder = new TextEncoder()

function backupError(message) {
  return new Error(`备份文件无效：${message}`)
}

function isRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function readString(record, key, label, options = {}) {
  const {
    required = false,
    nonEmpty = false,
    trim = false,
    defaultValue = '',
    max = MAX_ID_LENGTH,
  } = options
  const present = hasOwn.call(record, key) && record[key] !== undefined

  if (!present) {
    if (required) throw backupError(`${label}不能为空。`)
    return defaultValue
  }

  const value = record[key]
  if (typeof value !== 'string') {
    throw backupError(`${label}必须是字符串，不能是对象、数字或其他类型。`)
  }
  if (value.length > max) {
    throw backupError(`${label}不能超过 ${max} 个字符。`)
  }

  const result = trim ? value.trim() : value
  if ((required || nonEmpty) && !result.trim()) {
    throw backupError(`${label}不能为空。`)
  }
  return result
}

function normalizeTime(value, label) {
  let numeric

  if (typeof value === 'number') {
    numeric = value
  } else if (typeof value === 'string' && value.trim()) {
    const text = value.trim()
    if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) {
      numeric = Number(text)
    } else {
      numeric = Date.parse(text)
    }
  } else {
    throw backupError(`${label}不是有效时间。`)
  }

  if (!Number.isFinite(numeric) || numeric < 0) {
    throw backupError(`${label}不是有效时间。`)
  }

  // 兼容常见的 10 位秒级时间戳；很小的毫秒测试值保持原样。
  if (numeric >= 1_000_000_000 && numeric < 100_000_000_000) {
    numeric *= 1000
  }
  numeric = Math.round(numeric)

  if (!Number.isSafeInteger(numeric) || numeric > MAX_DATE_MS) {
    throw backupError(`${label}超出有效时间范围。`)
  }
  return numeric
}

function readOptionalTime(record, key, label) {
  if (!hasOwn.call(record, key) || record[key] === undefined) return undefined
  return normalizeTime(record[key], label)
}

function normalizeTask(raw, index, now) {
  const where = `第 ${index + 1} 条任务`
  if (!isRecord(raw)) throw backupError(`${where}必须是对象。`)

  const id = readString(raw, 'id', `${where}的 id`, {
    required: true,
    trim: true,
    max: MAX_ID_LENGTH,
  })
  const title = readString(raw, 'title', `${where}的 title`, {
    required: true,
    trim: true,
    max: MAX_TITLE_LENGTH,
  })
  const teamId = readString(raw, 'teamId', `${where}的 teamId`, {
    trim: true,
    max: MAX_ID_LENGTH,
  })
  const assigneeId = readString(raw, 'assigneeId', `${where}的 assigneeId`, {
    trim: true,
    max: MAX_ID_LENGTH,
  })
  const assigneeName = readString(raw, 'assigneeName', `${where}的 assigneeName`, {
    trim: true,
    defaultValue: '同事',
    max: MAX_NAME_LENGTH,
  })
  const detail = readString(raw, 'detail', `${where}的 detail`, {
    max: MAX_DETAIL_LENGTH,
  })

  let status = 'todo'
  if (hasOwn.call(raw, 'status') && raw.status !== undefined) {
    if (typeof raw.status !== 'string' || !TASK_STATUSES.has(raw.status.trim())) {
      throw backupError(`${where}的 status 非法，仅支持 todo、doing、review、done。`)
    }
    status = raw.status.trim()
  }

  let remindAt = null
  if (hasOwn.call(raw, 'remindAt') && raw.remindAt !== undefined) {
    remindAt = raw.remindAt === null
      ? null
      : normalizeTime(raw.remindAt, `${where}的 remindAt`)
  }

  let createdAt = readOptionalTime(raw, 'createdAt', `${where}的 createdAt`)
  let updatedAt = readOptionalTime(raw, 'updatedAt', `${where}的 updatedAt`)
  if (createdAt === undefined && updatedAt === undefined) {
    createdAt = now
    updatedAt = now
  } else if (createdAt === undefined) {
    createdAt = updatedAt
  } else if (updatedAt === undefined) {
    updatedAt = createdAt
  }

  const storedNonce = readString(raw, 'nonce', `${where}的 nonce`, { max: MAX_ID_LENGTH })
  // 上一版会给旧任务补 deterministic nonce，但它从未出现在对话回显里，不能用于回复归属。
  const nonce = storedNonce && storedNonce !== `opc-task-${id}` ? storedNonce : null
  const sentAt = readOptionalTime(raw, 'sentAt', `${where}的 sentAt`)

  let reminderSet = false
  if (hasOwn.call(raw, 'reminderSet') && raw.reminderSet !== undefined) {
    if (typeof raw.reminderSet !== 'boolean') {
      throw backupError(`${where}的 reminderSet 必须是布尔值。`)
    }
    reminderSet = raw.reminderSet
  }

  return {
    id,
    teamId,
    assigneeId,
    assigneeName,
    title,
    detail,
    remindAt,
    status,
    createdAt,
    updatedAt,
    reminderSet,
    nonce: nonce || null,
    ...(sentAt === undefined ? {} : { sentAt }),
  }
}

function normalizeMinute(raw, index, now) {
  const where = `第 ${index + 1} 条纪要`
  if (!isRecord(raw)) throw backupError(`${where}必须是对象。`)

  const id = readString(raw, 'id', `${where}的 id`, {
    required: true,
    trim: true,
    max: MAX_ID_LENGTH,
  })
  const teamId = readString(raw, 'teamId', `${where}的 teamId`, {
    required: true,
    trim: true,
    max: MAX_ID_LENGTH,
  })
  const text = readString(raw, 'text', `${where}的 text`, {
    required: true,
    max: MAX_MINUTES_TEXT_LENGTH,
  })

  let at = readOptionalTime(raw, 'at', `${where}的 at`)
  const createdAt = readOptionalTime(raw, 'createdAt', `${where}的 createdAt`)
  const updatedAt = readOptionalTime(raw, 'updatedAt', `${where}的 updatedAt`)

  if (at === undefined) at = createdAt ?? now

  const minute = { id, teamId, at, text }
  if (createdAt !== undefined) minute.createdAt = createdAt
  if (updatedAt !== undefined) minute.updatedAt = updatedAt

  if (hasOwn.call(raw, 'title') && raw.title !== undefined) {
    minute.title = readString(raw, 'title', `${where}的 title`, {
      trim: true,
      max: MAX_TITLE_LENGTH,
    })
  }

  return minute
}

function byteLength(value) {
  if (value === undefined || value === null) return null
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  if (ArrayBuffer.isView(value)) return value.byteLength
  if (value instanceof ArrayBuffer) return value.byteLength
  throw backupError('无法识别文件大小。')
}

function assertSize(rawBytes) {
  const size = byteLength(rawBytes)
  if (size === null) return
  if (!Number.isFinite(size) || size < 0) {
    throw backupError('文件大小无效。')
  }
  if (size > BACKUP_MAX_BYTES) {
    throw backupError(`文件过大，最大支持 ${BACKUP_MAX_BYTES / 1024 / 1024} MB。`)
  }
}

function utf8ByteLength(text) {
  return encoder.encode(text).byteLength
}

export function validateBackup(data, rawBytes) {
  assertSize(rawBytes)
  if (!isRecord(data)) throw backupError('内容必须是 JSON 对象。')

  if (data.version !== undefined && data.version !== 1) {
    throw backupError('version 不受支持，仅支持版本 1 或不带版本号的旧备份。')
  }

  const hasTasks = hasOwn.call(data, 'tasks')
  const hasMinutes = hasOwn.call(data, 'minutes')
  if (!hasTasks && !hasMinutes) {
    throw backupError('至少需要包含 tasks 或 minutes 数组。')
  }
  if (hasTasks && !Array.isArray(data.tasks)) {
    throw backupError('tasks 必须是数组。')
  }
  if (hasMinutes && !Array.isArray(data.minutes)) {
    throw backupError('minutes 必须是数组。')
  }

  const rawTasks = hasTasks ? data.tasks : []
  const rawMinutes = hasMinutes ? data.minutes : []
  const now = Date.now()
  const tasks = rawTasks.map((task, index) => normalizeTask(task, index, now))
  const minutes = rawMinutes.map((minute, index) => normalizeMinute(minute, index, now))

  return {
    tasks,
    minutes,
    counts: { tasks: tasks.length, minutes: minutes.length },
  }
}

export function safeStorageGet(storage, key, fallback = null) {
  try {
    const target = typeof storage === 'function' ? storage() : storage
    return target?.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}

export function normalizeStoredRecords(value, kind) {
  if (!Array.isArray(value)) throw backupError('存档不是数组。')
  const normalizer = kind === 'minutes' ? normalizeMinute : normalizeTask
  const now = Date.now()
  const records = []
  const invalid = []
  value.forEach((raw, index) => {
    try {
      records.push(normalizer(raw, index, now))
    } catch (error) {
      invalid.push({ index, error: error.message })
    }
  })
  return { records, invalid }
}

export function parseBackupText(text, bytes) {
  if (typeof text !== 'string') {
    throw backupError('内容必须是 JSON 文本。')
  }

  assertSize(bytes)
  const actualBytes = utf8ByteLength(text)
  assertSize(actualBytes)

  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('备份文件不是有效的 JSON，请检查文件是否完整。')
  }

  return validateBackup(data, actualBytes)
}

function assertExistingArray(value, label) {
  if (!Array.isArray(value)) {
    throw new Error(`现有${label}数据格式不正确，无法合并备份。`)
  }
  return value
}

function importedRecords(imported) {
  if (!isRecord(imported)) {
    throw new Error('导入数据格式不正确，无法合并备份。')
  }

  const hasTasks = imported.tasks !== undefined
  const hasMinutes = imported.minutes !== undefined
  if (!hasTasks && !hasMinutes) {
    throw new Error('导入数据中没有可合并的 tasks 或 minutes 数组。')
  }

  const tasks = hasTasks ? imported.tasks : []
  const minutes = hasMinutes ? imported.minutes : []
  if (!Array.isArray(tasks) || !Array.isArray(minutes)) {
    throw new Error('导入的 tasks 和 minutes 必须是数组。')
  }
  return { tasks, minutes }
}

function assertMergeId(record, source, label, index) {
  if (!record || typeof record !== 'object' || Array.isArray(record)
    || typeof record.id !== 'string' || !record.id.trim()) {
    throw new Error(`${source}${label}第 ${index + 1} 条缺少有效 id，无法合并。`)
  }
}

export function mergeBackup(existingTasks = [], existingMinutes = [], imported) {
  const currentTasks = assertExistingArray(existingTasks, '任务')
  const currentMinutes = assertExistingArray(existingMinutes, '纪要')
  const { tasks: importedTasks, minutes: importedMinutes } = importedRecords(imported)

  const taskMap = new Map()
  currentTasks.forEach((task, index) => {
    assertMergeId(task, '现有', '任务', index)
    taskMap.set(task.id, task)
  })

  const minuteMap = new Map()
  currentMinutes.forEach((minute, index) => {
    assertMergeId(minute, '现有', '纪要', index)
    minuteMap.set(minute.id, minute)
  })

  let addedTasks = 0
  let updatedTasks = 0
  importedTasks.forEach((task, index) => {
    assertMergeId(task, '导入的', '任务', index)
    if (taskMap.has(task.id)) updatedTasks += 1
    else addedTasks += 1
    taskMap.set(task.id, task)
  })

  let addedMinutes = 0
  let updatedMinutes = 0
  importedMinutes.forEach((minute, index) => {
    assertMergeId(minute, '导入的', '纪要', index)
    if (minuteMap.has(minute.id)) updatedMinutes += 1
    else addedMinutes += 1
    minuteMap.set(minute.id, minute)
  })

  return {
    tasks: [...taskMap.values()],
    minutes: [...minuteMap.values()],
    addedTasks,
    updatedTasks,
    addedMinutes,
    updatedMinutes,
  }
}
