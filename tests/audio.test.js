import test from 'node:test'
import assert from 'node:assert/strict'
import { Sfx } from '../src/core/audio.js'

const SOUND_KEY = 'opc:sound'

class MemoryStorage {
  constructor(initial = {}) {
    this.values = new Map(Object.entries(initial))
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null
  }

  setItem(key, value) {
    this.values.set(key, String(value))
  }
}

class FakeAudioParam {
  constructor() {
    this.events = []
  }

  setValueAtTime(value, at) {
    this.events.push(['setValueAtTime', value, at])
    return this
  }

  exponentialRampToValueAtTime(value, at) {
    this.events.push(['exponentialRampToValueAtTime', value, at])
    return this
  }
}

function createAudioMock(options = {}) {
  const contexts = []

  class FakeAudioContext {
    constructor() {
      this.state = options.state || 'running'
      this.currentTime = 10
      this.destination = { name: 'destination' }
      this.oscillators = []
      this.gains = []
      this.resumeCalls = 0
      contexts.push(this)
    }

    createOscillator() {
      if (options.createOscillatorThrows) throw new Error('createOscillator failed')
      const osc = new FakeOscillator()
      this.oscillators.push(osc)
      return osc
    }

    createGain() {
      const amp = new FakeGain()
      this.gains.push(amp)
      return amp
    }

    resume() {
      this.resumeCalls += 1
      if (options.resumeThrows) throw new Error('resume failed')
      if (options.resumeRejects) return Promise.reject(new Error('resume rejected'))
      this.state = 'running'
      return Promise.resolve()
    }
  }

  return { AudioContext: FakeAudioContext, contexts }
}

class FakeAudioNode {
  constructor() {
    this.connections = []
    this.disconnectCalls = 0
  }

  connect(target) {
    this.connections.push(target)
    return target
  }

  disconnect() {
    this.disconnectCalls += 1
  }
}

class FakeOscillator extends FakeAudioNode {
  constructor() {
    super()
    this.type = 'sine'
    this.frequency = new FakeAudioParam()
    this.startCalls = []
    this.stopCalls = []
    this.onended = null
  }

  start(at) {
    this.startCalls.push(at)
  }

  stop(at) {
    this.stopCalls.push(at)
  }
}

class FakeGain extends FakeAudioNode {
  constructor() {
    super()
    this.gain = new FakeAudioParam()
  }
}

function installGlobals(t, { storage, AudioContext }) {
  const keys = ['window', 'localStorage', 'AudioContext', 'webkitAudioContext']
  const descriptors = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))

  t.after(() => {
    for (const key of keys) {
      const descriptor = descriptors.get(key)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })

  const window = { localStorage: storage }
  if (AudioContext) window.AudioContext = AudioContext
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: window })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage })
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, writable: true, value: AudioContext })
  Object.defineProperty(globalThis, 'webkitAudioContext', { configurable: true, writable: true, value: undefined })
}

function setup(t, { stored, audioOptions, customAudioContext, storage: customStorage } = {}) {
  const storage = customStorage || new MemoryStorage(stored ? { [SOUND_KEY]: stored } : {})
  const audio = createAudioMock(audioOptions)
  installGlobals(t, {
    storage,
    AudioContext: customAudioContext || audio.AudioContext,
  })
  return { storage, ...audio }
}

test('默认开启，note 会创建并启动振荡器', (t) => {
  const { contexts } = setup(t)
  const sfx = new Sfx()

  assert.equal(sfx.enabled, true)
  sfx.note(440, 0, 0.1)

  assert.equal(contexts.length, 1)
  assert.equal(contexts[0].oscillators.length, 1)
  assert.equal(contexts[0].gains.length, 1)
  assert.equal(contexts[0].oscillators[0].startCalls.length, 1)
})

test('构造读取 off，关闭后所有音效都不创建节点', (t) => {
  const { contexts } = setup(t, { stored: 'off' })
  const sfx = new Sfx()

  assert.equal(sfx.enabled, false)
  sfx.note(440, 0, 0.1)
  sfx.keyboard()
  sfx.reply()
  sfx.coffee()
  sfx.meeting()
  sfx.preview()

  assert.equal(contexts.length, 0)
})

