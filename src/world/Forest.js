import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { cozyMaterial, globals, pineDeformGLSL } from '../core/materials.js'
import { snowHeight, weld, rng, smoothstep } from '../core/utils.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'
import { reducedMotion } from '../core/motion.js'

const deg = (d) => (d * Math.PI) / 180

// Same spots as before; each tree gets a little hand-placed character
const PINES = [
    { a: 12, r: 5.3, s: 0.8 },
    { a: 58, r: 5.0, s: 0.62 },
    { a: 128, r: 5.2, s: 0.9 },
    { a: 160, r: 4.6, s: 0.6 },
    { a: 196, r: 5.3, s: 1.0 },
    { a: 228, r: 4.8, s: 0.7 },
    { a: 262, r: 5.4, s: 0.85 },
    { a: 300, r: 4.9, s: 0.65 },
    { a: 326, r: 5.4, s: 0.95 },
]

// Small snow-capped bushes and stones in the empty foreground and along the path
const BUSHES = [
    [0.2, 4.6, 1.0],
    [2.25, 5.55, 0.85],
    [-2.6, 2.9, 0.9],
    [3.6, 3.3, 0.8],
    [-3.4, -2.2, 1.0],
    [2.9, -2.95, 0.85],
]
const STONES = [
    [1.95, 3.7, 1.0],
    [-0.65, 5.5, 0.8],
    [4.35, 2.65, 0.9],
    [-1.05, 3.85, 0.7],
]

/**
 * One regular, scalloped tier. Every vertex records its height within the
 * tier and its angle, so the hem and snow cap are drawn per pixel (crisp).
 */
function tierGeometry(radius, height, scallops, phase) {
    let g = new THREE.ConeGeometry(radius, height, 36, 8)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
        const x = p.getX(i)
        const y = p.getY(i)
        const z = p.getZ(i)
        const t = (y + height / 2) / height
        const a = Math.atan2(z, x)
        const edge = 1 - smoothstep(0.0, 0.3, t)
        const r = Math.hypot(x, z)
        const wave = Math.cos(a * scallops + phase)
        const k = 1 + 0.12 * wave * edge
        p.setXYZ(i, x * k, y - 0.13 * (1 + wave) * edge * (r / radius), z * k)
    }
    g = weld(g)
    const pos = g.attributes.position
    const tier = new Float32Array(pos.count * 2)
    for (let i = 0; i < pos.count; i++) {
        tier[i * 2] = Math.min(Math.max((pos.getY(i) + height / 2) / height, 0), 1)
        tier[i * 2 + 1] = Math.atan2(pos.getZ(i), pos.getX(i))
    }
    g.setAttribute('aTier', new THREE.BufferAttribute(tier, 2))
    return g
}

