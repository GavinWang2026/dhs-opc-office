import * as THREE from 'three'
import { buildOffice, LAYOUT } from './world.js'
import { Character, pickColors } from './characters.js'
import { NavGrid } from './navigation.js'

const VIEW_SIZE = 22
const PLAYER_SPEED = 2.5
const RUN_SPEED = 4.3

function disposeTree(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose()
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (m.map) m.map.dispose()
        m.dispose()
      }
    }
  })
}

export class Office {
  constructor(container, bubbleLayer, callbacks = {}) {
    this.container = container
    this.bubbleLayer = bubbleLayer
    this.callbacks = callbacks
    this.lastFrame = performance.now()
    this.disposed = false
    this.team = null
    this.members = new Map()
    this.bubbles = new Map()
    this.taskChips = new Map()
    this.keys = new Set()
    this.path = []
    this.playerPath = []
    this.player = null
    this.seated = false
    this.meeting = false
    this.overviewMode = false
    this.currentHint = null
    this.focusTimer = 0
    this.focusPoint = new THREE.Vector3()
    this.yaw = Math.PI / 4
    this.yawTarget = Math.PI / 4
    this.pitch = 0.62
    this.zoom = 1
    this.zoomTarget = 1
    this.camTarget = new THREE.Vector3(0, 0.7, 0)
    this.pointer = { down: false, moved: 0, x: 0, y: 0, button: 0 }
    this.hintCooldown = 0
    this.timeOverride = null
    this.followId = null
    this.moveInput = { x: 0, z: 0 }
    this.lastTime = performance.now()

    this.scene = new THREE.Scene()
    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200)
    this.camera.position.set(30, 30, 30)

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    container.appendChild(this.renderer.domElement)
    this.renderer.domElement.className = 'office-canvas'

    this.raycaster = new THREE.Raycaster()
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
    this.ndc = new THREE.Vector2()

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()

