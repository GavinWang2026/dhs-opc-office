/**
 * 轻量网格寻路：办公室地面被切成 0.4m 的小格，家具与墙体记为障碍。
 * A* 负责给出路径，路径点再做一次视线拉直，走起来不会像机器人。
 */

export class NavGrid {
  constructor({ minX, maxX, minZ, maxZ, cell = 0.4, obstacles = [], padding = 0.34 }) {
    this.minX = minX
    this.maxX = maxX
    this.minZ = minZ
    this.maxZ = maxZ
    this.cell = cell
    this.cols = Math.ceil((maxX - minX) / cell)
    this.rows = Math.ceil((maxZ - minZ) / cell)
    this.blocked = new Uint8Array(this.cols * this.rows)

    for (const rect of obstacles) {
      const x0 = rect.x - rect.w / 2 - padding
      const x1 = rect.x + rect.w / 2 + padding
      const z0 = rect.z - rect.d / 2 - padding
      const z1 = rect.z + rect.d / 2 + padding
      const c0 = Math.max(0, Math.floor((x0 - minX) / cell))
      const c1 = Math.min(this.cols - 1, Math.ceil((x1 - minX) / cell))
      const r0 = Math.max(0, Math.floor((z0 - minZ) / cell))
      const r1 = Math.min(this.rows - 1, Math.ceil((z1 - minZ) / cell))
      for (let r = r0; r <= r1; r += 1) {
        for (let c = c0; c <= c1; c += 1) this.blocked[r * this.cols + c] = 1
      }
    }
  }

  cellOf(x, z) {
    return {
      c: Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.minX) / this.cell))),
      r: Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.minZ) / this.cell))),
    }
  }

  centerOf(c, r) {
    return {
      x: this.minX + (c + 0.5) * this.cell,
      z: this.minZ + (r + 0.5) * this.cell,
    }
  }

  isBlocked(x, z) {
    if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) return true
    const { c, r } = this.cellOf(x, z)
    return this.blocked[r * this.cols + c] === 1
  }

  nearestFree(c, r, maxRadius = 14) {
    if (c >= 0 && c < this.cols && r >= 0 && r < this.rows && this.blocked[r * this.cols + c] === 0) {
      return { c, r }
    }
    for (let radius = 1; radius <= maxRadius; radius += 1) {
      for (let dc = -radius; dc <= radius; dc += 1) {
        for (let dr = -radius; dr <= radius; dr += 1) {
          if (Math.abs(dc) !== radius && Math.abs(dr) !== radius) continue
          const nc = c + dc
          const nr = r + dr
          if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue
          if (this.blocked[nr * this.cols + nc] === 0) return { c: nc, r: nr }
        }
      }
    }
    return null
  }

  findPath(start, goal) {
    if (!start || !goal) return null
    const s = this.cellOf(start.x, start.z)
    const g = this.cellOf(goal.x, goal.z)
    const freeS = this.nearestFree(s.c, s.r)
    const freeG = this.nearestFree(g.c, g.r)
    if (!freeS || !freeG) return null

    const total = this.cols * this.rows
    const gScore = new Float32Array(total).fill(Infinity)
    const fScore = new Float32Array(total).fill(Infinity)
    const came = new Int32Array(total).fill(-1)
    const closed = new Uint8Array(total)
    const open = []

    const startIndex = freeS.r * this.cols + freeS.c
    const goalIndex = freeG.r * this.cols + freeG.c
    const heur = (c, r) => {
      const dc = Math.abs(c - freeG.c)
      const dr = Math.abs(r - freeG.r)
      return (dc + dr) + (Math.SQRT2 - 2) * Math.min(dc, dr)
    }

    gScore[startIndex] = 0
    fScore[startIndex] = heur(freeS.c, freeS.r)
    open.push({ index: startIndex, c: freeS.c, r: freeS.r, f: fScore[startIndex] })

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
    ]

    while (open.length > 0) {
      let bestAt = 0
      for (let i = 1; i < open.length; i += 1) if (open[i].f < open[bestAt].f) bestAt = i
      const node = open.splice(bestAt, 1)[0]
      if (closed[node.index]) continue
      closed[node.index] = 1
      if (node.index === goalIndex) {
        const cells = []
        let cur = goalIndex
        while (cur !== -1) {
          cells.push(cur)
          cur = came[cur]
        }
        cells.reverse()
        const points = cells.map((idx) => this.centerOf(idx % this.cols, Math.floor(idx / this.cols)))
        points.push({ x: goal.x, z: goal.z })
        return this.smooth(points)
      }
      for (const [dc, dr, cost] of dirs) {
        const nc = node.c + dc
        const nr = node.r + dr
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue
        const ni = nr * this.cols + nc
        if (this.blocked[ni] === 1) continue
        if (dc !== 0 && dr !== 0) {
          if (this.blocked[node.r * this.cols + nc] === 1) continue
          if (this.blocked[nr * this.cols + node.c] === 1) continue
        }
        const tentative = gScore[node.index] + cost
        if (tentative >= gScore[ni]) continue
        came[ni] = node.index
        gScore[ni] = tentative
        fScore[ni] = tentative + heur(nc, nr)
        open.push({ index: ni, c: nc, r: nr, f: fScore[ni] })
      }
    }
    return null
  }

  smooth(points) {
    if (points.length <= 2) return points
    const out = [points[0]]
    let anchor = 0
    for (let i = 2; i < points.length; i += 1) {
      if (!this.lineClear(points[anchor], points[i])) {
        out.push(points[i - 1])
        anchor = i - 1
      }
    }
    out.push(points[points.length - 1])
    return out
  }

  lineClear(a, b) {
    const dx = b.x - a.x
    const dz = b.z - a.z
    const dist = Math.hypot(dx, dz)
    const steps = Math.max(1, Math.ceil(dist / (this.cell * 0.5)))
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps
      if (this.isBlocked(a.x + dx * t, a.z + dz * t)) return false
    }
    return true
  }

  randomFree(near = null, radius = 8) {
    const anchor = near ? this.cellOf(near.x, near.z) : null
    for (let i = 0; i < 60; i += 1) {
      const c = anchor
        ? Math.max(0, Math.min(this.cols - 1, anchor.c + Math.round((Math.random() * 2 - 1) * radius / this.cell)))
        : Math.floor(Math.random() * this.cols)
      const r = anchor
        ? Math.max(0, Math.min(this.rows - 1, anchor.r + Math.round((Math.random() * 2 - 1) * radius / this.cell)))
        : Math.floor(Math.random() * this.rows)
      if (this.blocked[r * this.cols + c] === 0) return this.centerOf(c, r)
    }
    return null
  }
}
