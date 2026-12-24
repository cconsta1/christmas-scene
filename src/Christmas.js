import * as THREE from 'three'
import { reducedMotion } from './motion.js'

export const TREE = { x: -3, z: -52, scale: 2 }

const v = new THREE.Vector3()
const m = new THREE.Matrix4()
const color = new THREE.Color()
const WARM = new THREE.Color(0xffc26a)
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
        // Pushed down over the tip, which hides inside it
        star.position.set(0, 7.5 * TREE.scale - 0.1, 0)
        star.scale.set(1.15, 1.15, 1.6)
        star.traverse((o) => {
            if (!o.isMesh) return
            // It faces away from the sun, so it carries some light of its own
            o.material = o.material.clone()
            o.material.emissive?.setHex(0xffa600)
            o.material.emissiveIntensity = 0.75
        })
        this.group.add(star)
        this.star = star
        this.tip = this.group.localToWorld(star.position.clone())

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
        return this.spots.map((spot) => ({ x: TREE.x + spot.x, z: TREE.z + spot.z, r: spot.r, spot }))
    }

    hang(b) {
        b.p.copy(this.group.localToWorld(v.copy(b.hung)))
    }

    honk(seconds = 5) {
        this.excite = Math.max(this.excite, seconds)
        this.mode = (this.mode + 1) % 3
    }

    update(dt, time, things) {
        if (this.trunk.awake || !this.settled) {
            this.group.quaternion.copy(this.trunk.lean)
            this.group.updateMatrixWorld()
            this.group.localToWorld(this.tip.copy(this.star.position))
            for (const b of things.kinds.bauble.list) {
                if (!b.held) continue
                this.hang(b)
                if (this.trunk.awake) things.carry(b)
                else if (b.carried) things.embody(b, true)
                things.place(b)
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
            this.bulbs.setColorAt(i, color.copy(WARM).multiplyScalar(on ? 2.4 : 0.3))
        }
        this.bulbs.instanceColor.needsUpdate = true
    }
}
