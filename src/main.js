import './styles.css'
import { Office } from './office/office.js'
import { Gateway, buildTeams, parseTranscript } from './core/gateway.js'
import {
  listArtifacts,
  previewArtifact,
  openArtifact,
  artifactRawUrl,
  formatBytes,
  formatArtifactTime,
} from './core/artifacts.js'
import {
  normalizeProfileDraft,
  groupMemberIds,
  removedMemberIds,
  taskReplyState,
  retryTaskNonce,
  cleanupDeletedAgent,
} from './core/team.js'
import { parseBackupText, mergeBackup, normalizeStoredRecords, safeStorageGet } from './core/backup.js'
import { DEMO_TEAM, seedConversation, demoReplies } from './core/demo.js'
import { Sfx } from './core/audio.js'

const $ = (selector) => document.querySelector(selector)

const els = {
  stage: $('#stage'),
  bubbles: $('#bubbleLayer'),
  floorTabs: $('#floorTabs'),
  connBadge: $('#connBadge'),
  roster: $('#roster'),
  rosterSub: $('#rosterSub'),
  rosterCount: $('#rosterCount'),
  rosterList: $('#rosterList'),
  chatDock: $('#chatDock'),
  chatTargetName: $('#chatTargetName'),
  chatTargetSub: $('#chatTargetSub'),
  chatLog: $('#chatLog'),
  chatInput: $('#chatInput'),
  sendBtn: $('#sendBtn'),
  chatToggle: $('#chatToggle'),
  hint: $('#hint'),
  banner: $('#banner'),
  bannerText: $('#bannerText'),
  endMeeting: $('#endMeeting'),
  modalRoot: $('#modalRoot'),
  toastRoot: $('#toastRoot'),
  fade: $('#fade'),
  start: $('#start'),
  startStatus: $('#startStatus'),
  startLive: $('#startLive'),
  startCreate: $('#startCreate'),
  startDemo: $('#startDemo'),
  gatewayUrl: $('#gatewayUrl'),
  btnOverview: $('#btnOverview'),
  btnHelp: $('#btnHelp'),
  btnSound: $('#btnSound'),
  btnLight: $('#btnLight'),
  btnPhoto: $('#btnPhoto'),
  btnArtifacts: $('#btnArtifacts'),
  artifactCount: $('#artifactCount'),
  photoBar: $('#photoBar'),
  photoSave: $('#photoSave'),
  photoExit: $('#photoExit'),
  joystick: $('#joystick'),
}

const sfx = new Sfx()

const AVATAR_COLORS = ['#5b8cff', '#63c6a5', '#ee7b63', '#b08cff', '#f2b44c', '#64b6e8', '#e87fae', '#7d8fa8']

const EMPTY_TEAM = {
  id: 'empty:office',
  name: '待组建办公室',
  members: [],
  isGroup: false,
  virtual: true,
}

const OPC_ROLES = [
  {
    key: 'lead',
    label: '主理人',
    name: '阿岚',
    title: '主理人 · 统筹节奏与拍板',
    brief: '拆目标、定优先级，在群里把讨论收口成结论。',
  },
  {
    key: 'product',
    label: '产品',
    name: '林一',
    title: '产品 · 需求与验收',
    brief: '把需求写清楚，给出范围、优先级和验收标准。',
  },
  {
    key: 'engineer',
    label: '工程',
    name: '小野',
    title: '工程 · 实现与质量',
    brief: '给技术方案、写实现，自测通过后再交付。',
  },
  {
    key: 'design',
    label: '设计',
    name: '米娅',
    title: '设计 · 体验与视觉',
    brief: '做界面与交互，保证信息层级和视觉一致。',
  },
  {
    key: 'growth',
    label: '增长',
    name: '老周',
    title: '增长 · 渠道与复盘',
    brief: '想选题、铺渠道，按数据复盘下一步。',
  },
]

const state = {
  mode: null,
  gateway: new Gateway('/gw'),
  teams: [],
  teamIndex: 0,
  conversations: new Map(),
  loaded: new Set(),
  conversationLoads: new Map(),
  targets: new Map(),
  typing: new Set(),
  typingMembers: new Set(),
  pollers: new Map(),
  baselines: new Map(),
  meeting: false,
  booted: false,
  switching: false,
  gatewayOk: false,
  creatingTeam: false,
  agentCount: 0,
  tasks: [],
  minutes: [],
  meetingStart: 0,
  light: 'auto',
  photo: false,
  office: null,
  conversationEpoch: 0,
  taskWatchers: new Map(),
  stopTaskWatcher,
  modalReturnFocus: null,
  lastFocusedMemberId: null,
}

/* ---------------- 基础工具 ---------------- */

function currentTeam() {
  return state.teams[state.teamIndex] || null
}

function memberOf(team, id) {
  return team?.members.find((m) => m.id === id) || null
}

function conversationKey(team = currentTeam()) {
  if (!team) return null
  const target = state.targets.get(team.id)
  if (target) return target
  if (team.isGroup) return team.id
  return team.members[0]?.id || team.id
}

function sendTargetId(team = currentTeam()) {
  if (!team) return null
  const target = state.targets.get(team.id)
  if (target) return target
  if (team.isGroup) return team.id
  return team.members[0]?.id || null
}

function chatTitle(team = currentTeam()) {
  if (!team) return { name: 'DHS OPC Office', sub: '' }
  const target = memberOf(team, state.targets.get(team.id))
  if (target) return { name: target.name, sub: `${target.role || 'AI 同事'} · 私聊` }
  if (team.isGroup) return { name: team.name, sub: `群聊 · ${team.members.length} 位同事都在` }
  return { name: team.name, sub: '选择一位同事开始私聊' }
}

function teamForConversation(team, key) {
  if (!team || key === team.id) return team
  const member = memberOf(team, key)
  return member ? { ...team, members: [member] } : team
}

