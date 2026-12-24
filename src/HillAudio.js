import Audio from './Audio.js'

/** Diesel, tracks and snow. No music: the machine is the soundtrack. */
export default class HillAudio extends Audio {
    build(ctx) {
        // Phone and tablet speakers play next to nothing below 300 Hz, which is where a diesel lives
        this.small = matchMedia('(pointer: coarse)').matches
        const loop = (freq, q, type) => {
            const src = ctx.createBufferSource()
            src.buffer = this.noise
            src.loop = true
            const filter = ctx.createBiquadFilter()
            filter.type = type
            filter.frequency.value = freq
            filter.Q.value = q
            const gain = ctx.createGain()
            gain.gain.value = 0
            src.connect(filter).connect(gain).connect(this.master)
            src.start()
            return { filter, gain, src }
        }
        this.wind = loop(420, 0.6, 'bandpass')
        this.tracks = loop(1100, 1.1, 'bandpass')

        // Two detuned saws through a lowpass, chopped at the firing rate
        this.engine = ctx.createGain()
        this.engine.gain.value = 0
        const muffler = (this.muffler = ctx.createBiquadFilter())
        muffler.type = 'lowpass'
        muffler.frequency.value = 220
        muffler.Q.value = 1.2
        this.oscs = (this.small ? [2, 2.014, 3.02] : [1, 1.007, 0.5]).map((ratio) => {
            const osc = ctx.createOscillator()
            osc.type = 'sawtooth'
            osc.frequency.value = 42 * ratio
            osc.connect(muffler)
            osc.start()
            return { osc, ratio }
        })
        const chop = ctx.createGain()
        chop.gain.value = 0.7
        this.chopper = ctx.createOscillator()
        this.chopper.frequency.value = 14
        const depth = ctx.createGain()
        depth.gain.value = 0.3
        this.chopper.connect(depth).connect(chop.gain)
        this.chopper.start()
        muffler.connect(chop).connect(this.engine).connect(this.master)
        this.beepAt = 0
        this.runsAt = Infinity

        // The far side of the valley answers
        const echo = (this.echo = ctx.createGain())
        const delay = ctx.createDelay(1)
        delay.delayTime.value = 0.42
        const dull = ctx.createBiquadFilter()
        dull.type = 'lowpass'
        dull.frequency.value = 1300
        const back = ctx.createGain()
        back.gain.value = 0.36
        echo.connect(delay).connect(dull).connect(back).connect(delay)
        back.connect(this.master)

        // Air horn: a brass fourth, held for as long as you hold it
        this.horn = ctx.createGain()
        this.horn.gain.value = 0
        const bell = ctx.createBiquadFilter()
        bell.type = 'lowpass'
        bell.frequency.value = 1900
        bell.Q.value = 2.5
        for (const f of [233, 311, 313.5, 392]) {
            const osc = ctx.createOscillator()
            osc.type = 'sawtooth'
            osc.frequency.value = f
            osc.connect(bell)
            osc.start()
        }
        bell.connect(this.horn)
        this.horn.connect(this.master)
        this.horn.connect(echo)
    }

    drive({ speed, throttle, grounded, lift, load = 0, spin = 0 }) {
        if (!this.ready) return
        const t = this.ctx.currentTime
        const pace = Math.min(1, Math.abs(speed) / 18)
        const effort = Math.abs(throttle)
        const hz = 40 + pace * 34 + effort * 9 + (grounded ? 0 : 16) - load * 7 - (spin ? 5 : 0)
        this.oscs.forEach(({ osc, ratio }) => osc.frequency.setTargetAtTime(hz * ratio, t, 0.12))
        this.chopper.frequency.setTargetAtTime(hz / 3, t, 0.12)
        this.muffler.frequency.setTargetAtTime((170 + effort * 190 + pace * 260 + load * 120) * (this.small ? 5 : 1), t, 0.15)
        const far = 1 - lift * 0.75
        this.engine.gain.setTargetAtTime(t < this.runsAt ? 0 : (0.1 + effort * 0.07 + pace * 0.05) * (this.small ? 1.7 : 1) * far, t, 0.15)
        this.tracks.gain.gain.setTargetAtTime(grounded ? (pace * 0.09 + load * 0.05 * Math.min(1, pace * 3) + (spin ? 0.09 : 0)) * far : 0, t, 0.08)
        this.tracks.filter.frequency.setTargetAtTime(700 + pace * 1500, t, 0.1)
        this.wind.gain.gain.setTargetAtTime(0.022 + pace * 0.03 + lift * 0.05, t, 0.4)
        // Reversing alarm, as the law requires
        if (speed < -0.8 && throttle < 0 && t > this.beepAt) {
            this.beepAt = t + 0.95
            this.tone({ freq: 1180, gain: 0.05, decay: 0.42, type: 'square' })
        }
    }

    /** The blade going down, or up */
    hydraulics(down) {
        this.tone({ freq: down ? 420 : 300, to: down ? 270 : 470, gain: 0.05, decay: 0.42, type: 'sawtooth' })
        setTimeout(() => this.burst({ gain: 0.35, freq: down ? 700 : 1500, to: 160, decay: 0.12 }), 260)
    }

