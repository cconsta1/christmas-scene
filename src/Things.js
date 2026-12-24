import * as THREE from 'three'
import { height, normalAt, GULLY, LOST } from './terrain.js'
import { clamp, angleDelta } from './motion.js'
import { SNOW } from './snow.js'
import { iceMaterial } from './shaders.js'

const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const v = new THREE.Vector3()
const n = new THREE.Vector3()
const s = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)

export const FUSE = 1.5
const NEAR = 6.4 // the machine is about to touch it
const PAPER = [0xd0150b, 0x0b7f6a, 0xf2a20c].map((h) => new THREE.Color(h))
const GATE = [0xd0150b, 0x1257d6].map((h) => new THREE.Color(h))

/** One instanced copy of every mesh inside a model */
export function instanced(scene, source, count, tint) {
    const meshes = []
    source.updateMatrixWorld(true)
    source.traverse((o) => {
        if (!o.isMesh) return
        const mesh = new THREE.InstancedMesh(o.geometry, o.material, count)
        mesh.castShadow = mesh.receiveShadow = true
        mesh.frustumCulled = false
        if (o.material.name === 'Wrap' && tint) {
            mesh.material = o.material.clone()
            for (let i = 0; i < count; i++) mesh.setColorAt(i, tint(i))
        }
        scene.add(mesh)
        meshes.push(mesh)
    })
    return meshes
}

/**
 * Everything loose on the hill: dynamite, rockets, presents, ice, lanterns, gates,
 * snowballs, snowmen and baubles. Each is a body in the physics world and one
 * instance of a mesh, asleep until something touches it.
 */
export default class Things {
    constructor(scene, physics, { festive, props, life, baubles, small }) {
        this.physics = physics
        this.items = []
        const { ColliderDesc: C } = physics.R
        const cube = (x, y = x, z = x) => (k) => [C.cuboid(x * k, y * k, z * k)]
        const ball = (r) => (k) => [C.ball(r * k)]
        const snow = new THREE.MeshStandardMaterial({ color: SNOW, roughness: 0.85, envMapIntensity: 0.35 })
        const gate = new THREE.MeshStandardMaterial({ roughness: 0.5, envMapIntensity: 0.6 })

        // shape, density, friction, bounce, and the sound it makes
        this.kinds = {
            tnt: { source: festive.getObjectByName('Crate'), shape: cube(0.67, 0.65), density: 0.4, friction: 0.5, bounce: 0.15, sound: 'thump' },
            rockets: { source: festive.getObjectByName('Rockets'), shape: cube(0.76, 0.74), density: 0.4, friction: 0.5, bounce: 0.1, sound: 'thump' },
            present: { source: festive.getObjectByName('Present'), shape: cube(0.63), density: 0.22, friction: 0.45, bounce: 0.3, sound: 'thump', tint: PAPER },
            lantern: { source: life.getObjectByName('Lantern'), shape: cube(0.42, 0.75), density: 0.6, friction: 0.6, bounce: 0.15, sound: 'clank' },
            ice: { mesh: [new THREE.BoxGeometry(1.5, 0.78, 0.9, 3, 2, 2), iceMaterial()], shape: cube(0.75, 0.39, 0.45), density: 0.5, friction: 0.22, bounce: 0.12, sound: 'crack' },
            pole: { mesh: [new THREE.CylinderGeometry(0.06, 0.06, 2.3, 10), gate], shape: () => [C.cuboid(0.07, 1.15, 0.07)], density: 1.6, friction: 0.5, bounce: 0.3, sound: 'twang', tint: GATE, fast: true },
            panel: { mesh: [new THREE.BoxGeometry(2.24, 0.72, 0.05), gate], shape: () => [C.cuboid(1.12, 0.36, 0.06)], density: 0.5, friction: 0.5, bounce: 0.25, sound: 'twang', tint: GATE, fast: true },
            ball: { mesh: [props.getObjectByName('Ball').geometry, snow], shape: ball(0.95), density: 0.3, friction: 0.9, bounce: 0.05, sound: 'fwump', soft: true, spin: 0.5 },
            // Snowmen are pushed together a little, so their bodies are smaller than they look
            belly: { mesh: [props.getObjectByName('Ball').geometry, snow], shape: ball(0.78), density: 0.3, friction: 0.9, bounce: 0.02, sound: 'fwump', soft: true, spin: 0.9 },
            head: { source: props.getObjectByName('SnowmanHead'), shape: ball(0.78), density: 0.3, friction: 0.9, bounce: 0.05, sound: 'fwump', soft: true, spin: 0.9 },
            bauble: { source: festive.getObjectByName('Bauble'), shape: ball(1), density: 0.12, friction: 0.4, bounce: 0.55, sound: 'clink', spin: 0.3, tint: [PAPER[0]] },
            boulder: { mesh: [props.getObjectByName('Ball').geometry, snow], shape: ball(0.95), density: 0.3, friction: 0.7, bounce: 0.1, sound: 'fwump', soft: true, spin: 0.2 },
        }
        for (const kind of Object.values(this.kinds)) kind.list = []

        this.men = []
        this.groups = []
        this.furnish()
        for (const bauble of baubles) this.add('bauble', bauble.x, bauble.z, { scale: bauble.r, hung: bauble.spot })
        this.boulders = Array.from({ length: small ? 26 : 44 }, () => this.add('boulder', 0, 0, { off: true, lift: -40 }))

        for (const [name, kind] of Object.entries(this.kinds)) {
            const { list, tint, source, mesh } = kind
            const colour = tint && ((i) => list[i].tint ?? tint[i % tint.length])
            if (source) kind.meshes = instanced(scene, source, list.length, colour)
            else {
                const made = new THREE.InstancedMesh(mesh[0], mesh[1], list.length)
                made.castShadow = made.receiveShadow = true
                made.frustumCulled = false
                if (colour) list.forEach((_, i) => made.setColorAt(i, colour(i)))
                scene.add(made)
                kind.meshes = [made]
            }
            if (name === 'bauble') for (const part of kind.meshes) if (part.instanceColor) Object.assign(part.material, { roughness: 0.16, envMapIntensity: 1.3 })
        }
        this.lanterns = this.kinds.lantern.list
        this.reset()
    }