function colorOf(member, index = 0) {
  if (member?.color && /^#|^rgb/.test(member.color)) return member.color
  return AVATAR_COLORS[index % AVATAR_COLORS.length]
}

function initialOf(name) {
  return (name || '?').trim().slice(0, 1).toUpperCase()
}

function timeText(ts) {
  const d = new Date(ts || Date.now())
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

function toast(text, duration = 2600) {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = text
  els.toastRoot.appendChild(el)
  setTimeout(() => {
    el.style.opacity = '0'
    el.style.transition = 'opacity 0.25s ease'
    setTimeout(() => el.remove(), 280)
  }, duration)
}

function setBadge(kind, text) {
  els.connBadge.className = `conn-badge ${kind}`
  els.connBadge.innerHTML = `<i></i>${text}`
}

/* ---------------- 启动与模式 ---------------- */

async function detectGateway() {
  const status = els.startStatus
  status.className = 'start-status'
  status.innerHTML = '<i></i><span>正在检测本地 DeepSeek Bot…</span>'
  els.startLive.disabled = true
  els.startCreate.disabled = true
  try {
    const health = await state.gateway.health()
    const agents = await state.gateway.listAgents()
    const people = (agents || []).filter((a) => a && !a.isGroup)
    state.agentCount = people.length
    state.gatewayOk = true
    status.className = 'start-status ok'
    els.startLive.disabled = false
    els.startCreate.disabled = false
    if (people.length === 0) {
      status.innerHTML = '<i></i><span>网关在线 · 还没有 AI 同事，可以直接一键组建</span>'
    } else {
      status.innerHTML = `<i></i><span>已连接本地 DS-Bot 网关 · ${people.length} 位 AI 同事</span>`
    }
    void health
  } catch {
    state.gatewayOk = false
    status.className = 'start-status bad'
    status.innerHTML = '<i></i><span>未检测到本地网关，可先进入演示办公室</span>'
    els.startLive.disabled = true
    els.startCreate.disabled = true
  }
}

async function boot(mode) {
  if (state.booted) return
  state.mode = mode
  if (mode === 'demo') {
    state.teams = [DEMO_TEAM]
    state.conversations.set(DEMO_TEAM.id, seedConversation())
    state.loaded.add(DEMO_TEAM.id)
    setBadge('demo', '演示模式')
  } else {
    setBadge('live', '连接中')
    try {
      const agents = await state.gateway.listAgents()
      const teams = buildTeams(agents)
      const peopleCount = teams.reduce((n, t) => n + t.members.length, 0)
      state.teams = teams.length ? teams : [EMPTY_TEAM]
      state.gatewayOk = true
      setBadge('live', peopleCount > 0 ? `已连接 DS-Bot · ${peopleCount} 位同事` : '已连接 DS-Bot · 待组建')
      if (!teams.length) {
        setTimeout(() => toast('办公室还是空的，点「组建」创建你的 OPC 团队'), 600)
      }
    } catch (error) {
      toast(`连接失败：${error.message}`)
      state.mode = 'demo'
      state.teams = [DEMO_TEAM]
      state.conversations.set(DEMO_TEAM.id, seedConversation())
      state.loaded.add(DEMO_TEAM.id)
      setBadge('demo', '演示模式')
    }
  }

  state.booted = true
  els.start.classList.add('hidden')
  state.office = new Office(els.stage, els.bubbles, {
    onHint: showHint,
    onMemberInteract: openDM,
    onMeetingChange: handleMeetingChange,
    onElevator: openElevator,
    onBoard: openBoard,
    onToast: (text) => toast(text),
    onCoffee: () => sfx.coffee(),
    onEscape: () => closeModal(),
    onOverviewChange: (on) => els.btnOverview.classList.toggle('active', on),
  })

  applyLight(state.light)
  updateSoundLabel()
  if (state.mode === 'live') startHealthWatch()
  selectTeam(0, { welcome: true })
  renderAll()
  if (state.mode === 'live') resumeTaskWatchers()
}

function resumeTaskWatchers() {
  const agents = new Map(state.teams.flatMap((team) => team.members.map((member) => [member.id, member])))
  for (const task of state.tasks) {
    if (task.status !== 'doing' || task.dispatchPending || state.taskWatchers.has(task.id)) continue
    const member = agents.get(task.assigneeId)
    if (!member) continue
    const team = state.teams.find((floor) => floor.members.some((item) => item.id === task.assigneeId))
    if (team) watchTaskReply(task, team)
  }
}

function startHealthWatch() {
  if (state.healthTimer) clearInterval(state.healthTimer)
  state.healthTimer = null
  if (state.mode !== 'live') return
  let down = false
  state.healthTimer = setInterval(async () => {
    if (state.mode !== 'live') return
    try {
      await state.gateway.health(2500)
      state.gatewayOk = true
      if (down) {
        down = false
        setBadge('live', '网关已恢复')
        toast('本地网关已恢复')
      }
    } catch {
      state.gatewayOk = false
      if (!down) {
        down = true
        setBadge('offline', '网关断开，重连中')
        toast('本地网关断开，正在重试')
      }
    }
  }, 20_000)
}

function selectTeam(index, { welcome = false } = {}) {
  const team = state.teams[index]
  if (!team) return
  state.conversationEpoch += 1
  for (const key of [...state.pollers.keys()]) stopPolling(key)
  state.typing.clear()
  state.typingMembers.clear()
  state.teamIndex = index
  if (!team.isGroup && !state.targets.get(team.id) && team.members[0]) {
    state.targets.set(team.id, team.members[0].id)
  }
  state.meeting = false
  els.banner.classList.remove('visible')
  state.office.setTeam(team)
  renderAll()
  updateBoardNote(team)
  state.loaded.delete(conversationKey(team))
  ensureConversation()
  if (welcome) {
    const intro =
      team.members.length === 0
        ? '办公室还是空的。点左下角「组建」，一次创建主理人、产品、工程等 AI 同事和群聊。'
        : team.isGroup
          ? '办公室已就绪。点击地面走动，靠近同事按 E 聊天，右侧可以直接开会。'
          : '当前是单人办公室：点击左侧同事或直接发消息开始私聊。'
    pushMessage(conversationKey(team), { role: 'system', id: `sys-${Date.now()}`, text: intro, ts: Date.now() })
    if (state.mode === 'demo') {
      pushMessage(conversationKey(team), {
        role: 'system',
        id: `demo-note-${Date.now()}`,
        text: '演示模式：回复来自本地脚本。「去会议室」「散会」「喝咖啡」这类场景指令会真的执行；要让同事真的干活，请在启动页接入本地团队。',
        ts: Date.now(),
      })
    }
    toast(team.members.length === 0 ? '办公室还没有同事' : team.isGroup ? `已进入「${team.name}」` : '已进入你的 OPC 办公室')
  }
}

/* ---------------- 渲染 ---------------- */

function renderAll() {
  renderFloors()
  renderRoster()
  renderChat()
  renderChatHeader()
}

function renderFloors() {
  els.floorTabs.innerHTML = ''
  state.teams.forEach((team, index) => {
    const btn = document.createElement('button')
    btn.className = `floor-tab${index === state.teamIndex ? ' active' : ''}`
    btn.innerHTML = `<i>F${index + 1}</i><span></span>`
    btn.querySelector('span').textContent = team.name
    btn.title = team.isGroup ? `群聊楼层 · ${team.members.length} 位同事` : '单人办公室'
    btn.addEventListener('click', () => switchFloor(index))
    els.floorTabs.appendChild(btn)
  })
}

function renderRoster() {
  const team = currentTeam()
  if (!team) return
  els.rosterSub.textContent = team.isGroup ? `${team.name} · 群聊` : `${team.name} · 单人办公室`
  els.rosterCount.textContent = String(team.members.length)
  els.rosterList.innerHTML = ''
  const activeId = state.targets.get(team.id)

  if (team.members.length === 0) {
    const empty = document.createElement('button')
    empty.className = 'roster-empty'
    empty.innerHTML = '<strong>这一天，从组建团队开始</strong><span>创建 AI 同事和群聊，办公室会立刻热闹起来</span>'
    empty.addEventListener('click', openCreateTeam)
    els.rosterList.appendChild(empty)
    return
  }

  team.members.forEach((member, index) => {
    const card = document.createElement('button')
    card.className = `member-card${activeId === member.id ? ' active' : ''}`
    const avatar = document.createElement('span')
    avatar.className = 'avatar'
    avatar.style.background = `linear-gradient(145deg, ${colorOf(member, index)}, ${colorOf(member, index)}aa)`
    avatar.textContent = initialOf(member.name)

    const meta = document.createElement('span')
    meta.className = 'member-meta'
    const name = document.createElement('span')
    name.className = 'member-name'
    name.textContent = member.name
    const dot = document.createElement('span')
    dot.className = `status-dot${state.typingMembers.has(member.id) ? ' typing' : ''}`
    name.appendChild(dot)
    const role = document.createElement('span')
    role.className = 'member-role'
    role.textContent = member.role || 'AI 同事'
    meta.append(name, role)
    const status = openTaskStatus(member.id)
    if (status) {
      const tag = document.createElement('span')
      tag.className = `member-task ${status}`
      tag.textContent = TASK_LABELS[status]
      meta.appendChild(tag)
    }
    card.append(avatar, meta)
    card.addEventListener('click', () => openDM(member.id))
    els.rosterList.appendChild(card)
  })
  renderTaskBadges()
}

function renderChatHeader() {
  const { name, sub } = chatTitle()
  els.chatTargetName.textContent = name
  els.chatTargetSub.textContent = sub
  const team = currentTeam()
  const existing = els.chatDock.querySelector('.back-group')
  const inDM = team?.isGroup && state.targets.get(team.id)
  if (inDM && !existing) {
    const btn = document.createElement('button')
    btn.className = 'chat-collapse back-group'
    btn.textContent = '回到群聊'
    btn.style.marginRight = '6px'
    btn.addEventListener('click', () => {
      state.targets.set(team.id, null)
      state.loaded.delete(team.id)
      renderRoster()
      renderChatHeader()
      ensureConversation()
      renderChat()
    })
    els.chatDock.querySelector('.chat-head').insertBefore(btn, els.chatToggle)
  } else if (!inDM && existing) {
    existing.remove()
  }

  const existingFollow = els.chatDock.querySelector('.follow-cam')
  if (inDM && !existingFollow) {
    const btn = document.createElement('button')
    btn.className = 'chat-collapse follow-cam'
    btn.textContent = '跟随'
    btn.title = '镜头跟随这位同事'
    btn.addEventListener('click', () => {
      const id = state.targets.get(team.id)
      const on = state.office?.followMember(id)
      btn.textContent = on ? '跟随中' : '跟随'
      btn.classList.toggle('active', Boolean(on))
    })
    els.chatDock.querySelector('.chat-head').insertBefore(btn, els.chatToggle)
  } else if (!inDM && existingFollow) {
    existingFollow.remove()
  }
}

function renderChat() {
  const team = currentTeam()
  const key = conversationKey(team)
  const messages = state.conversations.get(key) || []
  els.chatLog.innerHTML = ''

  if (messages.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'system-msg'
    empty.textContent = team?.isGroup ? '还没有消息，说点什么开始今天的工作。' : '私聊已就绪，发条消息试试。'
    els.chatLog.appendChild(empty)
  }

  for (const message of messages) {
    if (message.role === 'system') {
      const sys = document.createElement('div')
      sys.className = 'system-msg'
      sys.textContent = message.text
      els.chatLog.appendChild(sys)
      continue
    }
    els.chatLog.appendChild(buildMessageEl(message, team))
  }

  if (state.typing.has(key)) {
    const typing = document.createElement('div')
    typing.className = 'msg typing-msg'
    const avatar = document.createElement('span')
    avatar.className = 'avatar'
    const target = memberOf(team, state.targets.get(team?.id)) || team?.members[0]
    avatar.style.background = 'linear-gradient(145deg, #3b4f78, #2a3854)'
    avatar.textContent = initialOf(target?.name)
    const body = document.createElement('div')
    body.className = 'msg-body'
    const meta = document.createElement('div')
    meta.className = 'msg-meta'
    meta.textContent = target?.name || '同事'
    const text = document.createElement('div')
    text.className = 'msg-text'
    text.innerHTML = '正在思考<span class="typing-dots"><i></i><i></i><i></i></span>'
    body.append(meta, text)
    typing.append(avatar, body)
    els.chatLog.appendChild(typing)
  }

  els.chatLog.scrollTop = els.chatLog.scrollHeight
}

function buildMessageEl(message, team) {
  const wrap = document.createElement('div')
  wrap.className = `msg ${message.role === 'user' ? 'user' : ''}`
  const member = message.memberId ? memberOf(team, message.memberId) : null
  const index = team?.members.findIndex((m) => m.id === message.memberId) ?? 0
  const avatar = document.createElement('span')
  avatar.className = 'avatar'
  if (message.role === 'user') {
    avatar.style.background = 'linear-gradient(145deg, #6c97ff, #3f62c6)'
    avatar.textContent = '你'
  } else {
    avatar.style.background = `linear-gradient(145deg, ${colorOf(member, index)}, ${colorOf(member, index)}aa)`
    avatar.textContent = initialOf(message.name)
  }

  const body = document.createElement('div')
  body.className = 'msg-body'
  const meta = document.createElement('div')
  meta.className = 'msg-meta'
  const name = document.createElement('span')
  name.textContent = message.role === 'user' ? '你' : message.name || member?.name || '同事'
  const time = document.createElement('span')
  time.textContent = timeText(message.ts)
  meta.append(name, time)
  const text = document.createElement('div')
  text.className = 'msg-text'
  text.textContent = message.text
  body.append(meta, text)
  if (message.pending) {
    const status = document.createElement('span')
    status.className = 'msg-delivery'
    status.textContent = '发送中…'
    body.appendChild(status)
  } else if (message.error) {
    const delivery = document.createElement('div')
    delivery.className = 'msg-delivery failed'
    const status = document.createElement('span')
    status.textContent = `未发送：${message.errorText || '网关无响应'}`
    const retry = document.createElement('button')
    retry.className = 'text-btn'
    retry.textContent = '重试'
    retry.addEventListener('click', () => void retryChatMessage(message))
    delivery.append(status, retry)
    body.appendChild(delivery)
  }
  wrap.append(avatar, body)
  return wrap
}

function showHint(hint) {
  if (!hint) {
    els.hint.classList.remove('visible')
    return
  }
  els.hint.innerHTML = '<kbd>E</kbd><span></span>'
  els.hint.querySelector('span').textContent = hint.label
  els.hint.classList.add('visible')
}

/* ---------------- 会话 ---------------- */

function pushMessage(key, message, { render = true } = {}) {
  const list = state.conversations.get(key) || []
  list.push(message)
  state.conversations.set(key, list)
  if (render && key === conversationKey()) renderChat()
}

async function ensureConversation(key = conversationKey(), teamOverride = null) {
  const team = teamOverride || currentTeam()
  if (!team || !key || state.loaded.has(key)) return
  const pendingLoad = state.conversationLoads.get(key)
  if (pendingLoad) return pendingLoad
  if (state.mode === 'demo') {
    state.loaded.add(key)
    if (!state.conversations.has(key)) state.conversations.set(key, [])
    if (key !== team.id) {
      const member = memberOf(team, key)
      const exists = (state.conversations.get(key) || []).some((m) => m.id === `sys-${key}`)
      if (!exists) {
        pushMessage(key, {
          role: 'system',
          id: `sys-${key}`,
          text: `你正在和 ${member?.name || '同事'} 私聊，群聊里的工作不会中断。`,
          ts: Date.now(),
        })
      }
    }
    renderChat()
    return
  }

  const load = (async () => {
    try {
      const entries = await state.gateway.getTranscript(key)
      if (state.conversationLoads.get(key) !== load) return
      const remote = parseTranscript(entries, teamForConversation(team, key))
      mergeRemote(key, remote)
      state.loaded.add(key)
    } catch (error) {
      if (state.conversationLoads.get(key) !== load) return
      state.loaded.delete(key)
      pushMessage(key, {
        role: 'system',
        id: `err-${Date.now()}`,
        text: `读取对话失败：${error.message}`,
        ts: Date.now(),
      })
    } finally {
      if (state.conversationLoads.get(key) === load) state.conversationLoads.delete(key)
    }
  })()
  state.conversationLoads.set(key, load)
  return load
}

async function sendMessage() {
  const input = els.chatInput
  const text = input.value.trim()
  if (!text || !state.booted) return
  const team = currentTeam()
  const targetId = sendTargetId(team)
  const key = conversationKey(team)
  if (!targetId) {
    toast('先选择一位同事')
    return
  }
  input.value = ''
  autoGrow()
  els.sendBtn.disabled = true
  setTimeout(() => { els.sendBtn.disabled = false }, 400)

  const epoch = state.conversationEpoch
  const nonce = `opc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const localMessage = {
    id: `local-${nonce}`,
    role: 'user',
    name: '你',
    text,
    ts: Date.now(),
    local: true,
    pending: state.mode === 'live',
    nonce,
    chatKey: key,
  }
  pushMessage(key, localMessage)
  sfx.keyboard()

  const action = detectOfficeAction(text)
  let acted = false
  if (action) {
    const result = runOfficeAction(action, team, targetId)
    if (result) {
      acted = true
      const member = memberOf(team, targetId)
      if (state.mode === 'demo') {
        setTimeout(() => {
          pushMessage(conversationKey(team), {
            id: `act-${Date.now()}`,
            role: 'assistant',
            memberId: targetId,
            name: member?.name || '同事',
            text: result.text,
            ts: Date.now(),
          })
          state.office?.bubble(targetId, result.text)
          sfx.reply()
        }, 650)
        return
      }
      toast(result.text)
      pushMessage(conversationKey(team), {
        role: 'system',
        id: `act-${Date.now()}`,
        text: `已按你的指令执行：${result.text}`,
        ts: Date.now(),
      })
    }
  }

  if (state.mode === 'demo') {
    demoRespond(text, key, team)
    return
  }

  const isSameConversation = () => (
    state.conversationEpoch === epoch
    && conversationKey() === key
    && sendTargetId() === targetId
  )
  const markSent = () => {
    localMessage.pending = false
    localMessage.error = false
    if (isSameConversation()) renderChat()
  }
  const markFailed = (error) => {
    localMessage.pending = false
    localMessage.error = true
    localMessage.errorText = error.message
    if (isSameConversation()) renderChat()
  }

  if (acted) {
    try {
      await state.gateway.sendPrompt(targetId, text, nonce)
      markSent()
    } catch (error) {
      markFailed(error)
      toast(`消息没有同步到 DS-Bot：${error.message}`)
    }
    return
  }

  state.baselines.set(key, new Set((state.conversations.get(key) || []).filter((m) => m.role === 'assistant').map((m) => m.id)))
  setTyping(key, true, memberOf(team, targetId)?.id || team.members[0]?.id)
  try {
    await state.gateway.sendPrompt(targetId, text, nonce)
    markSent()
    if (state.conversations.has(key) || state.loaded.has(key)) {
      startPolling(key, targetId, team, { nonce, startedAt: localMessage.ts })
    }
  } catch (error) {
    setTyping(key, false)
    markFailed(error)
    toast('消息没有发出去，可点消息旁的重试；检查一下本地网关')
  }
}

async function retryChatMessage(message) {
  if (!message?.error || message.pending) return
  const team = currentTeam()
  const key = conversationKey(team)
  const targetId = sendTargetId(team)
  if (!team || !targetId || message.chatKey !== key) {
    toast('会话已切换，请回到原对话后重试')
    return
  }
  message.pending = true
  message.error = false
  renderChat()
  try {
    await state.gateway.sendPrompt(targetId, message.text, message.nonce)
    message.pending = false
    renderChat()
    state.baselines.set(key, new Set((state.conversations.get(key) || []).filter((m) => m.role === 'assistant').map((m) => m.id)))
    startPolling(key, targetId, team, { nonce: message.nonce, startedAt: message.ts })
    toast('消息已重新发送')
  } catch (error) {
    message.pending = false
    message.error = true
    message.errorText = error.message
    renderChat()
    toast(`仍然没有发出去：${error.message}`)
  }
}

function setTyping(key, on, memberId = null) {
  if (on) state.typing.add(key)
  else state.typing.delete(key)
  if (memberId) {
    if (on) state.typingMembers.add(memberId)
    else state.typingMembers.delete(memberId)
    state.office?.setTyping(memberId, on)
  }
  if (key === conversationKey()) renderChat()
  renderRoster()
}

function demoRespond(text, key, team) {
  const target = memberOf(team, state.targets.get(team.id))
  const replies = target
    ? [{ memberId: target.id, text: genericReply(target, text) }]
    : demoReplies(text)
  if (!replies.length) return
  state.typing.add(key)
  renderChat()
  let remaining = replies.length
  replies.forEach((reply, index) => {
    const member = memberOf(team, reply.memberId)
    const start = 650 + index * 1250
    setTimeout(() => {
      state.office?.setTyping(reply.memberId, true)
      state.typingMembers.add(reply.memberId)
      renderRoster()
    }, start)
    setTimeout(() => {
      state.office?.setTyping(reply.memberId, false)
      state.typingMembers.delete(reply.memberId)
      const message = {
        id: `demo-${Date.now()}-${index}`,
        role: 'assistant',
        memberId: reply.memberId,
        name: member?.name || '同事',
        text: reply.text,
        ts: Date.now(),
      }
      pushMessage(key, message)
      state.office?.bubble(reply.memberId, reply.text)
      sfx.reply()
      remaining -= 1
      if (remaining <= 0) {
        state.typing.delete(key)
        renderChat()
      }
      renderRoster()
    }, start + 1300 + Math.min(1900, reply.text.length * 36))
  })
}

function genericReply(member, text) {
  const short = text.length > 16 ? `${text.slice(0, 16)}…` : text
  const seed = [...text].reduce((sum, ch) => sum + (ch.codePointAt(0) || 0), 0) + (member?.name?.length || 0)
  const tips = [
    `收到，关于「${short}」，我先按最小可用推进，有结论马上回你。`,
    `这件事我记下了。先确认一个点：你是想今天就看到结果，还是先出方案？`,
    `明白。我把「${short}」拆成两步，先做第一步，做完给你看。`,
    `我先花十分钟把「${short}」过一遍，再回你具体做法，避免空谈。`,
  ]
  return tips[seed % tips.length]
}

function detectOfficeAction(text) {
  const members = currentTeam()?.members || []
  const names = members.filter((member) => text.includes(member.name)).map((member) => member.name)
  if (/(散会|结束会议|会就开到这里)/.test(text)) return { type: 'end-meeting', names, text }
  if (/(会议室|开会|碰个头|碰一下|碰头)/.test(text)) return { type: 'meeting', names, text }
  if (/(咖啡|休息一下|歇一会|歇会儿)/.test(text)) return { type: 'coffee', names, text }
  return null
}

function runOfficeAction(action, team, targetId) {
  if (action.type === 'meeting') {
    const target = memberOf(team, targetId)
    const named = action.names
      .map((name) => team.members.find((member) => member.name === name))
      .filter(Boolean)
    const joinTarget = target && /(带上|叫上|一起)/.test(action.text)
    const participants = [
      ...new Map([...(joinTarget ? [target] : []), ...named].map((member) => [member.id, member])).values(),
    ]

    if (participants.length > 0) {
      const started = state.office?.holdMeeting(participants.map((member) => member.id))
      if (!started) return null
      const staying = team.members.length - participants.length
      const others = participants.filter((member) => member.id !== target?.id).map((member) => member.name)
      const lead =
        target && participants.some((member) => member.id === target.id)
          ? `我${others.length ? `和${others.join('、')}` : ''}`
          : participants.map((member) => member.name).join('、')
      return {
        text: staying > 0 ? `好，${lead}去会议室，其他 ${staying} 位继续办公。` : `好，${lead}一起去会议室。`,
      }
    }

    if (state.meeting) return { text: '我们已经在会议室了，人齐就可以开始。' }
    const started = state.office?.startMeeting()
    if (!started) return null
    return { text: '好，现在去会议室，边看边聊。' }
  }

  if (action.type === 'end-meeting') {
    if (!state.meeting) return { text: '现在没有在开会。' }
    state.office?.endMeeting()
    return { text: '好，散会，大家回工位继续。' }
  }

  if (action.type === 'coffee') {
    state.office?.goToCoffee()
    return { text: '去吧，咖啡机在休闲区，休息十分钟再回来。' }
  }

  return null
}

function startPolling(key, agentId, team, handlers = {}) {
  stopPolling(key)
  const runId = Symbol(key)
  const entry = { id: runId, timer: null }
  state.pollers.set(key, entry)
  const started = Date.now()
  const baseline = state.baselines.get(key) || new Set()
  const typingMember = memberOf(team, agentId)?.id || memberOf(team, key)?.id || team.members[0]?.id
  const parseTeam = teamForConversation(team, key)
  const epoch = state.conversationEpoch
  const replyTask = { nonce: handlers.nonce || null, sentAt: handlers.startedAt || 0 }
  const isCurrent = () => state.pollers.get(key)?.id === runId
  let idle = 0
  let failures = 0
  let hinted = false

  const tick = async () => {
    if (!isCurrent()) return
    try {
      const entries = await state.gateway.getTranscript(agentId)
      if (!isCurrent() || epoch !== state.conversationEpoch) return
      const remote = parseTranscript(entries, parseTeam)
      const added = mergeRemote(key, remote)
      const newReplies = findNewTaskReplies(remote, replyTask, baseline)
      failures = 0
      const hasNewAssistant = newReplies.length > 0
      if (added.length > 0) {
        idle = 0
        for (const msg of added) {
          if (msg.role === 'assistant' && msg.memberId) state.office?.bubble(msg.memberId, msg.text)
        }
        const replyIds = new Set(newReplies.map((message) => message.id))
        const freshReplies = added.filter((msg) => msg.role === 'assistant' && replyIds.has(msg.id))
        if (freshReplies.length > 0) {
          sfx.reply()
          handlers.onReply?.(freshReplies)
        }
      } else {
        idle += 1
      }
      if (!hinted && !hasNewAssistant && Date.now() - started > 60_000) {
        hinted = true
        if (key === conversationKey()) {
          setTyping(key, false, typingMember)
          pushMessage(key, {
            role: 'system',
            id: `slow-${Date.now()}`,
            text: '还没收到回复。模型这次比较慢，消息仍然保留，回复到了会自动出现；也可以去 Harness 看一眼这一轮的状态。',
            ts: Date.now(),
          })
        }
      }
      if (!hinted && key === conversationKey()) setTyping(key, !hasNewAssistant, typingMember)
      if (hasNewAssistant && idle >= 2) {
        stopPolling(key)
        if (key === conversationKey()) setTyping(key, false, typingMember)
        return
      }
      if (Date.now() - started > (hinted ? 480_000 : 180_000)) {
        stopPolling(key)
        if (key === conversationKey()) setTyping(key, false, typingMember)
        return
      }
      if (isCurrent()) entry.timer = setTimeout(tick, hinted ? 2500 : 1100)
    } catch (error) {
      if (!isCurrent()) return
      failures += 1
      if (failures >= 3) {
        stopPolling(key)
        if (key === conversationKey()) {
          setTyping(key, false, typingMember)
          pushMessage(key, {
            role: 'system',
            id: `err-${Date.now()}`,
            text: `读取回复失败：${error.message}`,
            ts: Date.now(),
          })
        }
      } else if (isCurrent()) {
        entry.timer = setTimeout(tick, 1400)
      }
    }
  }

  entry.timer = setTimeout(tick, 400)
}

function stopPolling(key) {
  const entry = state.pollers.get(key)
  if (entry?.timer) clearTimeout(entry.timer)
  state.pollers.delete(key)
}

function stopTaskWatcher(taskId) {
  const watcher = state.taskWatchers.get(taskId)
  if (!watcher) return
  watcher.stopped = true
  if (watcher.timer) clearTimeout(watcher.timer)
  state.taskWatchers.delete(taskId)
}

function mergeRemote(key, remote) {
  const existing = state.conversations.get(key) || []
  const prevIds = new Set(existing.map((m) => m.id))
  const userEchoes = remote.filter((m) => m.role === 'user')
  const consumedEchoes = new Set()
  const locals = existing.filter((message) => {
    if (!message.local || message.role !== 'user') return true
    let echoIndex = message.nonce
      ? userEchoes.findIndex((echo, index) => !consumedEchoes.has(index) && echo.nonce === message.nonce)
      : -1
    if (echoIndex < 0) {
      echoIndex = userEchoes.findIndex((echo, index) =>
        !consumedEchoes.has(index)
        && echo.text === message.text
        && Math.abs((echo.ts || 0) - (message.ts || 0)) < 120_000)
    }
    if (echoIndex >= 0) {
      consumedEchoes.add(echoIndex)
      return false
    }
    return true
  })
  const systems = existing.filter((m) => m.role === 'system')
  const merged = [...remote, ...locals, ...systems].sort((a, b) => (a.ts || 0) - (b.ts || 0))
  state.conversations.set(key, merged)
  if (key === conversationKey()) renderChat()
  return remote.filter((m) => m.role === 'assistant' && !prevIds.has(m.id))
}

/* ---------------- 任务与派活 ---------------- */

const TASK_KEY = 'opc:tasks:v1'
const MINUTE_KEY = 'opc:minutes:v1'
const TASK_LABELS = { todo: '待办', doing: '进行中', review: '待确认', done: '已完成' }

const corruptedStoreKeys = new Set()

function loadJSON(key) {
  try {
    const raw = safeStorageGet(() => window.localStorage, key, null)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    const kind = key === MINUTE_KEY ? 'minutes' : 'tasks'
    const { records, invalid } = normalizeStoredRecords(parsed, kind)
    if (invalid.length) {
      corruptedStoreKeys.add(key)
      console.warn(`[OPC] 本地存档 ${key} 有 ${invalid.length} 条无效记录，已暂停覆盖以防数据丢失`, invalid)
      setTimeout(() => toast(`有 ${invalid.length} 条${kind === 'minutes' ? '纪要' : '任务'}记录格式异常，已在本次运行中隔离；其他记录仍可查看。为避免覆盖，已暂停写入这一份存档，请先导出或备份原始 Local Storage。`, 9000), 1200)
    }
    return records
  } catch (error) {
    corruptedStoreKeys.add(key)
    console.warn(`[OPC] 本地存档 ${key} 无法读取，已暂停覆盖以防数据丢失`, error)
    setTimeout(() => toast('有一份本地任务或纪要存档损坏。为避免覆盖旧数据，已暂停写入这一份存档；请先在浏览器开发工具的 Application → Local Storage 中备份对应内容。', 9000), 1200)
    return []
  }
}

function saveJSON(key, value) {
  if (corruptedStoreKeys.has(key)) {
    toast('原存档读取失败，已暂停覆盖保存，以免丢失旧数据。请先备份浏览器存储或清理后再试。', 7000)
    return false
  }
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch (error) {
    toast(`本地保存失败：${error.name === 'QuotaExceededError' ? '浏览器存储空间已满，请先导出并清理旧数据' : '当前浏览器不允许持久化存储'}。本次修改仅保留在当前页面。`)
    return false
  }
}

function teamTasks(teamId = currentTeam()?.id) {
  return state.tasks.filter((task) => task.teamId === teamId)
}

function currentTaskOf(memberId) {
  const open = teamTasks().filter((task) => task.assigneeId === memberId && task.status !== 'done')
  if (!open.length) return null
  const rank = { review: 0, doing: 1, todo: 2 }
  open.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9))
  return open[0]
}

function openTaskStatus(memberId) {
  return currentTaskOf(memberId)?.status || null
}

function renderTaskBadges() {
  const team = currentTeam()
  if (!team) return
  team.members.forEach((member) => {
    const task = currentTaskOf(member.id)
    state.office?.setTaskBadge(member.id, task?.status || null, task?.title || '')
  })
}

function updateBoardNote(team = currentTeam()) {
  if (!state.office) return
  if (!team) {
    state.office.setBoardNote('')
    return
  }
  const latest = state.minutes.filter((item) => item.teamId === team.id).slice(-1)[0]
  if (!latest) {
    state.office.setBoardNote('')
    return
  }
  const lines = latest.text.split('\n').map((line) => line.trim()).filter(Boolean).slice(0, 3)
  state.office.setBoardNote(`会议纪要\n${lines.join('\n')}`)
}

function taskPrompt(task) {
  return [
    `【派活】${task.title}`,
    task.detail ? `说明：${task.detail}` : '',
    '请按你的角色直接推进，完成后在回复里写清楚：做了什么、产出在哪、需要我确认什么。',
    '如果需要交付文档、代码、图片或其他文件，请实际保存到 /workspace（可建子目录），并在回复中列出文件路径；不要只给方案或正文。',
    '如果信息不够，先列 1-3 个关键问题，不要空等。',
  ]
    .filter(Boolean)
    .join('\n')
}

function setTaskStatus(task, status, { notify = false } = {}) {
  task.status = status
  task.updatedAt = Date.now()
  saveJSON(TASK_KEY, state.tasks)
  renderRoster()
  if (notify) toast(`${task.assigneeName} · ${TASK_LABELS[status]}`)
}

function openNewTask(defaultAssignee = null) {
  const team = currentTeam()
  if (!team || team.members.length === 0) {
    toast('先组建团队，再派活')
    return
  }

  const body = document.createElement('div')
  body.className = 'task-form'

  const titleField = document.createElement('label')
  titleField.className = 'create-field'
  const titleLabel = document.createElement('span')
  titleLabel.textContent = '要做什么'
  const titleInput = document.createElement('input')
  titleInput.type = 'text'
  titleInput.maxLength = 60
  titleInput.placeholder = '例如：把官网首页改成可直接预约'
  titleInput.spellcheck = false
  titleField.append(titleLabel, titleInput)

  const detailField = document.createElement('label')
  detailField.className = 'create-field'
  const detailLabel = document.createElement('span')
  detailLabel.textContent = '补充说明（可选）'
  const detailInput = document.createElement('textarea')
  detailInput.rows = 3
  detailInput.maxLength = 400
  detailInput.placeholder = '背景、验收标准、要参考的资料…'
  detailField.append(detailLabel, detailInput)

  const whoField = document.createElement('label')
  whoField.className = 'create-field'
  const whoLabel = document.createElement('span')
  whoLabel.textContent = '派给谁'
  const select = document.createElement('select')
  const preferred = defaultAssignee || state.targets.get(team.id) || team.members[0].id
  team.members.forEach((member) => {
    const option = document.createElement('option')
    option.value = member.id
    option.textContent = `${member.name} · ${member.role || 'AI 同事'}`
    option.selected = member.id === preferred
    select.appendChild(option)
  })
  whoField.append(whoLabel, select)

  const remindField = document.createElement('label')
  remindField.className = 'create-field'
  const remindLabel = document.createElement('span')
  remindLabel.textContent = '提醒时间（可选，会写进 DS-Bot 自动化）'
  const remindInput = document.createElement('input')
  remindInput.type = 'datetime-local'
  const minTime = new Date(Date.now() + 60_000)
  const pad = (n) => String(n).padStart(2, '0')
  remindInput.min = `${minTime.getFullYear()}-${pad(minTime.getMonth() + 1)}-${pad(minTime.getDate())}T${pad(minTime.getHours())}:${pad(minTime.getMinutes())}`
  remindField.append(remindLabel, remindInput)

  const actions = document.createElement('div')
  actions.className = 'create-actions'
  const cancel = document.createElement('button')
  cancel.className = 'secondary-btn'
  cancel.textContent = '取消'
  cancel.addEventListener('click', closeModal)
  const submit = document.createElement('button')
  submit.className = 'primary-btn'
  submit.textContent = '派出去'
  submit.disabled = true
  actions.append(cancel, submit)

  titleInput.addEventListener('input', () => {
    submit.disabled = !titleInput.value.trim()
  })

  submit.addEventListener('click', () => {
    const title = titleInput.value.trim()
    if (!title) return
    const member = memberOf(team, select.value)
    const task = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      teamId: team.id,
      assigneeId: select.value,
      assigneeName: member?.name || '同事',
      title,
      detail: detailInput.value.trim(),
      remindAt: remindInput.value ? new Date(remindInput.value).getTime() : null,
      status: 'todo',
      nonce: `opc-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    state.tasks.push(task)
    saveJSON(TASK_KEY, state.tasks)
    closeModal()
    renderRoster()
    void dispatchTask(task, team)
  })

  body.append(titleField, detailField, whoField, remindField, actions)
  openModal(
    makeModal({
      title: '派一件事',
      sub: '会以你的口吻发私聊给这位同事，回复会自动回到待确认',
      body,
    }),
  )
  setTimeout(() => titleInput.focus(), 60)
}

