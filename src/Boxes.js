import * as THREE from 'three'
import { height, normalAt, LOST } from './terrain.js'
import { clamp } from './motion.js'

const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const s = new THREE.Vector3()
const n = new THREE.Vector3()
const r = new THREE.Vector3()
const u = new THREE.Vector3()
const c = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)
const CORNERS = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x, y, z))))

export const FUSE = 1.5
const PAPER = new THREE.Color(0xd0150b)
// The ones that fell off: by the start, behind the snowmen, up the cliff
const LOST_PRESENTS = [[-1, 41], [29, 60], [-80, -16]]
const HALF_SIZE = { tnt: 0.66, present: 0.62, rockets: 0.72 }

/** One instanced copy of every mesh inside a model */
export function instanced(scene, source, count, tinted) {
    const meshes = []
    source.traverse((o) => {
        if (!o.isMesh) return
        const mesh = new THREE.InstancedMesh(o.geometry, o.material, count)
        mesh.castShadow = mesh.receiveShadow = true
        mesh.frustumCulled = false
        if (o.material.name === 'Wrap' && tinted) {
            mesh.material = o.material.clone()
            for (let i = 0; i < count; i++) mesh.setColorAt(i, tinted(i))
        }
        scene.add(mesh)
        meshes.push(mesh)
    })
    return meshes
}

/** One tumbling box: `e` half extents, `k` inertia over mass. It meets the hill at its eight corners. */
export function step(b, dt) {
    b.v.y -= 21 * dt
    b.p.addScaledVector(b.v, dt)
    q.set(b.w.x * dt * 0.5, b.w.y * dt * 0.5, b.w.z * dt * 0.5, 0).multiply(b.q)
    b.q.set(b.q.x + q.x, b.q.y + q.y, b.q.z + q.z, b.q.w + q.w).normalize()
    const inertia = b.k
    let deepest = 0
    let touching = false
    for (const corner of CORNERS) {
        r.copy(corner).multiply(b.e).applyQuaternion(b.q)
        const x = b.p.x + r.x
        const z = b.p.z + r.z
        const depth = height(x, z) - (b.p.y + r.y)
        if (depth <= 0) continue
        if (!touching) normalAt(b.p.x, b.p.z, n)
        touching = true
        deepest = Math.max(deepest, depth)
        u.crossVectors(b.w, r).add(b.v)
        const into = u.dot(n)
        if (into >= 0) continue
        const jn = (-(into < -5 ? 1.3 : 1) * into) / (1 + c.crossVectors(r, n).lengthSq() / inertia)
        b.v.addScaledVector(n, jn)
        b.w.addScaledVector(c, jn / inertia)
        // Friction: snow grips, but lets things slide downhill
        u.crossVectors(b.w, r).add(b.v)
        u.addScaledVector(n, -u.dot(n))
        const slide = u.length()
        if (slide < 1e-4) continue
        u.divideScalar(-slide)
        const jt = Math.min(0.6 * jn, slide / (1 + c.crossVectors(r, u).lengthSq() / inertia))
        b.v.addScaledVector(u, jt)
        b.w.addScaledVector(c, jt / inertia)
    }
    if (!touching) return
    b.p.y += deepest * 0.6
    b.w.multiplyScalar(Math.exp(-1.6 * dt))
    b.v.multiplyScalar(Math.exp(-0.4 * dt))
    if (b.v.lengthSq() < 0.16 && b.w.lengthSq() < 0.2) {
        b.still += dt
        if (b.still > 0.5) {
            b.asleep = true
            b.v.set(0, 0, 0)
            b.w.set(0, 0, 0)
        }
    } else b.still = clamp(b.still - dt, 0, 1)
}

