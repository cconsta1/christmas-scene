/**
 * Tiny procedural sound kit (zero audio files):
 *  - music-box chimes for clicks
 *  - a gentle generative music-box lullaby + soft wind in the background
 * The AudioContext is created on the first user gesture, as browsers require.
 */
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12)

// C major pentatonic, two octaves — every combination sounds sweet
const SCALE = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93]
// I – vi – IV – V, as chord tones for the background lullaby
const CHORDS = [
    [60, 64, 67, 72, 76, 79],
    [57, 64, 69, 72, 76, 81],
    [53, 65, 69, 72, 77, 81],
    [55, 67, 71, 74, 79, 83],
]

export default class Sound {
    constructor() {
        this.ctx = null
        this.enabled = localStorage.getItem('cozy-sound') !== 'off'
        this.listeners = new Set()
    }

    onChange(fn) {
        this.listeners.add(fn)
        fn(this.enabled)
    }

    unlock() {
        if (this.ctx) {
            if (this.ctx.state === 'suspended' && this.enabled) this.ctx.resume()
            return
        }
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) return
        this.ctx = new AC()
        const ctx = this.ctx

        this.master = ctx.createGain()
        this.master.gain.value = this.enabled ? 1 : 0
        this.master.connect(ctx.destination)

        // Soft generated reverb — makes everything feel snowy and far away
        this.reverb = ctx.createConvolver()
        this.reverb.buffer = this.impulse(2.8, 2.6)
        this.wet = ctx.createGain()
        this.wet.gain.value = 0.45
        this.reverb.connect(this.wet).connect(this.master)

        this.dry = ctx.createGain()
        this.dry.gain.value = 0.8
        this.dry.connect(this.master)
        this.dry.connect(this.reverb)

