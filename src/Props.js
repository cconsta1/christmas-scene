import * as THREE from 'three'
import { height, normalAt, outside, GULLY, RUN } from './terrain.js'
import { seeded, clamp, angleDelta, Spring } from './motion.js'
import { SNOW } from './snow.js'
import { instanced, step } from './Boxes.js'
import { TREE } from './Christmas.js'

const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const q2 = new THREE.Quaternion()
const v = new THREE.Vector3()
const w = new THREE.Vector3()
const n = new THREE.Vector3()
const s = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const euler = new THREE.Euler()

/** Green under, snow on top. A tree that has been hit loses its load. */
function pineMaterial() {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.35 })
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float bare;\nvarying float vLoad;\nvarying float vBare;\nvarying float vUp;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBare = bare;\nvLoad = color.r;\nvUp = normal.y;')
            .replace('#include <color_vertex>', '')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vLoad;\nvarying float vBare;\nvarying float vUp;')
            .replace(
                '#include <color_fragment>',
                /* glsl */ `
                vec3 needle = vec3(0.014, 0.1, 0.082);
                vec3 load = vec3(${SNOW.r}, ${SNOW.g}, ${SNOW.b});
                diffuseColor.rgb = mix(needle, load, smoothstep(0.45, 0.6, vLoad) * smoothstep(0.18, 0.42, vUp) * (1.0 - vBare * 0.94));`
            )
    }
    material.vertexColors = true
    return material
}

export class Forest {
    constructor(scene, gltf, light) {
        const material = pineMaterial()
        const rand = seeded(7)
        this.items = []
        const take = (x, z, scale, near) => {
            const item = { x, z, y: height(x, z) - 0.25, scale, tall: 0.92 + rand() * 0.25, spin: rand() * 6.28, bare: 0, near }
            // Big trees are stiffer, but nothing here stops the machine
            const k = 70 / Math.max(0.6, scale)
            Object.assign(item, { lx: new Spring(k, 4.2), lz: new Spring(k, 4.2) })
            this.items.push(item)
        }

        // On the run: small enough to drive through
        const spots = [[16, -8], [40, 6], [43, 9], [39, 11], [-46, -20], [-43, -23], [17, -52], [36, -36], [39, -39], [-28, 52], [-31, 49], [-34, 54], [44, 38], [-14, -4], [-48, 34], [-20, -58]]
        spots.forEach(([x, z]) => take(x, z, 0.4 + rand() * 0.22, 'PineB'))

        // The town tree
        take(TREE.x, TREE.z, TREE.scale, 'PineA')
        Object.assign(this.items.at(-1), { town: true, tall: 1, lean: new THREE.Quaternion() })

        // Both banks, thinning toward the run
        for (let i = 0; i < 250; i++) {
            const side = rand() < 0.5 ? -1 : 1
            const depth = Math.pow(rand(), 0.8) * 25
            const x = side * (57 + depth)
            const z = -82 + rand() * 176
            if (this.items.some((t) => Math.hypot(t.x - x, t.z - z) < 2.6)) continue
            take(x, z, 0.8 + rand() * 0.65, depth < 9 && !light ? (rand() < 0.55 ? 'PineA' : 'PineB') : 'PineLow')
        }
        // A broken line along the top
        for (let i = 0; i < 60; i++) {
            const x = (rand() * 2 - 1) * 56
            const z = -73 - rand() * 10
            if (Math.abs(x - 6) < 12) continue
            take(x, z, 0.7 + rand() * 0.55, 'PineLow')
        }
        // Clumps on the terraces, where it is flat enough to stand
        for (let i = 0; i < 900 && this.items.length < 430; i++) {
            const x = (rand() * 2 - 1) * 140
            const z = -140 + rand() * 250
            if (outside(x, z) < 33 || Math.sin(x * 0.09 + 1) * Math.sin(z * 0.08) < 0.05) continue
            if (normalAt(x, z, n).y < 0.9 || this.items.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue
            take(x, z, 0.6 + rand() * 0.6, 'PineLow')
        }

        // One mesh per kind and per patch of hill, so patches out of sight cost nothing
        const patches = new Map()
        for (const item of this.items) {
            const key = `${item.near} ${Math.floor(item.x / 50)} ${Math.floor(item.z / 45)}`
            if (!patches.has(key)) patches.set(key, [])
            patches.get(key).push(item)
        }
        this.meshes = [...patches.values()].map((list) => {
            const source = gltf.getObjectByName(list[0].near).geometry
            const geo = new THREE.BufferGeometry().setIndex(source.index)
            for (const [name, attribute] of Object.entries(source.attributes)) geo.setAttribute(name, attribute)
            geo.setAttribute('bare', new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1))
            const mesh = new THREE.InstancedMesh(geo, material, list.length)
            mesh.castShadow = true
            mesh.receiveShadow = true
            list.forEach((item, i) => {
                item.mesh = mesh
                item.index = i
                this.place(item)
            })
            mesh.computeBoundingSphere()
            mesh.boundingSphere.radius += 5 // room to lean
            scene.add(mesh)
            return mesh
        })
    }

