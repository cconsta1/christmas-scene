import '@dimforge/rapier3d/rapier_wasm3d.js' // starts the engine. Left to the package, the production build drops it
import * as RAPIER from '@dimforge/rapier3d'
import * as THREE from 'three'
import { height, HALF } from './terrain.js'
import { clamp } from './motion.js'

const v = new THREE.Vector3()
const q = new THREE.Quaternion()

// The machine as boxes, in its own space: forward is -z. They overlap and reach below the
// snow, so there is no pocket behind the blade or under it for anything to be caught in.
const HULL = [
    { at: [0, 0.95, -0.1], half: [2.2, 1.25, 2.5] },
    { at: [0, 0.7, -2.95], half: [2.3, 1.0, 0.76] },
    { at: [0, 0.7, -3.44], half: [2.72, 1.0, 0.27] },
    { at: [0, 2.85, -0.35], half: [1.15, 0.85, 1.3] },
    { at: [0, 0.4, 3.35], half: [2.25, 0.68, 1.04] },
]
// Everything meets everything, except that what has been let go of ignores the machine for a moment
const ALL = 0xffffffff
const MACHINE = 0x0002ffff
const LET_GO = 0xfffffffd
// And as seen from above, against what does not move
const PLAN = [
    { z: 1.02, w: 2.25, d: 3.37 },
    { z: -3.1, w: 2.7, d: 0.62 },
]

/**
 * One Rapier world for everything loose. The groomer is driven by its own code
 * and pushes through here with its true shape, so what you see is what hits.
 */
