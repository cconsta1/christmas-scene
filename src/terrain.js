import * as THREE from 'three'
import { smoothstep, seeded } from './motion.js'

/** The run. x is across the hill, -z is uphill, metres throughout. */
export const HALF = 150 // everything inside this can be driven on and combed
const RIM = 126 // past here the mountain falls away
export const LOST = 146 // and past here you are off it
export const RUN = { x: 55, bottom: 66 } // where loose snowballs stay

// Take-offs point downhill (+z). z is the lip.
export const KICKERS = [
    { x: -9, z: -22, w: 4.6, l: 9, h: 2.1 },
    { x: -40, z: 6, w: 4.2, l: 8, h: 1.8 },
    { x: 13, z: -25, w: 5.2, l: 10, h: 2.4 },
]
export const GULLY = { x: 28, from: -46, to: 50 }

/** How far outside the run a point is */
export const outside = (x, z) => Math.hypot(Math.max(0, Math.abs(x) - 49), Math.max(0, -z - 62))

/**
 * Three terraces of cliff around the run, steep but climbable. They step back
 * at the rate the sun climbs, so they never shade the run, and drop to a
 * saddle at the top so the far peaks stay in view.
 */
function cliffs(x, z) {
    const out = outside(x, z)
    if (out === 0) return 0
    const e = out + smoothstep(4, 20, out) * (4.5 * Math.sin(x * 0.055 + z * 0.071) + 3 * Math.sin(z * 0.13 - x * 0.09 + 2))
    let y = Math.min(out, 16) ** 2 * 0.009 + Math.max(0, out - 16) * 0.05
    y += 10 * smoothstep(17, 28, e) + 14 * smoothstep(43, 57, e) + 14 * smoothstep(68, 82, e)
    y += smoothstep(20, 40, e) * (1.1 * Math.sin(x * 0.21 + 1) * Math.cos(z * 0.19) + 0.5 * Math.sin(x * 0.47 - z * 0.39))
    const above = smoothstep(-55, -80, z)
    return y * (1 - above * 0.86 * (1 - smoothstep(38, 92, Math.abs(x))))
}

/** Holes blown in the hill. Kept in step with the dents drawn in the groom map. */
export const MAX_CRATERS = 32
export const craters = []

function crater(x, z) {
    let deep = 0
    for (const c of craters) {
        const dx = (x - c.x) / c.r
        const dz = (z - c.z) / c.r
        const d = dx * dx + dz * dz
        if (d < 1) deep = Math.max(deep, c.depth * (1 - d))
    }
    return deep
}

/** Snow left by the blade. The snow shader raises the same shape. */
export const MAX_HEAPS = 24
export const heaps = []

function heaped(x, z) {
    let y = 0
    for (const h of heaps) {
        const dx = x - h.x
        const dz = z - h.z
        if (Math.abs(dx) > 4.1 || Math.abs(dz) > 4.1) continue
        const along = (dx * h.fx + dz * h.fz) / h.long
        const across = (dz * h.fx - dx * h.fz) / h.wide
        const d = along * along + across * across
        if (d < 1) y += h.h * (1 - d) * (1 - d)
    }
    return y
}

export function height(x, z) {
    let y = -z * 0.125
    y += 0.8 * Math.sin(x * 0.08 + 0.6) * Math.cos(z * 0.07) + 0.35 * Math.sin(x * 0.17 + z * 0.13)

    y += cliffs(x, z)
    const rim = Math.max(0, Math.max(Math.abs(x), Math.abs(z)) - RIM)
    y -= Math.min(48, rim * rim * 0.17)

    // A shallow gully that a snowball will follow all the way down
    const g = (x - GULLY.x) / 4.2
    y -= 1.1 * Math.exp(-g * g) * smoothstep(GULLY.from - 6, GULLY.from + 4, z) * (1 - smoothstep(GULLY.to - 4, GULLY.to + 8, z))

    // Moguls
    const mx = x + 30
    const mz = z + 34
    const m = Math.exp(-(mx * mx + mz * mz) / 95)
    if (m > 0.01) y += 0.62 * m * (1 + Math.sin(x * 1.15) * Math.sin(z * 1.15))

    for (const k of KICKERS) {
        const along = (z - (k.z - k.l)) / k.l
        if (along <= 0 || along >= 1.14) continue
        const across = 1 - smoothstep(k.w * 0.72, k.w, Math.abs(x - k.x))
        const rise = along <= 1 ? along * along * (1.6 - 0.6 * along) : 1 - smoothstep(1, 1.14, along)
        y += k.h * rise * across
    }
    if (craters.length) y -= crater(x, z)
    if (heaps.length) y += heaped(x, z)
    return y
}

