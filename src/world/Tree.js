import * as THREE from 'three'
import { cozyMaterial, globals } from '../core/materials.js'
import { buildPine, rng } from '../core/utils.js'
import { createHalos, createRing } from './Particles.js'
import { reducedMotion } from '../core/motion.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'

const TIERS = [
    { y: 0.55, radius: 2.0, height: 1.9, scallops: 8, phase: 0.0 },
    { y: 1.3, radius: 1.65, height: 1.75, scallops: 8, phase: 1.1 },
    { y: 2.05, radius: 1.3, height: 1.5, scallops: 6, phase: 2.3 },
    { y: 2.75, radius: 0.95, height: 1.25, scallops: 6, phase: 0.7 },
    { y: 3.35, radius: 0.6, height: 1.0, scallops: 4, phase: 1.9 },
]
const TOP = 4.35

// Small, fixed palettes cycled in order (never random) so the pattern reads cleanly
const BULB_COLORS = [PALETTE.gold, PALETTE.bulbRed, PALETTE.warmWhite]
const BAUBLE_COLORS = [PALETTE.red, PALETTE.gold, PALETTE.peri]

export default class Tree {
    constructor(scene) {
        this.group = new THREE.Group()
        scene.add(this.group)
        const random = rng(2024)

        // Body
        const body = buildPine({
            tiers: TIERS,
            trunk: { radius: 0.32, height: 0.8, color: PALETTE.tree.trunk },
            dark: PALETTE.tree.hem,
            light: PALETTE.tree.body,
            radialSegments: 80,
        })
        this.body = new THREE.Mesh(body, cozyMaterial({ vertexColors: true, rim: 0 }))
        addOutline(this.body, INK.main, PALETTE.ink.tree)
        this.group.add(this.body)

        // Clean rows: a bulb hangs from every other frill tip, and a bauble sits
        // on the slope above each tip in between, so each tier is a zig-zag
        const bulbs = []
        const baubles = []
        TIERS.forEach((t, ti) => {
            for (let k = 0; k < t.scallops; k++) {
                const a = (Math.PI / 2 - t.phase + Math.PI * 2 * k) / t.scallops
                if (k % 2 === 0) {
                    const r = t.radius * 1.09 + 0.02
                    bulbs.push({
                        pos: new THREE.Vector3(Math.cos(a) * r, t.y - 0.24, Math.sin(a) * r),
                        color: BULB_COLORS[bulbs.length % BULB_COLORS.length],
                        phase: random(),
                    })
                } else if (ti < TIERS.length - 1) {
                    const f = 0.24
                    const br = t.radius * (1 - f) + 0.1
                    baubles.push({
                        pos: new THREE.Vector3(Math.cos(a) * br, t.y + f * t.height, Math.sin(a) * br),
                        color: BAUBLE_COLORS[baubles.length % BAUBLE_COLORS.length],
                        scale: 0.17,
                    })
                }
            }
        })

        this.bulbs = this.instanced(
            new THREE.IcosahedronGeometry(0.1, 2),
            cozyMaterial({ bulb: true }),
            bulbs.map((b) => ({ ...b, scale: 1 }))
        )
        this.group.add(this.bulbs)

        this.baubles = this.instanced(
            new THREE.IcosahedronGeometry(1, 3),
            cozyMaterial({ tint: true, spec: true, rim: 0.3 }),
            baubles.map((b) => ({ ...b, phase: 0 }))
        )
        addOutline(this.baubles, INK.small, PALETTE.ink.red) // per-instance ink from aTint
        this.group.add(this.baubles)

        this.group.add(
            createHalos(
                bulbs.map((b) => ({ position: b.pos, color: b.color, size: 0.5, phase: b.phase })),
                0.85
            )
        )

        // Star
        this.star = new THREE.Group()
        this.star.position.y = TOP + 0.28
        const starMesh = new THREE.Mesh(this.starGeometry(), cozyMaterial({ color: PALETTE.star.body, emissive: 0.75, spec: true, rim: 0.5 }))
        this.star.add(starMesh)
        this.star.add(
            createHalos(
                [
                    { position: new THREE.Vector3(), color: PALETTE.star.halo, size: 1.6 },
                    { position: new THREE.Vector3(), color: PALETTE.star.core, size: 0.75 },
                ],
                0.7
            )
        )
        this.ring = createRing(PALETTE.star.halo)
        this.star.add(this.ring)
        this.ringTime = Infinity
        this.group.add(this.star)
        this.starMesh = starMesh
        this.starSpin = 0
        this.starSpinV = 0.6
        this.starPulse = 0

        // Wobble spring (when poked)
        this.wobble = 0
        this.wobbleV = 0
        this.wobbleAxis = new THREE.Vector3(1, 0, 0)
        this.flashTime = Infinity
    }