    place(item) {
        q.setFromAxisAngle(UP, item.spin)
        if (item.awake) {
            // Lean about the ground axis at right angles to the push
            v.set(item.lz.value, 0, -item.lx.value)
            const lean = clamp(v.length(), 0, 1.35)
            q2.identity()
            if (lean > 1e-4) q.premultiply(q2.setFromAxisAngle(v.normalize(), lean))
            item.lean?.copy(q2)
        }
        m.compose(v.set(item.x, item.y, item.z), q, s.set(item.scale, item.scale * item.tall, item.scale))
        item.mesh.setMatrixAt(item.index, m)
        item.mesh.instanceMatrix.needsUpdate = true
    }

    hit(item, vx, vz, spray) {
        const force = Math.hypot(vx, vz)
        const give = 0.55 / Math.max(1, item.scale ** 2)
        item.lx.velocity += vx * give
        item.lz.velocity += vz * give
        item.awake = true
        if (item.bare < 0.5 && force > 2) {
            item.bare = 1
            item.mesh.geometry.attributes.bare.setX(item.index, item.town ? 0.45 : 1)
            item.mesh.geometry.attributes.bare.needsUpdate = true
            for (let i = 0; i < 5; i++) spray.puff(item.x, item.y + i * 0.6 * item.scale * 2, item.z, 9, 3.2, 0.9)
            return true
        }
        return false
    }

    refresh() {
        for (const item of this.items) {
            item.bare = 0
            item.mesh.geometry.attributes.bare.setX(item.index, 0)
        }
        for (const mesh of this.meshes) mesh.geometry.attributes.bare.needsUpdate = true
    }

    update(dt) {
        for (const item of this.items) {
            if (!item.awake) continue
            item.lx.update(dt)
            item.lz.update(dt)
            this.place(item)
            if (Math.abs(item.lx.value) + Math.abs(item.lz.value) + Math.abs(item.lx.velocity) + Math.abs(item.lz.velocity) < 0.004) item.awake = false
        }
    }
}

const POLE = { x: 0.05, y: 1.15, z: 0.05 }
const PANEL = { x: 1.12, y: 0.36, z: 0.02 }

/** Slalom gates. They sway while planted. Hit one and the poles and the panel each go their own way. */
export class Gates {
    constructor(scene) {
        const material = new THREE.MeshStandardMaterial({ color: 0x0f3f8f, roughness: 0.65 })
        this.items = []
        for (let i = 0; i < 8; i++) {
            const z = -60 + i * 7.8
            const x = -20 + Math.sin(i * 1.35) * 6 + (i % 2 ? 3.5 : -3.5)
            const part = (e, ox, oy) => ({ e: new THREE.Vector3(e.x, e.y, e.z), k: 0.4 * Math.max(e.x, e.y) ** 2, ox, oy, p: new THREE.Vector3(), v: new THREE.Vector3(), w: new THREE.Vector3(), q: new THREE.Quaternion() })
            this.items.push({ x, z, y: height(x, z), a: new Spring(150, 3.4), b: new Spring(150, 3.4), parts: [part(POLE, -1.12, 1.1), part(POLE, 1.12, 1.1), part(PANEL, 0, 1.82)] })
        }
        const mesh = (geometry, count) => {
            const made = new THREE.InstancedMesh(geometry, material, count)
            made.castShadow = made.receiveShadow = true
            made.frustumCulled = false
            scene.add(made)
            return made
        }
        this.poles = mesh(new THREE.CylinderGeometry(POLE.x, POLE.x, POLE.y * 2, 10), this.items.length * 2)
        this.panels = mesh(new THREE.BoxGeometry(PANEL.x * 2, PANEL.y * 2, PANEL.z * 2), this.items.length)
        this.reset()
    }