const E = 0.35
export function normalAt(x, z, out = new THREE.Vector3()) {
    return out.set(height(x - E, z) - height(x + E, z), 2 * E, height(x, z - E) - height(x, z + E)).normalize()
}

/** The drivable ground in tiles, so only what is in view gets drawn */
export function groundTiles(segments, tiles) {
    const n = segments + 3 // one extra row all round, for normals across tile edges
    const step = (2 * HALF) / segments
    const at = (i) => -HALF + (i - 1) * step
    const y = new Float32Array(n * n)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) y[j * n + i] = height(at(i), at(j))
    const per = segments / tiles
    const m = per + 1
    const index = new Uint16Array(per * per * 6)
    for (let j = 0, o = 0; j < per; j++) {
        for (let k = 0; k < per; k++, o += 6) {
            const a = j * m + k
            index.set([a, a + m, a + 1, a + 1, a + m, a + m + 1], o)
        }
    }
    const shared = new THREE.BufferAttribute(index, 1)
    const v = new THREE.Vector3()
    const out = []
    for (let tj = 0; tj < tiles; tj++) {
        for (let ti = 0; ti < tiles; ti++) {
            const position = new Float32Array(m * m * 3)
            const normal = new Float32Array(m * m * 3)
            for (let j = 0, o = 0; j < m; j++) {
                for (let i = 0; i < m; i++, o += 3) {
                    const gi = ti * per + i + 1
                    const gj = tj * per + j + 1
                    const c = gj * n + gi
                    v.set(y[c - 1] - y[c + 1], 2 * step, y[c - n] - y[c + n]).normalize()
                    position.set([at(gi), y[c], at(gj)], o)
                    normal.set([v.x, v.y, v.z], o)
                }
            }
            const geo = new THREE.BufferGeometry()
            geo.setAttribute('position', new THREE.BufferAttribute(position, 3))
            geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3))
            geo.setIndex(shared)
            geo.computeBoundingSphere()
            out.push(geo)
        }
    }
    return out
}

/** Ridged peaks around the run, rock where it is steep */
export function rangeGeometry() {
    const rand = seeded(11)
    const phases = Array.from({ length: 28 }, () => rand() * 6.28)
    const ridged = (x, z) => {
        let sum = 0
        let amp = 1
        let f = 0.0085
        for (let o = 0; o < 6; o++) {
            const p = o * 4
            const a = x * f + phases[p] + 1.4 * Math.sin(z * f * 0.7 + phases[p + 1])
            const b = z * f * 1.1 + phases[p + 2] + 1.2 * Math.sin(x * f * 0.8 + phases[p + 3])
            sum += amp * (1 - Math.abs(Math.sin(a) * Math.cos(b)))
            amp *= 0.47
            f *= 2.03
        }
        return sum
    }
    const cols = 260
    const rows = 90
    const position = []
    for (let j = 0; j <= rows; j++) {
        for (let i = 0; i <= cols; i++) {
            // Polar fan opening uphill, denser up close
            const a = (i / cols - 0.5) * Math.PI * 1.5
            const r = 140 + Math.pow(j / rows, 1.5) * 420
            const x = Math.sin(a) * r
            const z = -Math.cos(a) * r
            const inside = Math.max(Math.abs(x), Math.abs(z))
            const lift = smoothstep(170, 380, r)
            const ridge = ridged(x, z)
            // Tucked under the drivable ground, level with it at the seam, then its own mountain
            const seam = height(x, z) - 9 * (1 - smoothstep(HALF - 6, HALF + 1, inside))
            position.push(x, seam + (Math.pow(ridge, 2.1) * 25 + 2 - seam) * lift, z)
        }
    }
    const index = []
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const a = j * (cols + 1) + i
            index.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1)
        }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
    geo.setIndex(index)
    geo.computeVertexNormals()
    return geo
}
