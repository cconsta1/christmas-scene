import * as THREE from 'three'
import { reducedMotion } from './motion.js'

export const TREE = { x: -3, z: -52, scale: 2 }

const v = new THREE.Vector3()
const m = new THREE.Matrix4()
const color = new THREE.Color()
const WARM = new THREE.Color(0xffc26a)
const RED = new THREE.Color(0xd0150b)
const BULBS = 84

/** Outline of the big pine: metres from the trunk at a fraction of the way up */
function rim(t) {
    const h = 7.5 * TREE.scale
    const radius = h * 0.27 * (1 - t) ** 0.82 + 0.16 * TREE.scale
    return { y: h * (0.13 + 0.82 * t ** 0.92) - radius * 0.42, radius: radius * 0.93 }
}

/** The town tree: a string of lamps, a star, and baubles that are only hooked on */
export class ChristmasTree {
    constructor(scene, gltf, forest) {
        this.trunk = forest.items.find((t) => t.town)
        this.group = new THREE.Group()
        this.group.position.set(TREE.x, this.trunk.y, TREE.z)
        scene.add(this.group)

        const star = gltf.getObjectByName('Star').clone()
        star.position.set(0, 7.5 * TREE.scale * 1.06 + 0.35, 0)
        star.scale.setScalar(0.85)
        star.traverse((o) => {
            if (!o.isMesh) return
            // It faces away from the sun, so it carries some light of its own
            o.material = o.material.clone()
            o.material.emissive?.setHex(0xffa600)
            o.material.emissiveIntensity = 0.75
        })
        this.group.add(star)
        this.star = star

        this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial(), BULBS)
        for (let i = 0; i < BULBS; i++) {
            // Spread evenly along the wire, not evenly up the tree
            const t = 1 - Math.sqrt(1 - (i / BULBS) * 0.985)
            const { y, radius } = rim(t)
            const a = t * Math.PI * 2 * 5.5
            this.bulbs.setMatrixAt(i, m.makeTranslation(Math.cos(a) * radius, y, Math.sin(a) * radius))
            this.bulbs.setColorAt(i, WARM)
        }
        this.bulbs.frustumCulled = false
        this.group.add(this.bulbs)

        this.spots = []
        for (let i = 0; i < 9; i++) {
            const t = 0.04 + (i / 9) * 0.72
            const { y, radius } = rim(t)
            const a = i * 2.4
            this.spots.push({ x: Math.cos(a) * radius * 1.04, y: y - 0.45, z: Math.sin(a) * radius * 1.04, r: 0.55 - t * 0.2 })
        }
        this.excite = 0
        this.mode = 0
        this.beat = -1
    }

    /** Baubles live with the other balls once they come off */
    get baubles() {
        return this.spots.map((spot) => ({ x: TREE.x + spot.x, z: TREE.z + spot.z, r: spot.r, lift: 0, bauble: true, spot, tint: RED }))
    }

    hang(b) {
        b.p.copy(this.group.localToWorld(v.copy(b.spot)))
    }

    honk(seconds = 5) {
        this.excite = Math.max(this.excite, seconds)
        this.mode = (this.mode + 1) % 3
    }

    update(dt, time, balls) {
        if (this.trunk.awake || !this.settled) {
            this.group.quaternion.copy(this.trunk.lean)
            this.group.updateMatrixWorld()
            for (const b of balls.items) {
                if (!b.bauble || !b.held) continue
                this.hang(b)
                balls.place(b)
            }
            this.settled = !this.trunk.awake
        }
        this.excite = Math.max(0, this.excite - dt)
        const beat = Math.floor(time * (this.excite && !reducedMotion ? 11 : reducedMotion ? 0 : 1.3))
        if (beat === this.beat) return
        this.beat = beat
        for (let i = 0; i < BULBS; i++) {
            let on
            if (!this.excite) on = true
            else if (this.mode === 0) on = (i - beat * 3) % 15 < 0 ? (i - beat * 3) % 15 > -7 : (i - beat * 3) % 15 < 7
            else if (this.mode === 1) on = (i + beat) % 2 === 0
            else on = Math.random() < 0.5
            this.bulbs.setColorAt(i, color.copy(WARM).multiplyScalar(on ? 1.7 : 0.3))
        }
        this.bulbs.instanceColor.needsUpdate = true
    }
}

const MAX = 3600
const SHELLS = [0xe01b0e, 0xffb000, 0xffffff].map((h) => new THREE.Color(h))