    /** A cold diesel: three turns of the starter, then it catches */
    crank() {
        const { ctx } = this
        this.runsAt = ctx.currentTime + 0.62
        for (let i = 0; i < 3; i++) {
            setTimeout(() => {
                this.burst({ gain: 0.4, freq: 520, to: 160, decay: 0.13 })
                this.tone({ freq: 118, to: 84, gain: 0.22, decay: 0.15, type: 'sawtooth' })
            }, i * 190)
        }
        setTimeout(() => this.burst({ gain: 0.6, freq: 700, to: 90, decay: 0.45 }), 600)
    }

    /** Something was hit. `force` runs from 0 to 1. */
    hit(sound, force) {
        const pan = Math.random() * 0.4 - 0.2
        if (sound === 'clank') {
            for (const ratio of [1, 2.3, 3.9]) this.tone({ freq: 540 * ratio, gain: (0.02 + 0.07 * force) / ratio, decay: 0.28 / Math.sqrt(ratio), type: 'triangle', pan })
            this.burst({ gain: 0.2 * force, freq: 2200, to: 700, decay: 0.05, pan })
        } else if (sound === 'crack') {
            this.burst({ gain: 0.1 + 0.4 * force, freq: 5200, to: 1500, decay: 0.05, type: 'bandpass', q: 2, pan })
            this.tone({ freq: 1500 + Math.random() * 1300, gain: 0.03 + 0.05 * force, decay: 0.12, pan })
        } else this[sound](force)
    }

    /** A trunk going */
    snap(size) {
        this.burst({ gain: 0.55, freq: 3200, to: 300, decay: 0.09 })
        setTimeout(() => this.burst({ gain: 0.4, freq: 1500, to: 200, decay: 0.16 }), 60)
        setTimeout(() => this.fwump(0.35 + size * 0.3), 750)
    }

    honk(on) {
        if (!this.ready) return
        this.horn.gain.setTargetAtTime(on ? 0.11 : 0, this.ctx.currentTime, on ? 0.012 : 0.045)
    }

    boom() {
        this.burst({ gain: 1.1, freq: 2400, to: 60, decay: 0.9 })
        this.burst({ gain: 0.8, freq: 260, to: 40, decay: 1.7 })
        this.tone({ freq: 120, to: 26, gain: 0.9, decay: 0.8 })
        this.tone({ freq: 90, to: 40, gain: 0.5, decay: 0.5, out: this.echo })
    }

    rumble() {
        this.burst({ gain: 0.9, freq: 190, to: 90, decay: 5.5 })
        this.burst({ gain: 0.3, freq: 900, to: 260, decay: 4.5, type: 'bandpass' })
    }

    tick(urgency) {
        this.burst({ gain: 0.16, freq: 2600 + urgency * 1800, decay: 0.025, type: 'bandpass', q: 3 })
    }

    thump(force) {
        const f = Math.min(1, force)
        this.tone({ freq: 210, to: 90, gain: 0.12 + 0.25 * f, decay: 0.13, type: 'triangle' })
        this.burst({ gain: 0.12 + 0.2 * f, freq: 1300, to: 300, decay: 0.06 })
    }

    clink() {
        const f = 1900 + Math.random() * 900
        this.tone({ freq: f, gain: 0.05, decay: 0.5 })
        this.tone({ freq: f * 2.7, gain: 0.025, decay: 0.25 })
    }

    whistle() {
        this.tone({ freq: 700 + Math.random() * 300, to: 2300, gain: 0.035, decay: 1 })
    }

    pop() {
        this.burst({ gain: 0.55, freq: 1800, to: 120, decay: 0.35, pan: Math.random() - 0.5 })
        this.burst({ gain: 0.14, freq: 5200, to: 3000, decay: 0.7, type: 'bandpass', q: 0.5 })
    }

    fwump(force = 0.5) {
        const f = Math.min(1, force)
        if (f < 0.08) return
        this.burst({ gain: 0.15 + f * 0.5, freq: 900 + f * 700, to: 90, decay: 0.16 + f * 0.22 })
        this.tone({ freq: 95, to: 42, gain: 0.25 * f, decay: 0.2 })
    }

    twang() {
        const f = 330 + Math.random() * 90
        this.tone({ freq: f, to: f * 0.86, gain: 0.09, decay: 0.45, type: 'triangle' })
        this.burst({ gain: 0.2, freq: 2600, to: 900, decay: 0.05, type: 'bandpass' })
    }

    rustle() {
        this.burst({ gain: 0.32, freq: 3600, to: 500, decay: 0.55, type: 'bandpass', q: 0.4 })
    }

    knock() {
        this.tone({ freq: 160, to: 70, gain: 0.35, decay: 0.22, type: 'triangle' })
        this.burst({ gain: 0.3, freq: 1400, to: 200, decay: 0.1 })
    }
}