    reset() {
        for (const gate of this.items) {
            gate.down = false
            gate.awake = true
            gate.a.value = gate.b.value = gate.a.velocity = gate.b.velocity = 0
            for (const part of gate.parts) Object.assign(part, { asleep: false, still: 0 })
        }
        this.update(0)
    }

    /** True if it was worth a sound */
    hit(gate, vx, vz) {
        const speed = Math.hypot(vx, vz)
        if (gate.down) return false
        gate.awake = true
        if (speed < 2.5) {
            gate.a.velocity += vz * 0.5
            gate.b.velocity -= vx * 0.5
            return speed > 1
        }
        gate.down = true
        const k = Math.min(1, 20 / speed)
        gate.parts.forEach((part, i) => {
            const loose = () => Math.random() - 0.5
            const flat = part.oy > 1.5
            const f = (flat ? 0.95 : 0.6 + Math.random() * 0.25) * k
            part.v.set(vx * f + loose() * 2, (flat ? 3.5 : 1.8) + speed * k * (flat ? 0.24 : 0.14), vz * f + loose() * 2)
            // The foot lets go last, so the top leads
            part.w.set(vz, 0, -vx).multiplyScalar((flat ? 0.5 : 0.34) * k)
            part.w.x += loose() * 5
            part.w.y += loose() * (flat ? 9 : 4) + (i ? 2 : -2)
            part.w.z += loose() * 5
        })
        return true
    }

    /** What is lying about gets shoved aside by the machine */
    shove(part, groomer) {
        for (const end of [1.75, -1.6]) {
            const dx = part.p.x - groomer.position.x - groomer.forwardX * end
            const dz = part.p.z - groomer.position.z - groomer.forwardZ * end
            const d = Math.hypot(dx, dz) || 1
            if (d > 2.3 || Math.abs(part.p.y - groomer.position.y - 0.8) > 1.8) continue
            const nx = dx / d
            const nz = dz / d
            const closing = (groomer.velocity.x - part.v.x) * nx + (groomer.velocity.z - part.v.z) * nz
            if (closing < 0.5) continue
            part.asleep = false
            part.still = 0
            part.v.x += nx * closing * 1.15
            part.v.z += nz * closing * 1.15
            part.v.y += 0.6 + closing * 0.18
            part.w.x += nz * closing * 0.5
            part.w.y += (Math.random() - 0.5) * closing * 0.6
            part.w.z -= nx * closing * 0.5
        }
    }

    update(dt, groomer) {
        let moved = false
        this.items.forEach((gate, g) => {
            if (gate.down) {
                for (const part of gate.parts) {
                    if (groomer) this.shove(part, groomer)
                    if (part.asleep) continue
                    moved = true
                    step(part, dt / 2)
                    step(part, dt / 2)
                }
            } else if (gate.awake) {
                moved = true
                // Bent over from the foot
                q.setFromEuler(euler.set(clamp(gate.a.update(dt), -0.9, 0.9), 0, clamp(gate.b.update(dt), -0.9, 0.9)))
                for (const part of gate.parts) {
                    part.q.copy(q)
                    part.p.set(part.ox, part.oy, 0).applyQuaternion(q)
                    part.p.x += gate.x
                    part.p.y += gate.y
                    part.p.z += gate.z
                }
                gate.awake = dt === 0 || Math.abs(gate.a.velocity) + Math.abs(gate.b.velocity) + Math.abs(gate.a.value) + Math.abs(gate.b.value) > 0.004
            } else return
            gate.parts.forEach((part, i) => {
                m.compose(part.p, part.q, s.setScalar(1))
                if (i < 2) this.poles.setMatrixAt(g * 2 + i, m)
                else this.panels.setMatrixAt(g, m)
            })
        })
        if (moved) this.poles.instanceMatrix.needsUpdate = this.panels.instanceMatrix.needsUpdate = true
    }
}

