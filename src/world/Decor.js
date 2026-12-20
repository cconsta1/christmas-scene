import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { cozyMaterial, globals } from '../core/materials.js'
import { snowHeight } from '../core/utils.js'
import { createHalos } from './Particles.js'
import Bouncy from '../core/Bouncy.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'

const deg = (d) => (d * Math.PI) / 180

const LANTERNS = [
    { a: 118, r: 3.4 },
    { a: 250, r: 3.3 },
    { a: 335, r: 3.5 },
]

export default class Decor {
    constructor(scene, { island, bursts, sound }) {
        this.lanterns = []

        // Lanterns with warm light pools on the snow
        const postGeo = new THREE.CylinderGeometry(0.035, 0.05, 0.9, 8)
        postGeo.translate(0, 0.45, 0)
        const lampGeo = new RoundedBoxGeometry(0.22, 0.26, 0.22, 2, 0.04)
        const roofGeo = new THREE.ConeGeometry(0.2, 0.16, 4)
        roofGeo.rotateY(Math.PI / 4)
        const darkMat = cozyMaterial({ color: PALETTE.lantern.metal, spec: true, rim: 0.2 })

        LANTERNS.forEach((l, i) => {
            const x = Math.cos(deg(l.a)) * l.r
            const z = Math.sin(deg(l.a)) * l.r
            const group = new THREE.Group()
            group.position.set(x, snowHeight(x, z) - 0.05, z)
            group.rotation.y = deg(l.a)

            const post = new THREE.Mesh(postGeo, darkMat)
            const lamp = new THREE.Mesh(lampGeo, cozyMaterial({ color: PALETTE.lantern.lamp, emissive: 1.1 }))
            lamp.position.y = 1.03
            const roof = new THREE.Mesh(roofGeo, darkMat)
            roof.position.y = 1.24
            const halo = createHalos([{ position: new THREE.Vector3(0, 1.03, 0), color: PALETTE.warm.halo, size: 0.85 }], 0.8)
            addOutline(post, INK.small, PALETTE.ink.metal)
            addOutline(roof, INK.small, PALETTE.ink.metal)
            addOutline(lamp, INK.small, PALETTE.ink.gold)
            group.add(post, lamp, roof, halo)
            scene.add(group)

            island.addShadow(x, z, 0.35, 0.5)
            const pool = island.addPool(x, z, 1.35, 0.8)

            const lantern = { group, lamp, pool, boost: 0, seed: i * 1.7 }
            lantern.bouncy = new Bouncy(group, { jumpSpeed: 3, spinOnJump: Math.PI / 2 })
            lantern.click = () => {
                lantern.bouncy.jump(0.8)
                lantern.boost = 1
                sound.chime(7 + i)
                bursts.emit(new THREE.Vector3(x, group.position.y + 1.1, z), {
                    colors: [PALETTE.lantern.lamp, PALETTE.cream],
                    amount: 16,
                    speed: 1.8,
                    up: 1.4,
                    size: 0.16,
                })
            }
            group.traverse((o) => o.isMesh && (o.userData.interactive = lantern))
            this.lanterns.push(lantern)
        })
    }

    update(dt, time) {
        for (const l of this.lanterns) {
            l.bouncy.update(dt)
            l.boost = Math.max(0, l.boost - dt * 0.8)
            // Slow, low flame flicker and a gently breathing light pool
            // (driven by motion time, so it holds still under reduced motion)
            const t = globals.uMotionTime.value
            const flicker = 0.05 * Math.sin(t * 2.3 + l.seed) + 0.03 * Math.sin(t * 3.7 + l.seed * 2.1)
            const breathe = 0.05 * Math.sin(t * 0.7 + l.seed)
            l.lamp.material.uniforms.uEmissive.value = 1.1 + flicker + l.boost * 1.5
            l.pool.w = 0.8 + flicker * 0.6 + breathe + l.boost * 0.3
        }
    }
}
