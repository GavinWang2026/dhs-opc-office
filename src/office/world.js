import * as THREE from 'three'

export const LAYOUT = {
  walk: { minX: -12.1, maxX: 12.1, minZ: -9.0, maxZ: 9.0 },
  spawn: { x: 0.2, z: 2.2 },
  deskSlots: [
    { x: -10.9, z: -6.1 }, { x: -8.5, z: -6.1 }, { x: -6.1, z: -6.1 }, { x: -3.7, z: -6.1 },
    { x: -10.9, z: -2.5 }, { x: -8.5, z: -2.5 }, { x: -6.1, z: -2.5 }, { x: -3.7, z: -2.5 },
    { x: -10.9, z: 0.6 }, { x: -8.5, z: 0.6 }, { x: -6.1, z: 0.6 }, { x: -3.7, z: 0.6 },
  ],
  meeting: {
    center: { x: 6.6, z: -4.9 },
    seats: [
      { x: 4.9, z: -3.45, rot: Math.PI },
      { x: 6.6, z: -3.45, rot: Math.PI },
      { x: 8.3, z: -3.45, rot: Math.PI },
      { x: 4.9, z: -6.35, rot: 0 },
      { x: 6.6, z: -6.35, rot: 0 },
      { x: 8.3, z: -6.35, rot: 0 },
      { x: 3.45, z: -4.9, rot: Math.PI / 2 },
      { x: 9.75, z: -4.9, rot: -Math.PI / 2 },
    ],
    head: 7,
  },
  sofaSeats: [
    { x: -8.6, z: 7.95, rot: Math.PI },
    { x: -7.6, z: 7.95, rot: Math.PI },
    { x: -6.6, z: 7.95, rot: Math.PI },
  ],
}

function canvasTexture(width, height, draw, repeat = null) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping
    texture.repeat.set(repeat[0], repeat[1])
  }
  return texture
}

function woodTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#c9a87c'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 10; i += 1) {
      const y = (i / 10) * h
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(90,60,30,0.055)'
      ctx.fillRect(0, y, w, h / 10 - 3)
      ctx.strokeStyle = 'rgba(80,52,28,0.24)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
      for (let k = 0; k < 5; k += 1) {
        ctx.strokeStyle = 'rgba(92,62,34,0.10)'
        ctx.lineWidth = 1
        ctx.beginPath()
        const yy = y + 8 + Math.random() * (h / 10 - 16)
        ctx.moveTo(0, yy)
        ctx.bezierCurveTo(w * 0.3, yy + 6, w * 0.7, yy - 6, w, yy)
        ctx.stroke()
      }
    }
    for (let i = 1; i < 5; i += 1) {
      ctx.strokeStyle = 'rgba(70,45,25,0.30)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo((i / 5) * w, 0)
      ctx.lineTo((i / 5) * w, h)
      ctx.stroke()
    }
  }, [3, 2.4])
}

function carpetTexture(color = '#d8d2c7') {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = color
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 2400; i += 1) {
      ctx.fillStyle = `rgba(${Math.random() > 0.5 ? '255,255,255' : '90,85,75'},${Math.random() * 0.07})`
      ctx.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6)
    }
  }, [5, 4])
}

function rugTexture() {
  return canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#3e5570'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = 'rgba(150,185,230,0.35)'
    ctx.lineWidth = 10
    ctx.strokeRect(24, 24, w - 48, h - 48)
    ctx.strokeStyle = 'rgba(120,160,210,0.22)'
    ctx.lineWidth = 3
    for (let i = 0; i < 9; i += 1) {
      ctx.beginPath()
      ctx.arc(w / 2, h / 2, 30 + i * 22, 0, Math.PI * 2)
      ctx.stroke()
    }
    for (let i = 0; i < 1600; i += 1) {
      ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2)
    }
  })
}

function signTexture(title, subtitle, accent = '#6c97ff') {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#121a2c')
    grad.addColorStop(1, '#0a101c')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = accent
    ctx.lineWidth = 6
    ctx.strokeRect(18, 18, w - 36, h - 36)
    ctx.fillStyle = accent
    ctx.fillRect(64, 120, 10, 270)
    ctx.fillStyle = '#f2f6ff'
    ctx.font = '700 92px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(title, 108, 220)
    ctx.fillStyle = 'rgba(210,222,245,0.72)'
    ctx.font = '400 44px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText(subtitle, 110, 300)
    ctx.fillStyle = accent
    ctx.font = '600 34px ui-monospace, SFMono-Regular, Menlo, monospace'
    ctx.fillText('DHS · ONE PERSON COMPANY', 110, 380)
    ctx.fillStyle = 'rgba(120,160,255,0.18)'
    for (let i = 0; i < 60; i += 1) {
      ctx.fillRect(650 + Math.random() * 320, 90 + Math.random() * 330, 3 + Math.random() * 5, 3 + Math.random() * 5)
    }
  })
}

