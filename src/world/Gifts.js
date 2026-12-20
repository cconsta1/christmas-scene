import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { cozyMaterial } from '../core/materials.js'
import { merge } from '../core/utils.js'
import Bouncy from '../core/Bouncy.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'

// Palette: red + periwinkle gifts, gold and cream ribbons (gold = the scene's warm accent)
const { red: RED, peri: PERI, gold: GOLD, cream: CREAM } = PALETTE
const GIFTS = [
    { x: -1.85, z: 1.45, w: 0.72, h: 0.56, d: 0.72, rot: 0.3, base: RED, ribbon: CREAM },
    { x: 1.7, z: 1.45, w: 0.56, h: 0.78, d: 0.56, rot: -0.4, base: PERI, ribbon: GOLD },
    { x: -0.45, z: 2.45, w: 0.5, h: 0.42, d: 0.5, rot: 0.8, base: PERI, ribbon: CREAM },
    { x: 0.95, z: -2.1, w: 0.8, h: 0.5, d: 0.62, rot: 0.2, base: RED, ribbon: GOLD },
    { x: -2.05, z: -1.15, w: 0.6, h: 0.62, d: 0.6, rot: -0.7, base: PERI, ribbon: GOLD },
    { x: 2.35, z: -0.35, w: 0.46, h: 0.46, d: 0.46, rot: 0.5, base: RED, ribbon: CREAM },
    { x: 0.55, z: 2.35, w: 0.38, h: 0.32, d: 0.38, rot: -0.2, base: RED, ribbon: GOLD },
]

let bowGeometry = null
function getBowGeometry() {
    if (bowGeometry) return bowGeometry
    const loopA = new THREE.TorusGeometry(0.13, 0.045, 10, 20)
    loopA.scale(1, 1, 0.6)
    loopA.rotateZ(0.6)
    loopA.translate(-0.12, 0.1, 0)
    const loopB = loopA.clone()
    loopB.rotateY(Math.PI)
    const knot = new THREE.SphereGeometry(0.06, 12, 10)
    knot.translate(0, 0.03, 0)
    bowGeometry = merge([loopA, loopB, knot])
    return bowGeometry
}

export default class Gifts {
    constructor(scene, { island, bursts, puffs, sound }) {
        this.items = []

        GIFTS.forEach((g) => {
            const group = new THREE.Group()
            group.position.set(g.x, 0, g.z)
            group.rotation.y = g.rot

            const ribbonWidth = Math.min(g.w, g.d) * 0.11
            const box = new THREE.Mesh(
                new RoundedBoxGeometry(g.w, g.h, g.d, 3, 0.06),
                cozyMaterial({ color: g.base, ribbon: g.ribbon, ribbonWidth, rim: 0.25 })
            )
            box.position.y = g.h / 2
            addOutline(box, INK.main, g.base === RED ? PALETTE.ink.red : PALETTE.ink.peri)
            group.add(box)

            const bow = new THREE.Mesh(getBowGeometry(), cozyMaterial({ color: g.ribbon, spec: true, rim: 0.25 }))
            bow.position.y = g.h
            bow.scale.setScalar(Math.min(g.w, g.d) * 1.25)
            bow.rotation.y = Math.PI / 4
            group.add(bow)

            scene.add(group)

            const shadow = island.addShadow(g.x, g.z, Math.max(g.w, g.d) * 0.95, 0.7)
            const item = { group, box, shadow, data: g }
            item.bouncy = new Bouncy(group, {
                jumpSpeed: 4.6,
                onLand: (impact) => {
                    puffs.emit(new THREE.Vector3(g.x, 0.08, g.z), {
                        colors: PALETTE.puff,
                        amount: 14,
                        speed: 1.6,
                        up: 0.8,
                        size: 0.16,
                        life: 0.7,
                        spread: g.w,
                    })
                    sound.poof(impact / 4)
                },
            })
            item.click = () => {
                item.bouncy.jump()
                bursts.emit(new THREE.Vector3(g.x, g.h + 0.3, g.z), {
                    colors: [g.base, g.ribbon, PALETTE.cream],
                    amount: 26,
                    speed: 3.2,
                    up: 2.2,
                    size: 0.22,
                })
                sound.chime()
            }
            box.userData.interactive = item
            this.items.push(item)
        })
    }

    update(dt) {
        for (const item of this.items) {
            item.bouncy.update(dt)
            const lift = item.bouncy.y
            item.shadow.w = 0.7 / (1 + lift * 1.8)
            item.shadow.z = Math.max(item.data.w, item.data.d) * (0.95 + lift * 0.25)
        }
    }
}
