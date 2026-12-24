import * as THREE from 'three'
import { height, LOST } from './terrain.js'
import { TILLER_HALF } from './GroomMap.js'
import { clamp, damp, angleDelta, Spring } from './motion.js'

const TRACK = { x: 1.42, front: -1.7, back: 1.85, r: 0.62, y: 0.6 }
const CLEATS = 32
const UP = new THREE.Vector3(0, 1, 0)

const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const q2 = new THREE.Quaternion()
const v = new THREE.Vector3()
const normal = new THREE.Vector3()
const ONE = new THREE.Vector3(1, 1, 1)
const X = new THREE.Vector3(1, 0, 0)

export default class Groomer {
    constructor(scene, gltf, { x, z, heading }) {
        this.root = new THREE.Group()
        scene.add(this.root)
        this.model = gltf.getObjectByName('Groomer')
        this.root.add(this.model)
        this.blade = this.model.getObjectByName('BladePivot')
        this.tiller = this.model.getObjectByName('TillerPivot')
        this.beacon = this.model.getObjectByName('Beacon')
        this.whip = this.model.getObjectByName('WhipPivot')
        this.bladeY = this.blade.position.y
        this.tillerY = this.tiller.position.y

        const cleat = gltf.getObjectByName('Cleat')
        this.cleats = new THREE.InstancedMesh(cleat.geometry, cleat.material, CLEATS * 2)
        this.cleats.castShadow = this.cleats.receiveShadow = true
        this.cleats.frustumCulled = false
        this.model.add(this.cleats)
        cleat.removeFromParent()

        this.position = new THREE.Vector3(x, height(x, z), z)
        this.velocity = new THREE.Vector3()
        this.heading = heading // 0 looks uphill (-z), positive turns left
        this.turn = 0
        this.speed = 0
        this.grounded = true
        this.lastGround = this.position.y
        this.phase = [0, 0]
        this.quaternion = new THREE.Quaternion()
        this.pitch = new Spring(90, 11)
        this.roll = new Spring(80, 9)
        this.heave = new Spring(170, 13)
        this.bladeLift = new Spring(120, 15, 0)
        this.whipX = new Spring(60, 2.6)
        this.whipZ = new Spring(60, 2.6)
        this.edge = { lx: 0, lz: 0, rx: 0, rz: 0 }
        this.previousEdge = null
        this.combed = 0
        this.landed = 0
        this.horn = 0
        this.running = false
        this.bladeDown = false
        this.drag = 1 // what is left of the forward speed with snow on the blade
        this.spin = 0 // tracks slipping under a load they cannot move, m/s
        this.cover()
        this.update(1 / 60, { throttle: 0, steer: 0 })
    }

