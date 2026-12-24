import * as THREE from 'three'
import { height, normalAt as slopeAt, outside } from './terrain.js'
import { seeded, clamp, damp, Spring } from './motion.js'
import { SNOW } from './snow.js'
import { TREE } from './Christmas.js'
import { air } from './Day.js'

const m = new THREE.Matrix4()
const q = new THREE.Quaternion()
const q2 = new THREE.Quaternion()
const v = new THREE.Vector3()
const w = new THREE.Vector3()
const s = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/** Green under, snow on top. A tree that has been hit loses its load. */
function pineMaterial() {
    const material = new THREE.MeshStandardMaterial({ roughness: 0.9, envMapIntensity: 0.35 })
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = air.uTime
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float bare;\nvarying float vLoad;\nvarying float vBare;\nvarying float vUp;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBare = bare;\nvLoad = color.r;\nvUp = normal.y;\nfloat gust = step(length(instanceMatrix[1].xyz), 1.9) * (0.6 + 0.4 * sin(uTime * 0.31 + instanceMatrix[3].x * 0.03)); // not the town tree: its lamps and star hang still\ntransformed.xz += gust * position.y * position.y * 0.0016 * vec2(sin(uTime * 1.6 + instanceMatrix[3].x * 0.21 + instanceMatrix[3].z * 0.13), 0.6 * cos(uTime * 1.25 + instanceMatrix[3].z * 0.17));')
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
    constructor(scene, gltf, light, physics) {
        this.physics = physics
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
            if (slopeAt(x, z).y < 0.9 || this.items.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue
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
            mesh.boundingSphere.radius += 5 // room to lean, and a tree on its side
            scene.add(mesh)
            return mesh
        })
    }

    /** Trunks, for everything but the machine */
    plant() {
        for (const item of this.items) item.post = this.physics.post(item.x, item.z, item.town ? 1.1 : 0.26 * item.scale, 6 * item.scale)
    }

    /** How the machine meets it: a trunk with the stiff lower boughs round it */
    solid(item) {
        return { x: item.x, z: item.z, r: item.town ? 2 : 0.35 + 0.5 * item.scale }
    }

    /** How hard it has to be hit to come down */
    strength(item) {
        return item.town ? Infinity : 2.2 + 2 * item.scale
    }

    /** Over it goes, a body like any other from here on */
    fell(item, vx, vz) {
        if (item.down || item.town) return false
        const { ColliderDesc: C } = this.physics.R
        const h = 7 * item.scale * item.tall
        const body = this.physics.body(
            [C.capsule(h * 0.42, 0.2 * item.scale).setTranslation(0, h * 0.48, 0).setDensity(0.4).setFriction(0.8), C.cone(h * 0.42, 1.55 * item.scale).setTranslation(0, h * 0.54, 0).setDensity(0.05).setFriction(0.9)],
            { p: v.set(item.x, item.y + 0.3, item.z), q: q.setFromAxisAngle(UP, item.spin), asleep: false, spin: 0.9, slide: 0.35 }
        )
        const speed = Math.hypot(vx, vz)
        const k = Math.min(1, 14 / (speed || 1))
        // Thrown clear: a little faster than whatever hit it, and off to one side
        const fast = Math.min(1.15, 26 / (speed || 1))
        const aside = ((item.x * 7.3) % 1 < 0 ? -1 : 1) * (item.index % 2 ? 1 : -1) * 0.4
        body.setLinvel({ x: (vx + vz * aside) * fast, y: 2.5 + speed * 0.12, z: (vz - vx * aside) * fast }, true)
        body.setAngvel({ x: vz * k * 0.17, y: (Math.random() - 0.5) * 0.8, z: -vx * k * 0.17 }, true)
        item.post.setEnabled(false)
        item.down = { body, age: 0 }
        return true
    }

    stand(item) {
        if (!item.down) return
        this.physics.world.removeRigidBody(item.down.body)
        item.down = null
        item.post.setEnabled(true)
        item.lx.value = item.lz.value = item.lx.velocity = item.lz.velocity = 0
        item.grown = 0.02
        item.bare = 0
        item.mesh.geometry.attributes.bare.setX(item.index, 0)
        item.mesh.geometry.attributes.bare.needsUpdate = true
        item.awake = true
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
        const size = item.scale * (item.grown ?? 1)
        m.compose(v.set(item.x, item.y, item.z), q, s.set(size, size * item.tall, size))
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
            this.stand(item)
            item.bare = 0
            item.mesh.geometry.attributes.bare.setX(item.index, 0)
        }
        for (const mesh of this.meshes) mesh.geometry.attributes.bare.needsUpdate = true
    }

    update(dt, groomer) {
        for (const item of this.items) {
            if (item.down) {
                const { body } = item.down
                // Another grows in its place once you are well away
                if ((item.down.age += dt) > 40 && Math.hypot(item.x - groomer.position.x, item.z - groomer.position.z) > 45) this.stand(item)
                else if (!body.isSleeping()) {
                    m.compose(v.copy(body.translation()), q.copy(body.rotation()), s.set(item.scale, item.scale * item.tall, item.scale))
                    item.mesh.setMatrixAt(item.index, m)
                    item.mesh.instanceMatrix.needsUpdate = true
                }
                continue
            }
            if (!item.awake) continue
            if (item.grown < 1) {
                item.grown = damp(item.grown, 1.02, 1.6, dt)
                if (item.grown > 1) item.grown = 1
            }
            item.lx.update(dt)
            item.lz.update(dt)
            this.place(item)
            if (Math.abs(item.lx.value) + Math.abs(item.lz.value) + Math.abs(item.lx.velocity) + Math.abs(item.lz.velocity) < 0.004 && !(item.grown < 1)) item.awake = false
        }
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