/** Snowballs and snowmen. Everything loose on the hill is a sphere. */
export class Balls {
    constructor(scene, gltf, festive, baubles) {
        const ball = gltf.getObjectByName('Ball')
        const head = gltf.getObjectByName('SnowmanHead')
        const snow = new THREE.MeshStandardMaterial({ color: SNOW, roughness: 0.85, envMapIntensity: 0.35 })
        this.items = []
        this.spawn = []

        const add = (def) => this.spawn.push(def)
        const loose = [[GULLY.x, -42, 1.25], [-43, 33, 1], [-36, -8, 0.95], [8, -30, 1.1], [44, -14, 0.9]]
        loose.forEach(([x, z, r]) => add({ x, z, r, lift: r, grows: true }))
        // Ten pins at the foot of the gully
        let id = 0
        for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) this.snowman(add, GULLY.x + (i - row / 2) * 3.1, 46 + row * 2.8, id++, 0)
        // And a few onlookers
        for (const [x, z, a] of [[2, -12, 0.2], [5.4, -13.5, -0.15], [17, -44, -0.5], [-41, 20, 0.6]]) this.snowman(add, x, z, id++, a)

        for (const bauble of baubles) this.spawn.push(bauble)
        // Snow waiting on the cliffs, hidden until something sets it off
        for (let i = 0; i < 46; i++) this.spawn.push({ x: 0, z: 0, r: 0.5 + ((i * 37) % 11) * 0.11, lift: -20, slide: true })

