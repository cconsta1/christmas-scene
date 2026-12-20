import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Deterministic RNG so the little world looks the same on every visit */
export function rng(seed = 1) {
    return () => {
        seed |= 0
        seed = (seed + 0x6d2b79f5) | 0
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

function hash2(x, y) {
    let h = Math.imul(x, 374761393) + Math.imul(y, 668265263)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}

export function noise2(x, y) {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const fx = x - ix
    const fy = y - iy
    const ux = fx * fx * (3 - 2 * fx)
    const uy = fy * fy * (3 - 2 * fy)
    const a = hash2(ix, iy)
    const b = hash2(ix + 1, iy)
    const c = hash2(ix, iy + 1)
    const d = hash2(ix + 1, iy + 1)
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

export const smoothstep = (a, b, x) => {
    const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
    return t * t * (3 - 2 * t)
}

export const lerp = (a, b, t) => a + (b - a) * t
export const clamp = (x, a, b) => Math.min(Math.max(x, a), b)

/** Island radius and the soft, lumpy snow height used by everything that sits on it */
export const ISLAND_RADIUS = 6.4

// A few chunky snow drifts: [x, z, radius, height]
const DRIFTS = [
    [4.5, -0.2, 0.75, 0.42],
    [-4.25, 0.15, 0.8, 0.45],
    [0.7, -4.1, 0.7, 0.38],
    [-1.4, 4.4, 0.65, 0.32],
]

export function snowHeight(x, z) {
    const r = Math.hypot(x, z)
    // One broad octave only: big soft drifts, no fine lumpy noise
    let h = noise2(x * 0.38 + 3.1, z * 0.38 - 1.7) * 0.55
    h *= smoothstep(2.6, 4.4, r) // flat clearing for the tree and gifts
    for (const [dx, dz, dr, dh] of DRIFTS) {
        const d = Math.hypot(x - dx, z - dz) / dr
        if (d < 1) h += dh * (0.5 + 0.5 * Math.cos(Math.PI * d))
    }
    h *= 1 - smoothstep(ISLAND_RADIUS - 1.4, ISLAND_RADIUS - 0.45, r) // smooth frosting rim
    return h
}

/** Bake a per-vertex colour attribute (aColor) from a function of position */
export function paint(geometry, fn) {
    const pos = geometry.attributes.position
    const colors = new Float32Array(pos.count * 3)
    const c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
        fn(c, pos.getX(i), pos.getY(i), pos.getZ(i), i)
        colors[i * 3] = c.r
        colors[i * 3 + 1] = c.g
        colors[i * 3 + 2] = c.b
    }
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))
    return geometry
}

/** Weld seams so smooth normals don't show cracks */
export function weld(geometry) {
    geometry.deleteAttribute('normal')
    geometry.deleteAttribute('uv')
    const welded = mergeVertices(geometry, 1e-4)
    welded.computeVertexNormals()
    return welded
}

export function merge(geometries) {
    const clean = geometries.map((g) => {
        const ng = g.index ? g.toNonIndexed() : g
        for (const name of Object.keys(ng.attributes)) {
            if (!['position', 'normal', 'aColor'].includes(name)) ng.deleteAttribute(name)
        }
        return ng
    })
    return mergeGeometries(clean, false)
}

/** Scalloped pine tiers (the cute "frilly skirt" look) with stepped, flat colours */
export function buildPine({
    tiers,
    trunk = { radius: 0.2, height: 0.6, color: '#7a4a35' },
    dark = '#1d5a4c',
    light = '#5cc08d',
    snowTips = false,
    radialSegments = 48,
}) {
    const darkC = new THREE.Color(dark)
    const lightC = new THREE.Color(light)
    const snowC = new THREE.Color('#f2f5ff')
    const parts = []

    tiers.forEach((tier) => {
        const { y, radius, height, scallops, phase = 0 } = tier
        // 12 rows so the colour steps stay crisp (colours are per vertex)
        let g = new THREE.ConeGeometry(radius, height, radialSegments, 12)
        const p = g.attributes.position
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i)
            const ly = p.getY(i)
            const z = p.getZ(i)
            const t = (ly + height / 2) / height // 0 bottom → 1 top
            const a = Math.atan2(z, x)
            const edge = 1 - smoothstep(0.0, 0.35, t)
            const r = Math.hypot(x, z)
            const wave = Math.sin(a * scallops + phase)
            const k = 1 + 0.09 * wave * edge
            // Frill tips poke outwards and droop down a little
            p.setXYZ(i, x * k, ly - 0.11 * (1 + wave) * edge * (r / radius), z * k)
        }
        g = weld(g)
        paint(g, (c, x, ly, z) => {
            const t = (ly + height / 2) / height
            // Flat colour with a darker hem: the toon ramp does the rest
            c.copy(t < 0.12 ? darkC : lightC)
            if (snowTips) {
                const a = Math.atan2(z, x)
                const line = 0.66 + 0.06 * Math.sin(a * 5.0)
                if (t > line) c.copy(snowC)
            }
        })
        g.translate(0, y + height / 2, 0)
        parts.push(g)
    })

    if (trunk) {
        const tg = new THREE.CylinderGeometry(trunk.radius * 0.8, trunk.radius, trunk.height, 10, 1)
        tg.translate(0, trunk.height / 2, 0)
        const tc = new THREE.Color(trunk.color)
        paint(tg, (c) => c.copy(tc))
        parts.push(tg)
    }

    return merge(parts)
}
