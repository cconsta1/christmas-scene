import * as THREE from 'three'
import { heaps, MAX_HEAPS, height } from './terrain.js'
import { SNOW } from './snow.js'
import { clamp, damp } from './motion.js'

const FILL = 1 / 30 // a full blade is thirty metres of scraping
const TALL = 1.7 // metres, for the heap a full blade leaves
const AHEAD = 4.6 // from the middle of the machine to the snow in front of the blade

/**
 * The yellow blade. Down, it gathers snow, and the more it holds the slower the
 * machine goes. Full, the tracks only spin, and after a moment the driver gives
 * up, backs off and leaves a heap that is part of the hill from then on.
 */
export default class Blade {
    constructor(scene, groomer, uniforms, physics) {
        this.groomer = groomer
        this.physics = physics
        this.uniforms = uniforms
        this.down = false
        this.load = 0
        this.shown = 0
        this.stuck = 0
        this.backing = 0
        this.aloft = 0

        // Lumps on a ball that rolls inside a stretched frame, so the pile churns but keeps its shape
        const geometry = new THREE.SphereGeometry(1, 40, 28)
        const at = geometry.attributes.position
        const v = new THREE.Vector3()
        for (let i = 0; i < at.count; i++) {
            v.fromBufferAttribute(at, i)
            const lump = Math.sin(v.x * 9 + 1) * Math.sin(v.y * 7 + v.x * 3) * Math.sin(v.z * 7 + 2) + 0.6 * Math.sin(v.x * 17 + v.y * 11) * Math.sin(v.z * 13 - v.x * 5)
            v.multiplyScalar(1 + 0.1 * lump)
            at.setXYZ(i, v.x, v.y, v.z)
        }
        geometry.computeVertexNormals()
        this.ball = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: SNOW, roughness: 0.82, envMapIntensity: 0.35 }))
        this.ball.castShadow = this.ball.receiveShadow = true
        this.pile = new THREE.Group()
        this.pile.add(this.ball)
        this.pile.visible = false
        groomer.root.add(this.pile)
    }

    get full() {
        return this.load >= 1
    }

    toggle(audio) {
        this.down = !this.down
        if (!this.down) this.drop(audio)
        audio.hydraulics(this.down)
    }

    /** What the driver asks for, after the snow has had its say */
    drive(input) {
        const { groomer } = this
        if (this.backing > 0) input = { throttle: -1, steer: 0 }
        const pushing = this.down && input.throttle > 0
        groomer.drag = pushing ? (this.full ? 0 : 1 - 0.62 * this.load ** 1.5) : 1
        groomer.spin = pushing && this.full && groomer.grounded ? input.throttle * 7 : 0
        groomer.bladeDown = this.down
        return input
    }

    update(dt, input, { spray, audio }) {
        const { groomer } = this
        const { position: p, speed } = groomer
        const fx = groomer.forwardX
        const fz = groomer.forwardZ

        if (this.down && groomer.grounded && speed > 0.3 && this.load < 1) {
            this.load += speed * dt * FILL
            // Old heaps go back on the blade
            for (const heap of heaps) {
                const d = Math.hypot(heap.x - p.x - fx * AHEAD, heap.z - p.z - fz * AHEAD)
                if (d > 2.6) continue
                const taken = Math.min(heap.want, speed * dt * 0.5)
                heap.want -= taken
                heap.h = Math.min(heap.h, heap.want)
                this.load += taken / TALL
            }
            this.load = Math.min(1, this.load)
        }

        // In the air there is nothing to hold it
        this.aloft = groomer.grounded ? 0 : this.aloft + dt
        if (this.aloft > 0.3 && this.load > 0) {
            spray.puff(p.x + fx * AHEAD, p.y, p.z + fz * AHEAD, 20 + 50 * this.load, 5, 1)
            this.load = 0
        }

        this.stuck = groomer.spin ? this.stuck + dt : 0
        if (this.stuck > 1.3) {
            this.stuck = 0
            this.backing = 4.5
            this.patience = 2.5
        }
        if (speed < -0.3 && input.throttle <= 0 && this.load > 0) this.drop(audio)
        if (this.backing > 0) {
            this.backing -= Math.max(0, -speed) * dt
            this.patience -= dt
            if (this.backing <= 0 || this.patience <= 0) {
                this.backing = 0
                if (this.down) this.toggle(audio)
            }
        }

        this.shown = damp(this.shown, this.load, this.load < this.shown ? 9 : 14, dt)
        const s = this.shown
        this.pile.visible = s > 0.02
        if (this.pile.visible) {
            this.pile.scale.set(1.9 + 1.4 * s, 0.15 + 1.65 * s ** 0.8, 0.4 + 1.35 * s)
            this.pile.position.set(0, 0.1, -3.5 - 1.15 * s)
            this.ball.rotation.x -= (Math.max(0, speed) / 1.3) * dt
        }

        for (let i = heaps.length - 1; i >= 0; i--) {
            const heap = heaps[i]
            heap.h = damp(heap.h, heap.want, 9, dt)
            const over = heap.want < 0.05
            if (over) heaps.splice(i, 1)
            // What rolls and slides has to know about it too
            if (!over && Math.abs(heap.h - (heap.laid ?? 0)) < 0.12) continue
            heap.laid = heap.h
            this.physics.reshape(heap.x, heap.z, 4.2)
        }
        this.sync()
    }

    /** Leaves what it holds on the hill */
    drop(audio) {
        const { load, groomer } = this
        this.load = 0
        if (load < 0.12) return
        const { position: p } = groomer
        const fx = groomer.forwardX
        const fz = groomer.forwardZ
        if (heaps.length >= MAX_HEAPS) {
            // Out of heaps: the one furthest away goes
            const far = (h) => Math.hypot(h.x - p.x, h.z - p.z)
            heaps.splice(heaps.reduce((best, h, i) => (far(h) > far(heaps[best]) ? i : best), 0), 1)
        }
        heaps.push({ x: p.x + fx * AHEAD, z: p.z + fz * AHEAD, fx, fz, wide: 2.4 + 1.6 * load, long: 1.5 + 1.5 * load, h: 0, want: TALL * load ** 0.8 })
        audio.fwump(0.25 + load * 0.4)
    }

    /** An explosion scatters whatever is close */
    blast(x, z, reach, spray) {
        for (const heap of heaps) {
            if (Math.hypot(heap.x - x, heap.z - z) > reach + 2) continue
            spray.puff(heap.x, height(heap.x, heap.z), heap.z, 50, 9, 1.4)
            heap.want = 0
        }
    }

    sync() {
        const { uHeaps, uHeapShape, uHeapCount } = this.uniforms
        uHeapCount.value = heaps.length
        heaps.forEach((h, i) => {
            uHeaps.value[i].set(h.x, h.z, h.h, 0)
            uHeapShape.value[i].set(h.fx, h.fz, clamp(h.wide, 1, 9), clamp(h.long, 1, 9))
        })
    }

    reset() {
        heaps.length = 0
        this.load = this.shown = this.stuck = this.backing = 0
        this.sync()
    }
}