/** Daylight fireworks: thick coloured powder rather than glow */
export class Fireworks {
    constructor(scene) {
        const geo = (this.geo = new THREE.BufferGeometry())
        const attribute = (name, size) => geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(MAX * size), size).setUsage(THREE.DynamicDrawUsage))
        attribute('position', 3)
        attribute('tint', 3)
        attribute('look', 2)
        this.vel = new Float32Array(MAX * 3)
        this.life = new Float32Array(MAX)
        this.span = new Float32Array(MAX).fill(1)
        this.head = 0
        this.shells = []
        this.queue = []
        this.uniforms = { uScale: { value: 1 } }
        const points = new THREE.Points(
            geo,
            new THREE.ShaderMaterial({
                transparent: true,
                depthWrite: false,
                uniforms: this.uniforms,
                vertexShader: /* glsl */ `
                    attribute vec3 tint;
                    attribute vec2 look;
                    uniform float uScale;
                    varying vec3 vTint;
                    varying float vA;
                    void main() {
                        vec4 mv = modelViewMatrix * vec4(position, 1.0);
                        gl_Position = projectionMatrix * mv;
                        gl_PointSize = look.x * uScale / -mv.z;
                        vTint = tint;
                        vA = look.y;
                    }`,
                fragmentShader: /* glsl */ `
                    varying vec3 vTint;
                    varying float vA;
                    void main() {
                        float d = length(gl_PointCoord * 2.0 - 1.0);
                        if (d > 1.0 || vA <= 0.0) discard;
                        gl_FragColor = vec4(vTint, vA * (1.0 - smoothstep(0.55, 1.0, d)));
                        #include <colorspace_fragment>
                    }`,
            })
        )
        points.frustumCulled = false
        points.renderOrder = 5
        scene.add(points)
    }

    launch(x, y, z, count = 18) {
        for (let i = 0; i < count; i++) this.queue.push({ wait: i * 0.24 + Math.random() * 0.12, x, y, z })
    }

    spark(x, y, z, vx, vy, vz, tint, size, life) {
        const i = this.head
        this.head = (i + 1) % MAX
        const { position, tint: t } = this.geo.attributes
        position.setXYZ(i, x, y, z)
        t.setXYZ(i, tint.r, tint.g, tint.b)
        this.vel.set([vx, vy, vz], i * 3)
        this.size ??= new Float32Array(MAX)
        this.size[i] = size
        this.life[i] = this.span[i] = life
        this.live = true
    }

    burst(x, y, z, tint, count = 130, speed = 12) {
        const other = SHELLS[Math.floor(Math.random() * SHELLS.length)]
        for (let i = 0; i < count; i++) {
            const c = 1 - (2 * (i + 0.5)) / count
            const a = i * 2.39996
            const s = Math.sqrt(1 - c * c)
            const k = speed * (i % 3 ? 1 : 0.55) * (0.92 + Math.random() * 0.16)
            this.spark(x, y, z, Math.cos(a) * s * k, c * k, Math.sin(a) * s * k, i % 3 ? tint : other, 0.85, 1.2 + Math.random() * 0.7)
        }
    }

    update(dt, audio) {
        this.queue = this.queue.filter((shot) => {
            shot.wait -= dt
            if (shot.wait > 0) return true
            const a = Math.random() * 6.28
            this.shells.push({ x: shot.x, y: shot.y, z: shot.z, vx: Math.cos(a) * 5, vy: 19 + Math.random() * 6, vz: Math.sin(a) * 5, t: 0.75 + Math.random() * 0.35, tint: SHELLS[Math.floor(Math.random() * SHELLS.length)] })
            audio.whistle()
            return false
        })
        this.shells = this.shells.filter((b) => {
            b.t -= dt
            b.vy -= 14 * dt
            b.x += b.vx * dt
            b.y += b.vy * dt
            b.z += b.vz * dt
            this.spark(b.x, b.y, b.z, 0, -1, 0, b.tint, 0.5, 0.4)
            if (b.t > 0) return true
            this.burst(b.x, b.y, b.z, b.tint)
            audio.pop()
            return false
        })
        if (!this.live) return
        this.live = false
        const { position, look, tint } = this.geo.attributes
        const drag = Math.exp(-1.5 * dt)
        for (let i = 0; i < MAX; i++) {
            if (this.life[i] <= 0) continue
            this.live = true
            this.life[i] -= dt
            const k = i * 3
            this.vel[k] *= drag
            this.vel[k + 1] = this.vel[k + 1] * drag - 4 * dt
            this.vel[k + 2] *= drag
            position.setXYZ(i, position.getX(i) + this.vel[k] * dt, position.getY(i) + this.vel[k + 1] * dt, position.getZ(i) + this.vel[k + 2] * dt)
            const t = Math.max(0, this.life[i] / this.span[i])
            look.setXY(i, this.size[i] * (0.35 + 0.65 * t), Math.min(1, t * 2.2))
        }
        position.needsUpdate = look.needsUpdate = tint.needsUpdate = true
    }
}