test('开启时播放三个清晰、低音量的试听音并持久化 on', (t) => {
  const { storage, contexts } = setup(t, { stored: 'off' })
  const sfx = new Sfx()

  assert.equal(sfx.toggle(), true)
  assert.equal(storage.getItem(SOUND_KEY), 'on')
  assert.equal(contexts.length, 1)
  assert.equal(contexts[0].oscillators.length, 3)
  assert.equal(contexts[0].gains.length, 3)

  const frequencies = contexts[0].oscillators.map((osc) => osc.frequency.events[0][1])
  assert.deepEqual(frequencies, [523.25, 659.25, 783.99])
  for (const amp of contexts[0].gains) {
    const peak = amp.gain.events.find((event) => event[0] === 'exponentialRampToValueAtTime')
    assert.ok(peak[1] <= 0.022)
  }
})

test('toggle 返回最新状态并持久化 off/on', (t) => {
  const { storage } = setup(t)
  const sfx = new Sfx()

  assert.equal(sfx.toggle(), false)
  assert.equal(storage.getItem(SOUND_KEY), 'off')
  assert.equal(sfx.enabled, false)

  assert.equal(sfx.toggle(), true)
  assert.equal(storage.getItem(SOUND_KEY), 'on')
  assert.equal(sfx.enabled, true)
})

test('关闭时停止并断开已安排的振荡器和增益，后续 note 静默', (t) => {
  const { contexts } = setup(t)
  const sfx = new Sfx()
  sfx.reply()

  const [ctx] = contexts
  const oscillators = [...ctx.oscillators]
  const gains = [...ctx.gains]
  assert.equal(oscillators.length, 2)
  assert.equal(sfx.voices.size, 2)
  for (const osc of oscillators) osc.stopCalls.length = 0

  assert.equal(sfx.toggle(), false)
  assert.equal(sfx.voices.size, 0)
  for (const osc of oscillators) {
    assert.equal(osc.stopCalls.length, 1)
    assert.equal(osc.disconnectCalls, 1)
  }
  for (const amp of gains) assert.equal(amp.disconnectCalls, 1)

  sfx.note(880, 0, 0.1)
  assert.equal(ctx.oscillators.length, 2)
  assert.equal(ctx.gains.length, 2)
})

test('stop 主动停止所有已创建声音并保持后续静音', (t) => {
  const { storage, contexts } = setup(t)
  const sfx = new Sfx()
  sfx.coffee()
  const [ctx] = contexts
  const oscillators = [...ctx.oscillators]
  for (const osc of oscillators) osc.stopCalls.length = 0

  sfx.stop()

  assert.equal(sfx.enabled, false)
  assert.equal(storage.getItem(SOUND_KEY), 'off')
  assert.equal(oscillators.length, 3)
  for (const osc of oscillators) {
    assert.equal(osc.stopCalls.length, 1)
    assert.equal(osc.disconnectCalls, 1)
  }
  sfx.reply()
  assert.equal(ctx.oscillators.length, 3)
})

test('localStorage 读取和写入异常均不影响开关', (t) => {
  class ThrowingStorage extends MemoryStorage {
    getItem() {
      throw new Error('read denied')
    }

    setItem() {
      throw new Error('write denied')
    }
  }

  setup(t, { storage: new ThrowingStorage() })
  const sfx = new Sfx()
  assert.equal(sfx.enabled, true)
  assert.doesNotThrow(() => sfx.toggle())
  assert.equal(sfx.enabled, false)
  assert.doesNotThrow(() => sfx.toggle())
  assert.equal(sfx.enabled, true)
})

test('AudioContext 创建失败不会抛给点击', (t) => {
  function BrokenAudioContext() {
    throw new Error('AudioContext blocked')
  }

  setup(t, { customAudioContext: BrokenAudioContext })
  const sfx = new Sfx()
  assert.doesNotThrow(() => sfx.preview())
  assert.equal(sfx.ctx, null)
})

test('resume 同步失败或返回 rejected Promise 都不会抛给点击', async (t) => {
  const { contexts } = setup(t, { audioOptions: { state: 'suspended', resumeThrows: true } })
  const sfx = new Sfx()
  assert.doesNotThrow(() => sfx.note(440, 0, 0.1))
  assert.equal(contexts[0].resumeCalls, 1)

  setup(t, { audioOptions: { resumeRejects: true } })
  const rejects = new Sfx()
  assert.doesNotThrow(() => rejects.note(440, 0, 0.1))
  await new Promise((resolve) => setImmediate(resolve))
})

test('创建振荡器失败不会抛给点击', (t) => {
  setup(t, { audioOptions: { createOscillatorThrows: true } })
  const sfx = new Sfx()
  assert.doesNotThrow(() => sfx.note(440, 0, 0.1))
  assert.equal(sfx.voices.size, 0)
})
