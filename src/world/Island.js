import * as THREE from 'three'
import { cozyMaterial } from '../core/materials.js'
import { ISLAND_RADIUS, snowHeight, noise2, paint, weld } from '../core/utils.js'
import { addOutline, INK } from '../core/outline.js'
import { PALETTE } from '../core/palette.js'

/** Floating snow-globe island: a lumpy frosted top on a low-poly rock base */
export default class Island {
    constructor(scene) {
        this.group = new THREE.Group()
        scene.add(this.group)

        this.snowMaterial = cozyMaterial({ color: PALETTE.snow, snow: true, rim: 0 })
        this.shadows = this.snowMaterial.uniforms.uShadows.value
        this.shadowCount = 0

        this.group.add(this.buildSnow())
        this.group.add(this.buildRocks())
    }

    buildSnow() {
        const R = ISLAND_RADIUS
        const lip = 0.32
        const points = []
        // Underside lip → rounded frosting edge → across the top to the centre
        points.push(new THREE.Vector2(R - 0.55, -0.55))
        for (let i = 0; i <= 10; i++) {
            const a = -Math.PI * 0.55 + (i / 10) * Math.PI * 1.05
            points.push(new THREE.Vector2(R - lip + Math.cos(a) * lip, -lip + Math.sin(a) * lip))
        }
        const steps = 48
        for (let i = 1; i <= steps; i++) {
            const t = i / steps
            points.push(new THREE.Vector2((R - lip) * (1 - t), 0))
        }

        let geometry = new THREE.LatheGeometry(points, 128)
        geometry = weld(geometry)
        // The outline uses the flat, un-drifted surface: it only ever draws the
        // island's rim, never stray ink curves along drift crests
        const hull = geometry.clone()

        const p = geometry.attributes.position
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i)
            const y = p.getY(i)
            const z = p.getZ(i)
            if (y > -0.001) p.setY(i, y + snowHeight(x, z))
        }
        geometry.computeVertexNormals()

        const mesh = new THREE.Mesh(geometry, this.snowMaterial)
        mesh.name = 'snow'
        addOutline(mesh, INK.bold, PALETTE.ink.snow, { geometry: hull })
        return mesh
    }

    buildRocks() {
        const R = ISLAND_RADIUS
        const profile = [
            [R - 0.5, -0.4],
            [R - 0.75, -1.1],
            [R - 1.8, -1.9],
            [R - 3.2, -2.9],
            [R - 4.6, -3.8],
            [0.6, -4.7],
            [0, -5.2],
        ]
            .reverse() // bottom → top so the faces wind outwards
            .map(([x, y]) => new THREE.Vector2(x, y))

        // Few segments + strong jitter = bold low-poly facets
        let geometry = new THREE.LatheGeometry(profile, 11)
        geometry = weld(geometry)

        const p = geometry.attributes.position
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i)
            const y = p.getY(i)
            const z = p.getZ(i)
            if (y < -0.5) {
                const n = noise2(x * 0.9 + y, z * 0.9 - y) - 0.5
                const k = 1 + n * 0.45
                p.setXYZ(i, x * k, y + (noise2(x + 4, z - 2) - 0.5) * 0.6, z * k)
            }
        }
        geometry.computeVertexNormals()

        // Two flat colours; the toon ramp on flat facets gives a clear lit side and shadow side
        const rock = new THREE.Color(PALETTE.rock)
        const tip = new THREE.Color(PALETTE.rockTip)
        paint(geometry, (c, x, y) => c.copy(y < -3.6 ? tip : rock))

        const mesh = new THREE.Mesh(geometry, cozyMaterial({ vertexColors: true, flat: true, rim: 0 }))
        addOutline(mesh, INK.bold, PALETTE.ink.rock)
        return mesh
    }

    /** Register a soft blob shadow; returns a handle to move/resize it */
    addShadow(x, z, radius, strength = 0.75) {
        const v = this.shadows[this.shadowCount++]
        if (!v) throw new Error('Island: raise MAX_SHADOWS in materials.js')
        v.set(x, z, radius, strength)
        return v
    }

    /** Register a warm pool of light on the snow (lanterns) */
    addPool(x, z, radius, intensity = 1) {
        const pools = this.snowMaterial.uniforms.uPools.value
        const v = pools.find((p) => p.z === 0)
        if (!v) throw new Error('Island: raise MAX_POOLS in materials.js')
        v.set(x, z, radius, intensity)
        return v
    }
}
