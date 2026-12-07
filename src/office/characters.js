import * as THREE from 'three'

const SKIN = [0xf2c9a5, 0xe2b18a, 0xc98e64, 0x9c6a44, 0xf6d7bd]

function material(color, roughness = 0.85) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.05 })
}

function roundedNameTexture(text, accent) {
  const canvas = document.createElement('canvas')
  const ratio = 2
  canvas.width = 512 * ratio
  canvas.height = 128 * ratio
  const ctx = canvas.getContext('2d')
  ctx.scale(ratio, ratio)
  ctx.font = '600 44px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  const w = Math.min(480, ctx.measureText(text).width + 56)
  const x = (512 - w) / 2
  ctx.fillStyle = 'rgba(9, 15, 28, 0.82)'
  ctx.beginPath()
  ctx.roundRect(x, 26, w, 74, 24)
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = '#eef3ff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 256, 65, w - 40)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

export class Character {
  constructor({ name, colors = {}, isPlayer = false, accent = '#5b8cff' }) {
    this.name = name
    this.isPlayer = isPlayer
    this.state = 'idle'
    this.time = 0
    this.root = new THREE.Group()
    this.visual = new THREE.Group()
    this.root.add(this.visual)

    const shirt = colors.shirt ?? 0x5b8cff
    const pants = colors.pants ?? 0x33415c
    const skin = colors.skin ?? SKIN[0]
    const hair = colors.hair ?? 0x2b2f3a
    const shoes = colors.shoes ?? 0x1c2330

    const legGeo = new THREE.BoxGeometry(0.16, 0.56, 0.18)
    const legMat = material(pants)
    this.legL = new THREE.Group()
    this.legL.position.set(-0.13, 0.56, 0)
    const legLMesh = new THREE.Mesh(legGeo, legMat)
    legLMesh.position.y = -0.28
    legLMesh.castShadow = true
    this.legL.add(legLMesh)
    const shoeL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.11, 0.27), material(shoes))
    shoeL.position.set(0, -0.56, 0.05)
    shoeL.castShadow = true
    this.legL.add(shoeL)

    this.legR = this.legL.clone()
    this.legR.position.x = 0.13
    this.visual.add(this.legL, this.legR)

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.38, 6, 12), material(shirt))
    torso.position.y = 0.97
    torso.scale.set(1, 1, 0.82)
    torso.castShadow = true
    this.visual.add(torso)

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.08, 12), material(0xffffff, 0.7))
    collar.position.y = 1.26
    this.visual.add(collar)

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.235, 20, 16), material(skin, 0.75))
    head.position.y = 1.5
    head.scale.set(1, 1.04, 0.96)
    head.castShadow = true
    this.visual.add(head)

    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.245, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), material(hair, 0.9))
    hairCap.position.y = 1.52
    this.visual.add(hairCap)

    const eyeGeo = new THREE.SphereGeometry(0.024, 8, 8)
    const eyeMat = material(0x1b2030, 0.4)
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat)
    eyeL.position.set(-0.075, 1.51, 0.208)
    const eyeR = eyeL.clone()
    eyeR.position.x = 0.075
    this.visual.add(eyeL, eyeR)

    const armGeo = new THREE.CapsuleGeometry(0.075, 0.42, 4, 8)
    const armMat = material(shirt)
    this.armL = new THREE.Group()
    this.armL.position.set(-0.31, 1.17, 0)
    const armLMesh = new THREE.Mesh(armGeo, armMat)
    armLMesh.position.y = -0.24
    armLMesh.castShadow = true
    this.armL.add(armLMesh)
    const handL = new THREE.Mesh(new THREE.SphereGeometry(0.082, 10, 8), material(skin, 0.7))
    handL.position.y = -0.48
    this.armL.add(handL)

    this.armR = this.armL.clone()
    this.armR.position.x = 0.31
    this.visual.add(this.armL, this.armR)

    if (isPlayer) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.32, 0.42, 40),
        new THREE.MeshBasicMaterial({ color: 0x6c97ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.025
      this.root.add(ring)
      this.ring = ring
    }

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.02
    this.root.add(shadow)

    this.nameTexture = roundedNameTexture(name, accent)
    this.nameSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.nameTexture, transparent: true, depthTest: false, depthWrite: false }),
    )
    this.nameSprite.scale.set(2.2, 0.55, 1)
    this.nameSprite.position.y = 2.08
    this.nameSprite.renderOrder = 20
    this.root.add(this.nameSprite)

    this.sitOffset = 0
    this.bob = 0
  }

  setState(state) {
    if (this.state === state) return
    this.state = state
    this.time = 0
  }

  setVisible(visible) {
    this.root.visible = visible
  }

  update(dt) {
    this.time += dt
    const t = this.time
    let bob = 0

    if (this.state === 'walk') {
      const swing = Math.sin(t * 9.2) * 0.62
      this.legL.rotation.x = swing
      this.legR.rotation.x = -swing
      this.armL.rotation.x = -swing * 0.7
      this.armR.rotation.x = swing * 0.7
      this.armL.rotation.z = 0
      this.armR.rotation.z = 0
      this.sitOffset += (0 - this.sitOffset) * Math.min(1, dt * 12)
      bob = Math.abs(Math.sin(t * 9.2)) * 0.035
    } else if (this.state === 'sit') {
      this.sitOffset += (-0.26 - this.sitOffset) * Math.min(1, dt * 9)
      this.legL.rotation.x += (-1.42 - this.legL.rotation.x) * Math.min(1, dt * 9)
      this.legR.rotation.x += (-1.42 - this.legR.rotation.x) * Math.min(1, dt * 9)
      this.armL.rotation.x += (-0.55 - this.armL.rotation.x) * Math.min(1, dt * 9)
      this.armR.rotation.x += (-0.55 - this.armR.rotation.x) * Math.min(1, dt * 9)
      bob = Math.sin(t * 1.6) * 0.008
    } else if (this.state === 'coffee') {
      this.sitOffset += (0 - this.sitOffset) * Math.min(1, dt * 10)
      this.legL.rotation.x += (0 - this.legL.rotation.x) * Math.min(1, dt * 10)
      this.legR.rotation.x += (0 - this.legR.rotation.x) * Math.min(1, dt * 10)
      this.armR.rotation.x += (-1.9 - this.armR.rotation.x) * Math.min(1, dt * 8)
      this.armL.rotation.x += (-0.25 - this.armL.rotation.x) * Math.min(1, dt * 8)
      bob = 0
    } else {
      this.sitOffset += (0 - this.sitOffset) * Math.min(1, dt * 10)
      this.legL.rotation.x += (0 - this.legL.rotation.x) * Math.min(1, dt * 10)
      this.legR.rotation.x += (0 - this.legR.rotation.x) * Math.min(1, dt * 10)
      this.armL.rotation.x += (Math.sin(t * 1.6) * 0.05 - this.armL.rotation.x) * Math.min(1, dt * 6)
      this.armR.rotation.x += (-Math.sin(t * 1.6) * 0.05 - this.armR.rotation.x) * Math.min(1, dt * 6)
      bob = Math.sin(t * 2.1) * 0.012
    }

    this.visual.position.y = this.sitOffset + bob
    if (this.ring) {
      this.ring.rotation.z += dt * 0.6
      const pulse = 1 + Math.sin(t * 3) * 0.08
      this.ring.scale.set(pulse, pulse, 1)
    }
  }

  dispose() {
    this.root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose()
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          if (m.map) m.map.dispose()
          m.dispose()
        }
      }
    })
    this.nameTexture?.dispose()
  }
}

export function pickColors(index) {
  const shirts = [0x5b8cff, 0xee7b63, 0x63c6a5, 0xb08cff, 0xf2b44c, 0x64b6e8, 0xe87fae, 0x7d8fa8]
  const pants = [0x33415c, 0x3b3f4a, 0x4a3f55, 0x2f4858, 0x514439]
  return {
    shirt: shirts[index % shirts.length],
    pants: pants[index % pants.length],
    skin: SKIN[index % SKIN.length],
    hair: [0x2b2f3a, 0x3b2b24, 0x4a3a2c, 0x1f2430, 0x5d4633][index % 5],
    shoes: 0x1c2330,
  }
}