function reminderSchedule(ts) {
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

async function setTaskReminder(task) {
  if (!task.remindAt || state.mode !== 'live' || task.remindAt <= Date.now()) return
  try {
    await state.gateway.createAgentAutomation(task.assigneeId, {
      name: `任务提醒 · ${task.title.slice(0, 18)}`,
      prompt: `提醒：任务「${task.title}」计划现在推进。请用一句话说明当前进度，并给出下一步。`,
      trigger: { type: 'cron', schedule: `@at ${reminderSchedule(task.remindAt)}` },
    })
    task.reminderSet = true
    saveJSON(TASK_KEY, state.tasks)
    toast('已在 DS-Bot 里设好提醒')
  } catch (error) {
    toast(`提醒没设上：${error.message}`)
  }
}

async function dispatchTask(task, team) {
  if (task.dispatchPending || task.status === 'doing') {
    toast('这件事已经在发送或执行中，请勿重复派发')
    return
  }
  const prompt = taskPrompt(task)
  task.dispatchPending = true
  setTaskStatus(task, 'doing')
  toast(`正在派给 ${task.assigneeName}：${task.title}`)

  if (state.mode === 'demo') {
    pushMessage(
      task.assigneeId,
      { id: `local-task-${task.id}`, role: 'user', name: '你', text: prompt, ts: Date.now(), local: true },
      { render: false },
    )
    setTimeout(() => {
      const reply = `收到。我先按「${task.title}」做一版最小可用，完成后把结论和需要你确认的点一起发你。`
      pushMessage(
        task.assigneeId,
        {
          id: `demo-task-${task.id}`,
          role: 'assistant',
          memberId: task.assigneeId,
          name: task.assigneeName,
          text: reply,
          ts: Date.now(),
        },
        { render: false },
      )
      state.office?.bubble(task.assigneeId, reply)
      setTaskStatus(task, 'review')
      task.dispatchPending = false
      toast(`${task.assigneeName} 已交付，等你确认`)
    }, 2600)
    return
  }

  if (!task.nonce) {
    task.nonce = `opc-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    saveJSON(TASK_KEY, state.tasks)
  }
  const key = task.assigneeId
  state.baselines.set(
    key,
    new Set((state.conversations.get(key) || []).filter((m) => m.role === 'assistant').map((m) => m.id)),
  )
  try {
    await state.gateway.sendPrompt(task.assigneeId, prompt, task.nonce)
    task.sentAt = Date.now()
    saveJSON(TASK_KEY, state.tasks)
    void setTaskReminder(task)
    watchTaskReply(task, team)
  } catch (error) {
    setTaskStatus(task, 'todo')
    toast(`派活失败：${error.message}。任务已保留，可在看板重新派发。`)
  } finally {
    task.dispatchPending = false
  }
}

function watchTaskReply(task, team) {
  if (state.taskWatchers.has(task.id)) return
  const watcher = { timer: null, stopped: false }
  state.taskWatchers.set(task.id, watcher)
  const started = Date.now()
  const baseline = new Set(state.baselines.get(task.assigneeId) || [])
  let failures = 0
  let emptyPolls = 0
  let ambiguousNotified = false

  const finish = (status = null) => {
    stopTaskWatcher(task.id)
    if (status && task.status === 'doing') setTaskStatus(task, status, { notify: true })
  }

  const tick = async () => {
    if (watcher.stopped || !state.tasks.includes(task) || ['review', 'done'].includes(task.status)) {
      finish()
      return
    }
    try {
      const entries = await state.gateway.getTranscript(task.assigneeId)
      if (watcher.stopped) return
      const remote = parseTranscript(entries, teamForConversation(team, task.assigneeId))
      const replyState = taskReplyState(remote, task, baseline)
      const newReplies = replyState.replies
      if (newReplies.length > 0) {
        const key = task.assigneeId
        if (state.loaded.has(key)) mergeRemote(key, remote)
        emptyPolls = 0
        finish('review')
        return
      }
      if (replyState.ambiguous && !ambiguousNotified && !task.replyAmbiguousAt) {
        ambiguousNotified = true
        task.replyAmbiguousAt = Date.now()
        saveJSON(TASK_KEY, state.tasks)
        toast(replyState.unreliable
          ? `「${task.title}」是旧记录，缺少本次发送编号，无法自动识别交付。请在任务看板点“已收到回复”确认，或继续私聊跟进。`
          : `「${task.title}」之后又有新的对话，无法自动判断哪条是交付。请在任务看板点“已收到回复”确认。`, 7500)
      }
      emptyPolls += 1
      failures = 0
      if (emptyPolls === 3) {
        state.office?.bubble(task.assigneeId, `正在处理：${task.title}`)
      }
    } catch {
      failures += 1
      if (failures >= 5) {
        finish()
        toast(`「${task.title}」的回复监视暂时中断；重新打开任务或对话仍可查看结果`)
        return
      }
    }
    if (Date.now() - started > 30 * 60_000) {
      finish()
      toast(`「${task.title}」仍在执行，任务保持进行中；可在私聊中继续跟进`)
      return
    }
    if (!watcher.stopped) watcher.timer = setTimeout(tick, 2600)
  }
  watcher.timer = setTimeout(tick, 1800)
}

function exportData() {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    tasks: state.tasks,
    minutes: state.minutes,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `DHS-OPC-备份-${new Date().toISOString().slice(0, 10)}.json`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
  toast('任务和纪要已导出')
}

function importData() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'application/json,.json'
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('备份文件超过 2 MB，请选择更小的 JSON 文件')
      const imported = parseBackupText(await file.text(), file.size)
      const preview = mergeBackup(state.tasks, state.minutes, imported)
      const body = document.createElement('div')
      body.className = 'import-confirm'
      const summary = document.createElement('p')
      summary.textContent = `备份中有 ${imported.tasks.length} 条任务、${imported.minutes.length} 条纪要。合并后将新增 ${preview.addedTasks} 条任务、${preview.addedMinutes} 条纪要，更新 ${preview.updatedTasks} 条任务、${preview.updatedMinutes} 条纪要。相同 ID 的记录会被备份版本覆盖，其他现有记录保留。`
      const checkLabel = document.createElement('label')
      checkLabel.className = 'delete-check'
      const check = document.createElement('input')
      check.type = 'checkbox'
      const checkText = document.createElement('span')
      checkText.textContent = '我确认按上述数量合并导入，并已准备好当前数据'
      checkLabel.append(check, checkText)
      const actions = document.createElement('div')
      actions.className = 'admin-actions'
      const cancel = document.createElement('button')
      cancel.className = 'secondary-btn'
      cancel.textContent = '取消'
      const confirm = document.createElement('button')
      confirm.className = 'primary-btn'
      confirm.textContent = '确认导入'
      confirm.disabled = true
      actions.append(cancel, confirm)
      body.append(summary, checkLabel, actions)
      const modal = makeModal({ title: '确认导入备份', sub: file.name, body })
      openModal(modal)
      check.addEventListener('change', () => { confirm.disabled = !check.checked })
      cancel.addEventListener('click', () => {
        closeModal()
        openTaskPanel()
      })
      confirm.addEventListener('click', () => {
        const merged = mergeBackup(state.tasks, state.minutes, imported)
        state.tasks = merged.tasks
        state.minutes = merged.minutes
        const taskSaved = saveJSON(TASK_KEY, state.tasks)
        const minuteSaved = saveJSON(MINUTE_KEY, state.minutes)
        renderRoster()
        updateBoardNote()
        closeModal()
        openTaskPanel()
        if (taskSaved && minuteSaved) {
          toast(`导入完成：新增 ${merged.addedTasks} 条任务、${merged.addedMinutes} 条纪要`)
        }
      })
    } catch (error) {
      toast(`导入失败：${error.message}`, 6500)
    }
  })
  input.click()
}

function openTaskPanel() {
  const team = currentTeam()
  if (!team) return
  const tasks = teamTasks(team.id).slice().sort((a, b) => b.updatedAt - a.updatedAt)
  const openCount = tasks.filter((task) => task.status !== 'done').length

  const body = document.createElement('div')
  body.className = 'task-panel'

  const head = document.createElement('div')
  head.className = 'task-panel-head'
  const hint = document.createElement('span')
  hint.textContent = tasks.length ? `${openCount} 件还没收口 · 共 ${tasks.length} 件` : '还没有任务'
  const tools = document.createElement('div')
  tools.className = 'task-panel-tools'
  const exportBtn = document.createElement('button')
  exportBtn.className = 'ghost-btn'
  exportBtn.textContent = '导出'
  exportBtn.addEventListener('click', exportData)
  const importBtn = document.createElement('button')
  importBtn.className = 'ghost-btn'
  importBtn.textContent = '导入'
  importBtn.addEventListener('click', importData)
  const newBtn = document.createElement('button')
  newBtn.className = 'primary-btn'
  newBtn.textContent = '新建任务'
  newBtn.addEventListener('click', () => {
    closeModal()
    openNewTask()
  })
  tools.append(exportBtn, importBtn, newBtn)
  head.append(hint, tools)

  body.appendChild(head)

  if (!tasks.length) {
    const empty = document.createElement('p')
    empty.className = 'help-note'
    empty.textContent = '把今天最重要的一件事派给同事，工位上方和成员名单会实时显示进度。'
    body.appendChild(empty)
  }

  tasks.forEach((task) => {
    const row = document.createElement('div')
    row.className = 'task-row'

    const main = document.createElement('div')
    main.className = 'task-main'
    const title = document.createElement('strong')
    title.textContent = task.title
    const sub = document.createElement('span')
    const remind = task.remindAt
      ? ` · 提醒 ${new Date(task.remindAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
      : ''
    sub.textContent = `${task.assigneeName} · ${TASK_LABELS[task.status]}${remind}${task.detail ? ` · ${task.detail.slice(0, 40)}${task.detail.length > 40 ? '…' : ''}` : ''}`
    main.append(title, sub)

    const pill = document.createElement('span')
    pill.className = `task-pill ${task.status}`
    pill.textContent = TASK_LABELS[task.status]

    const actions = document.createElement('div')
    actions.className = 'task-actions'
    if (task.status === 'review') {
      const done = document.createElement('button')
      done.className = 'secondary-btn'
      done.textContent = '确认完成'
      done.addEventListener('click', () => {
        setTaskStatus(task, 'done')
        closeModal()
        openTaskPanel()
        toast('已归档到完成')
      })
      actions.appendChild(done)
    }
    if (task.status === 'doing') {
      const received = document.createElement('button')
      received.className = 'secondary-btn'
      received.textContent = '已收到回复'
      received.title = '如果已经在私聊中看到交付，点这里转为待确认，不会重复发送任务'
      received.addEventListener('click', () => {
        stopTaskWatcher(task.id)
        delete task.replyAmbiguousAt
        setTaskStatus(task, 'review')
        closeModal()
        openTaskPanel()
        toast('已转为待确认，请核对交付内容')
      })
      const follow = document.createElement('button')
      follow.className = 'ghost-btn'
      follow.textContent = '重新跟进'
      follow.title = '重新读取该同事的对话并等待后续回复，不会再次发送任务'
      follow.addEventListener('click', () => {
        stopTaskWatcher(task.id)
        state.baselines.set(task.assigneeId, new Set())
        delete task.replyAmbiguousAt
        saveJSON(TASK_KEY, state.tasks)
        watchTaskReply(task, team)
        closeModal()
        toast('已重新开始跟进，不会重复派活')
      })
      actions.append(follow, received)
    }
    if (task.status === 'todo') {
      const retry = document.createElement('button')
      retry.className = 'secondary-btn'
      retry.textContent = '重新派发'
      retry.addEventListener('click', () => {
        const confirmed = task.sentAt
          ? window.confirm('上次派发可能已经到达同事。重新发送可能造成重复执行；如果只是想等待回复，请取消并使用“重新跟进”。确定仍要重新发送吗？')
          : false
        if (task.sentAt && !confirmed) return
        const nonce = retryTaskNonce(task, {
          confirmedPossibleDuplicate: confirmed,
          createNonce: () => `opc-task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        })
        if (!nonce) {
          toast('无法确认上次是否送达，已保留原编号；请使用“重新跟进”，不要直接换编号重发。')
          return
        }
        task.nonce = nonce
        delete task.sentAt
        delete task.replyAmbiguousAt
        closeModal()
        void dispatchTask(task, team)
      })
      actions.appendChild(retry)
    }

    row.append(main, pill, actions)
    body.appendChild(row)
  })

  openModal(
    makeModal({
      title: '任务看板',
      sub: `${team.name} · 派活、跟进、确认都在这里`,
      body,
      wide: true,
    }),
  )
}

/* ---------------- 产物文件 ---------------- */

const ARTIFACT_ICONS = {
  image: '图', text: '文', pdf: 'PDF', audio: '音', video: '影', archive: '包', file: '件',
}
let artifactPanelVersion = 0

async function refreshArtifactCount() {
  try {
    const data = await listArtifacts()
    const count = data.count || 0
    els.artifactCount.textContent = count > 99 ? '99+' : String(count)
    els.artifactCount.hidden = count === 0
    els.btnArtifacts.title = count ? `查看 ${count} 个 AI 产物` : '查看 AI 同事生成的文件'
  } catch {
    els.artifactCount.hidden = true
  }
}

function artifactActionButton(label, primary = false) {
  const button = document.createElement('button')
  button.className = primary ? 'primary-btn artifact-action primary' : 'secondary-btn artifact-action'
  button.textContent = label
  return button
}

function openArtifactsPanel() {
  const version = ++artifactPanelVersion
  const view = {
    files: [],
    query: '',
    selectedPath: null,
    root: '',
    previewVersion: 0,
  }

  const body = document.createElement('div')
  body.className = 'artifact-panel'

  const toolbar = document.createElement('div')
  toolbar.className = 'artifact-toolbar'
  const search = document.createElement('input')
  search.className = 'artifact-search'
  search.type = 'search'
  search.placeholder = '搜索文件名或目录'
  search.setAttribute('aria-label', '搜索产物文件')
  const tools = document.createElement('div')
  tools.className = 'artifact-tools'
  const refreshBtn = artifactActionButton('刷新')
  const folderBtn = artifactActionButton('打开产物文件夹')
  tools.append(refreshBtn, folderBtn)
  toolbar.append(search, tools)

  const summary = document.createElement('div')
  summary.className = 'artifact-summary'

  const workspace = document.createElement('div')
  workspace.className = 'artifact-workspace'
  const listPane = document.createElement('div')
  listPane.className = 'artifact-file-list'
  listPane.setAttribute('role', 'list')
  const previewPane = document.createElement('div')
  previewPane.className = 'artifact-preview'
  workspace.append(listPane, previewPane)
  body.append(toolbar, summary, workspace)

  const renderEmptyPreview = (title, note = '') => {
    view.previewVersion += 1
    previewPane.innerHTML = ''
    const empty = document.createElement('div')
    empty.className = 'artifact-preview-empty'
    const icon = document.createElement('span')
    icon.textContent = '档'
    const strong = document.createElement('strong')
    strong.textContent = title
    const text = document.createElement('p')
    text.textContent = note
    empty.append(icon, strong, text)
    previewPane.appendChild(empty)
  }

  const openFile = async (file, action) => {
    try {
      await openArtifact(file.path, action)
    } catch (error) {
      toast(error.message)
    }
  }

  const renderPreviewActions = (file) => {
    const actions = document.createElement('div')
    actions.className = 'artifact-preview-actions'
    const openBtn = artifactActionButton('用默认应用打开', true)
    const revealBtn = artifactActionButton('在 Finder 中定位')
    const download = document.createElement('a')
    download.className = 'secondary-btn artifact-action'
    download.href = artifactRawUrl(file.path, true)
    download.download = file.name
    download.textContent = '下载'
    openBtn.addEventListener('click', () => void openFile(file, 'open'))
    revealBtn.addEventListener('click', () => void openFile(file, 'reveal'))
    actions.append(openBtn, revealBtn, download)
    return actions
  }

  const showUnsupported = (file, title, note) => {
    previewPane.innerHTML = ''
    const head = document.createElement('div')
    head.className = 'artifact-preview-head'
    const titleWrap = document.createElement('div')
    const name = document.createElement('strong')
    name.textContent = file.name
    const meta = document.createElement('span')
    meta.textContent = `${formatBytes(file.size)} · ${formatArtifactTime(file.modifiedAt)}`
    titleWrap.append(name, meta)
    head.append(titleWrap, renderPreviewActions(file))

    const empty = document.createElement('div')
    empty.className = 'artifact-preview-empty compact'
    const strong = document.createElement('strong')
    strong.textContent = title
    const text = document.createElement('p')
    text.textContent = note
    empty.append(strong, text)
    previewPane.append(head, empty)
  }

  const selectFile = async (file) => {
    view.selectedPath = file.path
    const previewVersion = ++view.previewVersion
    renderFileList()
    previewPane.innerHTML = ''
    const loading = document.createElement('div')
    loading.className = 'artifact-preview-empty'
    loading.textContent = '正在读取…'
    previewPane.appendChild(loading)

    if (file.kind === 'image' || file.kind === 'audio' || file.kind === 'video') {
      previewPane.innerHTML = ''
      const head = document.createElement('div')
      head.className = 'artifact-preview-head'
      const titleWrap = document.createElement('div')
      const name = document.createElement('strong')
      name.textContent = file.name
      const meta = document.createElement('span')
      meta.textContent = `${formatBytes(file.size)} · ${formatArtifactTime(file.modifiedAt)}`
      titleWrap.append(name, meta)
      head.append(titleWrap, renderPreviewActions(file))

      const stage = document.createElement('div')
      stage.className = `artifact-media ${file.kind}`
      let media
      if (file.kind === 'image') {
        media = document.createElement('img')
        media.alt = file.name
      } else if (file.kind === 'audio') {
        media = document.createElement('audio')
        media.controls = true
      } else {
        media = document.createElement('video')
        media.controls = true
      }
      media.src = artifactRawUrl(file.path)
      stage.appendChild(media)
      previewPane.append(head, stage)
      return
    }

    if (file.kind !== 'text') {
      const titles = {
        pdf: 'PDF 文件',
        archive: '压缩包',
        file: '暂不支持预览的文件',
      }
      const notes = {
        pdf: '用系统默认 PDF 阅读器打开，或先下载。',
        archive: '压缩包可以在 Finder 中打开并解压。',
        file: '可以用系统默认应用打开，或下载后查看。',
      }
      showUnsupported(file, titles[file.kind] || '文件', notes[file.kind] || '')
      return
    }

    try {
      const data = await previewArtifact(file.path)
      if (version !== artifactPanelVersion || previewVersion !== view.previewVersion || !body.isConnected) return
      previewPane.innerHTML = ''
      const head = document.createElement('div')
      head.className = 'artifact-preview-head'
      const titleWrap = document.createElement('div')
      const name = document.createElement('strong')
      name.textContent = file.name
      const meta = document.createElement('span')
      meta.textContent = `${formatBytes(file.size)} · ${formatArtifactTime(file.modifiedAt)}`
      titleWrap.append(name, meta)
      head.append(titleWrap, renderPreviewActions(file))

      const pre = document.createElement('pre')
      pre.className = 'artifact-code'
      pre.textContent = data.text || '（空文件）'
      previewPane.append(head, pre)
      if (data.truncated) {
        const note = document.createElement('p')
        note.className = 'artifact-truncated'
        note.textContent = '文件较大，这里只显示前 200 KB；完整内容请下载或用默认应用打开。'
        previewPane.appendChild(note)
      }
    } catch (error) {
      if (previewVersion !== view.previewVersion) return
      showUnsupported(file, '预览失败', error.message)
    }
  }

  function renderFileList() {
    const query = view.query.trim().toLocaleLowerCase('zh-CN')
    const files = query
      ? view.files.filter((file) => `${file.path} ${file.name}`.toLocaleLowerCase('zh-CN').includes(query))
      : view.files
    listPane.innerHTML = ''

    if (!view.files.length) {
      const empty = document.createElement('div')
      empty.className = 'artifact-list-empty'
      const strong = document.createElement('strong')
      strong.textContent = '还没有产物'
      const text = document.createElement('p')
      text.textContent = '派活时明确要求生成文件，并保存到 /workspace。若文件已在别处，让同事复制到 /workspace 后刷新。'
      const example = document.createElement('code')
      example.textContent = '把报告保存为 /workspace/report.md，完成后告诉我文件路径。'
      empty.append(strong, text, example)
      listPane.appendChild(empty)
      return
    }

    if (!files.length) {
      const empty = document.createElement('div')
      empty.className = 'artifact-list-empty'
      empty.textContent = '没有匹配的文件'
      listPane.appendChild(empty)
      return
    }

    for (const file of files) {
      const button = document.createElement('button')
      button.className = `artifact-file${file.path === view.selectedPath ? ' selected' : ''}`
      button.setAttribute('role', 'listitem')
      button.title = `${file.path}\n双击用默认应用打开`
      const icon = document.createElement('span')
      icon.className = `artifact-file-icon ${file.kind}`
      icon.textContent = ARTIFACT_ICONS[file.kind] || '件'
      const main = document.createElement('span')
      main.className = 'artifact-file-main'
      const name = document.createElement('strong')
      name.textContent = file.name
      const dir = document.createElement('span')
      dir.textContent = [file.dir, formatBytes(file.size), formatArtifactTime(file.modifiedAt)].filter(Boolean).join(' · ')
      main.append(name, dir)
      button.append(icon, main)
      button.addEventListener('click', () => void selectFile(file))
      button.addEventListener('dblclick', () => void openFile(file, 'open'))
      listPane.appendChild(button)
    }
  }

  const load = async ({ preserveSelection = true } = {}) => {
    refreshBtn.disabled = true
    refreshBtn.textContent = '刷新中…'
    summary.textContent = '正在读取产物文件夹…'
    try {
      const data = await listArtifacts()
      if (version !== artifactPanelVersion || !body.isConnected) return
      view.files = data.files || []
      view.root = data.root || ''
      if (!preserveSelection || !view.files.some((file) => file.path === view.selectedPath)) {
        view.selectedPath = null
        renderEmptyPreview('选择一个文件', '在这里查看内容，或用系统应用打开。')
      }
      const count = data.count || 0
      els.artifactCount.textContent = count > 99 ? '99+' : String(count)
      els.artifactCount.hidden = count === 0
      summary.innerHTML = ''
      const countText = document.createElement('span')
      countText.textContent = data.truncated ? `已显示前 ${count} 个文件` : `${count} 个文件`
      const root = document.createElement('code')
      root.textContent = view.root
      root.title = view.root
      summary.append(countText, root)
      renderFileList()
    } catch (error) {
      view.files = []
      view.selectedPath = null
      summary.textContent = '产物服务未连接'
      listPane.innerHTML = ''
      const failed = document.createElement('div')
      failed.className = 'artifact-list-empty'
      const strong = document.createElement('strong')
      strong.textContent = '暂时读不到文件'
      const text = document.createElement('p')
      text.textContent = error.message
      const hint = document.createElement('p')
      hint.textContent = '如果使用的是桌面 App，请完全退出后重新打开，让新的本地文件服务生效。'
      failed.append(strong, text, hint)
      listPane.appendChild(failed)
      renderEmptyPreview('文件列表不可用', '也可以直接在 Finder 中查看默认产物文件夹。')
    } finally {
      refreshBtn.disabled = false
      refreshBtn.textContent = '刷新'
    }
  }

  search.addEventListener('input', () => {
    view.query = search.value
    renderFileList()
  })
  refreshBtn.addEventListener('click', () => void load())
  folderBtn.addEventListener('click', async () => {
    try {
      await openArtifact('', 'folder')
    } catch (error) {
      toast(error.message)
    }
  })

  renderEmptyPreview('选择一个文件', '文本、图片、音频和视频可以直接预览；其他文件可用系统应用打开。')
  renderFileList()
  void load({ preserveSelection: false })

  const modal = makeModal({
    title: '产物',
    sub: '集中查看工作区文件 · 对应 AI 可见的 /workspace',
    body,
    wide: true,
  })
  modal.classList.add('artifact-modal')
  openModal(modal)
  setTimeout(() => search.focus(), 60)
}

/* ---------------- 会议纪要 ---------------- */

function meetingMessageCount(team) {
  const since = state.meetingStart
  const key = conversationKey(team)
  const messages = state.conversations.get(key) || []
  return messages.filter((m) => m.role !== 'system' && (!since || (m.ts || 0) >= since)).length
}

function demoMinutes(team) {
  const key = conversationKey(team)
  const messages = (state.conversations.get(key) || []).filter((m) => m.role !== 'system').slice(-8)
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  const speakers = [...new Set(messages.filter((m) => m.role !== 'user').map((m) => m.name))].slice(0, 3)
  const topic = lastUser ? lastUser.text.slice(0, 24) : '当前项目进度'
  return [
    `结论：围绕「${topic}」的对齐完成，先做最小可用版本，再按反馈迭代。`,
    `待办：${speakers.length ? speakers.join('、') : '各位同事'} 在各自负责的部分产出下一版，明天下班前在群里同步。`,
    '风险：需求边界还没有完全收口，涉及外部依赖的部分需要提前确认。',
  ].join('\n')
}

async function waitForReply(agentId, baseline, timeout, team) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    await new Promise((resolve) => setTimeout(resolve, 1600))
    try {
      const entries = await state.gateway.getTranscript(agentId)
      const remote = parseTranscript(entries, teamForConversation(team, agentId))
      const fresh = remote.filter((m) => m.role === 'assistant' && !baseline.has(m.id))
      if (fresh.length) return fresh
    } catch {
      // 网络抖动时继续等下一轮
    }
  }
  return []
}

async function generateMinutes(team, onStatus) {
  const key = conversationKey(team)
  const minutes = { id: `min-${Date.now()}`, teamId: team.id, at: Date.now(), text: '' }

  if (state.mode === 'demo') {
    onStatus?.('正在整理刚才的讨论…')
    await new Promise((resolve) => setTimeout(resolve, 900))
    minutes.text = demoMinutes(team)
  } else {
    const targetId = team.isGroup ? team.id : sendTargetId(team)
    if (!targetId) throw new Error('没有可用的群聊')
    const baseline = new Set(
      (state.conversations.get(key) || []).filter((m) => m.role === 'assistant').map((m) => m.id),
    )
    onStatus?.('正在让同事整理纪要…')
    await state.gateway.sendPrompt(
      targetId,
      '会议结束。请根据刚才的讨论输出一份中文会议纪要：1) 结论 2) 待办（负责人 + 事项）3) 风险或待确认。控制在 200 字以内，直接给内容，不要客套。',
    )
    const replies = await waitForReply(targetId, baseline, 90_000, team)
    if (!replies.length) throw new Error('没有收到纪要内容')
    minutes.text = replies.map((reply) => reply.text).join('\n\n')
  }

  state.minutes.push(minutes)
  saveJSON(MINUTE_KEY, state.minutes)
  return minutes
}

function openEndMeetingModal() {
  const team = currentTeam()
  if (!team) return
  const count = meetingMessageCount(team)

  const body = document.createElement('div')
  body.className = 'meeting-end'
  const text = document.createElement('p')
  text.textContent = count
    ? `这次会议产生了 ${count} 条对话。要整理成会议纪要放到展板吗？`
    : '会议结束了。要基于最近的讨论整理一份会议纪要吗？'

  const status = document.createElement('p')
  status.className = 'meeting-end-status'
  status.hidden = true

  const actions = document.createElement('div')
  actions.className = 'create-actions'
  const skip = document.createElement('button')
  skip.className = 'secondary-btn'
  skip.textContent = '先不用'
  skip.addEventListener('click', closeModal)
  const make = document.createElement('button')
  make.className = 'primary-btn'
  make.textContent = '生成会议纪要'
  actions.append(skip, make)

  make.addEventListener('click', async () => {
    make.disabled = true
    skip.disabled = true
    status.hidden = false
    status.textContent = '正在整理…'
    try {
      await generateMinutes(team, (line) => {
        status.textContent = line
      })
      closeModal()
      toast('会议纪要已放到展板')
      updateBoardNote(team)
      openBoard()
    } catch (error) {
      status.textContent = `整理失败：${error.message}`
      make.disabled = false
      skip.disabled = false
    }
  })

  body.append(text, status, actions)
  openModal(
    makeModal({
      title: '散会',
      sub: `${team.name} · 纪要会保存在本机展板`,
      body,
    }),
  )
}

/* ---------------- 交互 ---------------- */

function openDM(memberId) {
  const team = currentTeam()
  if (!team || !memberOf(team, memberId)) return
  const previousKey = conversationKey(team)
  state.conversationEpoch += 1
  if (previousKey && previousKey !== memberId) stopPolling(previousKey)
  state.targets.set(team.id, memberId)
  state.lastFocusedMemberId = memberId
  state.office?.focusMember(memberId)
  state.loaded.delete(memberId)
  setTyping(previousKey, false)
  renderRoster()
  renderChatHeader()
  ensureConversation()
  renderChat()
}

function handleMeetingChange(active) {
  state.meeting = active
  els.banner.classList.toggle('visible', active)
  els.bannerText.textContent = active ? '会议进行中 · 群聊同步在会议室展板' : '会议进行中'
  document.querySelectorAll('[data-action="meeting"]').forEach((btn) => {
    const label = btn.querySelector('span:last-child')
    if (label) label.textContent = active ? '散会' : '开会'
    else btn.textContent = active ? '散会' : '开会'
  })
  if (active) {
    state.meetingStart = Date.now()
    sfx.meeting()
    const team = currentTeam()
    if (team?.isGroup) state.targets.set(team.id, null)
    renderRoster()
    renderChatHeader()
    ensureConversation()
    renderChat()
    toast('会议开始，同事正在入场')
  } else {
    toast('会议结束，大家回到工位')
    if (!els.modalRoot.classList.contains('open') && currentTeam()?.members.length) {
      setTimeout(() => {
        if (!state.meeting) openEndMeetingModal()
      }, 480)
    }
  }
}

function toggleMeeting() {
  if (!state.office) return
  if (state.office.meeting) {
    state.office.endMeeting()
  } else {
    toast('正在走向会议室…')
    state.office.startMeeting()
  }
}

async function switchFloor(index) {
  if (index === state.teamIndex) {
    closeModal()
    return
  }
  if (state.switching || !state.teams[index]) return
  if (!state.office) {
    selectTeam(index)
    return
  }
  state.switching = true
  closeModal()
  els.fade.classList.add('on')
  await new Promise((resolve) => setTimeout(resolve, 280))
  await state.office.playElevator(async () => {
    selectTeam(index)
    await new Promise((resolve) => setTimeout(resolve, 220))
  })
  setTimeout(() => {
    els.fade.classList.remove('on')
    state.switching = false
  }, 260)
  toast(`F${index + 1} · ${state.teams[index].name}`)
}

function openElevator() {
  const team = currentTeam()
  const body = document.createElement('div')
  body.className = 'floor-list'
  state.teams.forEach((item, index) => {
    const card = document.createElement('button')
    card.className = `floor-card${index === state.teamIndex ? ' current' : ''}`
    const badge = document.createElement('span')
    badge.className = 'floor-badge'
    badge.textContent = `F${index + 1}`
    const info = document.createElement('span')
    info.className = 'floor-info'
    const title = document.createElement('strong')
    title.textContent = item.name
    const sub = document.createElement('span')
    sub.textContent = item.isGroup ? `群聊 · ${item.members.length} 位 AI 同事` : `单人办公室 · ${item.members.length} 位同事`
    info.append(title, sub)
    const go = document.createElement('span')
    go.className = 'floor-go'
    go.textContent = index === state.teamIndex ? '当前楼层' : '前往 →'
    card.append(badge, info, go)
    card.addEventListener('click', () => switchFloor(index))
    body.appendChild(card)
  })
  if (state.teams.length === 1) {
    const note = document.createElement('p')
    note.className = 'help-note'
    note.textContent = '目前只有一层办公室。在 DeepSeek Harness 里新建群聊并拉入同事后，这里会出现更多楼层。'
    body.appendChild(note)
  }
  openModal(makeModal({
    title: '电梯 · 选择楼层',
    sub: `当前在 F${state.teamIndex + 1} · ${team?.name || ''}`,
    body,
  }))
}

function openBoard() {
  const team = currentTeam()
  const key = conversationKey(team)
  const messages = state.conversations.get(key) || []
  const body = document.createElement('div')
  body.className = 'board-transcript'

  const minutes = state.minutes.filter((item) => item.teamId === team?.id).slice().reverse()
  minutes.forEach((item) => {
    const card = document.createElement('div')
    card.className = 'board-minutes'
    const head = document.createElement('div')
    head.className = 'board-minutes-head'
    const title = document.createElement('strong')
    title.textContent = '会议纪要'
    const time = document.createElement('span')
    time.textContent = new Date(item.at).toLocaleString('zh-CN', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
    head.append(title, time)
    const content = document.createElement('pre')
    content.textContent = item.text
    card.append(head, content)
    body.appendChild(card)
  })

  if (messages.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'board-empty'
    empty.textContent = '展板上还没有内容。先在群里说句话。'
    body.appendChild(empty)
  } else {
    for (const message of messages) {
      if (message.role === 'system') continue
      body.appendChild(buildMessageEl(message, team))
    }
  }
  openModal(makeModal({
    title: '会议室展板',
    sub: `完整对话 · ${chatTitle(team).name}`,
    body,
    wide: true,
  }))
}

function openHelp() {
  const body = document.createElement('div')
  body.innerHTML = `
    <div class="help-grid">
      <div class="help-item"><kbd>WASD</kbd><span>按屏幕方向走动</span></div>
      <div class="help-item"><kbd>Shift</kbd><span>按住跑步</span></div>
      <div class="help-item"><kbd>点击</kbd><span>走到地面指定位置</span></div>
      <div class="help-item"><kbd>E</kbd><span>靠近同事或设施后互动</span></div>
      <div class="help-item"><kbd>滚轮</kbd><span>缩放镜头</span></div>
      <div class="help-item"><kbd>右键拖</kbd><span>旋转镜头</span></div>
      <div class="help-item"><kbd>Esc</kbd><span>关闭面板 / 退出总览</span></div>
      <div class="help-item"><kbd>Enter</kbd><span>发送消息</span></div>
    </div>
    <p class="help-note">
      正在使用：${state.mode === 'demo' ? '演示团队（本地脚本）' : '本地 DeepSeek Bot 网关'}。
      群聊、私聊、记忆与模型设置仍由 DS-Bot 负责；办公室只负责把这些协作放进一个可以走进去的空间。
    </p>
    <p class="help-note">
      团队可以随时在右侧「管理」里改名、加减成员或删除；私聊窗口的「跟随」会让镜头跟着同事走；
      任务看板的「导出 / 导入」用来备份任务和会议纪要；顶栏「产物」可以查看、预览、下载和定位 AI 生成的文件。
    </p>
    <p class="help-note">
      想把它固定在桌面：可在浏览器地址栏右侧点「安装」，将办公室作为应用打开；
      也可以在项目目录运行 <code>npm run dev</code>，或先执行 <code>npm run build</code> 再运行 <code>node server.mjs</code>。
    </p>
  `
  openModal(makeModal({
    title: '怎么玩',
    sub: '五分钟就能走完一圈',
    body,
  }))
}

/* ---------------- 一键组建团队 ---------------- */

function createTeamEntry() {
  if (state.mode === 'demo') {
    toast('演示模式不会写入 DeepSeek Bot，先接入本地团队')
    return
  }
  if (!state.gatewayOk) {
    toast('本地网关没连上，先启动 DeepSeek Bot')
    return
  }
  openCreateTeam()
}

async function startCreateFlow() {
  if (!state.gatewayOk) {
    toast('本地网关没连上，先启动 DeepSeek Bot')
    return
  }
  if (!state.booted) await boot('live')
  setTimeout(openCreateTeam, 360)
}

async function refreshTeams(preferId = null) {
  const agents = await state.gateway.listAgents()
  const teams = buildTeams(agents)
  state.teams = teams.length ? teams : [EMPTY_TEAM]
  let index = preferId ? state.teams.findIndex((team) => team.id === preferId) : state.teamIndex
  if (index < 0) index = Math.min(state.teamIndex, state.teams.length - 1)
  if (index < 0) index = 0
  if (!state.office) {
    state.teamIndex = index
    renderAll()
    return
  }
  selectTeam(index)
}

function openCreateTeam() {
  if (state.creatingTeam) return
  if (state.mode === 'demo') {
    toast('演示模式不会写入 DeepSeek Bot，先接入本地团队')
    return
  }
  if (!state.gatewayOk) {
    toast('本地网关没连上，先启动 DeepSeek Bot')
    return
  }

  const draft = OPC_ROLES.map((role) => ({
    ...role,
    selected: ['lead', 'product', 'engineer'].includes(role.key),
    status: 'idle',
  }))

  const body = document.createElement('div')
  body.className = 'create-team'

  const nameField = document.createElement('label')
  nameField.className = 'create-field'
  const nameLabel = document.createElement('span')
  nameLabel.textContent = '团队名'
  const nameInput = document.createElement('input')
  nameInput.type = 'text'
  nameInput.value = 'OPC 团队'
  nameInput.maxLength = 24
  nameInput.spellcheck = false
  nameField.append(nameLabel, nameInput)

  const listHead = document.createElement('div')
  listHead.className = 'create-list-head'
  listHead.innerHTML = '<strong>这次要创建哪些同事</strong><span>已有的同事不会被改动</span>'

  const list = document.createElement('div')
  list.className = 'role-list'

  const rows = draft.map((role) => {
    const row = document.createElement('div')
    row.className = `role-row${role.selected ? ' on' : ''}`

    const check = document.createElement('input')
    check.type = 'checkbox'
    check.className = 'role-check'
    check.checked = role.selected
    check.addEventListener('change', () => {
      role.selected = check.checked
      row.classList.toggle('on', check.checked)
      update()
    })

    const avatar = document.createElement('span')
    avatar.className = 'role-avatar'
    avatar.style.background = `linear-gradient(145deg, ${colorOf(null, draft.indexOf(role))}, ${colorOf(null, draft.indexOf(role))}aa)`
    avatar.textContent = initialOf(role.name)

    const main = document.createElement('span')
    main.className = 'role-main'
    const label = document.createElement('strong')
    label.textContent = role.label
    const brief = document.createElement('span')
    brief.textContent = role.brief
    main.append(label, brief)

    const nameEdit = document.createElement('input')
    nameEdit.type = 'text'
    nameEdit.className = 'role-name'
    nameEdit.value = role.name
    nameEdit.maxLength = 12
    nameEdit.spellcheck = false
    nameEdit.title = 'AI 同事的名字'
    nameEdit.addEventListener('input', () => {
      role.name = nameEdit.value
      avatar.textContent = initialOf(nameEdit.value)
      update()
    })
    nameEdit.addEventListener('click', (event) => event.stopPropagation())

    const statusEl = document.createElement('span')
    statusEl.className = 'role-state'

    row.addEventListener('click', (event) => {
      if (event.target === check || event.target === nameEdit) return
      check.checked = !check.checked
      role.selected = check.checked
      row.classList.toggle('on', check.checked)
      update()
    })

    row.append(check, avatar, main, nameEdit, statusEl)
    list.appendChild(row)
    return { role, row, check, nameEdit, statusEl }
  })

  const summary = document.createElement('p')
  summary.className = 'create-summary'

  const error = document.createElement('p')
  error.className = 'create-error'
  error.hidden = true

  const actions = document.createElement('div')
  actions.className = 'create-actions'
  const cancel = document.createElement('button')
  cancel.className = 'secondary-btn'
  cancel.textContent = '取消'
  cancel.addEventListener('click', closeModal)
  const confirm = document.createElement('button')
  confirm.className = 'primary-btn'
  confirm.textContent = '创建团队'
  actions.append(cancel, confirm)

  const pickedRoles = () => draft.filter((role) => role.selected && role.name.trim())

  const update = () => {
    const picked = pickedRoles()
    const teamName = nameInput.value.trim()
    summary.textContent = picked.length
      ? `将创建 ${picked.length} 位 AI 同事和 1 个群聊「${teamName || '未命名团队'}」。只新增，不会改动或删除已有同事。`
      : '至少选择一位同事，并给它起个名字。'
    confirm.disabled = picked.length === 0 || !teamName
  }
  nameInput.addEventListener('input', update)
  confirm.addEventListener('click', () => submit())

  body.append(nameField, listHead, list, summary, error, actions)
  update()

  openModal(
    makeModal({
      title: '一键组建 OPC 团队',
      sub: '会在本地 DeepSeek Bot 里真实创建，之后也能在 Harness 里正常使用',
      body,
    }),
  )

  async function submit() {
    if (state.creatingTeam) return
    const picked = pickedRoles()
    const teamName = nameInput.value.trim()
    if (!picked.length || !teamName) return

    state.creatingTeam = true
    error.hidden = true
    confirm.disabled = true
    cancel.disabled = true
    nameInput.disabled = true
    rows.forEach(({ check, nameEdit }) => {
      check.disabled = true
      nameEdit.disabled = true
    })

    let existingIds = new Set()
    const created = []
    const createdIds = []
    try {
      const before = await state.gateway.listAgents()
      existingIds = new Set((before || []).map((agent) => agent.id))

      for (const role of picked) {
        const row = rows.find((item) => item.role === role)
        if (row) {
          row.statusEl.textContent = '创建中'
          row.statusEl.className = 'role-state running'
        }
        const result = await state.gateway.createAgent({
          name: role.name.trim(),
          title: role.title,
          description: role.brief,
        })
        const agentId = result?.agent?.id || result?.id || null
        if (agentId) createdIds.push(agentId)
        created.push(role)
        if (row) {
          row.statusEl.textContent = '已创建'
          row.statusEl.className = 'role-state done'
        }
        confirm.textContent = `正在创建 ${created.length}/${picked.length}`
      }

      let memberIds = createdIds.slice()
      if (memberIds.length < picked.length) {
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const after = await state.gateway.listAgents()
          const fresh = (after || []).filter((agent) => agent && !agent.isGroup && !existingIds.has(agent.id))
          const matched = []
          const used = new Set()
          for (const role of picked) {
            const hit = fresh.find((agent) => !used.has(agent.id) && agent.name === role.name.trim())
            if (hit) {
              used.add(hit.id)
              matched.push(hit.id)
            }
          }
          for (const agent of fresh) {
            if (matched.length >= picked.length) break
            if (!used.has(agent.id)) {
              used.add(agent.id)
              matched.push(agent.id)
            }
          }
          if (matched.length >= picked.length) {
            memberIds = matched
            break
          }
          await new Promise((resolve) => setTimeout(resolve, 350))
        }
      }

      const group = await state.gateway.createGroup({
        name: teamName,
        description: 'OPC 团队群聊：派活、评审、复盘都在这里。',
        memberAgentIds: memberIds,
      })

      await refreshTeams(group?.agent?.id || group?.id || null)
      state.creatingTeam = false
      closeModal()
      toast(`已创建「${teamName}」· ${picked.length} 位同事`)
      pushMessage(conversationKey(), {
        role: 'system',
        id: `sys-team-${Date.now()}`,
        text: `团队组建完成：${picked.map((role) => role.name).join('、')}。把今天最重要的一件事发到群里，主理人会帮你拆。`,
        ts: Date.now(),
      })
    } catch (err) {
      state.creatingTeam = false
      cancel.disabled = false
      nameInput.disabled = false
      rows.forEach(({ check, nameEdit }) => {
        check.disabled = false
        nameEdit.disabled = false
      })
      confirm.disabled = false
      confirm.textContent = '重新提交'
      error.hidden = false
      error.textContent = created.length
        ? `中断了：${err.message}。已经创建的 ${created.map((role) => role.name).join('、')} 会保留在 DeepSeek Bot 里，可以到 Harness 中手动处理。`
        : `创建失败：${err.message}。检查一下本地网关，或者稍后再试。`
    }
  }
}

/* ---------------- 团队管理 ---------------- */

function adminMemberRow(member, readOnly = false) {
  const row = document.createElement('label')
  row.className = 'admin-member'
  const check = document.createElement('input')
  check.type = 'checkbox'
  check.className = 'role-check'
  check.checked = true
  check.disabled = readOnly
  const name = document.createElement('span')
  name.className = 'admin-name'
  name.textContent = member.name
  const role = document.createElement('span')
  role.className = 'admin-role'
  role.textContent = member.role || member.description || 'AI 同事'
  row.append(check, name, role)
  return { row, check }
}

async function openTeamAdmin() {
  const originalTeam = currentTeam()
  if (!originalTeam) return
  if (state.mode === 'demo') {
    toast('演示模式不能修改 DS-Bot 里的团队')
    return
  }
  if (!state.gatewayOk) {
    toast('本地网关没连上')
    return
  }

  const body = document.createElement('div')
  body.className = 'admin-team'
  const loading = document.createElement('p')
  loading.className = 'help-note'
  loading.textContent = '正在读取团队信息…'
  body.appendChild(loading)
  const modal = makeModal({
    title: '团队管理',
    sub: '编辑个人资料、调整成员，或彻底删除同事',
    body,
    wide: true,
  })
  openModal(modal)

  let agents = []
  try {
    agents = await state.gateway.listAgents()
  } catch (error) {
    loading.textContent = `读取失败：${error.message}`
    return
  }
  if (!body.isConnected) return
  const team = state.teams[state.teamIndex]
  if (!team || team.id !== originalTeam.id) return
  const people = (agents || []).filter((agent) => agent && !agent.isGroup && agent.id)
  body.innerHTML = ''

  const error = document.createElement('p')
  error.className = 'create-error'
  error.hidden = true
  const note = document.createElement('p')
  note.className = 'help-note admin-explainer'
  note.textContent = team.isGroup
    ? '勾选后保存，只调整谁在这个群里；取消勾选是“移出群聊”，不会删除同事。点个人右侧的编辑或删除，可管理本人。'
    : '当前是单人办公室。这里可以编辑或彻底删除同事，也可以新建同事；要组建多人团队，点左下“组建”。'

  let nameInput = null
  if (team.isGroup) {
    const nameField = document.createElement('label')
    nameField.className = 'create-field'
    const nameLabel = document.createElement('span')
    nameLabel.textContent = '团队名'
    nameInput = document.createElement('input')
    nameInput.type = 'text'
    nameInput.maxLength = 24
    nameInput.value = team.name
    nameInput.spellcheck = false
    nameField.append(nameLabel, nameInput)
    body.appendChild(nameField)
  }

  const listHead = document.createElement('div')
  listHead.className = 'create-list-head'
  const heading = document.createElement('strong')
  heading.textContent = team.isGroup ? '群成员与全部同事' : '当前同事'
  const hint = document.createElement('span')
  hint.textContent = team.isGroup ? '勾选状态决定群成员；编辑和删除只作用于本人' : '个人资料会同步到 Harness'
  listHead.append(heading, hint)

  const selected = new Set(team.members.map((member) => member.id))
  const rows = []
  const list = document.createElement('div')
  list.className = 'admin-members'

  const openProfileEditor = (agent) => {
    const editor = document.createElement('form')
    editor.className = 'profile-editor'
    const makeField = (labelText, value, maxLength, multiline = false) => {
      const label = document.createElement('label')
      label.className = 'create-field'
      const span = document.createElement('span')
      span.textContent = labelText
      const input = document.createElement(multiline ? 'textarea' : 'input')
      if (!multiline) input.type = 'text'
      input.maxLength = maxLength
      input.value = value || ''
      input.rows = multiline ? 3 : undefined
      label.append(span, input)
      editor.appendChild(label)
      return input
    }
    const nameEdit = makeField('同事名字', agent.name, 24)
    const titleEdit = makeField('职务 / 角色', agent.title || '', 80)
    const descEdit = makeField('职责说明', agent.description || '', 500, true)
    const editorError = document.createElement('p')
    editorError.className = 'create-error'
    editorError.hidden = true
    const actions = document.createElement('div')
    actions.className = 'admin-actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'secondary-btn'
    cancel.textContent = '取消'
    const save = document.createElement('button')
    save.type = 'submit'
    save.className = 'primary-btn'
    save.textContent = '保存资料'
    actions.append(cancel, save)
    editor.append(editorError, actions)

    const profileModal = makeModal({
      title: `编辑 ${agent.name}`,
      sub: '保存后同步到 DS-Bot、Harness 和办公室名牌',
      body: editor,
    })
    openModal(profileModal)
    nameEdit.focus()
    nameEdit.select()
    cancel.addEventListener('click', () => openTeamAdmin())
    editor.addEventListener('submit', async (event) => {
      event.preventDefault()
      editorError.hidden = true
      let profile
      try {
        profile = normalizeProfileDraft(agent, {
          name: nameEdit.value,
          title: titleEdit.value,
          description: descEdit.value,
        })
      } catch (err) {
        editorError.hidden = false
        editorError.textContent = err.message
        return
      }
      save.disabled = true
      cancel.disabled = true
      save.textContent = '保存中…'
      try {
        await state.gateway.updateAgent(agent.id, profile)
        closeModal()
        await refreshTeams(team.id)
        toast(`${profile.name} 的资料已更新`)
        await openTeamAdmin()
      } catch (err) {
        save.disabled = false
        cancel.disabled = false
        save.textContent = '保存资料'
        editorError.hidden = false
        editorError.textContent = `保存失败：${err.message}`
      }
    })
  }

  const confirmDeletePerson = (agent) => {
    const dialog = document.createElement('div')
    dialog.className = 'delete-confirm'
    const title = document.createElement('strong')
    title.textContent = `彻底删除「${agent.name}」？`
    const text = document.createElement('p')
    text.textContent = '这会删除该同事的配置和全部私聊记录，且无法撤销。若只是不想让他留在当前团队，请取消勾选后保存，不要使用彻底删除。'
    const checkLabel = document.createElement('label')
    checkLabel.className = 'delete-check'
    const check = document.createElement('input')
    check.type = 'checkbox'
    const checkText = document.createElement('span')
    checkText.textContent = `我确认要永久删除 ${agent.name}，并了解私聊记录无法恢复`
    checkLabel.append(check, checkText)
    const actions = document.createElement('div')
    actions.className = 'admin-actions'
    const cancel = document.createElement('button')
    cancel.className = 'secondary-btn'
    cancel.textContent = '取消'
    const confirm = document.createElement('button')
    confirm.className = 'danger-btn armed'
    confirm.textContent = '彻底删除'
    confirm.disabled = true
    actions.append(cancel, confirm)
    dialog.append(title, text, checkLabel, actions)
    const confirmModal = makeModal({ title: '删除同事', sub: '高风险操作，请再次确认', body: dialog })
    openModal(confirmModal)
    check.addEventListener('change', () => { confirm.disabled = !check.checked })
    cancel.addEventListener('click', () => openTeamAdmin())
    confirm.addEventListener('click', async () => {
      if (!check.checked) return
      confirm.disabled = true
      cancel.disabled = true
      confirm.textContent = '删除中…'
      try {
        await state.gateway.deleteAgent(agent.id)
        cleanupDeletedAgent(state, agent.id, { teamId: team.id })
        closeModal()
        await refreshTeams(team.id)
        toast(`已彻底删除「${agent.name}」`)
      } catch (err) {
        confirm.disabled = false
        cancel.disabled = false
        confirm.textContent = '彻底删除'
        const failure = document.createElement('p')
        failure.className = 'create-error'
        failure.textContent = `删除失败：${err.message}`
        dialog.insertBefore(failure, actions)
      }
    })
  }

  for (const agent of people) {
    const row = document.createElement('div')
    row.className = 'admin-member'
    if (!team.isGroup) row.classList.add('single')
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.className = 'role-check'
    check.checked = team.isGroup ? selected.has(agent.id) : true
    check.disabled = !team.isGroup
    check.title = team.isGroup ? `是否留在${team.name}` : '单人办公室成员'
    if (team.isGroup) {
      check.addEventListener('change', () => {
        if (check.checked) selected.add(agent.id)
        else selected.delete(agent.id)
      })
    }
    const name = document.createElement('span')
    name.className = 'admin-name'
    name.textContent = agent.name
    const role = document.createElement('span')
    role.className = 'admin-role'
    role.textContent = agent.title || agent.description || 'AI 同事'
    const personActions = document.createElement('span')
    personActions.className = 'admin-person-actions'
    const edit = document.createElement('button')
    edit.className = 'text-btn'
    edit.textContent = '编辑资料'
    edit.addEventListener('click', () => openProfileEditor(agent))
    const removePerson = document.createElement('button')
    removePerson.className = 'text-btn danger-text'
    removePerson.textContent = '彻底删除'
    removePerson.addEventListener('click', () => confirmDeletePerson(agent))
    personActions.append(edit, removePerson)
    row.append(check, name, role, personActions)
    rows.push({ agent, check })
    list.appendChild(row)
  }

  if (!people.length) {
    const empty = document.createElement('p')
    empty.className = 'help-note'
    empty.textContent = '还没有 AI 同事。点下面的“新建同事”开始。'
    list.appendChild(empty)
  }

  const actions = document.createElement('div')
  actions.className = 'admin-actions'
  const leftActions = document.createElement('div')
  leftActions.className = 'admin-action-group'
  const createPerson = document.createElement('button')
  createPerson.className = 'secondary-btn'
  createPerson.textContent = '新建同事'
  createPerson.addEventListener('click', () => openCreateAgent())
  leftActions.appendChild(createPerson)

  const rightActions = document.createElement('div')
  rightActions.className = 'admin-action-group'
  let deleteGroupButton = null
  const save = document.createElement('button')
  save.className = 'primary-btn'
  save.textContent = '保存成员修改'
  rightActions.append(save)
  actions.append(leftActions, rightActions)

  save.addEventListener('click', async () => {
    error.hidden = true
    let memberIds
    try {
      memberIds = groupMemberIds(people, rows.filter((row) => row.check.checked).map((row) => row.agent.id))
    } catch (err) {
      error.hidden = false
      error.textContent = err.message
      return
    }
    const name = nameInput?.value.trim() || team.name
    if (team.isGroup && !name) {
      error.hidden = false
      error.textContent = '团队名不能为空。'
      return
    }
    save.disabled = true
    if (team.isGroup) deleteGroupButton.disabled = true
    save.textContent = '保存中…'
    try {
      if (team.isGroup && name !== team.name) {
        const group = agents.find((agent) => agent.id === team.id)
        await state.gateway.updateAgent(team.id, normalizeProfileDraft(group, {
          name,
          title: group?.title || '',
          description: group?.description || '',
        }))
      }
      if (team.isGroup) {
        const currentIds = team.members.map((member) => member.id)
        const removed = removedMemberIds(currentIds, memberIds)
        await state.gateway.setGroupMembers(team.id, memberIds)
        for (const id of removed) {
          if (conversationKey(team) === id) {
            state.targets.set(team.id, null)
            state.conversationEpoch += 1
          }
          stopPolling(id)
          for (const task of state.tasks) {
            if (task.assigneeId === id) stopTaskWatcher(task.id)
          }
        }
      }
      closeModal()
      await refreshTeams(team.id)
      toast(team.isGroup ? '团队名称和成员已更新' : '当前没有需要保存的成员变更')
    } catch (err) {
      save.disabled = false
      if (team.isGroup) deleteGroupButton.disabled = false
      save.textContent = '保存成员修改'
      error.hidden = false
      error.textContent = `保存失败：${err.message}`
    }
  })

  // 用独立确认弹窗完成高风险群删除，避免倒计时按钮造成误操作。
  deleteGroupButton = (() => {
    const trigger = document.createElement('button')
    trigger.className = 'danger-btn'
    trigger.textContent = '删除这个群聊'
    trigger.addEventListener('click', () => {
      const dialog = document.createElement('div')
      dialog.className = 'delete-confirm'
      const title = document.createElement('strong')
      title.textContent = `删除群聊「${team.name}」？`
      const text = document.createElement('p')
      text.textContent = '群聊记录和群设置会被删除；群里的同事本人不会被删除，仍可在 Harness 和其他办公室楼层使用。此操作无法撤销。'
      const checkLabel = document.createElement('label')
      checkLabel.className = 'delete-check'
      const check = document.createElement('input')
      check.type = 'checkbox'
      const span = document.createElement('span')
      span.textContent = '我确认删除这个群聊及其聊天记录，同事本人保留'
      checkLabel.append(check, span)
      const dialogActions = document.createElement('div')
      dialogActions.className = 'admin-actions'
      const cancel = document.createElement('button')
      cancel.className = 'secondary-btn'
      cancel.textContent = '取消'
      const confirm = document.createElement('button')
      confirm.className = 'danger-btn armed'
      confirm.textContent = '确认删除群聊'
      confirm.disabled = true
      dialogActions.append(cancel, confirm)
      dialog.append(title, text, checkLabel, dialogActions)
      const confirmModal = makeModal({ title: '删除群聊', sub: '高风险操作，请再次确认', body: dialog })
      openModal(confirmModal)
      check.addEventListener('change', () => { confirm.disabled = !check.checked })
      cancel.addEventListener('click', () => openTeamAdmin())
      confirm.addEventListener('click', async () => {
        if (!check.checked) return
        confirm.disabled = true
        cancel.disabled = true
        confirm.textContent = '删除中…'
        try {
          await state.gateway.deleteAgent(team.id)
          cleanupDeletedAgent(state, team.id, { teamId: team.id, deleteGroup: true })
          closeModal()
          await refreshTeams(null)
          toast(`已删除群聊「${team.name}」，同事本人仍保留`)
        } catch (err) {
          confirm.disabled = false
          cancel.disabled = false
          confirm.textContent = '确认删除群聊'
          const failure = document.createElement('p')
          failure.className = 'create-error'
          failure.textContent = `删除失败：${err.message}`
          dialog.insertBefore(failure, dialogActions)
        }
      })
    })
    return trigger
  })()
  if (team.isGroup) rightActions.prepend(deleteGroupButton)

  body.append(note, listHead, list, error, actions)
}

function openCreateAgent() {
  const body = document.createElement('form')
  body.className = 'create-team single-agent-create'
  const makeField = (labelText, maxLength, multiline = false) => {
    const label = document.createElement('label')
    label.className = 'create-field'
    const span = document.createElement('span')
    span.textContent = labelText
    const input = document.createElement(multiline ? 'textarea' : 'input')
    if (!multiline) input.type = 'text'
    input.maxLength = maxLength
    input.rows = multiline ? 3 : undefined
    label.append(span, input)
    body.appendChild(label)
    return input
  }
  const nameInput = makeField('同事名字', 24)
  nameInput.placeholder = '例如：小雅'
  const titleInput = makeField('职务 / 角色', 80)
  titleInput.placeholder = '例如：运营 · 用户增长'
  const descInput = makeField('职责说明', 500, true)
  descInput.placeholder = '例如：负责活动策划、用户反馈整理和周报复盘。'
  const error = document.createElement('p')
  error.className = 'create-error'
  error.hidden = true
  const actions = document.createElement('div')
  actions.className = 'admin-actions'
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'secondary-btn'
  cancel.textContent = '取消'
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.className = 'primary-btn'
  submit.textContent = '创建同事'
  actions.append(cancel, submit)
  body.append(error, actions)
  const modal = makeModal({ title: '新建一位 AI 同事', sub: '只创建本人，不会自动加入群聊', body })
  openModal(modal)
  nameInput.focus()
  cancel.addEventListener('click', () => openTeamAdmin())
  body.addEventListener('submit', async (event) => {
    event.preventDefault()
    error.hidden = true
    let profile
    try {
      profile = normalizeProfileDraft({}, {
        name: nameInput.value,
        title: titleInput.value || 'AI 同事',
        description: descInput.value || '在办公室中协助完成任务。',
      })
    } catch (err) {
      error.hidden = false
      error.textContent = err.message
      return
    }
    submit.disabled = true
    cancel.disabled = true
    submit.textContent = '创建中…'
    try {
      await state.gateway.createAgent(profile)
      closeModal()
      await refreshTeams(null)
      toast(`已创建「${profile.name}」`)
    } catch (err) {
      submit.disabled = false
      cancel.disabled = false
      submit.textContent = '创建同事'
      error.hidden = false
      error.textContent = `创建失败：${err.message}`
    }
  })
}

let modalTitleSequence = 0

function makeModal({ title, sub, body, wide = false }) {
  const modal = document.createElement('div')
  modal.className = `modal${wide ? ' wide' : ''}`
  modal.setAttribute('role', 'dialog')
  modal.setAttribute('aria-modal', 'true')
  const titleId = `modal-title-${++modalTitleSequence}`
  modal.setAttribute('aria-labelledby', titleId)
  const head = document.createElement('div')
  head.className = 'modal-head'
  const text = document.createElement('div')
  const h = document.createElement('h3')
  h.id = titleId
  h.textContent = title
  const p = document.createElement('p')
  p.textContent = sub || ''
  text.append(h)
  if (sub) text.appendChild(p)
  const close = document.createElement('button')
  close.className = 'modal-close'
  close.textContent = '×'
  close.title = '关闭'
  close.addEventListener('click', closeModal)
  head.append(text, close)
  const bodyEl = document.createElement('div')
  bodyEl.className = 'modal-body'
  bodyEl.appendChild(body)
  modal.append(head, bodyEl)
  return modal
}

function openModal(modal) {
  if (!els.modalRoot.classList.contains('open')) {
    state.modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  }
  els.modalRoot.innerHTML = ''
  els.modalRoot.appendChild(modal)
  els.modalRoot.classList.add('open')
  const focusTarget = modal.querySelector('input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), button:not(:disabled), [tabindex="0"]')
  requestAnimationFrame(() => (focusTarget || modal.querySelector('.modal-close'))?.focus())
}

function closeModal() {
  const returnFocus = state.modalReturnFocus
  els.modalRoot.classList.remove('open')
  state.modalReturnFocus = null
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
  els.modalRoot.innerHTML = ''
}

function handleModalKeyboard(event) {
  if (!els.modalRoot.classList.contains('open')) return false
  if (event.isComposing || event.keyCode === 229) return false
  const modal = els.modalRoot.querySelector('.modal')
  if (!modal) return false
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeModal()
    return true
  }
  if (event.key !== 'Tab') return false
  const focusable = [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]')]
    .filter((element) => element.getClientRects().length > 0)
  if (!focusable.length) {
    event.preventDefault()
    return true
  }
  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
    event.preventDefault()
    first.focus()
  }
  return true
}

/* ---------------- 声音、光线与拍照 ---------------- */

const LIGHT_ORDER = ['auto', 'day', 'night']
const LIGHT_LABELS = { auto: '光线 自动', day: '光线 白天', night: '光线 夜晚' }

function updateSoundLabel() {
  els.btnSound.textContent = sfx.enabled ? '声音 开' : '声音 关'
  els.btnSound.classList.toggle('off', !sfx.enabled)
  els.btnSound.setAttribute('aria-pressed', String(sfx.enabled))
  els.btnSound.setAttribute('aria-label', sfx.enabled ? '关闭提示音，当前已开启' : '开启提示音并试听')
  els.btnSound.title = sfx.enabled ? '提示音已开启；点击关闭' : '提示音已关闭；点击开启并试听'
}

function applyLight(mode, { persist = true } = {}) {
  state.light = LIGHT_ORDER.includes(mode) ? mode : 'auto'
  if (persist) {
    try {
      localStorage.setItem('opc:light', state.light)
    } catch {
      // 忽略存储失败
    }
  }
  els.btnLight.textContent = LIGHT_LABELS[state.light]
  els.btnLight.title =
    state.light === 'auto' ? '光线：跟随本地时间' : state.light === 'day' ? '光线：固定白天' : '光线：固定夜晚'
  state.office?.setTimeOfDay(state.light)
}

function cycleLight() {
  const next = LIGHT_ORDER[(LIGHT_ORDER.indexOf(state.light) + 1) % LIGHT_ORDER.length]
  applyLight(next)
  toast(next === 'auto' ? '光线跟随本地时间' : next === 'day' ? '已切到白天' : '已切到夜晚')
  sfx.reply()
}

function enterPhoto() {
  if (!state.office || state.photo) return
  state.photo = true
  closeModal()
  document.body.classList.add('photo-mode')
  els.photoBar.classList.add('visible')
  toast('拍照模式：拖拽调整角度，按 Esc 退出', 3200)
}

function exitPhoto() {
  if (!state.photo) return
  state.photo = false
  document.body.classList.remove('photo-mode')
  els.photoBar.classList.remove('visible')
}

function savePhoto() {
  const data = state.office?.capture()
  if (!data) return
  const link = document.createElement('a')
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  link.href = data
  link.download = `DHS-OPC-Office-${stamp}.png`
  document.body.appendChild(link)
  link.click()
  link.remove()
  toast('照片已保存到下载文件夹')
}

/* ---------------- 事件绑定 ---------------- */

function autoGrow() {
  const input = els.chatInput
  input.style.height = 'auto'
  input.style.height = `${Math.min(96, input.scrollHeight)}px`
}

function bindJoystick() {
  const el = els.joystick
  if (!el) return
  const knob = el.querySelector('span')
  let active = false

  const move = (event) => {
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const radius = rect.width / 2
    let dx = (event.clientX - cx) / radius
    let dy = (event.clientY - cy) / radius
    const len = Math.hypot(dx, dy)
    if (len > 1) {
      dx /= len
      dy /= len
    }
    knob.style.transform = `translate(${(dx * radius * 0.55).toFixed(1)}px, ${(dy * radius * 0.55).toFixed(1)}px)`
    state.office?.setMoveInput(dx, dy)
  }

  const stop = () => {
    active = false
    knob.style.transform = 'translate(0, 0)'
    state.office?.setMoveInput(0, 0)
  }

  el.addEventListener('pointerdown', (event) => {
    active = true
    el.setPointerCapture(event.pointerId)
    move(event)
  })
  el.addEventListener('pointermove', (event) => {
    if (active) move(event)
  })
  el.addEventListener('pointerup', stop)
  el.addEventListener('pointercancel', stop)
}

function bindEvents() {
  bindJoystick()
  els.startDemo.addEventListener('click', () => boot('demo'))
  els.startLive.addEventListener('click', () => boot('live'))
  els.startCreate.addEventListener('click', startCreateFlow)

  els.gatewayUrl.addEventListener('change', () => {
    const value = els.gatewayUrl.value.trim() || '/gw'
    state.gateway = new Gateway(value)
    detectGateway()
  })

  els.sendBtn.addEventListener('click', sendMessage)
  els.chatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      sendMessage()
    }
  })
  els.chatInput.addEventListener('input', autoGrow)

  els.chatToggle.addEventListener('click', () => {
    els.chatDock.classList.toggle('collapsed')
    els.chatToggle.textContent = els.chatDock.classList.contains('collapsed') ? '展开' : '收起'
  })

  els.btnOverview.addEventListener('click', () => state.office?.overview())
  els.btnArtifacts.addEventListener('click', openArtifactsPanel)
  els.btnHelp.addEventListener('click', openHelp)
  els.endMeeting.addEventListener('click', () => state.office?.endMeeting())

  els.btnSound.addEventListener('click', () => {
    const wasEnabled = sfx.enabled
    const on = sfx.toggle()
    updateSoundLabel()
    if (on && wasEnabled) sfx.preview()
    toast(on ? (wasEnabled ? '正在试听提示音' : '提示音已开启，试听中') : '提示音已关闭')
  })
  els.btnLight.addEventListener('click', cycleLight)
  els.btnPhoto.addEventListener('click', enterPhoto)
  els.photoSave.addEventListener('click', savePhoto)
  els.photoExit.addEventListener('click', exitPhoto)

  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action
      if (action === 'create') createTeamEntry()
      if (action === 'tasks') openTaskPanel()
      if (action === 'admin') openTeamAdmin()
      if (action === 'meeting') toggleMeeting()
      if (action === 'coffee') state.office?.goToCoffee()
      if (action === 'elevator') openElevator()
      if (action === 'board') openBoard()
      if (action === 'rotate') state.office?.rotate(1)
    })
  })

  els.modalRoot.addEventListener('click', (event) => {
    if (event.target === els.modalRoot) closeModal()
  })

  window.addEventListener('keydown', (event) => {
    if (handleModalKeyboard(event)) return
    if (event.key !== 'Escape') return
    if (state.photo) {
      exitPhoto()
      return
    }
    closeModal()
  })
}

/* ---------------- 启动 ---------------- */

state.tasks = loadJSON(TASK_KEY)
state.minutes = loadJSON(MINUTE_KEY)
state.light = safeStorageGet(() => window.localStorage, 'opc:light', 'auto') || 'auto'
applyLight(state.light, { persist: false })
updateSoundLabel()

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

bindEvents()
detectGateway()
void refreshArtifactCount()
setInterval(() => {
  if (!els.modalRoot.classList.contains('open')) void refreshArtifactCount()
}, 30_000)
document.title = 'DHS OPC Office'