export default class Physics {
    constructor(segments = 400) {
        this.R = RAPIER
        this.world = new RAPIER.World({ x: 0, y: -21, z: 0 })
        this.segments = segments
        this.heights = new Float32Array((segments + 1) ** 2)
        this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
        this.fill(-HALF, -HALF, HALF, HALF)
        this.lay()

        this.fixed = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed())
        this.rig = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -200, 0))
        // No grip: things slide off it
        this.hull = HULL.map(({ at, half }) =>
            this.world.createCollider(
                RAPIER.ColliderDesc.cuboid(...half).setTranslation(...at).setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0.1).setCollisionGroups(MACHINE),
                this.rig
            )
        )
        this.held = new Map()
    }

    /* The hill ----------------------------------------------------------- */

    fill(x0, z0, x1, z1) {
        const n = this.segments
        const cell = (2 * HALF) / n
        const index = (w) => clamp((w + HALF) / cell, 0, n)
        for (let i = Math.floor(index(x0)); i <= Math.ceil(index(x1)); i++) {
            for (let j = Math.floor(index(z0)); j <= Math.ceil(index(z1)); j++) this.heights[i * (n + 1) + j] = height(-HALF + i * cell, -HALF + j * cell) - 0.06
        }
    }

    lay() {
        if (this.snow) this.world.removeCollider(this.snow, false)
        const n = this.segments
        this.snow = this.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, this.heights, { x: 2 * HALF, y: 1, z: 2 * HALF }).setFriction(0.55), this.ground)
        this.stale = 0
    }

    /** The hill changed shape here: a crater, or a heap going down or being taken up */
    reshape(x, z, r) {
        this.fill(x - r, z - r, x + r, z + r)
        this.stale ||= 0.12
        const from = r + 2
        this.world.forEachRigidBody((body) => {
            if (!body.isDynamic()) return
            const p = body.translation()
            if (Math.abs(p.x - x) < from && Math.abs(p.z - z) < from && p.y < height(p.x, p.z) + 4) body.wakeUp()
        })
    }

    reshapeAll() {
        this.fill(-HALF, -HALF, HALF, HALF)
        this.lay()
    }

    /* Bodies -------------------------------------------------------------- */

    post(x, z, r, tall) {
        return this.world.createCollider(RAPIER.ColliderDesc.cylinder(tall / 2, r).setTranslation(x, height(x, z) + tall / 2 - 0.5, z).setFriction(0.4).setRestitution(0.2), this.fixed)
    }

    wall(x, y, z, half, yaw) {
        return this.world.createCollider(RAPIER.ColliderDesc.cuboid(...half).setTranslation(x, y, z).setRotation(q.setFromAxisAngle(v.set(0, 1, 0), yaw)), this.fixed)
    }

    body(shapes, { p, q: turn, asleep = true, spin = 0.35, slide = 0.12, fast = false }) {
        const body = this.world.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(turn).setSleeping(asleep).setLinearDamping(slide).setAngularDamping(spin).setCcdEnabled(fast)
        )
        for (const shape of shapes) this.world.createCollider(shape, body)
        return body
    }

    /* The machine --------------------------------------------------------- */

    /** Follows the groomer. `jump` when it was put somewhere rather than driven there. */
    drive(groomer, jump) {
        const p = groomer.root.position
        if (jump || !this.placed) {
            this.placed = true
            this.rig.setTranslation(p, true)
            this.rig.setRotation(groomer.root.quaternion, true)
        }
        this.rig.setNextKinematicTranslation(p)
        this.rig.setNextKinematicRotation(groomer.root.quaternion)
    }

    /** What the machine is pushing, in Rapier's units of mass */
    burden() {
        let total = 0
        const seen = new Set()
        for (const mine of this.hull) {
            this.world.contactPairsWith(mine, (other) => {
                const body = other.parent()
                if (!body?.isDynamic() || seen.has(body.handle)) return
                seen.add(body.handle)
                total += body.mass()
            })
        }
        return total
    }

    /**
     * Nothing rides along. What stays against the machine is worked out to the side it is
     * nearest, like snow off a plough, and what ends up on or in it is let go of altogether.
     */
    shrug(dt, groomer) {
        const { held } = this
        const { forwardX: fx, forwardZ: fz, position } = groomer
        for (const mine of this.hull) {
            this.world.contactPairsWith(mine, (other) => {
                const body = other.parent()
                if (!body?.isDynamic()) return
                const h = held.get(body.handle)
                if (h) h.touch = 0
                else held.set(body.handle, { body, touch: 0, time: 0, inside: 0, side: 0, free: 0 })
            })
        }
        for (const [handle, h] of held) {
            if (this.world.getRigidBody(handle) !== h.body || !h.body.isEnabled()) {
                held.delete(handle)
                continue
            }
            const c = h.body.worldCom()
            const dx = c.x - position.x
            const dz = c.z - position.z
            const across = -dx * fz + dz * fx
            const along = dx * fx + dz * fz
            const over = Math.abs(across) < 2.4 && along < 3.6 && along > -4.3 && c.y > position.y - 1.5 && c.y < position.y + 5
            h.side ||= Math.sign(across) || 1
            h.touch += dt
            h.time += dt
            h.inside = over ? h.inside + dt : 0
            const l = h.body.linvel()
            const out = (-l.x * fz + l.z * fx) * h.side
            const push = (most, rate) => {
                const add = Math.min(Math.max(0, most - out), rate)
                return { x: l.x - fz * h.side * add, z: l.z + fx * h.side * add }
            }
            if (h.free) {
                h.free += dt
                if ((over && h.free < 1.5) || h.free < 0.25) continue
                this.meets(h.body, ALL)
                held.delete(handle)
            } else if (h.inside > 0.3) {
                h.free = dt
                this.meets(h.body, LET_GO)
                h.body.setLinvel({ ...push(10, 10), y: Math.max(l.y, 5) }, true)
            } else if (h.touch > 0.4) held.delete(handle)
            else if (h.time > 0.25 && h.touch <= dt) h.body.setLinvel({ ...push(3 + Math.abs(groomer.speed) * 0.35, 40 * dt), y: l.y }, true)
        }
    }

    meets(body, groups) {
        for (let i = 0; i < body.numColliders(); i++) body.collider(i).setCollisionGroups(groups)
    }

    step(dt) {
        if (this.stale && (this.stale -= dt) <= 0) this.lay()
        this.world.timestep = clamp(dt, 1 / 240, 1 / 20)
        this.world.step()
    }
}