        this.startWind()
        this.startLullaby()
        if (!this.enabled) ctx.suspend()
    }

    toggle() {
        this.enabled = !this.enabled
        localStorage.setItem('cozy-sound', this.enabled ? 'on' : 'off')
        if (this.ctx) {
            if (this.enabled && this.ctx.state === 'suspended') this.ctx.resume()
            this.master.gain.setTargetAtTime(this.enabled ? 1 : 0, this.ctx.currentTime, 0.15)
            // Fully suspend when muted so the audio thread costs nothing
            if (!this.enabled) setTimeout(() => !this.enabled && this.ctx.suspend(), 600)
        }
        this.listeners.forEach((fn) => fn(this.enabled))
    }

    get ready() {
        return this.ctx && this.enabled
    }

    impulse(seconds, decay) {
        const rate = this.ctx.sampleRate
        const len = Math.floor(rate * seconds)
        const buffer = this.ctx.createBuffer(2, len, rate)
        for (let c = 0; c < 2; c++) {
            const d = buffer.getChannelData(c)
            for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay)
        }
        return buffer
    }

    /** One music-box tine: bright attack, warm tail */
    tine(freq, when = 0, gain = 0.25, length = 1.8) {
        const ctx = this.ctx
        const t = ctx.currentTime + when
        const out = ctx.createGain()
        out.gain.setValueAtTime(0, t)
        out.gain.linearRampToValueAtTime(gain, t + 0.004)
        out.gain.exponentialRampToValueAtTime(0.0001, t + length)
        out.connect(this.dry)

        const partials = [
            [1, 1, 'sine'],
            [2.0, 0.22, 'sine'],
            [4.02, 0.08, 'sine'],
        ]
        for (const [ratio, amp, type] of partials) {
            const o = ctx.createOscillator()
            o.type = type
            o.frequency.value = freq * ratio
            const g = ctx.createGain()
            g.gain.setValueAtTime(amp, t)
            g.gain.exponentialRampToValueAtTime(0.0001, t + length / (ratio * 0.9))
            o.connect(g).connect(out)
            o.start(t)
            o.stop(t + length)
        }
    }

    chime(index = null) {
        if (!this.ready) return
        const i = index ?? Math.floor(Math.random() * SCALE.length)
        this.tine(midi(SCALE[i % SCALE.length]), 0, 0.22)
    }

    arpeggio(up = true) {
        if (!this.ready) return
        const notes = up ? [0, 2, 3, 5, 7] : [7, 5, 4, 2, 0]
        notes.forEach((n, k) => this.tine(midi(SCALE[n]), k * 0.07, 0.16))
    }

    sparkle() {
        if (!this.ready) return
        ;[9, 7, 8, 6].forEach((n, k) => this.tine(midi(SCALE[n] + 12), k * 0.05, 0.07, 1.2))
    }

    boing() {
        if (!this.ready) return
        const ctx = this.ctx
        const t = ctx.currentTime
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.setValueAtTime(180, t)
        o.frequency.exponentialRampToValueAtTime(520, t + 0.12)
        o.frequency.exponentialRampToValueAtTime(330, t + 0.35)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(0.18, t + 0.02)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45)
        o.connect(g).connect(this.dry)
        o.start(t)
        o.stop(t + 0.5)
    }

    poof(strength = 1) {
        if (!this.ready) return
        const ctx = this.ctx
        const t = ctx.currentTime
        const src = ctx.createBufferSource()
        src.buffer = this.noiseBuffer
        const f = ctx.createBiquadFilter()
        f.type = 'lowpass'
        f.frequency.value = 700
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.12 * Math.min(strength, 1.5), t + 0.01)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25)
        src.connect(f).connect(g).connect(this.dry)
        src.start(t, Math.random())
        src.stop(t + 0.3)
    }

    /** Snow sliding off a branch: a soft bright hiss and one high tine */
    flurry(strength = 1) {
        if (!this.ready) return
        const ctx = this.ctx
        const t = ctx.currentTime
        const src = ctx.createBufferSource()
        src.buffer = this.noiseBuffer
        const f = ctx.createBiquadFilter()
        f.type = 'bandpass'
        f.frequency.setValueAtTime(2400, t)
        f.frequency.exponentialRampToValueAtTime(900, t + 0.5)
        f.Q.value = 0.8
        const g = ctx.createGain()
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.12 * strength, t + 0.03)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6)
        src.connect(f).connect(g).connect(this.dry)
        src.start(t, Math.random())
        src.stop(t + 0.65)
        this.tine(midi(SCALE[5 + Math.floor(Math.random() * 4)] + 12), 0.04, 0.05 * strength, 1.4)
    }

    startWind() {
        const ctx = this.ctx
        const len = ctx.sampleRate * 3
        this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate)
        const d = this.noiseBuffer.getChannelData(0)
        let last = 0
        for (let i = 0; i < len; i++) {
            last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02 // brown-ish noise
            d[i] = last * 3.5
        }
        const src = ctx.createBufferSource()
        src.buffer = this.noiseBuffer
        src.loop = true
        const filter = ctx.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 420
        const gain = ctx.createGain()
        gain.gain.value = 0.05
        const lfo = ctx.createOscillator()
        lfo.frequency.value = 0.07
        const lfoGain = ctx.createGain()
        lfoGain.gain.value = 0.03
        lfo.connect(lfoGain).connect(gain.gain)
        src.connect(filter).connect(gain).connect(this.master)
        src.start()
        lfo.start()
    }

    startLullaby() {
        const beat = 0.42
        let step = 0
        let nextTime = this.ctx.currentTime + 0.5
        const schedule = () => {
            while (nextTime < this.ctx.currentTime + 1.0) {
                const chord = CHORDS[Math.floor(step / 8) % CHORDS.length]
                const inBar = step % 8
                const when = nextTime - this.ctx.currentTime
                if (inBar === 0) this.tine(midi(chord[0]), when, 0.06, 3.2)
                if (Math.random() < (inBar % 2 === 0 ? 0.55 : 0.25)) {
                    const note = chord[2 + Math.floor(Math.random() * 4)] + 12
                    this.tine(midi(note), when, 0.035 + Math.random() * 0.02, 2.2)
                }
                nextTime += beat
                step++
            }
        }
        setInterval(() => {
            if (this.ctx.state === 'running') schedule()
            else nextTime = this.ctx.currentTime + 0.3
        }, 200)
    }
}