/** Dynamite, presents and rockets: tumbling boxes that land on their corners */
export default class Boxes {
    constructor(scene, gltf) {
        this.spawn = []
        let group = 0
        const add = (type, x, z, { lift = 0, size = 1, spin = 0, stray = false } = {}) => this.spawn.push({ stray, type, x, z, lift, h: HALF_SIZE[type] * size, scale: size, spin, group })
        const stack = (x, z, spin = 0.2) => {
            group++
            const c = Math.cos(spin)
            const d = Math.sin(spin)
            add('tnt', x - c * 0.72, z + d * 0.72, { spin })
            add('tnt', x + c * 0.72, z - d * 0.72, { spin: spin + 0.08 })
            add('tnt', x, z, { lift: 1.34, spin: spin + 0.4 })
        }
        const one = (type, x, z, options) => {
            group++
            add(type, x, z, options)
        }
        stack(-7.5, 36.5)
        stack(24, 40, 0.5)
        stack(-86, 4, 1.2)
        stack(86, -22, 1.4)
        one('tnt', 8.8, -14, { spin: 0.3 })
        one('tnt', 5.4, -46, { spin: 0.7 })
        one('tnt', -30, -34, { spin: 0.1 })
        // A row spaced so that each one sets off the next
        for (let i = 0; i < 7; i++) one('tnt', -45 + Math.sin(i * 0.9) * 1.6, -56 + i * 5.4, { spin: i * 0.7 })
        one('rockets', -46, -15, { spin: 0.3 })
        one('rockets', -13, -57, { spin: 0.2 })
        one('rockets', 37, 18, { spin: 0.6 })
        LOST_PRESENTS.forEach(([x, z], i) => one('present', x, z, { size: 1.45, spin: 0.5 + i * 0.7, stray: true }))

        this.meshes = {}
        for (const [type, name] of [['tnt', 'Crate'], ['present', 'Present'], ['rockets', 'Rockets']]) {
            const list = this.spawn.filter((d) => d.type === type)
            list.forEach((d, i) => (d.index = i))
            this.meshes[type] = instanced(scene, gltf.getObjectByName(name), list.length, () => PAPER)
        }
        this.reset()
    }

    reset() {
        this.items = this.spawn.map((d) => {
            normalAt(d.x, d.z, n)
            const b = {
                ...d,
                p: new THREE.Vector3(d.x, height(d.x, d.z) + d.h + d.lift, d.z),
                v: new THREE.Vector3(),
                w: new THREE.Vector3(),
                q: new THREE.Quaternion().setFromUnitVectors(UP, n).multiply(q.setFromAxisAngle(UP, d.spin)),
                e: new THREE.Vector3(d.h, d.h, d.h),
                k: 0.667 * d.h * d.h,
                held: true,
                asleep: true,
                fuse: 0,
                still: 0,
            }
            this.place(b)
            return b
        })
    }

    place(b, swell = 1) {
        m.compose(b.p, b.q, s.setScalar(b.scale * swell))
        for (const mesh of this.meshes[b.type]) {
            mesh.setMatrixAt(b.index, b.gone ? HIDDEN : m)
            mesh.instanceMatrix.needsUpdate = true
        }
    }

    wake(b) {
        if (b.held) for (const other of this.items) if (other.group === b.group) other.held = other.asleep = false
        b.asleep = false
        b.still = 0
    }

    light(b, fuse = FUSE) {
        if (b.type === 'present' || b.gone) return
        if (!b.fuse || fuse < b.fuse) b.fuse = fuse
    }

    get strays() {
        return this.items.filter((b) => b.stray && !b.home)
    }

    /** Lost presents jump at the horn */
    hop(b) {
        this.wake(b)
        b.v.y += 7.5
        b.w.set(Math.random() - 0.5, (Math.random() - 0.5) * 2, Math.random() - 0.5).multiplyScalar(3)
    }

    blast(x, y, z, power) {
        for (const b of this.items) {
            if (b.gone) continue
            r.set(b.p.x - x, b.p.y - y + 0.8, b.p.z - z)
            const d = r.length()
            const reach = 11 * power
            if (d > reach) continue
            const f = (1 - d / reach) * power
            this.wake(b)
            r.divideScalar(d || 1)
            b.v.addScaledVector(r, 24 * f)
            b.v.y += 13 * f
            b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(26 * f)
            // Close neighbours go almost at once, so a row ripples
            this.light(b, 0.1 + d * 0.035)
        }
    }