    this.bindInput()
    this.applyTimeOfDay()
    this.timeTimer = setInterval(() => this.applyTimeOfDay(), 60_000)
    this.animate = this.animate.bind(this)
    if (import.meta.env.DEV) window.__opcOffice = this
    requestAnimationFrame(this.animate)
  }

  bindInput() {
    this.onKeyDown = (event) => {
      const target = event.target
      const editing = target instanceof HTMLElement && (
        target.matches('input, textarea, select, button, a[href], [contenteditable="true"]')
        || target.closest('.modal-root.open, .chat-dock, .start-screen')
      )
      if (editing) {
        this.keys.clear()
        return
      }
      const key = event.key.toLowerCase()
      this.keys.add(key)
      if (key === 'shift') this.keys.add('shift')
      if (key === 'e') this.interact()
      if (key === 'escape') {
        this.overview(false)
        this.callbacks.onEscape?.()
      }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
        event.preventDefault()
      }
    }
    this.onKeyUp = (event) => this.keys.delete(event.key.toLowerCase())

    this.onPointerDown = (event) => {
      if (event.button !== 0) return
      this.pointer.down = true
      this.pointer.moved = 0
      this.pointer.x = event.clientX
      this.pointer.y = event.clientY
      this.pointer.button = event.button
    }
    this.onPointerMove = (event) => {
      if (!this.pointer.down) return
      const dx = event.clientX - this.pointer.x
      const dy = event.clientY - this.pointer.y
      this.pointer.moved += Math.abs(dx) + Math.abs(dy)
      this.pointer.x = event.clientX
      this.pointer.y = event.clientY
      if (this.pointer.button === 2 || this.pointer.button === 1) {
        this.yawTarget -= dx * 0.006
        this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.004, 0.35, 1.05)
      }
    }
    this.onPointerUp = (event) => {
      const wasClick = this.pointer.down && this.pointer.moved < 7 && this.pointer.button === 0
      this.pointer.down = false
      if (!wasClick) return
      const rect = this.renderer.domElement.getBoundingClientRect()
      this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
      this.raycaster.setFromCamera(this.ndc, this.camera)
      const hit = new THREE.Vector3()
      if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
        this.walkPlayerTo(hit.x, hit.z)
      }
    }
    this.onContextMenu = (event) => event.preventDefault()
    this.onWheel = (event) => {
      event.preventDefault()
      this.zoomTarget = THREE.MathUtils.clamp(this.zoomTarget - Math.sign(event.deltaY) * 0.09, 0.62, 2.4)
    }

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointermove', this.onPointerMove)
    window.addEventListener('pointerup', this.onPointerUp)
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu)
    this.renderer.domElement.addEventListener('wheel', this.onWheel, { passive: false })
  }

  resize() {
    const rect = this.container.getBoundingClientRect()
    const width = Math.max(1, rect.width)
    const height = Math.max(1, rect.height)
    const aspect = width / height
    this.camera.left = (-VIEW_SIZE * aspect) / 2
    this.camera.right = (VIEW_SIZE * aspect) / 2
    this.camera.top = VIEW_SIZE / 2
    this.camera.bottom = -VIEW_SIZE / 2
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height, false)
  }

  applyTimeOfDay() {
    if (!this.world) return
    const real = new Date().getHours() + new Date().getMinutes() / 60
    const hour = this.timeOverride === 'day' ? 13.5 : this.timeOverride === 'night' ? 0.5 : real
    const daylight = Math.max(0.12, Math.sin(((hour - 6) / 12) * Math.PI))
    const warm = hour < 8 || hour > 17
    const { sun, hemi, lamps } = this.world.lights
    sun.intensity = 0.6 + daylight * 2.1
    sun.color.setHex(warm ? 0xffd9a8 : 0xfff3dd)
    sun.position.set(Math.cos((hour / 24) * Math.PI * 2) * 16, 10 + daylight * 10, 9)
    hemi.intensity = 0.6 + daylight * 0.65
    lamps.forEach((lamp) => {
      lamp.intensity = daylight < 0.55 ? 18 : 10
    })
    this.renderer.toneMappingExposure = 0.85 + daylight * 0.3
  }

  setTimeOfDay(mode) {
    this.timeOverride = mode === 'auto' ? null : mode
    this.applyTimeOfDay()
  }

  capture() {
    if (!this.renderer) return null
    this.renderer.render(this.scene, this.camera)
    return this.renderer.domElement.toDataURL('image/png')
  }

  setTeam(team, { preservePlayer = true } = {}) {
    this.team = team
    this.clearTeam()
    this.members.clear()
    this.bubbles.forEach((el) => el.remove())
    this.bubbles.clear()
    this.taskChips.forEach((el) => el.remove())
    this.taskChips.clear()
    this.followId = null
    this.moveInput = { x: 0, z: 0 }
    this.setBoardNote('')
    this.path = []
    this.playerPath = []
    this.seated = false
    this.meeting = false
    this.currentHint = null
    this.focusTimer = 0

    const memberCount = Math.min(12, team.members.length)
    this.world = buildOffice({ memberCount })
    this.scene.add(this.world.root)
    this.nav = new NavGrid({
      minX: LAYOUT.walk.minX,
      maxX: LAYOUT.walk.maxX,
      minZ: LAYOUT.walk.minZ,
      maxZ: LAYOUT.walk.maxZ,
      cell: 0.35,
      obstacles: this.world.obstacles,
      padding: 0.32,
    })

    this.player = new Character({
      name: this.playerName || '你',
      isPlayer: true,
      colors: { shirt: 0x4f7ef0, pants: 0x22304a, skin: 0xf2c9a5, hair: 0x232833 },
      accent: '#8fb3ff',
    })
    this.player.root.position.set(LAYOUT.spawn.x, 0, LAYOUT.spawn.z)
    this.player.root.rotation.y = Math.PI
    this.scene.add(this.player.root)

    team.members.slice(0, 12).forEach((member, index) => {
      const desk = this.world.desks[index] || null
      const char = new Character({
        name: member.name,
        colors: pickColors(index),
        accent: member.accent || '#6c97ff',
      })
      const colors = member.colors || {}
      if (colors.shirt) {
        char.visual.traverse((obj) => {
          if (obj.isMesh && obj.material?.color && obj.material.color.getHex() === pickColors(index).shirt) {
            obj.material.color.setHex(colors.shirt)
          }
        })
      }
      if (desk) {
        char.root.position.set(desk.seat.x, 0, desk.seat.z)
        char.root.rotation.y = desk.seat.rot
        char.setState('sit')
      } else {
        char.root.position.set(0.5 + index * 0.7, 0, 2.5)
      }
      this.scene.add(char.root)
      this.members.set(member.id, {
        member,
        char,
        desk,
        mode: desk ? 'desk' : 'stand',
        timer: 7 + Math.random() * 12,
        path: [],
        typing: false,
        bubbleTimer: 0,
      })
      this.ensureBubble(member.id, char)
    })

    this.camTarget.set(LAYOUT.spawn.x, 0.7, LAYOUT.spawn.z)
    this.zoomTarget = 1
    this.zoom = 1
    this.yaw = Math.PI / 4
    this.yawTarget = Math.PI / 4
    this.overviewMode = false
    this.applyTimeOfDay()
    this.movePlayerInstantly(LAYOUT.spawn.x, LAYOUT.spawn.z)
    this.emitHint(null)
  }

  clearTeam() {
    if (this.world) {
      this.scene.remove(this.world.root)
      disposeTree(this.world.root)
      this.world = null
    }
    if (this.player) {
      this.scene.remove(this.player.root)
      this.player.dispose()
      this.player = null
    }
    this.members.forEach((bot) => {
      this.scene.remove(bot.char.root)
      bot.char.dispose()
    })
  }

  setPlayerName(name) {
    this.playerName = name
  }

  movePlayerInstantly(x, z) {
    if (!this.player) return
    this.player.root.position.set(x, 0, z)
    this.player.setState('idle')
    this.playerPath = []
    this.path = []
  }

  walkPlayerTo(x, z, onDone = null) {
    if (!this.nav || !this.player || this.seated) return false
    const path = this.nav.findPath(
      { x: this.player.root.position.x, z: this.player.root.position.z },
      { x, z },
    )
    if (!path || path.length === 0) return false
    this.playerPath = path
    this.player.pathDone = onDone
    this.seated = false
    return true
  }

  createBubbleElement(id) {
    let el = this.bubbles.get(id)
    if (!el) {
      el = document.createElement('div')
      el.className = 'speech-bubble'
      el.dataset.id = id
      this.bubbleLayer.appendChild(el)
      this.bubbles.set(id, el)
    }
    return el
  }

  ensureBubble(id, char) {
    const el = this.createBubbleElement(id)
    el.classList.remove('visible', 'typing')
    char.bubbleUntil = 0
  }

  bubble(id, text, duration = 7) {
    const bot = this.members.get(id)
    const el = this.createBubbleElement(id)
    const short = text.length > 64 ? `${text.slice(0, 64)}…` : text
    el.textContent = short
    el.classList.add('visible')
    el.classList.remove('typing')
    if (bot) bot.char.bubbleUntil = performance.now() + duration * 1000
  }

  setTaskBadge(id, status, title = '') {
    if (!this.members.has(id)) return
    let el = this.taskChips.get(id)
    if (!status) {
      if (el) {
        el.remove()
        this.taskChips.delete(id)
      }
      return
    }
    if (!el) {
      el = document.createElement('div')
      el.className = 'task-chip'
      this.bubbleLayer.appendChild(el)
      this.taskChips.set(id, el)
    }
    const labels = { todo: '待办', doing: '进行中', review: '待确认' }
    el.dataset.status = status
    el.textContent = title ? (title.length > 12 ? `${title.slice(0, 12)}…` : title) : labels[status] || '任务'
  }

  setBoardNote(text) {
    if (!this.boardNote) {
      this.boardNote = document.createElement('div')
      this.boardNote.className = 'board-note'
      this.bubbleLayer.appendChild(this.boardNote)
    }
    if (!text) {
      this.boardNote.style.display = 'none'
      return
    }
    this.boardNote.style.display = ''
    this.boardNote.textContent = text.length > 90 ? `${text.slice(0, 90)}…` : text
  }

  followMember(id) {
    if (this.followId === id) {
      this.followId = null
      return false
    }
    this.followId = this.members.has(id) ? id : null
    if (this.followId) this.focusMember(id)
    return Boolean(this.followId)
  }

  setTyping(id, typing) {
    const bot = this.members.get(id)
    if (!bot) return
    bot.typing = typing
    const el = this.createBubbleElement(id)
    if (typing) {
      el.textContent = '正在思考…'
      el.classList.add('visible', 'typing')
      bot.char.bubbleUntil = Infinity
    } else if (bot.char.bubbleUntil === Infinity) {
      el.classList.remove('visible', 'typing')
      bot.char.bubbleUntil = 0
    }
  }

  updateBubbles(now) {
    const rect = this.container.getBoundingClientRect()
    const v = new THREE.Vector3()
    this.members.forEach((bot, id) => {
      const el = this.bubbles.get(id)
      if (!el) return
      if (now > bot.char.bubbleUntil && !el.classList.contains('typing')) {
        el.classList.remove('visible')
      }
      v.set(bot.char.root.position.x, 2.35, bot.char.root.position.z).project(this.camera)
      const behind = v.z > 1
      el.style.transform = `translate(-50%, -100%) translate(${((v.x * 0.5 + 0.5) * rect.width).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * rect.height).toFixed(1)}px)`
      el.style.opacity = behind ? '0' : ''

      const chip = this.taskChips.get(id)
      if (chip) {
        const height = bot.mode?.startsWith('desk') || bot.mode === 'meeting' ? 1.45 : 0.16
        v.set(bot.char.root.position.x, height, bot.char.root.position.z).project(this.camera)
        chip.style.transform = `translate(-50%, -50%) translate(${((v.x * 0.5 + 0.5) * rect.width).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * rect.height).toFixed(1)}px)`
        chip.style.opacity = v.z > 1 ? '0' : ''
      }
    })

    if (this.boardNote && this.boardNote.style.display !== 'none') {
      v.set(-2.4, 1.74, -9.2).project(this.camera)
      this.boardNote.style.transform = `translate(-50%, -50%) translate(${((v.x * 0.5 + 0.5) * rect.width).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * rect.height).toFixed(1)}px)`
      this.boardNote.style.opacity = v.z > 1 ? '0' : ''
    }
  }

  updatePlayer(dt) {
    if (!this.player || !this.nav) return
    const p = this.player.root.position

    let dx = 0
    let dz = 0
    if (this.keys.has('w') || this.keys.has('arrowup')) dz -= 1
    if (this.keys.has('s') || this.keys.has('arrowdown')) dz += 1
    if (this.keys.has('a') || this.keys.has('arrowleft')) dx -= 1
    if (this.keys.has('d') || this.keys.has('arrowright')) dx += 1
    if (dx === 0 && dz === 0 && (this.moveInput.x !== 0 || this.moveInput.z !== 0)) {
      dx = this.moveInput.x
      dz = this.moveInput.z
    }

    const manual = dx !== 0 || dz !== 0
    if (manual) {
      this.playerPath = []
      if (this.seated) this.standUp()
      const yaw = this.yaw
      const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
      const dir = new THREE.Vector3().addScaledVector(forward, -dz).addScaledVector(right, dx)
      if (dir.lengthSq() > 0) {
        dir.normalize()
        const speed = this.keys.has('shift') ? RUN_SPEED : PLAYER_SPEED
        const step = speed * dt
        const nx = p.x + dir.x * step
        const nz = p.z + dir.z * step
        if (this.nav.isBlocked(nx, p.z)) {
          if (!this.nav.isBlocked(p.x, nz)) p.z = nz
        } else if (this.nav.isBlocked(p.x, nz)) {
          p.x = nx
        } else {
          p.x = nx
          p.z = nz
        }
        this.faceTowards(dir.x, dir.z, dt, 14)
        this.player.setState('walk')
      }
    } else if (this.playerPath.length > 0) {
      const target = this.playerPath[0]
      const ddx = target.x - p.x
      const ddz = target.z - p.z
      const dist = Math.hypot(ddx, ddz)
      if (dist < 0.09) {
        this.playerPath.shift()
        if (this.playerPath.length === 0) {
          this.player.setState('idle')
          const done = this.player.pathDone
          this.player.pathDone = null
          done?.()
        }
      } else {
        const speed = Math.min((this.keys.has('shift') ? RUN_SPEED : PLAYER_SPEED) * dt, dist)
        p.x += (ddx / dist) * speed
        p.z += (ddz / dist) * speed
        this.faceTowards(ddx, ddz, dt, 12)
        this.player.setState('walk')
      }
    } else if (!this.seated) {
      this.player.setState('idle')
    }

    this.player.update(dt)
  }

  faceTowards(dx, dz, dt, speed = 10) {
    if (Math.abs(dx) + Math.abs(dz) < 0.0001) return
    const target = Math.atan2(dx, dz)
    let diff = target - this.player.root.rotation.y
    while (diff > Math.PI) diff -= Math.PI * 2
    while (diff < -Math.PI) diff += Math.PI * 2
    this.player.root.rotation.y += diff * Math.min(1, dt * speed)
  }

  updateBots(dt) {
    this.members.forEach((bot) => {
      bot.char.update(dt)
      if (this.meeting) return
      if (bot.typing) {
        if (bot.char.state === 'walk') bot.char.setState('idle')
        return
      }
      if (bot.path.length > 0) {
        const p = bot.char.root.position
        const target = bot.path[0]
        const dx = target.x - p.x
        const dz = target.z - p.z
        const dist = Math.hypot(dx, dz)
        if (dist < 0.08) {
          bot.path.shift()
          if (bot.path.length === 0) {
            bot.char.setState('idle')
            if (bot.mode === 'wander') {
              bot.mode = 'lounge'
              bot.timer = 5 + Math.random() * 6
            } else if (bot.mode === 'return') {
              bot.mode = 'desk'
              if (bot.desk) {
                bot.char.root.position.set(bot.desk.seat.x, 0, bot.desk.seat.z)
                bot.char.root.rotation.y = bot.desk.seat.rot
                bot.char.setState('sit')
              }
              bot.timer = 10 + Math.random() * 14
            }
          }
        } else {
          const step = Math.min(1.5 * dt, dist)
          p.x += (dx / dist) * step
          p.z += (dz / dist) * step
          bot.char.root.rotation.y = Math.atan2(dx, dz)
          bot.char.setState('walk')
        }
        return
      }

      bot.timer -= dt
      if (bot.timer <= 0) {
        if (bot.mode === 'desk') {
          const target = this.nav.randomFree({ x: -7.6, z: 6.4 }, 4.6) || this.nav.randomFree()
          if (target) {
            const path = this.nav.findPath(
              { x: bot.char.root.position.x, z: bot.char.root.position.z },
              target,
            )
            if (path && path.length > 1) {
              bot.path = path
              bot.mode = 'wander'
              bot.char.setState('walk')
              if (bot.desk) {
                bot.char.root.position.y = 0
              }
            }
          }
        } else if (bot.mode === 'wander' || bot.mode === 'lounge') {
          if (bot.desk) {
            const path = this.nav.findPath(
              { x: bot.char.root.position.x, z: bot.char.root.position.z },
              { x: bot.desk.approach.x, z: bot.desk.approach.z },
            )
            if (path) {
              bot.path = path
              bot.mode = 'return'
              bot.char.setState('walk')
            }
          }
        }
        bot.timer = bot.mode === 'wander' ? 6 : 12
      }
    })
  }

  updateCamera(dt) {
    if (!this.player) return
    this.yaw += (this.yawTarget - this.yaw) * Math.min(1, dt * 6)
    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 8)

    let target
    if (this.focusTimer > 0) {
      this.focusTimer -= dt
      target = this.focusPoint
    } else if (this.overviewMode) {
      target = new THREE.Vector3(0, 0.6, -0.4)
    } else if (this.followId && this.members.has(this.followId)) {
      const p = this.members.get(this.followId).char.root.position
      target = new THREE.Vector3(p.x, 0.95, p.z)
    } else {
      target = new THREE.Vector3(this.player.root.position.x, 0.7, this.player.root.position.z)
    }
    this.camTarget.lerp(target, Math.min(1, dt * 5))
    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    )
    this.camera.position.copy(this.camTarget).addScaledVector(dir, 48)
    this.camera.lookAt(this.camTarget)
    this.camera.zoom = this.zoom
    this.camera.updateProjectionMatrix()
  }

  updateHint() {
    if (!this.player || !this.world) return
    const p = this.player.root.position
    let best = null
    let bestDist = Infinity
    const consider = (item, x, z, radius) => {
      const dist = Math.hypot(p.x - x, p.z - z)
      if (dist < radius && dist < bestDist) {
        best = item
        bestDist = dist
      }
    }
    this.members.forEach((bot) => {
      if (!bot.desk || this.meeting) return
      consider({ type: 'member', id: bot.member.id, label: `与 ${bot.member.name} 聊聊` }, bot.desk.approach.x, bot.desk.approach.z, 1.15)
    })
    if (!this.meeting) {
      const a = this.world.anchors
      consider({ type: 'meeting', label: '走进会议室开会' }, a.meeting.x, a.meeting.z, a.meeting.radius)
      consider({ type: 'coffee', label: '冲杯咖啡' }, a.coffee.x, a.coffee.z, a.coffee.radius)
      consider({ type: 'elevator', label: '打开电梯' }, a.elevator.x, a.elevator.z, a.elevator.radius)
      consider({ type: 'board', label: '查看群聊展板' }, a.board.x, a.board.z, a.board.radius)
      consider({ type: 'sofa', label: '在沙发坐下' }, a.sofa.x, a.sofa.z, a.sofa.radius)
    }
    const changed = JSON.stringify(best) !== JSON.stringify(this.currentHint)
    this.currentHint = best
    if (changed) this.emitHint(best)
  }

  emitHint(hint) {
    this.callbacks.onHint?.(hint)
  }

  interact() {
    if (document.querySelector('#modalRoot.open')) return
    const hint = this.currentHint
    if (!hint) return
    if (hint.type === 'member') {
      this.focusMember(hint.id)
      this.callbacks.onMemberInteract?.(hint.id)
    } else if (hint.type === 'meeting') {
      this.startMeeting()
    } else if (hint.type === 'coffee') {
      this.goToCoffee()
    } else if (hint.type === 'elevator') {
      this.callbacks.onElevator?.()
    } else if (hint.type === 'board') {
      this.callbacks.onBoard?.()
    } else if (hint.type === 'sofa') {
      this.sitSofa()
    }
  }

  focusMember(id) {
    const bot = this.members.get(id)
    if (!bot) return
    this.focusPoint.set(bot.char.root.position.x, 0.9, bot.char.root.position.z)
    this.focusTimer = 2.2
    this.zoomTarget = Math.min(1.7, Math.max(1.15, this.zoomTarget))
  }

  setMoveInput(x, z) {
    this.moveInput.x = Math.max(-1, Math.min(1, x || 0))
    this.moveInput.z = Math.max(-1, Math.min(1, z || 0))
  }

  startMeeting() {
    this.followId = null
    if (!this.player || this.meeting) return false
    const head = LAYOUT.meeting.seats[LAYOUT.meeting.head]
    const approach = { x: head.x + 0.55, z: head.z }
    const seated = () => {
      this.meeting = true
      this.seated = true
      this.player.root.position.set(head.x, 0, head.z)
      this.player.root.rotation.y = head.rot
      this.player.setState('sit')
      this.playerPath = []
      this.assignMeetingSeats()
      this.callbacks.onMeetingChange?.(true)
      this.zoomTarget = 0.95
      this.overviewMode = false
    }
    if (Math.hypot(this.player.root.position.x - approach.x, this.player.root.position.z - approach.z) < 1.6) {
      seated()
      return true
    }
    const ok = this.walkPlayerTo(approach.x, approach.z, seated)
    if (!ok) {
      this.player.root.position.set(approach.x, 0, approach.z)
      seated()
    }
    return true
  }

  holdMeeting(memberIds = []) {
    const ids = new Set(memberIds)
    if (ids.size === 0) return this.startMeeting()
    if (!this.player) return false
    this.meeting = true
    this.seated = false
    this.callbacks.onMeetingChange?.(true)
    this.assignMeetingSeats(ids)
    this.zoomTarget = 0.95
    this.overviewMode = false
    return true
  }

  assignMeetingSeats(participantIds = null) {
    const seats = LAYOUT.meeting.seats.filter((_, i) => i !== LAYOUT.meeting.head)
    let seatIndex = 0
    const extras = []
    this.members.forEach((bot, index) => {
      if (participantIds && !participantIds.has(bot.member.id)) {
        if (bot.mode === 'meeting' || bot.mode === 'meeting-stand') {
          bot.path = []
          bot.mode = 'desk'
          bot.timer = 4 + Math.random() * 8
          if (bot.desk) {
            bot.char.root.position.set(bot.desk.seat.x, 0, bot.desk.seat.z)
            bot.char.root.rotation.y = bot.desk.seat.rot
            bot.char.setState('sit')
          }
        }
        return
      }
      if (seatIndex < seats.length) {
        const seat = seats[seatIndex]
        seatIndex += 1
        const approach = this.seatApproach(seat)
        const path = this.nav.findPath(
          { x: bot.char.root.position.x, z: bot.char.root.position.z },
          approach,
        )
        bot.mode = 'meeting'
        bot.path = path || []
        bot.char.root.position.y = 0
        const sit = () => {
          bot.char.root.position.set(seat.x, 0, seat.z)
          bot.char.root.rotation.y = seat.rot
          bot.char.setState('sit')
        }
        if (path && path.length > 0) {
          const delay = index * 260
          setTimeout(() => {
            if (!this.meeting) return
            bot.char.setState('walk')
            const step = () => {
              if (!this.meeting) return
              if (bot.path.length === 0) {
                sit()
                return
              }
              const target = bot.path[0]
              const p = bot.char.root.position
              const dx = target.x - p.x
              const dz = target.z - p.z
              const dist = Math.hypot(dx, dz)
              if (dist < 0.08) {
                bot.path.shift()
                requestAnimationFrame(step)
              } else {
                const s = Math.min(1.8 * 0.016, dist)
                p.x += (dx / dist) * s
                p.z += (dz / dist) * s
                bot.char.root.rotation.y = Math.atan2(dx, dz)
                bot.char.setState('walk')
                requestAnimationFrame(step)
              }
            }
            step()
          }, delay)
        } else {
          setTimeout(sit, index * 260)
        }
      } else {
        extras.push({ bot, x: 2.4 + extras.length * 1.1, z: -8.2 })
      }
    })
    extras.forEach(({ bot, x, z }, i) => {
      const path = this.nav.findPath(
        { x: bot.char.root.position.x, z: bot.char.root.position.z },
        { x, z },
      )
      bot.mode = 'meeting-stand'
      bot.path = []
      setTimeout(() => {
        if (!this.meeting) return
        const p = path && path.length > 0 ? path[path.length - 1] : { x, z }
        bot.char.root.position.set(p.x, 0, p.z)
        bot.char.root.rotation.y = Math.PI / 2
        bot.char.setState('idle')
      }, 500 + i * 220)
    })
  }

  seatApproach(seat) {
    const center = LAYOUT.meeting.center
    const dx = seat.x - center.x
    const dz = seat.z - center.z
    const len = Math.hypot(dx, dz) || 1
    return { x: seat.x + (dx / len) * 0.55, z: seat.z + (dz / len) * 0.55 }
  }

  endMeeting() {
    if (!this.meeting) return
    this.meeting = false
    this.callbacks.onMeetingChange?.(false)
    const head = LAYOUT.meeting.seats[LAYOUT.meeting.head]
    this.standUp()
    this.player.root.position.set(head.x + 0.8, 0, head.z)
    this.player.setState('idle')
    this.members.forEach((bot) => {
      bot.path = []
      bot.mode = 'desk'
      bot.timer = 4 + Math.random() * 8
      if (bot.desk) {
        bot.char.root.position.set(bot.desk.seat.x, 0, bot.desk.seat.z)
        bot.char.root.rotation.y = bot.desk.seat.rot
        bot.char.setState('sit')
      }
    })
    this.zoomTarget = 1
  }

  standUp() {
    if (!this.seated) return
    this.seated = false
    this.player.setState('idle')
    if (this.currentSofa) {
      this.player.root.position.set(this.currentSofa.x, 0, this.currentSofa.z + 0.75)
      this.currentSofa = null
    }
  }

  goToCoffee() {
    if (!this.player || this.seated) return
    const anchor = this.world.anchors.coffee
    const target = { x: anchor.x + 0.35, z: anchor.z }
    const ok = this.walkPlayerTo(target.x, target.z, () => {
      this.player.root.rotation.y = -Math.PI / 2
      this.player.setState('coffee')
      this.callbacks.onCoffee?.()
      this.callbacks.onToast?.('咖啡好了，休息三分钟。')
      setTimeout(() => {
        if (this.player) this.player.setState('idle')
      }, 3200)
    })
    if (!ok) this.callbacks.onToast?.('走不过去，先挪个位置吧。')
  }

  sitSofa() {
    if (!this.player || this.meeting) return
    if (this.seated) {
      this.standUp()
      return
    }
    const seat = LAYOUT.sofaSeats[1]
    const ok = this.walkPlayerTo(seat.x, seat.z + 0.8, () => {
      this.seated = true
      this.currentSofa = seat
      this.player.root.position.set(seat.x, 0, seat.z)
      this.player.root.rotation.y = seat.rot
      this.player.setState('sit')
      this.callbacks.onToast?.('坐下歇一会儿。按 E 或移动即可起身。')
    })
    if (!ok) this.callbacks.onToast?.('沙发那边被挡住了。')
  }

  overview(on = !this.overviewMode) {
    this.overviewMode = on
    this.zoomTarget = on ? 0.8 : 1
    this.callbacks.onOverviewChange?.(on)
  }

  rotate(direction = 1) {
    this.yawTarget += (Math.PI / 4) * direction
  }

  async playElevator(onSwitch) {
    const first = this.world.elevator
    const startL = first.doorL.position.z
    const startR = first.doorR.position.z
    await this.tween(400, (t) => {
      first.doorL.position.z = startL - t * 0.72
      first.doorR.position.z = startR + t * 0.72
    })
    await new Promise((resolve) => setTimeout(resolve, 260))
    await onSwitch()
    if (!this.world) return
    const doors = this.world.elevator
    const baseL = doors.doorL.position.z
    const baseR = doors.doorR.position.z
    doors.doorL.position.z = baseL - 0.72
    doors.doorR.position.z = baseR + 0.72
    await this.tween(520, (t) => {
      doors.doorL.position.z = baseL - (1 - t) * 0.72
      doors.doorR.position.z = baseR + (1 - t) * 0.72
    })
  }

  tween(duration, fn) {
    return new Promise((resolve) => {
      const start = performance.now()
      const tick = (now) => {
        const t = Math.min(1, (now - start) / duration)
        fn(t)
        if (t < 1) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
  }

  animate() {
    if (this.disposed) return
    requestAnimationFrame(this.animate)
    const now = performance.now()
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000)
    this.lastFrame = now
    this.updatePlayer(dt)
    this.updateBots(dt)
    this.updateCamera(dt)
    this.hintCooldown += dt
    if (this.hintCooldown > 0.12) {
      this.hintCooldown = 0
      this.updateHint()
    }
    this.updateBubbles(performance.now())
    this.renderer.render(this.scene, this.camera)
  }

  destroy() {
    this.disposed = true
    clearInterval(this.timeTimer)
    this.resizeObserver.disconnect()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('pointermove', this.onPointerMove)
    window.removeEventListener('pointerup', this.onPointerUp)
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu)
    this.renderer.domElement.removeEventListener('wheel', this.onWheel)
    this.clearTeam()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
