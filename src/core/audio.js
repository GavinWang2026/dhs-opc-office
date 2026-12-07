/**
 * 极简程序化音效：不加载任何音频文件，用 WebAudio 合成短音。
 * 首次交互后才创建 AudioContext，避免浏览器自动播放限制。
 */
const SOUND_KEY = 'opc:sound'

function getStorage() {
  try {
    if (globalThis.window?.localStorage) return globalThis.window.localStorage
  } catch {
    // 某些隐私模式下访问 window.localStorage 本身也会抛错
  }
  try {
    return globalThis.localStorage || null
  } catch {
    return null
  }
}

function readEnabled() {
  try {
    return getStorage()?.getItem(SOUND_KEY) !== 'off'
  } catch {
    return true
  }
}

function persistEnabled(enabled) {
  try {
    getStorage()?.setItem(SOUND_KEY, enabled ? 'on' : 'off')
  } catch {
    // 存储不可用时仍允许本次会话切换声音
  }
}

function getAudioContextConstructor() {
  try {
    const fromWindow = globalThis.window?.AudioContext || globalThis.window?.webkitAudioContext
    if (fromWindow) return fromWindow
  } catch {
    // 继续尝试 globalThis 上的构造器
  }
  try {
    return globalThis.AudioContext || globalThis.webkitAudioContext || null
  } catch {
    return null
  }
}

function catchRejection(result) {
  try {
    result?.catch?.(() => {})
  } catch {
    // resume 返回值异常不影响点击
  }
}

export class Sfx {
  constructor() {
    this.ctx = null
    this.enabled = readEnabled()
    this.voices = new Set()
  }

  ensure() {
    if (!this.enabled) return null
    if (!this.ctx) {
      const AudioCtx = getAudioContextConstructor()
      if (!AudioCtx) return null
      try {
        this.ctx = new AudioCtx()
      } catch {
        this.ctx = null
        return null
      }
    }
    try {
      if (this.ctx.state === 'suspended') catchRejection(this.ctx.resume())
    } catch {
      // resume 失败时保留 ctx，后续点击可再次尝试
    }
    return this.ctx
  }

  releaseVoice(voice, stopOscillator = false) {
    if (!voice || voice.released) return
    voice.released = true
    if (stopOscillator) {
      try {
        voice.osc.stop()
      } catch {
        // 已自然结束的振荡器可能无法再次 stop
      }
    }
    try {
      voice.osc.disconnect()
    } catch {}
    if (voice.amp) {
      try {
        voice.amp.disconnect()
      } catch {}
    }
    this.voices.delete(voice)
  }

  note(freq, start, dur, { type = 'sine', gain = 0.035 } = {}) {
    if (!this.enabled) return
    let voice = null
    try {
      const ctx = this.ensure()
      if (!ctx || !this.enabled) return
      const at = ctx.currentTime + start
      const osc = ctx.createOscillator()
      voice = { osc, amp: null, released: false }
      this.voices.add(voice)
      const amp = ctx.createGain()
      voice.amp = amp
      osc.type = type
      osc.frequency.setValueAtTime(freq, at)
      amp.gain.setValueAtTime(0.0001, at)
      amp.gain.exponentialRampToValueAtTime(gain, at + 0.014)
      amp.gain.exponentialRampToValueAtTime(0.0001, at + dur)
      osc.onended = () => this.releaseVoice(voice)
      osc.connect(amp).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + dur + 0.03)
    } catch {
      // 音频是辅助反馈，不能影响按钮和聊天操作
      if (voice) this.releaseVoice(voice, true)
    }
  }

  preview() {
    this.note(523.25, 0, 0.12, { type: 'sine', gain: 0.022 })
    this.note(659.25, 0.1, 0.14, { type: 'sine', gain: 0.02 })
    this.note(783.99, 0.2, 0.18, { type: 'sine', gain: 0.018 })
  }

  keyboard() {
    this.note(640, 0, 0.05, { type: 'triangle', gain: 0.018 })
    this.note(500, 0.06, 0.05, { type: 'triangle', gain: 0.016 })
  }

  reply() {
    this.note(880, 0, 0.09, { gain: 0.022 })
    this.note(1174, 0.09, 0.12, { gain: 0.018 })
  }

  coffee() {
    this.note(300, 0, 0.1, { type: 'sine', gain: 0.03 })
    this.note(380, 0.11, 0.12, { type: 'sine', gain: 0.025 })
    this.note(520, 0.24, 0.18, { type: 'sine', gain: 0.02 })
  }

  meeting() {
    this.note(523, 0, 0.16, { type: 'triangle', gain: 0.03 })
    this.note(784, 0.17, 0.22, { type: 'triangle', gain: 0.028 })
  }

  setEnabled(enabled) {
    const next = Boolean(enabled)
    if (!next) {
      this.stop()
      return false
    }
    this.enabled = true
    persistEnabled(true)
    this.preview()
    return true
  }

  stop() {
    this.enabled = false
    persistEnabled(false)
    for (const voice of Array.from(this.voices)) this.releaseVoice(voice, true)
  }

  toggle() {
    this.setEnabled(!this.enabled)
    return this.enabled
  }
}