        const hung = this.spawn.filter((d) => d.bauble)
        hung.forEach((d, i) => (d.index = i))
        this.baubles = instanced(scene, festive.getObjectByName('Bauble'), hung.length, (i) => hung[i].tint)
        for (const mesh of this.baubles) if (mesh.instanceColor) Object.assign(mesh.material, { roughness: 0.16, envMapIntensity: 1.3 })
        const plain = this.spawn.filter((d) => !d.head && !d.bauble)
        const heads = this.spawn.filter((d) => d.head)
        this.plain = new THREE.InstancedMesh(ball.geometry, snow, plain.length)
        scene.add(this.plain)
        this.plain.castShadow = this.plain.receiveShadow = true
        this.plain.frustumCulled = false
        // The head is several meshes, one per material
        this.heads = []
        head.updateMatrixWorld(true)
        head.traverse((o) => {
            if (!o.isMesh) return
            const mesh = new THREE.InstancedMesh(o.geometry, o.material.name === 'Snow' ? snow : o.material, heads.length)
            mesh.castShadow = true
            mesh.frustumCulled = false
            scene.add(mesh)
            this.heads.push(mesh)
        })
        plain.forEach((d, i) => (d.index = i))
        heads.forEach((d, i) => (d.index = i))
        this.reset()
    }

    snowman(add, x, z, man, spin) {
        add({ x, z, r: 0.92, lift: 0.8, man, spin })
        add({ x, z, r: 0.66, lift: 2.02, man, spin })
        add({ x, z, r: 0.48, lift: 2.95, man, spin, head: true })
    }

    reset() {
        this.items = this.spawn.map((d) => {
            const b = {
                ...d,
                p: new THREE.Vector3(d.x, height(d.x, d.z) + d.lift, d.z),
                v: new THREE.Vector3(),
                q: new THREE.Quaternion().setFromAxisAngle(UP, d.spin ?? 0),
                held: d.man !== undefined || !!d.bauble,
                parked: !!d.slide,
                yaw: d.spin ?? 0,
                asleep: true,
                shown: 0,
            }
            b.rest = b.p.y
            this.place(b)
            return b
        })
        this.men = {}
        this.hops = {}
        for (const b of this.items) if (b.man !== undefined) (this.men[b.man] ??= []).push(b)
    }

    place(b) {
        m.compose(b.p, b.q, s.setScalar(b.parked ? 0 : b.r))
        if (b.bauble) {
            for (const mesh of this.baubles) {
                mesh.setMatrixAt(b.index, m)
                mesh.instanceMatrix.needsUpdate = true
            }
        } else if (b.head) {
            for (const mesh of this.heads) {
                mesh.setMatrixAt(b.index, m)
                mesh.instanceMatrix.needsUpdate = true
            }
        } else {
            this.plain.setMatrixAt(b.index, m)
            this.plain.instanceMatrix.needsUpdate = true
        }
    }

    /** Knock one ball of a snowman and the whole snowman comes apart */
    release(b, vx, vz) {
        if (!b.held) return false
        if (b.bauble) {
            b.held = b.asleep = false
            b.v.set(vx * 0.5 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, vz * 0.5 + 2 + Math.random() * 3)
            return true
        }
        this.men[b.man].forEach((part, i) => {
            part.held = false
            part.asleep = false
            part.v.set(vx * (0.75 + i * 0.12) + (Math.random() - 0.5) * 3, 1.5 + i * 1.6 + Math.hypot(vx, vz) * 0.12, vz * (0.75 + i * 0.12) + (Math.random() - 0.5) * 3)
        })
        return true
    }

    /** Shake some baubles loose, lowest first */
    shed(count, vx = 0, vz = 0) {
        let left = count
        for (const b of this.items) {
            if (!b.bauble || !b.held || left <= 0) continue
            this.release(b, vx, vz)
            left--
        }
        return count - left
    }

    /** Snowmen jump at the noise and turn to see who did it */
    honk(x, z) {
        for (const [man, parts] of Object.entries(this.men)) {
            const b = parts[0]
            const d = Math.hypot(b.x - x, b.z - z)
            if (b.held && d < 46) this.hops[man] = { wait: d / 60, y: 0, v: 5.5 + Math.random() * 1.5, from: b.yaw, to: Math.atan2(x - b.x, z - b.z), t: 0 }
        }
    }

    hop(dt) {
        for (const [man, hop] of Object.entries(this.hops)) {
            if ((hop.wait -= dt) > 0) continue
            hop.v -= 21 * dt
            hop.y = Math.max(0, hop.y + hop.v * dt)
            hop.t = Math.min(1, hop.t + dt * 2.6)
            const yaw = hop.from + angleDelta(hop.from, hop.to) * hop.t * hop.t * (3 - 2 * hop.t)
            this.men[man].forEach((b, i) => {
                if (!b.held) return
                b.yaw = yaw
                // Each ball leaves the one below for a moment
                b.p.y = b.rest + hop.y * (1 + i * 0.35)
                b.q.setFromAxisAngle(UP, yaw)
                this.place(b)
            })
            if (hop.y === 0 && hop.t === 1) delete this.hops[man]
        }
    }

    blast(x, y, z, power) {
        let hit = 0
        for (const b of this.items) {
            if (b.parked) continue
            v.set(b.p.x - x, b.p.y - y + 0.5, b.p.z - z)
            const d = v.length()
            const reach = 13 * power
            if (d > reach) continue
            const f = (1 - d / reach) * power
            v.divideScalar(d || 1)
            const was = b.held
            this.release(b, 0, 0)
            b.v.addScaledVector(v, (26 * f) / Math.max(0.8, b.r))
            b.v.y += 10 * f
            b.asleep = false
            if (was) hit++
        }
        return hit
    }

    /** Lets the snow go from the upper terraces on one side, around z */
    avalanche(side, z) {
        for (const b of this.items) {
            if (!b.slide) continue
            const x = side * (106 + Math.random() * 14)
            const at = clamp(z + (Math.random() - 0.5) * 46, -110, 100)
            b.r = 0.5 + Math.random() ** 2 * 1.3
            b.p.set(x, height(x, at) + b.r + Math.random() * 3, at)
            b.v.set(-side * (9 + Math.random() * 7), 0, (Math.random() - 0.5) * 5)
            b.wait = Math.random() * 1.6
            b.age = 0
            b.parked = b.asleep = false
        }
    }

    update(dt, { groomer, map, spray, audio }) {
        const items = this.items
        this.hop(dt)
        const gp = groomer.position
        const gv = groomer.velocity
        for (const b of items) {
            if (b.parked) continue
            if (b.slide && !this.slip(b, dt, spray)) continue
            // The machine is two circles, nose and tail
            for (const end of [1.75, -1.6]) {
                const cx = gp.x + groomer.forwardX * end
                const cz = gp.z + groomer.forwardZ * end
                const dx = b.p.x - cx
                const dz = b.p.z - cz
                const reach = b.r + (end > 0 ? 2.15 : 1.75)
                const d = Math.hypot(dx, dz)
                if (d >= reach || b.p.y - b.r > gp.y + 3.2) continue
                const nx = dx / (d || 1)
                const nz = dz / (d || 1)
                if (b.held) {
                    this.release(b, gv.x, gv.z)
                    if (b.bauble) audio.clink()
                    else {
                        spray.puff(b.x, b.p.y, b.z, 22, 4.5, 0.9)
                        audio.fwump(Math.min(1, gv.length() / 14))
                    }
                    gv.multiplyScalar(0.94)
                    continue
                }
                b.p.x += nx * (reach - d)
                b.p.z += nz * (reach - d)
                const closing = (gv.x - b.v.x) * nx + (gv.z - b.v.z) * nz
                if (closing > 0) {
                    b.v.x += nx * closing * 1.25
                    b.v.z += nz * closing * 1.25
                    b.v.y += closing * 0.1
                    gv.multiplyScalar(1 - clamp(b.r * 0.035, 0, 0.12))
                    if (closing > 4) {
                        spray.puff(b.p.x - nx * b.r, b.p.y, b.p.z - nz * b.r, 10, 3, 0.7)
                        audio.fwump(closing / 26)
                    }
                }
                b.asleep = false
            }
            if (b.held || b.asleep) continue
            this.roll(b, dt, map)
        }

        for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
                const a = items[i]
                const b = items[j]
                if (a.parked || b.parked || (a.asleep && b.asleep)) continue
                if (a.held && b.held) continue
                v.subVectors(b.p, a.p)
                const reach = a.r + b.r
                const d2 = v.lengthSq()
                if (d2 >= reach * reach || d2 === 0) continue
                const d = Math.sqrt(d2)
                v.divideScalar(d)
                if (a.held || b.held) {
                    const mover = a.held ? b : a
                    const speed = Math.hypot(mover.v.x, mover.v.z)
                    if (speed < 1) continue
                    this.release(a.held ? a : b, mover.v.x * 0.9, mover.v.z * 0.9)
                    spray.puff(mover.p.x, mover.p.y, mover.p.z, 14, 4, 0.8)
                    audio.fwump(clamp(speed / 16, 0.2, 1))
                }
                const ma = a.r ** 3
                const mb = b.r ** 3
                const overlap = reach - d
                a.p.addScaledVector(v, (-overlap * mb) / (ma + mb))
                b.p.addScaledVector(v, (overlap * ma) / (ma + mb))
                const closing = w.subVectors(a.v, b.v).dot(v)
                if (closing > 0) {
                    const impulse = (1.35 * closing) / (1 / ma + 1 / mb)
                    a.v.addScaledVector(v, -impulse / ma)
                    b.v.addScaledVector(v, impulse / mb)
                    if (closing > 3) audio.fwump(closing / 30)
                }
                a.asleep = b.asleep = false
            }
        }
    }

    /** An avalanche boulder: waits its turn, trails powder, then sinks back into the hill */
    slip(b, dt, spray) {
        if (b.wait > 0) {
            b.wait -= dt
            return false
        }
        b.age += dt
        const speed = b.v.length()
        if (Math.random() < speed * dt * 1.6) spray.emit(b.p.x, b.p.y, b.p.z, b.v.x * 0.4, 1 + Math.random() * 3, b.v.z * 0.4 + (Math.random() - 0.5) * 3, 1.4 + Math.random() * 2.6, 0.8 + Math.random() * 0.9)
        if (b.age > 13) {
            b.r -= dt * 0.9
            if (b.r <= 0.05) b.parked = true
            this.place(b)
        }
        return !b.parked
    }

    roll(b, dt, map) {
        b.v.y -= 21 * dt
        b.p.addScaledVector(b.v, dt)
        const ground = height(b.p.x, b.p.z) + b.r * 0.9
        if (b.p.y <= ground) {
            b.p.y = ground
            normalAt(b.p.x, b.p.z, n)
            const into = b.v.dot(n)
            if (into < 0) b.v.addScaledVector(n, -into * (into < -5 ? 1.25 : 1))
            b.v.multiplyScalar(Math.exp(-(b.grows ? 0.16 : b.slide ? 0.12 : 0.5) * dt))
            const speed = Math.hypot(b.v.x, b.v.z)
            if (b.grows && speed > 1 && b.r < 2.7) b.r += speed * dt * 0.012
            if (speed > 0.4) map.dent(b.p.x, b.p.z, b.r * 0.72, 0.2 + b.r * 0.12)
            if (speed < 0.35 && Math.abs(b.v.y) < 0.6) {
                // Snow is sticky: things come to rest rather than creep
                b.still = (b.still ?? 0) + dt
                if (b.still > 0.5) {
                    b.v.set(0, 0, 0)
                    b.asleep = true
                }
            } else b.still = 0
        }
        v.set(b.v.z, 0, -b.v.x)
        const spin = v.length()
        if (spin > 0.01) b.q.premultiply(q.setFromAxisAngle(v.divideScalar(spin), (spin * dt) / b.r)).normalize()
        const side = Math.abs(b.p.x) - RUN.x - 1
        if (side > 0 && !b.slide) b.v.x -= Math.sign(b.p.x) * Math.min(side, 1.5) * 20 * dt
        if (b.p.z > RUN.bottom + 4) b.v.z -= Math.min(b.p.z - RUN.bottom - 4, 2) * 20 * dt
        this.place(b)
    }
}

