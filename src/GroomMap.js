import * as THREE from 'three'
import { HALF, MAX_CRATERS } from './terrain.js'

export const TILLER_HALF = 2.25
export const U_OFFSET = 4 // keeps the lateral coordinate positive, so max-blending leaves it alone

/**
 * What has happened to the snow, seen from above.
 *   r  how far it is pressed down, metres (negative = berm)
 *   g  metres from the centre of the comb that passed here, + U_OFFSET
 *   b  1 where it has been combed
 *   a  soot
 * The ridges are not stored. They are drawn from g in the snow shader, so they
 * stay sharp however close the camera gets.
 */
export default class GroomMap {
    constructor(renderer, size = 2048) {
        this.renderer = renderer
        this.target = new THREE.WebGLRenderTarget(size, size, {
            type: THREE.HalfFloatType,
            format: THREE.RGBAFormat,
            depthBuffer: false,
            generateMipmaps: false,
        })
        this.size = size
        this.camera = new THREE.Camera()

        const vertexShader = /* glsl */ `
            attribute float u;
            attribute vec2 st;
            varying float vU;
            varying vec2 vSt;
            varying vec2 vAt;
            void main() {
                vAt = position.xz;
                vU = u;
                vSt = st;
                gl_Position = vec4(position.xz / ${HALF.toFixed(1)}, 0.0, 1.0);
            }`
        const shared = { depthTest: false, depthWrite: false, side: THREE.DoubleSide, vertexShader }

        this.combMaterial = new THREE.ShaderMaterial({
            ...shared,
            blending: THREE.NoBlending,
            uniforms: { uScrape: { value: 0 }, uCraters: { value: Array.from({ length: MAX_CRATERS }, () => new THREE.Vector4(0, 0, 1, 0)) } },
            fragmentShader: /* glsl */ `
                uniform float uScrape;
                uniform vec4 uCraters[${MAX_CRATERS}];
                varying float vU;
                varying vec2 vAt;
                void main() {
                    // Combing through a hole follows the hole
                    float hole = 0.0;
                    for (int i = 0; i < ${MAX_CRATERS}; i++) {
                        vec2 d = (vAt - uCraters[i].xy) / uCraters[i].z;
                        hole = max(hole, uCraters[i].w * (1.0 - dot(d, d)));
                    }
                    float edge = abs(vU) / ${TILLER_HALF};
                    float berm = smoothstep(0.86, 0.95, edge) * (1.0 - smoothstep(0.95, 1.0, edge));
                    float press = 0.2 * (1.0 - smoothstep(0.84, 0.92, edge));
                    gl_FragColor = vec4(max(hole, 0.0) + press - berm * mix(0.16, 0.4, uScrape), vU + ${U_OFFSET.toFixed(1)}, 1.0 - smoothstep(0.84, 0.9, edge), 0.0);
                }`,
        })
        this.dentMaterial = new THREE.ShaderMaterial({
            ...shared,
            transparent: true,
            blending: THREE.CustomBlending,
            blendEquation: THREE.MaxEquation,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneFactor,
            fragmentShader: /* glsl */ `
                varying float vU; // depth, for dents
                varying vec2 vSt;
                void main() {
                    float d = dot(vSt, vSt);
                    if (d > 1.0) discard;
                    gl_FragColor = vec4(vU * (1.0 - d), 0.0, 0.0, smoothstep(0.75, 1.1, vU) * smoothstep(1.0, 0.1, d));
                }`,
        })
        this.glyphMaterial = new THREE.ShaderMaterial({
            ...shared,
            transparent: true,
            uniforms: { uGlyph: { value: null } },
            blending: THREE.NoBlending,
            fragmentShader: /* glsl */ `
                uniform sampler2D uGlyph;
                varying float vU;
                varying vec2 vSt;
                void main() {
                    float a = texture2D(uGlyph, vSt).a;
                    if (a < 0.12) discard;
                    float inside = smoothstep(0.35, 0.75, a);
                    float berm = smoothstep(0.12, 0.25, a) * (1.0 - smoothstep(0.25, 0.4, a));
                    gl_FragColor = vec4(0.24 * inside - 0.12 * berm, vU + ${U_OFFSET.toFixed(1)}, inside, 0.0);
                }`,
        })

        this.combScene = this.quads(4, this.combMaterial)
        this.dentScene = this.quads(48, this.dentMaterial)
        this.glyphScene = this.quads(1, this.glyphMaterial)
        this.clear()
    }