export default class Forest {
    constructor(scene, { island, puffs, sound, camera }) {
        this.puffs = puffs
        this.sound = sound
        this.camera = camera
        const random = rng(77)
        const greens = PALETTE.pines.greens.map((c) => new THREE.Color(c))
        const trunkC = new THREE.Color(PALETTE.pines.trunk)

        this.trees = []
        const parts = []
        PINES.forEach((p, index) => {
            const x = Math.cos(deg(p.a)) * p.r
            const z = Math.sin(deg(p.a)) * p.r
            const base = new THREE.Vector3(x, snowHeight(x, z) - 0.08, z)
            const tiers = p.s > 0.78 ? 4 : 3
            const heightScale = 0.92 + random() * 0.22
            const color = greens[index % greens.length].clone().offsetHSL((random() - 0.5) * 0.03, 0, (random() - 0.5) * 0.04)

            // Consistent proportions: every tier is the previous one scaled down
            const pieces = []
            let y = 0.3
            let radius = 0.85
            let height = 1.05
            for (let t = 0; t < tiers; t++) {
                const g = tierGeometry(radius, height, [6, 5, 5, 4][t], random() * Math.PI * 2)
                g.translate(0, y + height / 2, 0)
                pieces.push(g)
                y += height * 0.48
                radius *= 0.74
                height *= 0.85
            }
            const trunk = new THREE.CylinderGeometry(0.11, 0.14, 0.45, 8, 1)
            trunk.translate(0, 0.22, 0)
            trunk.deleteAttribute('uv')
            const tc = new Float32Array(trunk.attributes.position.count * 2).fill(-1)
            trunk.setAttribute('aTier', new THREE.BufferAttribute(tc, 2))
            pieces.push(trunk)

            const lean = deg(1 + random() * 4)
            const leanDir = random() * Math.PI * 2
            const m = new THREE.Matrix4().compose(
                base,
                new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.cos(leanDir) * lean, random() * Math.PI * 2, Math.sin(leanDir) * lean)),
                new THREE.Vector3(p.s, p.s * heightScale, p.s)
            )

            pieces.forEach((g, gi) => {
                const isTrunk = gi === pieces.length - 1
                g.applyMatrix4(m)
                const n = g.attributes.position.count
                const pivot = new Float32Array(n * 3)
                const pine = new Float32Array(n * 4)
                const col = new Float32Array(n * 3)
                const c = isTrunk ? trunkC : color
                for (let i = 0; i < n; i++) {
                    pivot.set([base.x, base.y, base.z], i * 3)
                    pine.set([index, 0, g.attributes.aTier.getX(i), g.attributes.aTier.getY(i)], i * 4)
                    col.set([c.r, c.g, c.b], i * 3)
                }
                g.setAttribute('aPivot', new THREE.BufferAttribute(pivot, 3))
                g.setAttribute('aPine', new THREE.BufferAttribute(pine, 4))
                g.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
                g.deleteAttribute('aTier')
                parts.push(g)
            })

            island.addShadow(x, z, 0.9 * p.s, 0.55)
            const top = base.clone().add(new THREE.Vector3(0, y * p.s * heightScale, 0))
            this.trees.push({
                index,
                base,
                top,
                size: p.s,
                // springs
                shake: new THREE.Vector2(),
                shakeV: new THREE.Vector2(),
                squash: 0,
                squashV: 0,
                hover: 0,
                hoverTarget: 0,
                cap: 1,
                capTime: Infinity,
                phase: random() * Math.PI * 2,
                response: 0.8 + random() * 0.4,
            })
        })

        const count = PINES.length
        this.uniforms = {
            uPineA: { value: Array.from({ length: count }, () => new THREE.Vector4()) },
            uPineB: { value: this.trees.map((t) => new THREE.Vector4(1, t.phase, t.response, 0)) },
        }
        const geometry = mergeGeometries(parts)
        this.mesh = new THREE.Mesh(geometry, cozyMaterial({ vertexColors: true, rim: 0, pine: { count, uniforms: this.uniforms } }))
        this.mesh.name = 'pines'
        geometry.computeBoundingSphere()

        // The outline bends with the trees and lights up on hover
        this.outline = addOutline(this.mesh, INK.main, PALETTE.ink.pine, {
            deform: {
                key: 'pine',
                defines: { PINES: count },
                uniforms: {
                    ...this.uniforms,
                    uWind: globals.uWind,
                    uMotionTime: globals.uMotionTime,
                    uHoverInk: { value: new THREE.Color(PALETTE.ink.hover) },
                },
                glsl: /* glsl */ `
                    ${pineDeformGLSL}
                    uniform vec3 uHoverInk;
                    vec3 deform(vec3 p, vec3 n, inout vec3 ink) {
                        ink = mix(ink, uHoverInk, uPineA[int(aPine.x + 0.5)].w);
                        return pineDeform(p);
                    }
                `,
            },
        })
        this.outline.frustumCulled = false
        this.mesh.frustumCulled = false // bending can push vertices past the static bounds
        scene.add(this.mesh)

        this.buildUndergrowth(scene, island)

        // Each pine is its own interactive item, resolved from the raycast hit
        this.items = this.trees.map((tree) => ({
            click: () => this.poke(tree),
            setHover: (on) => (tree.hoverTarget = on ? 1 : 0),
        }))
        this.mesh.userData.interactive = { resolve: (hit) => this.items[this.treeAt(hit).index] }
    }

    /** Shake the tree, knock the snow off its tiers, let it regrow */
    poke(tree) {
        if (!reducedMotion) {
            const away = tree.base.clone().sub(this.camera.position).setY(0).normalize()
            tree.shakeV.x += away.x * 0.6
            tree.shakeV.y += away.z * 0.6
            tree.squashV -= 2.4
        }
        const fresh = tree.cap > 0.6
        tree.capTime = 0
        if (fresh) {
            // Crisp flakes tumbling off the top and the tier shoulders
            const s = tree.size
            const h = tree.top.y - tree.base.y
            for (const f of [0.95, 0.65, 0.4]) {
                this.puffs.emit(new THREE.Vector3(tree.base.x, tree.base.y + h * f, tree.base.z), {
                    colors: PALETTE.puff,
                    amount: f > 0.9 ? 10 : 14,
                    speed: 1.4,
                    up: 0.9,
                    size: 0.1,
                    life: 1.2,
                    spread: s * (1.2 - f * 0.6),
                })
            }
        }
        this.sound.flurry(fresh ? 1 : 0.5)
    }

    buildUndergrowth(scene, island) {
        const m = new THREE.Matrix4()
        const q = new THREE.Quaternion()
        const up = new THREE.Vector3(0, 1, 0)
        const random = rng(5)

        // Bushes: three merged puffs, snow settles on top
        const puff = (r, x, y, z) => new THREE.SphereGeometry(r, 14, 10).translate(x, y, z)
        const bushGeo = mergeGeometries([puff(0.3, 0, 0.12, 0), puff(0.22, 0.26, 0.06, 0.05), puff(0.2, -0.22, 0.04, -0.06)])
        const bushes = new THREE.InstancedMesh(bushGeo, cozyMaterial({ color: PALETTE.bush, cap: true, rim: 0 }), BUSHES.length)
        BUSHES.forEach(([x, z, s], i) => {
            q.setFromAxisAngle(up, random() * Math.PI * 2)
            s *= 0.75
            m.compose(new THREE.Vector3(x, snowHeight(x, z) - 0.04, z), q, new THREE.Vector3(s, s * 0.9, s))
            bushes.setMatrixAt(i, m)
            island.addShadow(x, z, 0.42 * s, 0.45)
        })
        bushes.computeBoundingSphere()
        addOutline(bushes, INK.small, PALETTE.ink.pine)
        scene.add(bushes)

        // Stones: chunky low-poly, flat shaded, with a snowy top
        const stoneGeo = new THREE.DodecahedronGeometry(0.2, 0)
        stoneGeo.scale(1.3, 0.75, 1)
        const stones = new THREE.InstancedMesh(stoneGeo, cozyMaterial({ color: PALETTE.stone, flat: true, cap: true, rim: 0 }), STONES.length)
        STONES.forEach(([x, z, s], i) => {
            q.setFromEuler(new THREE.Euler(random() * 0.3, random() * Math.PI * 2, random() * 0.3))
            m.compose(new THREE.Vector3(x, snowHeight(x, z) + 0.02, z), q, new THREE.Vector3(s, s, s))
            stones.setMatrixAt(i, m)
        })
        stones.computeBoundingSphere()
        // Outline needs smooth normals to stay closed around flat facets
        const stoneHull = weld(stoneGeo.clone())
        addOutline(stones, INK.small, PALETTE.ink.rock, { geometry: stoneHull })
        scene.add(stones)
    }

    /** Index of the pine under a raycast hit on the merged mesh */
    treeAt(hit) {
        const i = this.mesh.geometry.attributes.aPine.getX(hit.face.a)
        return this.trees[Math.round(i)]
    }

    update(dt, time) {
        const A = this.uniforms.uPineA.value
        const B = this.uniforms.uPineB.value
        for (const t of this.trees) {
            // Springy shake (2D) and squash, with fixed sub-steps for stability
            const steps = Math.ceil(dt / (1 / 120))
            const h = dt / steps
            for (let s = 0; s < steps; s++) {
                t.shakeV.x += (-90 * t.shake.x - 5 * t.shakeV.x) * h
                t.shakeV.y += (-90 * t.shake.y - 5 * t.shakeV.y) * h
                t.shake.addScaledVector(t.shakeV, h)
                t.squashV += (-160 * t.squash - 9 * t.squashV) * h
                t.squash += t.squashV * h
            }
            t.hover += (t.hoverTarget - t.hover) * Math.min(dt * 12, 1)

            // Snow cap regrows over ~9 s after being knocked off
            t.capTime += dt
            t.cap = t.capTime < 0.25 ? 1 - t.capTime / 0.25 : smoothstep(0.4, 9, t.capTime)
            if (!isFinite(t.capTime)) t.cap = 1

            A[t.index].set(t.shake.x, t.shake.y, t.squash, t.hover)
            B[t.index].x = t.cap
        }
    }
}