    update(dt, { groomer, balls, spray, audio, explode, launch }) {
        const gp = groomer.position
        const gv = groomer.velocity
        for (const b of this.items) {
            if (b.gone) continue
            for (const end of [1.75, -1.6]) {
                const dx = b.p.x - gp.x - groomer.forwardX * end
                const dz = b.p.z - gp.z - groomer.forwardZ * end
                const reach = b.h * 1.15 + (end > 0 ? 2.15 : 1.75)
                const d = Math.hypot(dx, dz)
                if (d >= reach || b.p.y - b.h > gp.y + 3 || b.p.y + b.h < gp.y - 0.5) continue
                const nx = dx / (d || 1)
                const nz = dz / (d || 1)
                const closing = (gv.x - b.v.x) * nx + (gv.z - b.v.z) * nz
                this.wake(b)
                b.p.x += nx * (reach - d)
                b.p.z += nz * (reach - d)
                if (end > 0 && b.stray && groomer.speed > 0.5) {
                    // The wings of the blade keep a big present in front of it
                    const rx = -groomer.forwardZ
                    const rz = groomer.forwardX
                    const off = dx * rx + dz * rz
                    const fix = (-off * 3.2 - (b.v.x - gv.x) * rx - (b.v.z - gv.z) * rz) * (1 - Math.exp(-9 * dt))
                    b.v.x += rx * fix
                    b.v.z += rz * fix
                }
                if (closing <= 0) continue
                b.v.x += nx * closing * 1.1
                b.v.z += nz * closing * 1.1
                b.v.y += closing * 0.12
                b.w.x += nz * closing * 0.3
                b.w.z -= nx * closing * 0.3
                b.w.y += (Math.random() - 0.5) * closing * 0.2
                gv.multiplyScalar(0.985)
                if (closing > 2.5) audio.thump(closing / 20)
                if (closing > 0.6) this.light(b, b.type === 'rockets' ? 0.5 : clamp(FUSE - closing * 0.075, 0.45, FUSE))
            }

            if (b.fuse) {
                const before = b.fuse
                b.fuse -= dt
                // Ticks speed up as it burns down
                const beat = b.fuse > 1 ? 0.25 : b.fuse > 0.4 ? 0.125 : 0.0625
                if (Math.floor(before / beat) !== Math.floor(b.fuse / beat)) audio.tick(1 - b.fuse / FUSE)
                u.set(0.1, b.h * 1.3, 0).applyQuaternion(b.q).add(b.p)
                spray.spark(u.x, u.y, u.z)
                if (b.fuse <= 0) {
                    b.fuse = 0
                    b.gone = true
                    this.place(b)
                    if (b.type === 'tnt') explode(b.p.x, b.p.y, b.p.z, 1)
                    else launch(b.p.x, b.p.y, b.p.z)
                    continue
                }
                if (b.asleep) this.place(b, 1 + 0.05 * Math.sin((FUSE - b.fuse) ** 2 * 14))
            }
            if (b.asleep) continue
            step(b, dt / 2)
            step(b, dt / 2)
            if (Math.max(Math.abs(b.p.x), Math.abs(b.p.z)) > LOST) {
                // A lost present comes back the way the groomer does, out of the sky
                if (b.stray) {
                    b.p.set(6, height(6, 26) + 26, 26)
                    b.v.set(0, 0, 0)
                } else b.gone = true
            }
            this.place(b, b.fuse ? 1 + 0.05 * Math.sin((FUSE - b.fuse) ** 2 * 14) : 1)
        }
        this.collide(balls)
    }

    /** Everything else treats a box as a ball of about its size */
    collide(balls) {
        const { items } = this
        const pair = (a, b, ra, rb, onHit) => {
            r.subVectors(b.p, a.p)
            const reach = ra + rb
            const d2 = r.lengthSq()
            if (d2 >= reach * reach || d2 < 1e-6) return
            const d = Math.sqrt(d2)
            r.divideScalar(d)
            const closing = u.subVectors(a.v, b.v).dot(r)
            if ((a.held || b.held) && closing < 1.2) return
            onHit(closing)
            const ma = ra ** 3
            const mb = rb ** 3
            a.p.addScaledVector(r, (-(reach - d) * mb) / (ma + mb))
            b.p.addScaledVector(r, ((reach - d) * ma) / (ma + mb))
            if (closing <= 0) return
            const impulse = (1.25 * closing) / (1 / ma + 1 / mb)
            a.v.addScaledVector(r, -impulse / ma)
            b.v.addScaledVector(r, impulse / mb)
        }
        for (let i = 0; i < items.length; i++) {
            const a = items[i]
            if (a.gone) continue
            for (let j = i + 1; j < items.length; j++) {
                const b = items[j]
                if (b.gone || (a.asleep && b.asleep)) continue
                pair(a, b, a.h * 1.05, b.h * 1.05, (closing) => {
                    this.wake(a)
                    this.wake(b)
                    if (closing > 4) {
                        this.light(a)
                        this.light(b)
                    }
                })
            }
            for (const b of balls.items) {
                if (b.parked || (a.asleep && b.asleep)) continue
                pair(a, b, a.h * 1.1, b.r, (closing) => {
                    this.wake(a)
                    if (closing > 3) this.light(a)
                    if (b.held) balls.release(b, a.v.x * 0.7, a.v.z * 0.7)
                    b.asleep = false
                })
            }
        }
    }
}