    quads(max, material) {
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage))
        geo.setAttribute('u', new THREE.BufferAttribute(new Float32Array(max * 4), 1).setUsage(THREE.DynamicDrawUsage))
        geo.setAttribute('st', new THREE.BufferAttribute(new Float32Array(max * 8), 2).setUsage(THREE.DynamicDrawUsage))
        const index = []
        for (let i = 0; i < max; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3)
        geo.setIndex(index)
        const mesh = new THREE.Mesh(geo, material)
        mesh.frustumCulled = false
        const scene = new THREE.Scene()
        scene.add(mesh)
        return { scene, geo, count: 0, max }
    }

    /** corners: [x0,z0, x1,z1, x2,z2, x3,z3] as two rows of left/right */
    push(batch, corners, u, st) {
        if (batch.count >= batch.max) return
        const i = batch.count++
        const { position, u: ua, st: sa } = batch.geo.attributes
        for (let k = 0; k < 4; k++) {
            position.setXYZ(i * 4 + k, corners[k * 2], 0, corners[k * 2 + 1])
            ua.setX(i * 4 + k, u[k])
            sa.setXY(i * 4 + k, st[k * 2], st[k * 2 + 1])
        }
        position.needsUpdate = ua.needsUpdate = sa.needsUpdate = true
    }

    /** scrape: the blade was down, so snow has spilled off both ends of it */
    comb(prev, next, scrape = 0) {
        this.combMaterial.uniforms.uScrape.value = scrape
        const w = TILLER_HALF
        this.push(this.combScene, [prev.lx, prev.lz, prev.rx, prev.rz, next.lx, next.lz, next.rx, next.rz], [-w, w, -w, w], [0, 0, 1, 0, 0, 1, 1, 1])
    }

    dent(x, z, radius, depth) {
        const r = radius
        this.push(this.dentScene, [x - r, z - r, x + r, z - r, x - r, z + r, x + r, z + r], [depth, depth, depth, depth], [-1, -1, 1, -1, -1, 1, 1, 1])
    }

    crater(index, c) {
        this.combMaterial.uniforms.uCraters.value[index].set(c.x, c.z, c.r, c.depth)
        this.dent(c.x, c.z, c.r, c.depth)
    }

    /** Combs words into the hill, one letter at a time so each has its own ridges */
    write(rows, { family, width, x: center = 0, top, stretch }) {
        const canvas = document.createElement('canvas')
        const S = 512
        canvas.width = canvas.height = S
        const g = canvas.getContext('2d')
        const texture = new THREE.CanvasTexture(canvas)
        this.glyphMaterial.uniforms.uGlyph.value = texture
        const font = `900 ${S * 0.74}px ${family}`
        rows.forEach((word, row) => {
            g.font = font
            const advance = [...word].map((c) => g.measureText(c).width / S)
            const em = width / Math.max(...rows.map((w) => [...w].reduce((s, c) => s + g.measureText(c).width / S, 0)))
            const deep = em * stretch
            let x = center + (-advance.reduce((a, b) => a + b, 0) * em) / 2
            const z = top + row * deep * 0.68
            ;[...word].forEach((letter, i) => {
                g.clearRect(0, 0, S, S)
                g.font = font
                g.textAlign = 'center'
                g.textBaseline = 'middle'
                // Soft edges become the berm. Only the shadow is on the canvas: Safari has no canvas blur.
                g.shadowColor = '#000'
                g.shadowBlur = 10
                g.shadowOffsetX = S * 2
                g.fillText(letter, S / 2 - S * 2, S / 2)
                texture.needsUpdate = true
                const cx = x + (advance[i] * em) / 2
                const h = em / 2
                const d = deep / 2
                this.push(this.glyphScene, [cx - h, z - d, cx + h, z - d, cx - h, z + d, cx + h, z + d], [-h * 0.8, h * 0.8, -h * 0.8, h * 0.8].map((v) => v * 0.9), [0, 1, 1, 1, 0, 0, 1, 0])
                this.flush()
                x += advance[i] * em
            })
        })
        texture.dispose()
    }

    clear() {
        for (const c of this.combMaterial.uniforms.uCraters.value) c.set(0, 0, 1, 0)
        const { renderer } = this
        const previous = renderer.getRenderTarget()
        const color = renderer.getClearColor(new THREE.Color())
        const alpha = renderer.getClearAlpha()
        renderer.setRenderTarget(this.target)
        renderer.setClearColor(0x000000, 0)
        renderer.clear(true, false, false)
        renderer.setClearColor(color, alpha)
        renderer.setRenderTarget(previous)
    }

    flush() {
        const batches = [this.combScene, this.dentScene, this.glyphScene].filter((b) => b.count)
        if (!batches.length) return
        const { renderer } = this
        const auto = renderer.autoClear
        renderer.autoClear = false
        renderer.setRenderTarget(this.target)
        for (const batch of batches) {
            batch.geo.setDrawRange(0, batch.count * 6)
            renderer.render(batch.scene, this.camera)
            batch.count = 0
        }
        renderer.setRenderTarget(null)
        renderer.autoClear = auto
    }
}