    /** Where everything starts */
    furnish() {
        const stack = (x, z, spin = 0.2) => {
            const c = Math.cos(spin)
            const d = Math.sin(spin)
            this.group([
                this.add('tnt', x - c * 0.72, z + d * 0.72, { spin }),
                this.add('tnt', x + c * 0.72, z - d * 0.72, { spin: spin + 0.08 }),
                this.add('tnt', x, z, { lift: 1.32, spin: spin + 0.4 }),
            ])
        }
        stack(-7.5, 36.5)
        stack(24, 40, 0.5)
        stack(-86, 4, 1.2)
        stack(86, -22, 1.4)
        this.add('tnt', 8.8, -14, { spin: 0.3 })
        this.add('tnt', 5.4, -46, { spin: 0.7 })
        // A row spaced so that each one sets off the next
        for (let i = 0; i < 7; i++) this.add('tnt', -45 + Math.sin(i * 0.9) * 1.6, -56 + i * 5.4, { spin: i * 0.7 })
        this.add('rockets', -46, -15, { spin: 0.3 })
        this.add('rockets', -13, -57, { spin: 0.2 })
        this.add('rockets', 37, 18, { spin: 0.6 })
        for (const [x, z, scale, spin] of [[31, 36, 1.35, 0.5], [-7.4, -47.6, 1.5, 0.3], [-5.2, -45.8, 1.1, 0.9], [0.9, -46.6, 1.25, 0.1], [29, 58, 1.4, 1.2], [-80, -16, 1.4, 0.2]]) this.add('present', x, z, { scale, spin })
        for (const [x, z] of [[-13, 26], [15, 24], [-15, 6], [17, 4], [-12, -14], [19, -20], [-10, -40], [3.4, -41]]) this.add('lantern', x, z, { spin: x * 0.3, fuss: false })

        // A wall of ice blocks across the way up
        const wall = (x, z, yaw, wide, tall) => {
            const c = Math.cos(yaw)
            const d = Math.sin(yaw)
            const foot = Math.max(...Array.from({ length: wide }, (_, i) => height(x + (i - wide / 2) * 1.54 * c, z - (i - wide / 2) * 1.54 * d)))
            const blocks = []
            for (let row = 0; row < tall; row++) {
                for (let i = 0; i < wide - (row % 2); i++) {
                    const at = (i - (wide - 1) / 2 + (row % 2) / 2) * 1.54
                    blocks.push(this.add('ice', x + at * c, z - at * d, { spin: yaw, y: foot + 0.4 + row * 0.785, level: true }))
                }
            }
            this.group(blocks)
        }
        wall(-5, -3, 0.12, 6, 4)
        wall(-30, -8, -0.5, 4, 3)

        for (const [x, z, r] of [[GULLY.x, -42, 1.25], [-43, 33, 1], [-36, -8, 0.95], [6, -30, 1.1], [44, -14, 0.9]]) this.add('ball', x, z, { scale: r, grows: true })
        // Ten pins at the foot of the gully, and a few onlookers
        for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) this.snowman(GULLY.x + (i - row / 2) * 3.1, 46 + row * 2.8, 0)
        for (const [x, z, a] of [[2, -12, 0.2], [5.4, -13.5, -0.15], [17, -44, -0.5], [-41, 20, 0.6]]) this.snowman(x, z, a)

