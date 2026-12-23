export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
export const lerp = (a, b, t) => a + (b - a) * t
export const smoothstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
}

/** Frame-rate independent smoothing: `rate` is roughly 1 / seconds-to-settle */
export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt))

/** Shortest signed difference between two angles */
export const angleDelta = (from, to) => {
    const d = (to - from) % (Math.PI * 2)
    return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d
}

/** Small seeded generator, so every visitor gets the same mountain */
export const seeded = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A damped spring on one number. Used for anything that should have weight. */
export class Spring {
    constructor(stiffness = 120, damping = 14, value = 0) {
        Object.assign(this, { stiffness, damping, value, velocity: 0, target: value })
    }
    update(dt) {
        const steps = Math.max(1, Math.ceil(dt / 0.008))
        const h = dt / steps
        for (let i = 0; i < steps; i++) {
            this.velocity += ((this.target - this.value) * this.stiffness - this.velocity * this.damping) * h
            this.value += this.velocity * h
        }
        return this.value
    }
}
