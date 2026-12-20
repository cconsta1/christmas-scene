import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { cozyMaterial, globals } from '../core/materials.js'
import { snowHeight, clamp } from '../core/utils.js'
import Bouncy from '../core/Bouncy.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'
import { reducedMotion } from '../core/motion.js'

export default class Snowman {
    constructor(scene, { island, bursts, puffs, sound, x = 3.35, z = 1.9 }) {
        this.sound = sound
        this.bursts = bursts

        const mat = {
            snow: cozyMaterial({ color: PALETTE.snow, rim: 0.15 }),
            coal: cozyMaterial({ color: PALETTE.snowman.coal, spec: true }),
            carrot: cozyMaterial({ color: PALETTE.snowman.carrot, spec: true, rim: 0.2 }),
            sparkle: cozyMaterial({ color: PALETTE.snow, emissive: 0.6 }),
            blush: cozyMaterial({ color: PALETTE.snowman.blush, emissive: 0.25 }),
            scarf: cozyMaterial({ color: PALETTE.red, rim: 0.2 }),
            hat: cozyMaterial({ color: PALETTE.tree.body, rim: 0.2 }),
            cream: cozyMaterial({ color: PALETTE.cream, rim: 0.2 }),
            wood: cozyMaterial({ color: PALETTE.snowman.wood }),
        }
        const sphere = new THREE.SphereGeometry(1, 32, 20)
        const ball = (r, material, x, y, z) => {
            const m = new THREE.Mesh(sphere, material)
            m.scale.setScalar(r)
            m.position.set(x, y, z)
            return m
        }

        this.group = new THREE.Group()
        this.group.position.set(x, snowHeight(x, z) - 0.06, z)
        this.group.rotation.y = Math.atan2(x, z) // face away from the tree
        scene.add(this.group)

        const bottom = ball(0.55, mat.snow, 0, 0.48, 0)
        const middle = ball(0.4, mat.snow, 0, 1.1, 0)
        this.group.add(bottom, middle)
        const inked = [[bottom, PALETTE.ink.snowman], [middle, PALETTE.ink.snowman]]

        // Buttons
        for (let i = 0; i < 3; i++) {
            const a = 1.15 + i * 0.3
            this.group.add(ball(0.045, mat.coal, 0, 1.1 + Math.cos(a) * 0.4, Math.sin(a) * 0.4))
        }

        // Scarf
        const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.085, 12, 28), mat.scarf)
        scarf.rotation.x = Math.PI / 2
        scarf.position.y = 1.37
        // The tail hangs from its top edge so it can flutter in the wind
        const tailGeo = new RoundedBoxGeometry(0.15, 0.42, 0.07, 2, 0.03)
        tailGeo.translate(0, -0.21, 0)
        const tail = new THREE.Mesh(tailGeo, mat.scarf)
        tail.rotation.set(0.25, 0, 0.18)
        tail.position.set(0.16, 1.19, 0.27).add(new THREE.Vector3(0, 0.21, 0).applyEuler(tail.rotation))
        this.tail = tail
        this.group.add(scarf, tail)
        inked.push([scarf, PALETTE.ink.red], [tail, PALETTE.ink.red])

        // Arms (the right one waves)
        const armGeo = new THREE.CylinderGeometry(0.025, 0.035, 0.6, 6)
        armGeo.translate(0, 0.3, 0)
        const leftArm = new THREE.Mesh(armGeo, mat.wood)
        leftArm.position.set(-0.36, 1.15, 0)
        leftArm.rotation.z = 1.0
        this.rightArm = new THREE.Mesh(armGeo, mat.wood)
        this.rightArm.position.set(0.36, 1.15, 0)
        this.rightArm.rotation.z = -1.0
        this.group.add(leftArm, this.rightArm)
        inked.push([leftArm, PALETTE.ink.wood], [this.rightArm, PALETTE.ink.wood])

        // Head
        this.head = new THREE.Group()
        this.head.position.y = 1.62
        this.group.add(this.head)
        const headBall = ball(0.3, mat.snow, 0, 0, 0)
        this.head.add(headBall)
        inked.push([headBall, PALETTE.ink.snowman])

        // Clear coal eyes with a tiny catch-light each
        this.eyes = new THREE.Group()
        this.eyes.position.set(0, 0.015, 0.27)
        for (const ex of [-0.1, 0.1]) {
            const eye = ball(0.055, mat.coal, ex, 0, 0)
            eye.scale.set(0.045, 0.054, 0.04)
            this.eyes.add(eye, ball(0.014, mat.sparkle, ex + 0.015, 0.02, 0.034))
        }
        this.head.add(this.eyes)

        const cheekL = ball(0.055, mat.blush, -0.17, -0.04, 0.23)
        const cheekR = ball(0.055, mat.blush, 0.17, -0.04, 0.23)
        cheekL.scale.set(0.055, 0.035, 0.03)
        cheekR.scale.set(0.055, 0.035, 0.03)
        this.head.add(cheekL, cheekR)

        // A simple coal smile: one short arc, tilted to sit on the face
        // wide enough that both ends show either side of the carrot
        const arc = Math.PI * 0.55
        const smile = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.015, 6, 18, arc), mat.coal)
        smile.rotation.set(0.15, 0, -Math.PI / 2 - arc / 2)
        smile.position.set(0, -0.002, 0.293)
        this.head.add(smile)

        const carrot = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.3, 12), mat.carrot)
        carrot.rotation.x = Math.PI / 2 - 0.08
        carrot.position.set(0, -0.012, 0.4)
        this.head.add(carrot)
        inked.push([carrot, PALETTE.ink.carrot])

        // Beanie
        const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat.hat)
        beanie.scale.set(1, 0.85, 1)
        beanie.position.y = 0.08
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.055, 10, 28), mat.cream)
        band.rotation.x = Math.PI / 2
        band.position.y = 0.1
        const pom = ball(0.09, mat.cream, 0, 0.36, 0)
        this.head.add(beanie, band, pom)
        inked.push([beanie, PALETTE.ink.tree], [band, PALETTE.ink.cream], [pom, PALETTE.ink.cream])
        inked.forEach(([mesh, ink]) => addOutline(mesh, INK.small, ink))

        // Interaction
        this.shadow = island.addShadow(x, z, 0.85, 0.75)
        this.bouncy = new Bouncy(this.group, {
            jumpSpeed: 4.0,
            spinOnJump: Math.PI * 2,
            onLand: (impact) => {
                puffs.emit(new THREE.Vector3(x, this.group.position.y + 0.1, z), {
                    colors: PALETTE.puff,
                    amount: 18,
                    speed: 2,
                    up: 0.9,
                    size: 0.18,
                    life: 0.8,
                    spread: 0.8,
                })
                sound.poof(impact / 4)
            },
        })
        this.wave = 0
        this.tilt = Infinity
        this.blinkIn = 2 + Math.random() * 3
        this.blink = 0

        const item = {
            click: () => {
                this.bouncy.jump()
                this.wave = 1
                this.tilt = 0 // a curious little head tilt
                sound.boing()
                bursts.emit(new THREE.Vector3(x, this.group.position.y + 2.1, z), {
                    colors: [PALETTE.red, PALETTE.puff[0], PALETTE.gold],
                    amount: 20,
                    speed: 2.2,
                    up: 1.8,
                    size: 0.2,
                })
            },
            bouncy: this.bouncy,
        }
        this.group.traverse((o) => o.isMesh && (o.userData.interactive = item))
    }

    update(dt, time, camera) {
        this.bouncy.update(dt)
        this.shadow.w = 0.75 / (1 + this.bouncy.y * 1.8)

        // Look at the camera (head only, within a comfy range)
        const toCam = Math.atan2(camera.position.x - this.group.position.x, camera.position.z - this.group.position.z)
        let rel = toCam - this.group.rotation.y
        rel = Math.atan2(Math.sin(rel), Math.cos(rel))
        const target = clamp(rel, -0.9, 0.9)
        this.head.rotation.y += (target - this.head.rotation.y) * Math.min(dt * 3, 1)
        const motion = reducedMotion ? 0 : 1
        this.tilt += dt
        const tilt = this.tilt < 1.6 ? Math.sin((this.tilt / 1.6) * Math.PI) * 0.32 : 0
        this.head.rotation.z = (Math.sin(time * 0.9) * 0.05 + tilt) * motion

        // Blink
        this.blinkIn -= dt
        if (this.blinkIn < 0) {
            this.blink = 0.14
            this.blinkIn = 2.5 + Math.random() * 3.5
        }
        this.blink = Math.max(0, this.blink - dt)
        this.eyes.scale.y = this.blink > 0 ? 0.15 : 1

        // Scarf tail flutters with the shared wind (still when the wind is 0)
        const wind = globals.uWind.value.z
        const t = globals.uMotionTime.value
        const flap = wind * (0.5 + 0.5 * Math.sin(t * 1.3))
        this.tail.rotation.x = 0.25 + flap * (0.25 + 0.08 * Math.sin(t * 7.1))
        this.tail.rotation.z = 0.18 + flap * 0.1 * Math.sin(t * 5.3 + 1)

        // Wave the right arm
        this.wave = reducedMotion ? 0 : Math.max(0, this.wave - dt * 0.7)
        this.rightArm.rotation.z = -1.0 + Math.sin(time * 14) * 0.35 * this.wave - this.wave * 0.9
    }
}