    /** A night of snow: white on everything that faces up, and a drift on each flat part */
    cover() {
        this.uSnow = { value: 1 }
        const done = new Set()
        this.model.traverse((o) => {
            if (!o.isMesh || o === this.cleats || done.has(o.material)) return
            done.add(o.material)
            o.material.onBeforeCompile = (shader) => {
                shader.uniforms.uSnow = this.uSnow
                shader.vertexShader = shader.vertexShader
                    .replace('#include <common>', '#include <common>\nvarying float vUp;')
                    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normalize(mat3(modelMatrix) * objectNormal).y;')
                shader.fragmentShader = shader.fragmentShader
                    .replace('#include <common>', '#include <common>\nvarying float vUp;\nuniform float uSnow;')
                    .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), smoothstep(0.35, 0.6, vUp) * uSnow);')
            }
        })
        this.root.updateMatrixWorld(true)
        const ray = new THREE.Raycaster()
        const white = new THREE.MeshStandardMaterial({ color: 0xeef3f8, roughness: 0.9 })
        const ball = new THREE.SphereGeometry(1, 28, 14)
        // x, z, half width, half length, thickness
        this.drifts = [[0, -0.75, 1.05, 0.95, 0.42], [0, 1.15, 1.0, 0.95, 0.34], [0, 3.95, 2.1, 0.55, 0.3], [1.5, 0.3, 0.42, 1.5, 0.2], [-1.5, 0.3, 0.42, 1.5, 0.2]].map(([x, z, w, l, h]) => {
            ray.set(this.model.localToWorld(v.set(x, 9, z)), UP.clone().negate())
            const hit = ray.intersectObject(this.model, true).find((i) => i.object !== this.cleats)
            const mesh = new THREE.Mesh(ball, white)
            mesh.scale.set(w, h, l)
            mesh.position.copy(hit ? this.model.worldToLocal(hit.point) : v.set(x, 2, z))
            mesh.castShadow = mesh.receiveShadow = true
            mesh.userData.v = new THREE.Vector3(x * 2.2 + (Math.random() - 0.5) * 3, 6 + Math.random() * 3, z * 1.4)
            return mesh
        })
        this.drifts.forEach((mesh) => this.model.add(mesh))
    }

    /** The engine catches and shakes the snow off. Returns where each drift was. */
    wake() {
        this.running = true
        this.shedding = 0
        this.heave.velocity += 3.2
        this.roll.velocity += 2.4
        this.whipX.velocity += 9
        return this.drifts.map((mesh) => mesh.getWorldPosition(new THREE.Vector3()))
    }

    shed(dt) {
        this.shedding += dt
        this.uSnow.value = Math.max(0, 1 - this.shedding * 2.2)
        for (const mesh of this.drifts) {
            mesh.userData.v.y -= 21 * dt
            mesh.position.addScaledVector(mesh.userData.v, dt)
            mesh.rotation.x += mesh.userData.v.z * dt
            mesh.rotation.z -= mesh.userData.v.x * dt
            // Clumps as it flies, rather than sailing off as a plate
            mesh.scale.lerp(v.setScalar(0.34), 1 - Math.exp(-9 * dt)).multiplyScalar(Math.exp(-0.7 * dt))
        }
        if (this.shedding < 1.2) return
        for (const mesh of this.drifts) mesh.removeFromParent()
        this.shedding = undefined
    }

    get forwardX() {
        return -Math.sin(this.heading)
    }
    get forwardZ() {
        return -Math.cos(this.heading)
    }

    /** Turns a wanted ground direction into track commands. Tracks can pivot on the spot. */
    steerToward(dx, dz, strength) {
        const diff = angleDelta(this.heading, Math.atan2(-dx, -dz))
        const facing = Math.cos(diff)
        return {
            steer: clamp(diff * 3.4, -1, 1),
            throttle: strength * (facing > 0 ? 0.35 + 0.65 * facing : 0.14),
        }
    }

    update(dt, { throttle, steer, boost }) {
        const { position: p, velocity } = this
        const fx = this.forwardX
        const fz = this.forwardZ
        let along = velocity.x * fx + velocity.z * fz
        let side = velocity.x * -fz + velocity.z * fx

        const top = boost ? 23 : 15
        const slope = (height(p.x + fx, p.z + fz) - height(p.x - fx, p.z - fz)) / 2
        // Speed is measured over the ground plan, so a steep face eats some of it
        const lean = 1 / Math.sqrt(1 + slope * slope)
        const before = along
        if (this.grounded) {
            const want = throttle >= 0 ? throttle * top * lean * this.drag : throttle * 7 * lean
            const grip = Math.abs(want) > Math.abs(along) || want * along < 0 ? 3.2 : 1.3
            along = damp(along, want, grip, dt)
            // Low gear: the tracks take most of the weight of a climb
            along -= slope * dt * (throttle ? 4 : 3.2)
            if (!this.drag) along = damp(along, 0, 7, dt) * (along < 0 ? 0.5 : 1) // dug in, it slides neither way
            if (!throttle && Math.abs(along) < 0.25) along = damp(along, 0, 8, dt)
            // Tracks bite sideways, less so at speed: that is the drift
            side = damp(side, 0, boost ? 2.6 : 4.4, dt)
            const wantTurn = steer * (2.5 - 0.6 * Math.min(1, Math.abs(along) / 15)) * (along < -0.5 ? -1 : 1)
            this.turn = damp(this.turn, wantTurn, 11, dt)
        } else {
            this.turn = damp(this.turn, steer * 0.9, 1.5, dt)
        }
        this.heading += this.turn * dt
        this.speed = along
        this.slip = side

        const nfx = this.forwardX
        const nfz = this.forwardZ
        // Keep momentum pointing where it was; only the grip above bends it round
        velocity.x = fx * along + -fz * side
        velocity.z = fz * along + fx * side
        if (this.grounded) {
            const keep = 1 - Math.exp(-4.4 * dt)
            const flat = Math.hypot(velocity.x, velocity.z) * Math.sign(along || 1)
            velocity.x += (nfx * flat - velocity.x) * keep
            velocity.z += (nfz * flat - velocity.z) * keep
        }
        p.x += velocity.x * dt
        p.z += velocity.z * dt

        // Off the back of the mountain: dropped onto the run again from above
        if (Math.max(Math.abs(p.x), Math.abs(p.z)) > LOST) this.dropIn()

        this.settle(dt, nfx, nfz)
        this.animate(dt, (along - before) / Math.max(dt, 1e-3), throttle)
        this.trackTiller(nfx, nfz)
    }

    dropIn() {
        const { position: p, velocity } = this
        p.set(0, height(0, 36) + 26, 36)
        velocity.set(0, -4, 0)
        this.heading = 0
        this.turn = this.speed = 0
        this.grounded = false
        this.lastGround = p.y
        this.flip = null
        this.model.position.z = 0
        this.previousEdge = null
        this.returned = true
    }

    /** Thrown by an explosion. A close one turns it right over. */
    blast(x, z, power, calm) {
        const { position: p, velocity } = this
        const dx = p.x - x
        const dz = p.z - z
        const d = Math.hypot(dx, dz) || 1
        const reach = 13 * power
        if (d > reach) return 0
        const f = (1 - d / reach) * power
        velocity.x += (dx / d) * f * 15
        velocity.z += (dz / d) * f * 15
        velocity.y = 5 + f * 13
        p.y += 0.3
        this.grounded = false
        this.whipX.velocity += 20 * f
        this.roll.velocity += (Math.random() - 0.5) * 6 * f
        if (f > 0.4 && !calm && !this.flip) {
            const forward = (dx * this.forwardX + dz * this.forwardZ) / d
            this.flip = { angle: 0, sign: forward > 0 ? -1 : 1, rate: (Math.PI * 2 * 21) / (2 * velocity.y) }
        }
        return f
    }

    /** Called again after something solid has pushed it back */
    sync() {
        this.root.position.copy(this.position)
        this.root.quaternion.premultiply(q.setFromAxisAngle(UP, this.heading - this.faced))
        this.quaternion.copy(this.root.quaternion)
        this.root.updateMatrixWorld()
    }

    settle(dt, fx, fz) {
        const { position: p, velocity } = this
        const L = 1.9
        const W = 1.4
        const front = (height(p.x + fx * L - fz * W, p.z + fz * L + fx * W) + height(p.x + fx * L + fz * W, p.z + fz * L - fx * W)) / 2
        const back = (height(p.x - fx * L - fz * W, p.z - fz * L + fx * W) + height(p.x - fx * L + fz * W, p.z - fz * L - fx * W)) / 2
        const right = height(p.x - fz * W, p.z + fx * W)
        const left = height(p.x + fz * W, p.z - fx * W)
        const ground = (front + back + right + left) / 4 - 0.12

        const climb = clamp((ground - this.lastGround) / dt, -45, 45)
        this.lastGround = ground
        velocity.y -= 21 * dt
        let y = p.y + velocity.y * dt
        const wasFlying = !this.grounded
        // Stick to the hill unless it really falls away
        if (y <= ground + (wasFlying ? 0 : 0.05)) {
            if (wasFlying) {
                const hit = climb - velocity.y
                this.heave.velocity -= Math.min(hit, 14) * 0.5
                this.landed = hit
            }
            y = ground
            velocity.y = wasFlying ? climb : damp(velocity.y, climb, 22, dt)
            this.grounded = true
        } else if (y > ground + 0.18) {
            this.grounded = false
        }
        p.y = y

        if (this.grounded) {
            // Basis from the four contact points
            v.set(fx * 2 * L, front - back, fz * 2 * L)
            normal.set(-fz * 2 * W, right - left, fx * 2 * W)
            normal.cross(v).normalize()
            if (normal.y < 0) normal.negate()
        } else {
            // Nose follows the arc
            const flat = Math.max(4, Math.hypot(velocity.x, velocity.z))
            const lean = clamp(velocity.y / flat, -0.5, 0.4) * Math.sign(this.speed || 1)
            normal.set(-fx * lean, 1, -fz * lean).normalize()
        }
        q.setFromUnitVectors(UP, normal).multiply(q2.setFromAxisAngle(UP, this.heading))
        this.quaternion.slerp(q, 1 - Math.exp(-(this.grounded ? 13 : 3) * dt))
        this.root.position.copy(p)
        this.root.quaternion.copy(this.quaternion)
        this.faced = this.heading
    }

    animate(dt, accel, throttle) {
        const time = (this.time = (this.time ?? 0) + dt)
        const pace = Math.min(1, Math.abs(this.speed) / 14)
        // Straining against a full blade, it squats and bucks
        const strain = this.spin ? 0.035 + 0.02 * Math.sin(time * 19) : 0
        this.pitch.target = clamp(accel * 0.0045, -0.09, 0.09) + strain
        this.roll.target = clamp(-this.turn * this.speed * 0.0065, -0.14, 0.14)
        this.model.rotation.x = this.pitch.update(dt)
        this.model.rotation.z = this.roll.update(dt)
        // Diesel idle shiver
        const idle = this.running ? Math.sin(time * 71) * 0.004 * (1 - pace * 0.5) : 0
        if (this.shedding !== undefined) this.shed(dt)
        this.model.position.y = clamp(this.heave.update(dt), -0.34, 0.3) + idle + (this.grounded ? pace * 0.02 * Math.sin(time * 33) : 0)

        if (this.flip) {
            // One whole turn about the middle of the machine, then back on its tracks
            const { flip } = this
            flip.angle = Math.min(Math.PI * 2, flip.angle + (this.grounded ? 14 : flip.rate) * dt)
            const a = flip.angle * flip.sign
            this.model.rotation.x += a
            this.model.position.y += 1.5 - 1.5 * Math.cos(a)
            this.model.position.z = -1.5 * Math.sin(a)
            if (flip.angle >= Math.PI * 2) {
                this.flip = null
                this.model.position.z = 0
            }
        }

        this.bladeLift.target = this.bladeDown && this.grounded ? (this.speed < -0.6 ? 0.05 : -0.2) : 0.62
        const raised = this.bladeLift.update(dt)
        this.blade.position.y = this.bladeY + raised
        this.blade.rotation.x = 0.3 * raised
        this.tiller.position.y = this.tillerY + (this.grounded ? 0 : 0.25)
        this.tiller.rotation.x = -this.pitch.value

        this.whipX.target = clamp(accel * 0.02 + this.speed * 0.016, -0.7, 0.7)
        this.whipZ.target = clamp(this.turn * this.speed * 0.02, -0.7, 0.7)
        this.whipX.velocity += (Math.random() - 0.5) * pace * 1.4
        this.whip.rotation.x = clamp(this.whipX.update(dt), -1, 1)
        this.whip.rotation.z = clamp(-this.whipZ.update(dt), -1, 1)
        this.beacon.material.emissiveIntensity = (this.running ? 0.5 : 0) + (this.running ? 5 : 0) * Math.pow(Math.max(0, Math.sin(time * 5.2)), 10) + this.horn * 6

        this.runTracks(dt)
    }

    runTracks(dt) {
        const straight = TRACK.back - TRACK.front
        const arc = Math.PI * TRACK.r
        const total = 2 * (straight + arc)
        for (let s = 0; s < 2; s++) {
            const sign = s ? 1 : -1
            this.phase[s] = (this.phase[s] + (this.speed + this.spin + this.turn * sign * 1.7) * dt) % total
            for (let i = 0; i < CLEATS; i++) {
                let d = ((i / CLEATS) * total + this.phase[s]) % total
                if (d < 0) d += total
                let y, z, a
                if (d < straight) {
                    // Along the ground, moving back under the machine
                    z = TRACK.front + d
                    y = TRACK.y - TRACK.r
                    a = Math.PI
                } else if (d < straight + arc) {
                    const t = (d - straight) / TRACK.r
                    z = TRACK.back + Math.sin(t) * TRACK.r
                    y = TRACK.y - Math.cos(t) * TRACK.r
                    a = Math.PI - t
                } else if (d < 2 * straight + arc) {
                    z = TRACK.back - (d - straight - arc)
                    y = TRACK.y + TRACK.r
                    a = 0
                } else {
                    const t = (d - 2 * straight - arc) / TRACK.r
                    z = TRACK.front - Math.sin(t) * TRACK.r
                    y = TRACK.y + Math.cos(t) * TRACK.r
                    a = -t
                }
                m.compose(v.set(sign * TRACK.x, y, z), q.setFromAxisAngle(X, a), ONE)
                this.cleats.setMatrixAt(s * CLEATS + i, m)
            }
        }
        this.cleats.instanceMatrix.needsUpdate = true
    }

    trackTiller(fx, fz) {
        const { edge: e, position: p } = this
        const cx = p.x - fx * 4.05
        const cz = p.z - fz * 4.05
        e.lx = cx + fz * TILLER_HALF
        e.lz = cz - fx * TILLER_HALF
        e.rx = cx - fz * TILLER_HALF
        e.rz = cz + fx * TILLER_HALF
        e.x = cx
        e.z = cz
    }

    /** Lays the strip combed since last frame. Lifts out when flying or backing up. */
    groom(map) {
        const working = this.grounded && this.speed > 0.15
        if (!working) {
            this.previousEdge = null
            return 0
        }
        if (!this.previousEdge) {
            this.previousEdge = { ...this.edge }
            return 0
        }
        const moved = Math.hypot(this.edge.x - this.previousEdge.x, this.edge.z - this.previousEdge.z)
        if (moved < 0.06) return 0
        map.comb(this.previousEdge, this.edge, this.bladeDown ? 1 : 0)
        this.previousEdge = { ...this.edge }
        this.combed += moved
        return moved
    }
}