function whiteboardTexture() {
  return canvasTexture(1024, 512, (ctx, w, h) => {
    ctx.fillStyle = '#f3f5f8'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#1d2a44'
    ctx.font = '700 54px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.fillText('OPC 今日看板', 56, 100)
    ctx.strokeStyle = 'rgba(70,90,130,0.35)'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(56, 128)
    ctx.lineTo(w - 56, 128)
    ctx.stroke()
    const cols = [
      { title: '正在做', color: '#3f6de0', items: ['官网 v0.3', '客户方案 A'] },
      { title: '待确认', color: '#e0a13f', items: ['定价页文案', '周报数据'] },
      { title: '已完成', color: '#3fa87a', items: ['办公室 3D 场景', '群聊接入'] },
    ]
    cols.forEach((col, i) => {
      const x = 56 + i * 310
      ctx.fillStyle = col.color
      ctx.fillRect(x, 158, 270, 10)
      ctx.fillStyle = '#23314d'
      ctx.font = '600 38px -apple-system, "PingFang SC", sans-serif'
      ctx.fillText(col.title, x, 212)
      col.items.forEach((item, k) => {
        const y = 250 + k * 78
        ctx.fillStyle = 'rgba(255,255,255,1)'
        ctx.strokeStyle = 'rgba(90,110,150,0.3)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.roundRect(x, y, 268, 60, 12)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = '#3a4a6b'
        ctx.font = '400 30px -apple-system, "PingFang SC", sans-serif'
        ctx.fillText(item, x + 16, y + 40)
      })
    })
  })
}

function screenTexture() {
  return canvasTexture(1024, 576, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#0d1730')
    grad.addColorStop(1, '#152446')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = 'rgba(90,140,255,0.16)'
    for (let i = 0; i < 80; i += 1) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 4, 2 + Math.random() * 4)
    }
    ctx.fillStyle = '#7da2ff'
    ctx.font = '600 30px ui-monospace, Menlo, monospace'
    ctx.fillText('DHS OPC / WEEKLY SYNC', 56, 80)
    ctx.fillStyle = '#f2f6ff'
    ctx.font = '700 74px -apple-system, "PingFang SC", sans-serif'
    ctx.fillText('一起把今天的事做完', 56, 190)
    ctx.fillStyle = 'rgba(200,215,245,0.75)'
    ctx.font = '400 32px -apple-system, "PingFang SC", sans-serif'
    ctx.fillText('成员按顺序入场，群聊记录同步在展板上。', 58, 246)
    const bars = [0.42, 0.68, 0.52, 0.84, 0.61, 0.92]
    bars.forEach((v, i) => {
      const x = 60 + i * 108
      const bh = 190 * v
      const g = ctx.createLinearGradient(0, h - 80 - bh, 0, h - 80)
      g.addColorStop(0, '#6c97ff')
      g.addColorStop(1, '#2f4fb8')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.roundRect(x, h - 80 - bh, 64, bh, 10)
      ctx.fill()
    })
    ctx.fillStyle = 'rgba(150,180,255,0.5)'
    ctx.font = '400 26px ui-monospace, Menlo, monospace'
    ctx.fillText('live · connected to dsh-bots gateway', 60, h - 34)
  })
}