/** The lift keeps running whether or not anyone is up yet */
export class Lift {
    constructor(scene, gltf) {
        const X = 48.5
        const HALF_GAUGE = 2.5
        const ROPE = 9.4 // over the foot of a pylon, as built in art/models.py
        const stops = [92, 50, 16, -18, -52, -84]
        const foot = (z) => height(X, z) - 0.4
        this.solids = []
        stops.forEach((z, i) => {
            const end = i === 0 || i === stops.length - 1
            const tower = gltf.getObjectByName(end ? 'Terminal' : 'Pylon').clone()
            tower.position.set(X, foot(z), z)
            tower.traverse((o) => (o.castShadow = o.isMesh))
            scene.add(tower)
            this.solids.push({ x: X, z, r: end ? 0.95 : 0.75 })
        })

        // One loop of rope: up the right, round the top wheel, down the left, round the bottom one
        const points = []
        const run = (side, list) => {
            for (let i = 0; i < list.length - 1; i++) {
                const [from, to] = [list[i], list[i + 1]]
                for (let k = 0; k < 12; k++) {
                    const t = k / 12
                    points.push(new THREE.Vector3(X + side * HALF_GAUGE, ROPE + foot(from) + (foot(to) - foot(from)) * t - Math.sin(t * Math.PI) * 0.7, from + (to - from) * t))
                }
            }
        }
        const turn = (z, side) => {
            for (let k = 0; k < 10; k++) {
                const a = (k / 10) * Math.PI
                points.push(new THREE.Vector3(X + side * Math.cos(a) * HALF_GAUGE, ROPE + foot(z), z - side * Math.sin(a) * HALF_GAUGE))
            }
        }
        run(1, stops)
        turn(stops.at(-1), 1)
        run(-1, [...stops].reverse())
        turn(stops[0], -1)
        const curve = new THREE.CatmullRomCurve3(points, true)
        curve.arcLengthDivisions = 1600
        const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 720, 0.045, 5, true), new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.6 }))
        rope.castShadow = true
        scene.add(rope)
        this.path = curve.getSpacedPoints(1200)
        this.path.pop() // same as the first

        this.count = 22
        this.meshes = []
        gltf.getObjectByName('Chair').traverse((o) => {
            if (!o.isMesh) return
            const mesh = new THREE.InstancedMesh(o.geometry, o.material, this.count)
            mesh.castShadow = true
            mesh.frustumCulled = false
            scene.add(mesh)
            this.meshes.push(mesh)
        })
        this.offset = 0
    }

    update(dt, time) {
        const { path } = this
        this.offset = (this.offset + dt * 0.0062) % 1
        for (let i = 0; i < this.count; i++) {
            const at = ((this.offset + i / this.count) % 1) * path.length
            const a = path[Math.floor(at)]
            const b = path[(Math.floor(at) + 1) % path.length]
            v.lerpVectors(a, b, at % 1)
            q.setFromAxisAngle(UP, Math.atan2(a.x - b.x, a.z - b.z)).multiply(q2.setFromAxisAngle(w.set(1, 0, 0), Math.sin(time * 1.1 + i * 2.1) * 0.05))
            m.compose(v, q, s.setScalar(1))
            for (const mesh of this.meshes) mesh.setMatrixAt(i, m)
        }
        for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true
    }
}
