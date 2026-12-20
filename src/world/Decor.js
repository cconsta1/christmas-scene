import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { cozyMaterial } from '../core/materials.js'
import { buildPine, snowHeight } from '../core/utils.js'
import { createHalos } from './Particles.js'
import Bouncy from '../core/Bouncy.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'

const deg = (d) => (d * Math.PI) / 180

const PINES = [
    { a: 12, r: 5.3, s: 0.8 },
    { a: 58, r: 5.0, s: 0.62 },
    { a: 128, r: 5.2, s: 0.9 },
    { a: 160, r: 4.6, s: 0.6 },
    { a: 196, r: 5.3, s: 1.0 },
    { a: 228, r: 4.8, s: 0.7 },
    { a: 262, r: 5.4, s: 0.85 },
    { a: 300, r: 4.9, s: 0.65 },
    { a: 326, r: 5.4, s: 0.95 },
]

const LANTERNS = [
    { a: 118, r: 3.4 },
    { a: 250, r: 3.3 },
    { a: 335, r: 3.5 },
]

export default class Decor {
    constructor(scene, { island, bursts, sound }) {
        this.lanterns = []

        // Little snowy pines around the rim — one instanced draw call
        const pineGeometry = buildPine({
            tiers: [
                { y: 0.28, radius: 0.85, height: 1.05, scallops: 7, phase: 0.4 },
                { y: 0.8, radius: 0.64, height: 0.9, scallops: 6, phase: 1.5 },
                { y: 1.28, radius: 0.42, height: 0.72, scallops: 5, phase: 0.2 },
            ],
            trunk: { radius: 0.14, height: 0.4, color: PALETTE.pines.trunk },
            dark: PALETTE.pines.hem,
            light: PALETTE.pines.greens[0],
            snowTips: true,
        })
        const pines = new THREE.InstancedMesh(pineGeometry, cozyMaterial({ vertexColors: true, rim: 0 }), PINES.length)
        const m = new THREE.Matrix4()
        const q = new THREE.Quaternion()
        PINES.forEach((p, i) => {
            const x = Math.cos(deg(p.a)) * p.r
            const z = Math.sin(deg(p.a)) * p.r
            q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.a)
            m.compose(new THREE.Vector3(x, snowHeight(x, z) - 0.08, z), q, new THREE.Vector3(p.s, p.s, p.s))
            pines.setMatrixAt(i, m)
            island.addShadow(x, z, 0.9 * p.s, 0.55)
        })
        pines.computeBoundingSphere()
        addOutline(pines, INK.main, PALETTE.ink.pine)
        scene.add(pines)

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
            const flicker = 0.08 * Math.sin(time * 11 + l.seed) * Math.sin(time * 6.3 + l.seed * 2)
            l.lamp.material.uniforms.uEmissive.value = 1.1 + flicker + l.boost * 1.5
            l.pool.w = 0.8 + flicker + l.boost * 0.3
        }
    }
}