/* The machine against what stands still ----------------------------------- */

/**
 * Pushes the machine out of a post (x, z, r) or a box (x, z, w, d, yaw) it has
 * driven into. Returns the speed it hit at, or -1 if they are not touching.
 */
export function block(groomer, solid, yields = Infinity) {
    const p = groomer.position
    const far = 5.2 + (solid.r ?? Math.hypot(solid.w, solid.d))
    if (Math.abs(p.x - solid.x) > far || Math.abs(p.z - solid.z) > far) return -1
    let speed = -1
    for (const plan of PLAN) {
        const fx = groomer.forwardX
        const fz = groomer.forwardZ
        // Middle of this part, then the solid seen from it: across, and back
        const cx = p.x - fx * plan.z
        const cz = p.z - fz * plan.z
        const hit = solid.r ? circle(solid, cx, cz, fx, fz, plan) : boxes(solid, cx, cz, fx, fz, plan)
        if (!hit) continue
        const { nx, nz, depth, ax, az } = hit
        const vel = groomer.velocity
        const into = -(vel.x * nx + vel.z * nz)
        speed = Math.max(speed, into, 0)
        if (into > yields) return into // it gives way before the machine does
        p.x += nx * depth
        p.z += nz * depth
        if (into <= 0) continue
        vel.x += nx * into * 1.25
        vel.z += nz * into * 1.25
        // An off-centre knock turns it, so it slides past instead of sticking
        const lever = (az - p.z) * nx - (ax - p.x) * nz
        groomer.heading += clamp(lever * into * 0.0035, -0.06, 0.06)
    }
    return speed
}

function circle({ x, z, r }, cx, cz, fx, fz, { w, d }) {
    const dx = x - cx
    const dz = z - cz
    const across = dx * -fz + dz * fx
    const back = -(dx * fx + dz * fz)
    let ex = across - clamp(across, -w, w)
    let ez = back - clamp(back, -d, d)
    let gap = Math.hypot(ex, ez)
    if (gap >= r) return null
    let depth = r - gap
    if (gap < 1e-5) {
        // Its middle is inside: out by the nearest side
        const side = w - Math.abs(across)
        const end = d - Math.abs(back)
        ex = side < end ? Math.sign(across) || 1 : 0
        ez = side < end ? 0 : Math.sign(back) || 1
        gap = 1
        depth = r + Math.min(side, end)
    }
    ex /= gap
    ez /= gap
    // Back to the hill's axes, pointing from the solid to the machine
    const nx = -(ex * -fz - ez * fx)
    const nz = -(ex * fx - ez * fz)
    return { nx, nz, depth, ax: x + nx * r, az: z + nz * r }
}

function boxes(solid, cx, cz, fx, fz, { w, d }) {
    const s = Math.sin(solid.yaw)
    const c = Math.cos(solid.yaw)
    const mine = [[-fz, fx, w], [-fx, -fz, d]]
    const theirs = [[c, -s, solid.w], [s, c, solid.d]]
    const dx = cx - solid.x
    const dz = cz - solid.z
    let best = null
    for (const [ax, az] of [...mine, ...theirs]) {
        let reach = 0
        for (const [bx, bz, half] of [...mine, ...theirs]) reach += Math.abs(ax * bx + az * bz) * half
        const between = dx * ax + dz * az
        const depth = reach - Math.abs(between)
        if (depth <= 0) return null
        if (!best || depth < best.depth) best = { depth, nx: ax * (Math.sign(between) || 1), nz: az * (Math.sign(between) || 1) }
    }
    // Where on the machine: its corner furthest into the box
    let deepest = Infinity
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
        const x = cx + mine[0][0] * w * i + mine[1][0] * d * j
        const z = cz + mine[0][1] * w * i + mine[1][1] * d * j
        const along = x * best.nx + z * best.nz
        if (along < deepest - 1e-3) [deepest, best.ax, best.az] = [along, x, z]
    }
    return best
}