    instanced(geometry, material, items) {
        const mesh = new THREE.InstancedMesh(geometry, material, items.length)
        const tint = new Float32Array(items.length * 3)
        const phase = new Float32Array(items.length)
        const m = new THREE.Matrix4()
        const c = new THREE.Color()
        items.forEach((it, i) => {
            m.makeScale(it.scale, it.scale, it.scale).setPosition(it.pos)
            mesh.setMatrixAt(i, m)
            c.set(it.color)
            tint.set([c.r, c.g, c.b], i * 3)
            phase[i] = it.phase
        })
        geometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3))
        geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1))
        mesh.instanceMatrix.needsUpdate = true
        mesh.computeBoundingSphere()
        return mesh
    }

    starGeometry() {
        const shape = new THREE.Shape()
        const points = 5
        for (let i = 0; i < points * 2; i++) {
            const r = i % 2 === 0 ? 0.36 : 0.16
            const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2
            const x = Math.cos(a) * r
            const y = Math.sin(a) * r
            i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)
        }
        shape.closePath()
        const g = new THREE.ExtrudeGeometry(shape, {
            depth: 0.08,
            bevelEnabled: true,
            bevelThickness: 0.06,
            bevelSize: 0.05,
            bevelSegments: 4,
        })
        g.center()
        g.computeVertexNormals()
        return g
    }

    /** Poke the tree: it wobbles away from the camera and a light wave runs up */
    poke(camera) {
        const toCam = new THREE.Vector3().subVectors(camera.position, this.group.position).setY(0).normalize()
        this.wobbleAxis.set(-toCam.z, 0, toCam.x) // perpendicular → tilt away from viewer
        if (!reducedMotion) this.wobbleV += 1.1
        this.flashTime = 0
    }

    pokeStar() {
        if (!reducedMotion) this.starSpinV += 14
        this.starPulse = 1
        this.ringTime = 0 // a soft ring pulses out from the star
    }

    get starWorldPosition() {
        return this.star.getWorldPosition(new THREE.Vector3())
    }

    update(dt, time) {
        // Wobble spring
        this.wobbleV += (-60 * this.wobble - 4 * this.wobbleV) * dt
        this.wobble += this.wobbleV * dt
        this.group.quaternion.setFromAxisAngle(this.wobbleAxis, this.wobble * 0.08)

        // Light wave climbing the tree
        this.flashTime += dt
        globals.uFlashY.value = -0.5 + this.flashTime * 4.5
        globals.uFlash.value = this.flashTime < 1.6 ? 1 - this.flashTime / 1.6 : 0

        // Star: lazy spin with a boost when clicked, gentle bob, pulse
        const motion = reducedMotion ? 0 : 1
        this.starSpinV += (0.6 * motion - this.starSpinV) * Math.min(dt * 1.5, 1)
        this.starSpin += this.starSpinV * dt
        this.star.rotation.y = this.starSpin
        this.star.position.y = TOP + 0.28 + Math.sin(time * 1.6) * 0.04 * motion
        this.starPulse = Math.max(0, this.starPulse - dt * 1.5)
        const s = 1 + this.starPulse * 0.35 * Math.sin(this.starPulse * Math.PI) * motion

        this.ringTime += dt
        this.ring.visible = this.ringTime < 1.1
        this.ring.material.uniforms.uProgress.value = Math.min(this.ringTime / 1.1, 1)
        this.star.scale.setScalar(s)
        this.starMesh.material.uniforms.uEmissive.value = 0.75 + this.starPulse * 1.5
    }
}