function plaqueTexture() {
  return canvasTexture(1024, 256, (ctx, w, h) => {
    ctx.fillStyle = '#101827'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = 'rgba(120,160,255,0.5)'
    ctx.lineWidth = 4
    ctx.strokeRect(10, 10, w - 20, h - 20)
    ctx.fillStyle = '#eef3ff'
    ctx.font = '700 84px -apple-system, "PingFang SC", sans-serif'
    ctx.fillText('DHS OPC OFFICE', 52, 118)
    ctx.fillStyle = 'rgba(150,180,240,0.8)'
    ctx.font = '400 40px -apple-system, "PingFang SC", sans-serif'
    ctx.fillText('一个人，也能有一整间公司', 54, 186)
    ctx.fillStyle = '#6c97ff'
    ctx.beginPath()
    ctx.arc(w - 92, 128, 34, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#0b1220'
    ctx.beginPath()
    ctx.arc(w - 92, 128, 14, 0, Math.PI * 2)
    ctx.fill()
  })
}

function box(w, h, d, mat, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

function roundTableTop(w, d, h, mat, x, y, z) {
  const shape = new THREE.Shape()
  const r = 0.18
  shape.moveTo(-w / 2 + r, -d / 2)
  shape.lineTo(w / 2 - r, -d / 2)
  shape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r)
  shape.lineTo(w / 2, d / 2 - r)
  shape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2)
  shape.lineTo(-w / 2 + r, d / 2)
  shape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r)
  shape.lineTo(-w / 2, -d / 2 + r)
  shape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2)
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false })
  geo.rotateX(-Math.PI / 2)
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.set(x, y, z)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export function buildOffice({ memberCount = 4 } = {}) {
  const root = new THREE.Group()
  const obstacles = []
  const deskSlots = LAYOUT.deskSlots.slice(0, Math.max(0, Math.min(12, memberCount)))
  const desks = []
  const meetingSeats = LAYOUT.meeting.seats.map((s) => ({ ...s }))
  const sofaSeats = LAYOUT.sofaSeats.map((s) => ({ ...s }))

  const addObstacle = (x, z, w, d) => obstacles.push({ x, z, w, d })

  const matWall = new THREE.MeshStandardMaterial({ color: 0xe8e2d6, roughness: 0.95 })
  const matWallDark = new THREE.MeshStandardMaterial({ color: 0x2a3550, roughness: 0.85 })
  const matWhite = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.8 })
  const matWood = new THREE.MeshStandardMaterial({ color: 0xb98a5c, roughness: 0.75 })
  const matWoodLight = new THREE.MeshStandardMaterial({ color: 0xd9b184, roughness: 0.8 })
  const matDark = new THREE.MeshStandardMaterial({ color: 0x232c3d, roughness: 0.7 })
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x8d97a8, roughness: 0.35, metalness: 0.65 })
  const matGlass = new THREE.MeshPhysicalMaterial({
    color: 0xbcd8f0,
    transparent: true,
    opacity: 0.2,
    roughness: 0.12,
    metalness: 0,
    transmission: 0,
    side: THREE.DoubleSide,
  })
  const matGlassDark = new THREE.MeshPhysicalMaterial({
    color: 0x8fb6d8,
    transparent: true,
    opacity: 0.26,
    roughness: 0.2,
    transmission: 0,
    side: THREE.DoubleSide,
  })

  // ---------- 地面与基座 ----------
  const woodFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 19),
    new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.82 }),
  )
  woodFloor.rotation.x = -Math.PI / 2
  woodFloor.receiveShadow = true
  root.add(woodFloor)

  const meetingCarpet = new THREE.Mesh(
    new THREE.PlaneGeometry(11.8, 8.3),
    new THREE.MeshStandardMaterial({ map: carpetTexture('#c7cbd4'), roughness: 0.95 }),
  )
  meetingCarpet.rotation.x = -Math.PI / 2
  meetingCarpet.position.set(6.5, 0.012, -4.85)
  meetingCarpet.receiveShadow = true
  root.add(meetingCarpet)

  const loungeRug = new THREE.Mesh(
    new THREE.PlaneGeometry(5.4, 3.6),
    new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.95 }),
  )
  loungeRug.rotation.x = -Math.PI / 2
  loungeRug.position.set(-7.6, 0.014, 6.6)
  loungeRug.receiveShadow = true
  root.add(loungeRug)

  const corridorRug = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2, 6.4),
    new THREE.MeshStandardMaterial({ color: 0x33435d, roughness: 0.92 }),
  )
  corridorRug.rotation.x = -Math.PI / 2
  corridorRug.position.set(1.1, 0.012, 4.2)
  corridorRug.receiveShadow = true
  root.add(corridorRug)

  const workRug = new THREE.Mesh(
    new THREE.PlaneGeometry(7.6, 7.2),
    new THREE.MeshStandardMaterial({ color: 0x3a4457, roughness: 0.96 }),
  )
  workRug.rotation.x = -Math.PI / 2
  workRug.position.set(-7.3, 0.011, -2.9)
  workRug.receiveShadow = true
  root.add(workRug)

  const slab = box(28, 0.3, 21, matWallDark, 0, -0.16, 0)
  root.add(slab)

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 1 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.33
  ground.receiveShadow = true
  root.add(ground)

  // ---------- 墙体 ----------
  const wallBack = box(26, 2.8, 0.2, matWall, 0, 1.4, -9.6)
  root.add(wallBack)
  addObstacle(0, -9.65, 26, 0.3)
  const wallLeft = box(0.2, 2.8, 19.4, matWall, -13, 1.4, 0)
  root.add(wallLeft)
  addObstacle(-13.05, 0, 0.3, 19.4)

  const skirtingBack = box(26, 0.14, 0.26, matDark, 0, 0.08, -9.5)
  const skirtingLeft = box(0.26, 0.14, 19.4, matDark, -12.9, 0.08, 0)
  root.add(skirtingBack, skirtingLeft)

  // 窗户（后墙）
  const windowFrameMat = matWhite
  const addWindow = (x, w) => {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, 1.5), matGlassDark)
    glass.position.set(x, 1.75, -9.48)
    glass.material = matGlassDark
    root.add(glass)
    root.add(box(w + 0.14, 0.08, 0.12, windowFrameMat, x, 1.0, -9.45))
    root.add(box(w + 0.14, 0.08, 0.12, windowFrameMat, x, 2.5, -9.45))
    root.add(box(0.08, 1.55, 0.12, windowFrameMat, x - w / 2, 1.75, -9.45))
    root.add(box(0.08, 1.55, 0.12, windowFrameMat, x + w / 2, 1.75, -9.45))
    root.add(box(0.05, 1.5, 0.08, windowFrameMat, x, 1.75, -9.44))
  }
  addWindow(-8.6, 5.4)
  addWindow(-2.6, 1.9)
  addWindow(6.4, 9.2)

  // 入口与右侧矮墙
  const wallRight = box(0.2, 0.9, 19.4, matWall, 13, 0.45, 0)
  root.add(wallRight)
  addObstacle(13.05, 0, 0.3, 19.4)

  // 会议室玻璃隔断
  const glassFrontA = box(1.2, 2.5, 0.08, matGlass, 1.0, 1.25, -0.45)
  const glassFrontB = box(9.8, 2.5, 0.08, matGlass, 7.8, 1.25, -0.45)
  root.add(glassFrontA, glassFrontB)
  addObstacle(1.0, -0.45, 1.2, 0.16)
  addObstacle(7.8, -0.45, 9.8, 0.16)
  const glassLeft = box(0.08, 2.5, 9.0, matGlass, 0.45, 1.25, -4.9)
  root.add(glassLeft)
  for (const glass of [glassFrontA, glassFrontB, glassLeft]) {
    glass.castShadow = false
    glass.receiveShadow = false
  }
  addObstacle(0.45, -4.9, 0.16, 9.0)
  for (const x of [0.45, 1.0, 7.8]) {
    root.add(box(0.1, 2.6, 0.12, matMetal, x, 1.3, -0.45))
  }
  for (const z of [-9.3, -6.5, -3.7, -0.6]) {
    root.add(box(0.1, 2.6, 0.12, matMetal, 0.45, 1.3, z))
  }
  root.add(box(0.08, 0.08, 8.9, matMetal, 0.45, 2.56, -4.9))
  root.add(box(0.08, 0.08, 8.9, matMetal, 0.45, 0.05, -4.9))

  // 墙面标牌
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 1.15),
    new THREE.MeshBasicMaterial({ map: plaqueTexture() }),
  )
  plaque.position.set(4.2, 1.95, -9.48)
  root.add(plaque)

  // ---------- 工位 ----------
  const makeChair = (x, z, rot, color = 0x3b4a63) => {
    const chair = new THREE.Group()
    const seat = box(0.52, 0.09, 0.52, new THREE.MeshStandardMaterial({ color, roughness: 0.75 }), 0, 0.46, 0)
    const back = box(0.52, 0.55, 0.1, new THREE.MeshStandardMaterial({ color, roughness: 0.75 }), 0, 0.73, 0.22)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.4, 8), matMetal)
    post.position.y = 0.22
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.06, 12), matDark)
    base.position.y = 0.04
    chair.add(seat, back, post, base)
    chair.position.set(x, 0, z)
    chair.rotation.y = rot
    chair.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } })
    return chair
  }

  for (let i = 0; i < deskSlots.length; i += 1) {
    const slot = deskSlots[i]
    const desk = new THREE.Group()

    const top = roundTableTop(1.55, 0.78, 0.06, matWoodLight, 0, 0.74, 0)
    desk.add(top)
    for (const [dx, dz] of [[-0.66, -0.3], [0.66, -0.3], [-0.66, 0.3], [0.66, 0.3]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8), matMetal)
      leg.position.set(dx, 0.36, dz)
      leg.castShadow = true
      desk.add(leg)
    }
    const divider = box(1.5, 0.5, 0.04, new THREE.MeshStandardMaterial({ color: 0x9aa6b8, roughness: 0.9 }), 0, 1.05, -0.36)
    desk.add(divider)

    const monitorStand = box(0.5, 0.02, 0.18, matDark, 0, 0.79, -0.18)
    const monitorPole = box(0.05, 0.28, 0.05, matMetal, 0, 0.93, -0.2)
    const monitor = box(0.72, 0.42, 0.035, matDark, 0, 1.13, -0.2)
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.66, 0.36),
      new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0x4f7ee8 : i % 3 === 1 ? 0x2f9c86 : 0x7a6de0 }),
    )
    screen.position.set(0, 1.13, -0.181)
    desk.add(monitorStand, monitorPole, monitor, screen)

    const keyboard = box(0.46, 0.025, 0.16, matWhite, 0, 0.79, 0.1)
    const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), matWhite)
    mouse.scale.set(1, 0.4, 1.4)
    mouse.position.set(0.36, 0.8, 0.1)
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.11, 12), new THREE.MeshStandardMaterial({ color: 0xe8edf6 }))
    mug.position.set(-0.5, 0.83, 0.1)
    const papers = box(0.22, 0.012, 0.3, matWhite, 0.48, 0.78, -0.02)
    papers.rotation.y = 0.16
    desk.add(keyboard, mouse, mug, papers)

    const deskLamp = new THREE.Group()
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.46, 8), matMetal)
    lampPole.position.y = 0.23
    const lampHead = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.16, 12, 1, true), matDark)
    lampHead.position.set(0.1, 0.48, 0)
    lampHead.rotation.z = -0.6
    deskLamp.add(lampPole, lampHead)
    deskLamp.position.set(-0.55, 0.78, -0.22)
    desk.add(deskLamp)

    desk.position.set(slot.x, 0, slot.z)
    root.add(desk)
    addObstacle(slot.x, slot.z, 1.6, 0.82)

    const chairZ = slot.z + 1.02
    root.add(makeChair(slot.x, chairZ, Math.PI))

    desks.push({
      index: i,
      x: slot.x,
      z: slot.z,
      seat: { x: slot.x, z: chairZ, rot: Math.PI },
      approach: { x: slot.x + 0.75, z: slot.z + 1.85 },
    })
  }

  // ---------- 会议室 ----------
  const tableTop = roundTableTop(5.1, 1.8, 0.09, matWood, 6.6, 0.73, -4.9)
  root.add(tableTop)
  for (const [dx, dz] of [[-2.3, -0.65], [2.3, -0.65], [-2.3, 0.65], [2.3, 0.65]]) {
    const leg = box(0.12, 0.7, 0.12, matDark, 6.6 + dx, 0.36, -4.9 + dz)
    root.add(leg)
  }
  addObstacle(6.6, -4.9, 5.15, 1.85)

  meetingSeats.forEach((seat) => root.add(makeChair(seat.x, seat.z, seat.rot, 0x31415c)))

  const meetingScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 2.35),
    new THREE.MeshBasicMaterial({ map: screenTexture() }),
  )
  meetingScreen.position.set(6.6, 1.62, -9.42)
  root.add(meetingScreen)
  root.add(box(4.85, 0.1, 0.1, matDark, 6.6, 2.86, -9.4))
  root.add(box(4.85, 0.1, 0.1, matDark, 6.6, 0.38, -9.4))

  // 会议桌装饰
  const laptop = box(0.5, 0.03, 0.34, matDark, 7.9, 0.83, -4.9)
  laptop.rotation.y = 0.2
  root.add(laptop)
  for (let i = 0; i < 4; i += 1) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.1, 10), matWhite)
    cup.position.set(5.4 + i * 0.7, 0.83, -5.35 + (i % 2) * 0.9)
    root.add(cup)
  }

  // ---------- 休闲区 ----------
  const sofa = new THREE.Group()
  const sofaMat = new THREE.MeshStandardMaterial({ color: 0x4c6c8f, roughness: 0.92 })
  sofa.add(box(3.5, 0.35, 1.0, sofaMat, 0, 0.28, 0))
  sofa.add(box(3.5, 0.62, 0.22, sofaMat, 0, 0.62, 0.4))
  sofa.add(box(0.22, 0.5, 1.0, sofaMat, -1.64, 0.5, 0))
  sofa.add(box(0.22, 0.5, 1.0, sofaMat, 1.64, 0.5, 0))
  for (const x of [-1.05, 0, 1.05]) {
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.16, 0.82), new THREE.MeshStandardMaterial({ color: 0x5b7ea6, roughness: 0.95 }))
    cushion.position.set(x, 0.52, -0.02)
    cushion.castShadow = true
    sofa.add(cushion)
  }
  sofa.position.set(-7.6, 0, 8.4)
  sofa.rotation.y = Math.PI
  root.add(sofa)
  addObstacle(-7.6, 8.4, 3.6, 1.1)

  const coffeeTable = new THREE.Group()
  coffeeTable.add(box(2.1, 0.08, 1.05, matWoodLight, 0, 0.4, 0))
  coffeeTable.add(box(1.8, 0.36, 0.8, matWood, 0, 0.2, 0))
  coffeeTable.position.set(-7.6, 0, 6.1)
  root.add(coffeeTable)
  addObstacle(-7.6, 6.1, 2.2, 1.15)

  const cupTray = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 16), matWhite)
  cupTray.position.set(-7.8, 0.48, 6.0)
  root.add(cupTray)
  for (let i = 0; i < 3; i += 1) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.09, 10), matWhite)
    cup.position.set(-7.9 + i * 0.12, 0.53, 6.0 + (i % 2) * 0.1)
    root.add(cup)
  }

  // 咖啡吧台
  const counter = new THREE.Group()
  counter.add(box(0.78, 1.0, 3.2, matWood, 0, 0.5, 0))
  counter.add(box(0.9, 0.08, 3.35, matWhite, 0.06, 1.04, 0))
  counter.position.set(-12.45, 0, 5.9)
  root.add(counter)
  addObstacle(-12.45, 5.9, 0.95, 3.35)

  const coffeeMachine = new THREE.Group()
  coffeeMachine.add(box(0.44, 0.62, 0.4, matDark, 0, 0.31, 0))
  coffeeMachine.add(box(0.38, 0.16, 0.06, new THREE.MeshStandardMaterial({ color: 0x9fb6d8, metalness: 0.6, roughness: 0.3 }), 0, 0.48, 0.2))
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.16, 8), matMetal)
  spout.position.set(0, 0.36, 0.24)
  coffeeMachine.add(spout)
  coffeeMachine.position.set(-12.35, 1.08, 6.5)
  root.add(coffeeMachine)

  const shelf = new THREE.Group()
  shelf.add(box(0.12, 1.9, 2.1, matWood, 0, 0.95, 0))
  for (let i = 0; i < 4; i += 1) {
    shelf.add(box(0.3, 0.05, 2.0, matWoodLight, 0.08, 0.32 + i * 0.46, 0))
  }
  for (let i = 0; i < 12; i += 1) {
    const book = box(0.16, 0.3, 0.09, new THREE.MeshStandardMaterial({ color: [0xd16b52, 0x4f7ee8, 0x4f9c7c, 0xe0b45c][i % 4], roughness: 0.85 }), 0.12, 0.52 + (i % 4) * 0.46, -0.8 + Math.floor(i / 4) * 0.6 + (i % 2) * 0.06)
    book.rotation.z = (i % 3 - 1) * 0.05
    shelf.add(book)
  }
  shelf.position.set(-12.2, 0, 3.2)
  root.add(shelf)
  addObstacle(-12.2, 3.2, 0.45, 2.1)

  // 单椅
  const armchair = new THREE.Group()
  armchair.add(box(0.95, 0.32, 0.95, sofaMat, 0, 0.28, 0))
  armchair.add(box(0.95, 0.6, 0.2, sofaMat, 0, 0.6, 0.38))
  armchair.position.set(-10.6, 0, 3.9)
  armchair.rotation.y = 0.5
  root.add(armchair)
  addObstacle(-10.6, 3.9, 1.05, 1.05)

  // 打印角
  const printerCorner = new THREE.Group()
  printerCorner.add(box(0.9, 0.72, 0.62, matWhite, 0, 0.36, 0))
  printerCorner.add(box(0.86, 0.1, 0.58, matDark, 0, 0.76, 0))
  printerCorner.add(box(0.6, 0.16, 0.4, new THREE.MeshStandardMaterial({ color: 0xd7dde8, roughness: 0.7 }), 0, 0.88, 0.02))
  printerCorner.add(box(0.34, 0.02, 0.26, new THREE.MeshStandardMaterial({ color: 0xf7f9fc }), 0.02, 0.99, 0.02))
  for (let i = 0; i < 3; i += 1) {
    const tray = box(0.12, 0.04, 0.34, new THREE.MeshStandardMaterial({ color: [0xee7b63, 0x5b8cff, 0x63c6a5][i] }), -0.3, 0.5 + i * 0.09, 0.24)
    printerCorner.add(tray)
  }
  printerCorner.position.set(-1.25, 0, -4.7)
  printerCorner.rotation.y = -0.3
  root.add(printerCorner)
  addObstacle(-1.25, -4.7, 1.0, 0.72)

  const waterCooler = new THREE.Group()
  waterCooler.add(box(0.42, 0.95, 0.42, matWhite, 0, 0.48, 0))
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 0.5, 12), new THREE.MeshPhysicalMaterial({ color: 0x9fd4ea, transparent: true, opacity: 0.65, roughness: 0.15 }))
  bottle.position.y = 1.2
  bottle.castShadow = true
  waterCooler.add(bottle)
  waterCooler.position.set(7.5, 0, 8.7)
  root.add(waterCooler)
  addObstacle(7.5, 8.7, 0.55, 0.55)

  // ---------- 电梯 ----------
  const elevator = new THREE.Group()
  elevator.add(box(3.2, 0.16, 4.0, matDark, 0, 0.08, 0))
  elevator.add(box(3.2, 2.9, 0.18, matWallDark, 0, 1.45, 2.0))
  elevator.add(box(0.18, 2.9, 4.0, matWallDark, -1.6, 1.45, 0))
  elevator.add(box(0.18, 2.9, 4.0, matWallDark, 1.6, 1.45, 0))
  elevator.add(box(3.2, 0.2, 4.0, matWallDark, 0, 2.95, 0))
  elevator.position.set(10.9, 0, 6.2)
  root.add(elevator)
  addObstacle(10.9, 6.2, 3.4, 4.2)

  const doorMat = new THREE.MeshStandardMaterial({ color: 0x9aa7b8, metalness: 0.72, roughness: 0.28 })
  const doorL = box(0.1, 2.3, 0.78, doorMat, 9.28, 1.16, 5.82)
  const doorR = box(0.1, 2.3, 0.78, doorMat, 9.28, 1.16, 6.58)
  root.add(doorL, doorR)
  const doorFrame = box(0.16, 2.55, 2.0, matMetal, 9.24, 1.3, 6.2)
  root.add(doorFrame)
  const doorSeam = box(0.12, 2.28, 0.02, matDark, 9.22, 1.16, 6.2)
  root.add(doorSeam)

  const elevatorSign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 0.3),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(512, 128, (ctx, w, h) => {
        ctx.fillStyle = '#101827'
        ctx.fillRect(0, 0, w, h)
        ctx.fillStyle = '#8fb3ff'
        ctx.font = '600 64px ui-monospace, Menlo, monospace'
        ctx.fillText('ELEVATOR', 42, 88)
      }),
      transparent: true,
    }),
  )
  elevatorSign.position.set(9.18, 2.72, 6.2)
  elevatorSign.rotation.y = -Math.PI / 2
  root.add(elevatorSign)

  const callPanel = box(0.06, 0.36, 0.18, matDark, 9.2, 1.35, 4.85)
  root.add(callPanel)
  const callLight = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), new THREE.MeshBasicMaterial({ color: 0x6cffa8 }))
  callLight.position.set(9.15, 1.42, 4.85)
  root.add(callLight)

  // ---------- 展板（工作区后墙） ----------
  const boardMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 1.55),
    new THREE.MeshBasicMaterial({ map: whiteboardTexture() }),
  )
  boardMesh.position.set(-2.4, 1.72, -9.46)
  root.add(boardMesh)
  root.add(box(3.3, 0.06, 0.12, matMetal, -2.4, 2.53, -9.42))
  root.add(box(3.3, 0.06, 0.12, matMetal, -2.4, 0.91, -9.42))

  // ---------- 植物与装饰 ----------
  const plantPositions = [
    [-12.15, 8.65], [12.1, 2.2], [0.0, 8.6], [-2.0, 3.1], [12.0, 8.6], [8.6, 0.4],
  ]
  for (const [x, z] of plantPositions) {
    const plant = new THREE.Group()
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.4, 12), new THREE.MeshStandardMaterial({ color: 0xb0704e }))
    pot.position.y = 0.2
    pot.castShadow = true
    plant.add(pot)
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 6), new THREE.MeshStandardMaterial({ color: 0x4a6b45 }))
    stem.position.y = 0.7
    plant.add(stem)
    for (let i = 0; i < 6; i += 1) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), new THREE.MeshStandardMaterial({ color: i % 2 ? 0x4f7a4a : 0x3f6a3e, roughness: 0.9 }))
      leaf.scale.set(1, 0.55, 0.7)
      leaf.position.set(Math.cos((i / 6) * Math.PI * 2) * 0.24, 0.95 + (i % 3) * 0.13, Math.sin((i / 6) * Math.PI * 2) * 0.24)
      leaf.castShadow = true
      plant.add(leaf)
    }
    plant.position.set(x, 0, z)
    root.add(plant)
    addObstacle(x, z, 0.55, 0.55)
  }

  // 挂画
  const artColors = [0x3557a8, 0xc26a4e, 0x3f8a72]
  for (let i = 0; i < 3; i += 1) {
    const frame = box(1.15, 0.85, 0.06, matDark, -9.6 + i * 2.4, 1.75, -9.46)
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.7),
      new THREE.MeshBasicMaterial({ color: artColors[i] }),
    )
    art.position.set(-9.6 + i * 2.4, 1.75, -9.42)
    root.add(frame, art)
  }

  // 落地灯
  const floorLamp = new THREE.Group()
  const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.7, 8), matMetal)
  lampStem.position.y = 0.85
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.34, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xf5e7c8, side: THREE.DoubleSide, roughness: 0.9 }))
  lampShade.position.y = 1.72
  const lampBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), new THREE.MeshBasicMaterial({ color: 0xffe6b0 }))
  lampBulb.position.y = 1.62
  floorLamp.add(lampStem, lampShade, lampBulb)
  floorLamp.position.set(-3.2, 0, 6.9)
  root.add(floorLamp)
  addObstacle(-3.2, 6.9, 0.55, 0.55)

  // ---------- 灯光 ----------
  const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x4a4036, 1.15)
  root.add(hemi)

  const sun = new THREE.DirectionalLight(0xfff2d8, 2.4)
  sun.position.set(10, 16, 8)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.left = -18
  sun.shadow.camera.right = 18
  sun.shadow.camera.top = 18
  sun.shadow.camera.bottom = -18
  sun.shadow.camera.near = 1
  sun.shadow.camera.far = 50
  sun.shadow.bias = -0.0006
  root.add(sun)

  const fill = new THREE.DirectionalLight(0xbcd2ff, 0.6)
  fill.position.set(-12, 10, 12)
  root.add(fill)

  const lampLights = []
  const addCeilingLamp = (x, z, color = 0xffe9c4) => {
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 1.15, 6),
      new THREE.MeshStandardMaterial({ color: 0x1a2232, roughness: 0.6 }),
    )
    cord.position.set(x, 3.6, z)
    root.add(cord)
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.42, 0.14, 20),
      new THREE.MeshStandardMaterial({ color: 0x2b3448, roughness: 0.45, metalness: 0.35, emissive: 0xffcf8a, emissiveIntensity: 0.28 }),
    )
    shade.position.set(x, 3.0, z)
    shade.castShadow = true
    root.add(shade)
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe2b0 }),
    )
    bulb.position.set(x, 2.9, z)
    root.add(bulb)
    const light = new THREE.PointLight(color, 12, 9, 2)
    light.position.set(x, 2.8, z)
    root.add(light)
    lampLights.push(light)
  }
  addCeilingLamp(-8.4, -4.2)
  addCeilingLamp(-5.8, 0.0)
  addCeilingLamp(6.6, -4.8)
  addCeilingLamp(-7.6, 6.4)
  addCeilingLamp(4.6, 7.2)

  // ---------- 交互点 ----------
  const anchors = {
    meeting: { x: 6.6, z: -1.5, radius: 1.5, label: '开始会议' },
    coffee: { x: -11.1, z: 6.5, radius: 1.5, label: '冲杯咖啡' },
    elevator: { x: 8.35, z: 6.2, radius: 1.6, label: '打开电梯' },
    board: { x: -2.4, z: -8.5, radius: 1.5, label: '查看展板' },
    sofa: { x: -7.6, z: 7.0, radius: 1.3, label: '坐下休息' },
  }

  return {
    root,
    obstacles,
    desks,
    meetingSeats,
    sofaSeats,
    anchors,
    lights: { hemi, sun, fill, lamps: lampLights },
    elevator: { doorL, doorR, callLight },
    screen: meetingScreen,
  }
}
