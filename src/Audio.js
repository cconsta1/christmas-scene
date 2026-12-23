/** Web Audio base: unlocks on the first gesture, remembers mute, no audio files. */
export default class Audio {
    constructor() {
        this.ctx = null
        this.enabled = localStorage.getItem('sound') !== 'off'
        // On iPhone and iPad: play like a video does, even with the silent switch on. The game has its own mute.
        if (navigator.audioSession) navigator.audioSession.type = 'playback'
        const unlock = () => this.unlock()
        window.addEventListener('pointerup', unlock)
        window.addEventListener('keydown', unlock)
        document.addEventListener('visibilitychange', () => {
            if (!this.ctx) return
            if (document.hidden) this.ctx.suspend()
            else if (this.enabled) this.ctx.resume()
        })
    }

    get ready() {
        return this.enabled && this.ctx?.state === 'running'
    }

    unlock() {
        if (!this.enabled) return
        if (this.ctx) {
            // Safari also has 'interrupted', after a call or a trip to another app
            if (this.ctx.state !== 'running') this.ctx.resume()
            return
        }
        const ctx = (this.ctx = new AudioContext())
        this.master = ctx.createGain()
        const limiter = ctx.createDynamicsCompressor()
        limiter.threshold.value = -14
        limiter.ratio.value = 8
        this.master.connect(limiter).connect(ctx.destination)

        const length = ctx.sampleRate * 2
        this.noise = ctx.createBuffer(1, length, ctx.sampleRate)
        const data = this.noise.getChannelData(0)
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1

        this.build(ctx)
        ctx.resume()
    }

    /** Runs once sound is really flowing, which on iOS is a moment after the tap */
    whenReady(fn) {
        if (this.enabled) this.ctx?.resume().then(fn)
    }

    build() {}

    bindToggle(button) {
        const show = () => {
            button.textContent = this.enabled ? 'Mute' : 'Unmute'
        }
        show()
        button.addEventListener('click', () => {
            this.enabled = !this.enabled
            localStorage.setItem('sound', this.enabled ? 'on' : 'off')
            if (this.enabled) this.unlock()
            else this.ctx?.suspend()
            show()
        })
    }

    /** One filtered burst of noise: thuds, snow, clicks */
    burst({ gain = 0.3, freq = 800, q = 0.8, type = 'lowpass', decay = 0.2, pan = 0, to = freq }) {
        if (!this.ready) return
        const { ctx } = this
        const t = ctx.currentTime
        const src = ctx.createBufferSource()
        src.buffer = this.noise
        const filter = ctx.createBiquadFilter()
        filter.type = type
        filter.Q.value = q
        filter.frequency.setValueAtTime(freq, t)
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + decay)
        const amp = ctx.createGain()
        amp.gain.setValueAtTime(gain, t)
        amp.gain.exponentialRampToValueAtTime(0.0001, t + decay)
        const panner = ctx.createStereoPanner()
        panner.pan.value = Math.max(-1, Math.min(1, pan))
        src.connect(filter).connect(amp).connect(panner).connect(this.master)
        src.start(t, Math.random() * 1.5, decay + 0.05)
    }

    /** One decaying tone, with an optional pitch drop */
    tone({ freq = 220, to = freq, gain = 0.2, decay = 0.3, type = 'sine', pan = 0, out = this.master }) {
        if (!this.ready) return
        const { ctx } = this
        const t = ctx.currentTime
        const osc = ctx.createOscillator()
        osc.type = type
        osc.frequency.setValueAtTime(freq, t)
        if (to !== freq) osc.frequency.exponentialRampToValueAtTime(to, t + decay * 0.7)
        const amp = ctx.createGain()
        amp.gain.setValueAtTime(0, t)
        amp.gain.linearRampToValueAtTime(gain, t + 0.003)
        amp.gain.exponentialRampToValueAtTime(0.0001, t + decay)
        const panner = ctx.createStereoPanner()
        panner.pan.value = Math.max(-1, Math.min(1, pan))
        osc.connect(amp).connect(panner).connect(out)
        osc.start(t)
        osc.stop(t + decay + 0.02)
    }
}