        for (let i = 0; i < 8; i++) {
            const z = -60 + i * 7.8
            const x = -20 + Math.sin(i * 1.35) * 6 + (i % 2 ? 3.5 : -3.5)
            const y = height(x, z)
            const tint = GATE[i % 2]
            const poles = [-1.12, 1.12].map((side) => this.add('pole', x + side, z, { y: y + 1.1, tint, level: true }))
            this.group([...poles, this.add('panel', x, z, { y: y + 1.85, tint, level: true })])
        }
    }

    snowman(x, z, spin) {
        const y = height(x, z)
        const parts = [['belly', 0.92, 0.72], ['belly', 0.66, 1.95], ['head', 0.48, 2.84]].map(([kind, scale, up]) => this.add(kind, x, z, { scale, y: y + up, spin, level: true }))
        const man = { x, z, parts, spin }
        for (const part of parts) part.man = man
        this.men.push(man)
        this.group(parts)
    }

    /** Things that lean on each other. Bodies put to sleep apart do not notice when a neighbour goes. */
    group(list) {
        for (const t of list) t.group = list
    }

    add(name, x, z, { scale = 1, spin = 0, lift = 0, y, level = false, ...rest } = {}) {
        const kind = this.kinds[name]
        const size = { tnt: 0.65, rockets: 0.74, present: 0.63, lantern: 0.75, ball: 0.95, bauble: 1, boulder: 0.95 }[name] ?? 0
        const turn = new THREE.Quaternion()
        if (!level) turn.setFromUnitVectors(UP, normalAt(x, z, n))
        turn.multiply(q.setFromAxisAngle(UP, spin))
        const t = {
            name, kind, index: kind.list.length, scale, ...rest,
            home: { p: new THREE.Vector3(x, y ?? height(x, z) + size * scale + lift - 0.03, z), q: turn, scale },
            p: new THREE.Vector3(), q: new THREE.Quaternion(), was: new THREE.Vector3(),
        }
        kind.list.push(t)
        this.items.push(t)
        return t
    }

    /* Coming and going ---------------------------------------------------- */

    /** (Re)builds the body where it belongs, or `above` that */
    spawn(t, above = 0) {
        t.scale = t.home.scale
        t.p.copy(t.home.p)
        t.p.y += above
        t.q.copy(t.home.q)
        t.was.set(0, 0, 0)
        this.embody(t, !above)
        Object.assign(t, { gone: false, fuse: 0, held: !above, quiet: 0, slow: 0, resting: !above })
        this.place(t)
    }

    /** A body for a thing, where the thing is now */
    embody(t, asleep) {
        const { physics } = this
        const { kind } = t
        if (t.body) physics.world.removeRigidBody(t.body)
        const shapes = kind.shape(t.scale).map((c) => c.setDensity(kind.density).setFriction(kind.friction).setRestitution(kind.bounce))
        t.body = physics.body(shapes, { p: t.p, q: t.q, asleep, spin: kind.spin, fast: kind.fast })
        t.collider = t.body.collider(0)
        if (t.off) t.body.setEnabled(false)
        t.carried = false
    }

    /** Moved by hand for a while, out of the physics. A sleeping body that is moved wakes up and falls. */
    carry(t) {
        if (!t.carried) t.body.setEnabled(false)
        t.carried = true
        this.place(t)
    }

    /** Everything back in its place, or dropped in from above where the machine is in the way */
    reset({ x, z } = { x: Infinity, z: 0 }) {
        const near = (t) => Math.hypot(t.home.p.x - x, t.home.p.z - z) < 8
        for (const t of this.items) this.spawn(t, (t.group ?? [t]).some(near) ? 9 : 0)
        for (const man of this.men) man.hop = man.yaw = null
    }

    remove(t) {
        t.gone = true
        t.away = 0
        t.body.setEnabled(false)
        this.place(t)
    }

    place(t, swell = 1) {
        m.compose(t.p, t.q, s.setScalar(t.scale * swell))
        for (const mesh of t.kind.meshes ?? []) {
            mesh.setMatrixAt(t.index, t.gone || t.off ? HIDDEN : m)
            mesh.instanceMatrix.needsUpdate = true
        }
    }

    /** Adds to its speed, and forgets the jolt so it does not count as a knock */
    kick(t, x, y, z, tumble = 0) {
        if (t.gone || t.off) return
        if (t.carried) this.embody(t, false)
        const l = t.body.linvel()
        t.body.setLinvel({ x: l.x + x, y: l.y + y, z: l.z + z }, true)
        t.was.set(l.x + x, l.y + y, l.z + z)
        if (tumble) t.body.setAngvel({ x: (Math.random() - 0.5) * tumble, y: (Math.random() - 0.5) * tumble, z: (Math.random() - 0.5) * tumble }, true)
        t.resting = false
    }

    light(t, fuse = FUSE) {
        if ((t.name !== 'tnt' && t.name !== 'rockets') || t.gone) return
        if (!t.fuse || fuse < t.fuse) t.fuse = fuse
    }

    /* Trouble ------------------------------------------------------------- */

    blast(x, y, z, power) {
        for (const t of this.items) {
            if (t.gone || t.off) continue
            v.set(t.p.x - x, t.p.y - y + 0.8, t.p.z - z)
            const d = v.length()
            const reach = 12 * power
            if (d > reach) continue
            const f = ((1 - d / reach) * power) / Math.max(1, t.body.mass() ** 0.3)
            v.multiplyScalar((24 * f) / (d || 1))
            this.kick(t, v.x, v.y + 11 * f, v.z, 24 * f)
            // Close neighbours go almost at once, so a row ripples
            this.light(t, 0.1 + d * 0.035)
        }
    }

    /** Shake some baubles loose */
    shed(count, vx = 0, vz = 0) {
        for (const t of this.kinds.bauble.list) {
            if (!t.held || count-- <= 0) continue
            this.kick(t, vx + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, vz + 2 + Math.random() * 3, 8)
        }
    }

    /** Snowmen jump at the noise and turn to see who did it. Presents and lanterns hop. */
    honk(x, z) {
        for (const man of this.men) {
            const d = Math.hypot(man.x - x, man.z - z)
            if (d > NEAR && d < 46 && man.parts.every((t) => t.held)) man.hop = { wait: d / 60, y: 0, v: 5.5 + Math.random() * 1.5, from: man.yaw ?? man.spin, to: Math.atan2(x - man.x, z - man.z), t: 0 }
        }
        for (const t of [...this.kinds.present.list, ...this.lanterns, ...this.kinds.ball.list]) {
            const d = Math.hypot(t.p.x - x, t.p.z - z)
            if (d < 26) this.kick(t, 0, (4.5 * (1 - d / 40)) / Math.max(1, t.scale), 0, 2)
        }
    }

    hop(man, dt) {
        const { hop } = man
        if ((hop.wait -= dt) > 0) return
        hop.v -= 21 * dt
        hop.y = Math.max(0, hop.y + hop.v * dt)
        hop.t = Math.min(1, hop.t + dt * 2.6)
        man.yaw = hop.from + angleDelta(hop.from, hop.to) * hop.t * hop.t * (3 - 2 * hop.t)
        man.parts.forEach((t, i) => {
            // Each ball leaves the one below for a moment
            t.p.copy(t.home.p)
            t.p.y += hop.y * (1 + i * 0.35)
            t.q.setFromAxisAngle(UP, man.yaw)
            this.carry(t)
        })
        if (hop.y === 0 && hop.t === 1) this.land(man, true)
    }

    land(man, asleep) {
        man.hop = null
        for (const t of man.parts) if (t.carried) this.embody(t, asleep)
    }

    /** Lets the snow go from the upper terraces on one side, around z */
    avalanche(side, z) {
        for (const t of this.boulders) {
            const x = side * (104 + Math.random() * 14)
            const at = clamp(z + (Math.random() - 0.5) * 46, -110, 100)
            t.home.scale = 0.55 + Math.random() ** 2 * 1.3
            t.home.p.set(x, height(x, at) + t.home.scale + Math.random() * 5, at)
            t.off = false
            this.spawn(t, 0.01)
            t.age = -Math.random()
            this.kick(t, -side * (9 + Math.random() * 7), 0, (Math.random() - 0.5) * 5, 6)
        }
    }

    /* Every frame --------------------------------------------------------- */

    /** After the physics step: follow the bodies, and notice what was hit */
    update(dt, { groomer, map, spray, audio, explode, launch }) {
        for (const man of this.men) {
            if (!man.hop) continue
            // About to be run over: back to being an ordinary heap of snowballs
            if (Math.hypot(man.x - groomer.position.x, man.z - groomer.position.z) < NEAR) this.land(man, false)
            else this.hop(man, dt)
        }
        let noise = 3
        for (const t of this.items) {
            if (t.off) continue
            if (t.gone) {
                // The hill restocks itself where nobody is looking
                t.away += dt
                if (t.name !== 'boulder' && t.away > 24 && Math.hypot(t.home.p.x - groomer.position.x, t.home.p.z - groomer.position.z) > 30) this.spawn(t, 14)
                continue
            }
            if (t.fuse && this.burn(t, dt, { spray, audio, explode, launch })) continue
            if (t.carried) continue
            const { body } = t
            if (body.isSleeping()) {
                t.resting = true
                continue
            }
            if (t.held) {
                t.held = false
                if (t.man) t.man.hop = null
                for (const other of t.group ?? []) if (other.held && !other.gone) other.body.wakeUp()
            }
            const p = body.translation()
            const l = body.linvel()
            t.p.copy(p)
            t.q.copy(body.rotation())
            const speed = Math.hypot(l.x, l.y, l.z)
            const knock = Math.hypot(l.x - t.was.x, l.y - t.was.y + 21 * dt, l.z - t.was.z)
            t.was.copy(l)
            t.quiet -= dt
            if (knock > 1.4) {
                this.light(t, t.name === 'rockets' ? 0.5 : clamp(FUSE - knock * 0.07, 0.45, FUSE))
                if (t.quiet <= 0 && noise-- > 0) {
                    t.quiet = 0.14
                    audio.hit(t.kind.sound, clamp(knock / 14, 0.08, 1))
                    if (t.kind.soft && knock > 3) spray.puff(p.x, p.y, p.z, 6 + knock, 2 + knock * 0.2, 0.7 * t.scale)
                    if (t.name === 'ice' && knock > 4) spray.puff(p.x, p.y, p.z, 5, 3, 0.3)
                }
            }

            const ground = height(p.x, p.z)
            const low = p.y - ground < t.scale * 1.25
            if (p.y < ground - 0.6) body.setTranslation({ x: p.x, y: ground + t.scale * 0.8, z: p.z }, true)
            if (low && speed > 0.6 && (t.kind.soft || t.name === 'tnt' || t.name === 'present')) {
                map.dent(p.x, p.z, t.scale * 0.72, t.kind.soft ? 0.18 + t.scale * 0.12 : 0.12)
                if (t.grows && t.scale < 2.8) {
                    t.scale += speed * dt * 0.013
                    t.collider.setRadius(0.95 * t.scale)
                }
            }
            if (t.name === 'boulder') this.slip(t, dt, speed, spray)
            else {
                // Snow is sticky: things come to rest rather than creep downhill
                t.slow = low && speed < 0.45 ? t.slow + dt : 0
                if (t.slow > 0.6) body.sleep()
            }
            if (Math.max(Math.abs(p.x), Math.abs(p.z)) > LOST - 2) {
                this.remove(t)
                continue
            }
            this.place(t, t.fuse ? 1 + 0.05 * Math.sin((FUSE - t.fuse) ** 2 * 14) : 1)
        }
    }

    burn(t, dt, { spray, audio, explode, launch }) {
        const before = t.fuse
        t.fuse -= dt
        // Ticks speed up as it burns down
        const beat = t.fuse > 1 ? 0.25 : t.fuse > 0.4 ? 0.125 : 0.0625
        if (Math.floor(before / beat) !== Math.floor(t.fuse / beat)) audio.tick(1 - t.fuse / FUSE)
        v.set(0.1, 0.9, 0).applyQuaternion(t.q).add(t.p)
        spray.spark(v.x, v.y, v.z)
        if (t.resting) this.place(t, 1 + 0.05 * Math.sin((FUSE - t.fuse) ** 2 * 14))
        if (t.fuse > 0) return false
        t.fuse = 0
        this.remove(t)
        if (t.name === 'tnt') explode(t.p.x, t.p.y, t.p.z, 1)
        else launch(t.p.x, t.p.y, t.p.z)
        return true
    }

    /** An avalanche boulder trails powder, then sinks back into the hill */
    slip(t, dt, speed, spray) {
        t.age += dt
        const { p } = t
        if (Math.random() < speed * dt * 1.4) spray.emit(p.x, p.y, p.z, t.was.x * 0.4, 1 + Math.random() * 3, t.was.z * 0.4, 1.4 + Math.random() * 2.6, 0.8 + Math.random() * 0.9)
        if (t.age < 11) return
        t.scale -= dt * 0.9
        if (t.scale > 0.1) return t.collider.setRadius(0.95 * t.scale)
        t.off = true
        t.body.setEnabled(false)
    }
}
