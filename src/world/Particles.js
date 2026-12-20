import * as THREE from 'three'
import { globals } from '../core/materials.js'
import { rng } from '../core/utils.js'
import { PALETTE } from '../core/palette.js'

/** Shared by all point materials so sizes are in world units at any DPR */
export const pointUniforms = {
    uResY: { value: window.innerHeight },
}

const sizeGLSL = /* glsl */ `
    uniform float uResY;
    float worldPointSize(float size, vec4 mv) {
        return size * projectionMatrix[1][1] * uResY * 0.5 / -mv.z;
    }
`

/* ------------------------------------------------------------------ */
/* Halos: soft additive glows for bulbs, the star, lanterns            */
/* ------------------------------------------------------------------ */

const haloMaterialCache = new Map()

export function haloMaterial(intensity = 1) {
    if (haloMaterialCache.has(intensity)) return haloMaterialCache.get(intensity)
    const material = new THREE.ShaderMaterial({
        uniforms: {
            uTime: globals.uTime,
            uFlash: globals.uFlash,
            uFlashY: globals.uFlashY,
            uResY: pointUniforms.uResY,
            uIntensity: { value: intensity },
        },
        vertexShader: /* glsl */ `
            uniform float uTime;
            uniform float uFlash;
            uniform float uFlashY;
            ${sizeGLSL}
            attribute vec3 aColor;
            attribute float aSize;
            attribute float aPhase;
            varying vec3 vColor;
            varying float vAlpha;

            void main() {
                vec4 mv = modelViewMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * mv;
                float tw = aPhase < 0.0 ? 1.0 : 0.75 + 0.25 * sin(uTime * (0.6 + aPhase * 0.5) + aPhase * 6.2831);
                float d = (position.y - uFlashY) * 1.6;
                tw += uFlash * exp(-d * d) * 2.5;
                vAlpha = tw;
                vColor = aColor;
                gl_PointSize = worldPointSize(aSize * (0.85 + 0.15 * tw), mv);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uIntensity;
            varying vec3 vColor;
            varying float vAlpha;
            void main() {
                // Tight halo: a small hot core and a short falloff, no wide haze
                float d = length(gl_PointCoord - 0.5) * 2.0;
                float a = pow(max(1.0 - d, 0.0), 3.2) + smoothstep(0.28, 0.18, d) * 0.25;
                gl_FragColor = vec4(vColor * a * vAlpha * uIntensity, 1.0);
                #include <colorspace_fragment>
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    })
    haloMaterialCache.set(intensity, material)
    return material
}

/** Build a Points object of halos from [{ position, color, size, phase }] */
export function createHalos(list, intensity = 1) {
    const geometry = new THREE.BufferGeometry()
    const pos = new Float32Array(list.length * 3)
    const col = new Float32Array(list.length * 3)
    const size = new Float32Array(list.length)
    const phase = new Float32Array(list.length)
    const c = new THREE.Color()
    list.forEach((h, i) => {
        pos.set([h.position.x, h.position.y, h.position.z], i * 3)
        c.set(h.color)
        col.set([c.r, c.g, c.b], i * 3)
        size[i] = h.size
        phase[i] = h.phase ?? -1
    })
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geometry.setAttribute('aColor', new THREE.BufferAttribute(col, 3))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
    const points = new THREE.Points(geometry, haloMaterial(intensity))
    points.renderOrder = 10
    return points
}

/* ------------------------------------------------------------------ */
/* Ring: a soft expanding ring (the star's pulse), camera-facing quad  */
/* ------------------------------------------------------------------ */

export function createRing(color) {
    const material = new THREE.ShaderMaterial({
        uniforms: {
            uProgress: { value: 1 },
            uColor: { value: new THREE.Color(color) },
        },
        vertexShader: /* glsl */ `
            uniform float uProgress;
            varying vec2 vUv;
            void main() {
                vUv = position.xy;
                float k = 1.0 - pow(1.0 - uProgress, 3.0);
                vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
                mv.xy += position.xy * mix(0.5, 2.6, k);
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uProgress;
            uniform vec3 uColor;
            varying vec2 vUv;
            void main() {
                float d = length(vUv);
                float w = fwidth(d) * 1.5;
                float thick = mix(0.12, 0.03, uProgress);
                float ring = 1.0 - smoothstep(thick - w, thick + w, abs(d - 0.85));
                float a = ring * (1.0 - uProgress) * (1.0 - uProgress) * 0.7;
                gl_FragColor = vec4(uColor * a, 1.0);
                #include <colorspace_fragment>
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    mesh.frustumCulled = false
    mesh.renderOrder = 12
    mesh.visible = false
    return mesh
}

/* ------------------------------------------------------------------ */
/* Star rays: a faint, slowly turning sunburst (one additive quad)     */
/* ------------------------------------------------------------------ */

export function createRays(color, size = 2.6) {
    const material = new THREE.ShaderMaterial({
        uniforms: {
            uMotionTime: globals.uMotionTime,
            uColor: { value: new THREE.Color(color) },
            uStrength: { value: 0.06 },
        },
        vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
                vUv = position.xy;
                vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
                mv.xy += position.xy * ${size.toFixed(2)};
                gl_Position = projectionMatrix * mv;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uMotionTime;
            uniform vec3 uColor;
            uniform float uStrength;
            varying vec2 vUv;
            void main() {
                float r = length(vUv);
                float a = atan(vUv.y, vUv.x);
                // Two sets of soft rays turning slowly in opposite directions
                float rays = pow(0.5 + 0.5 * cos(a * 7.0 + uMotionTime * 0.12), 8.0)
                           + 0.7 * pow(0.5 + 0.5 * cos(a * 12.0 - uMotionTime * 0.08 + 1.3), 12.0);
                float fall = pow(smoothstep(1.0, 0.1, r), 2.0) * smoothstep(0.08, 0.24, r);
                gl_FragColor = vec4(uColor * rays * fall * uStrength, 1.0);
                #include <colorspace_fragment>
            }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    mesh.frustumCulled = false
    mesh.renderOrder = 9
    return mesh
}

/* ------------------------------------------------------------------ */
/* Streaks: a few wind-blown snow streaks, stretched along the wind    */
/* ------------------------------------------------------------------ */

export class Streaks {
    constructor(scene, count = 22) {
        const random = rng(11)
        const seeds = new Float32Array(count * 3)
        for (let i = 0; i < count; i++) seeds.set([random(), random(), random()], i * 3)
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uMotionTime: globals.uMotionTime,
                uWind: globals.uWind,
                uResY: pointUniforms.uResY,
                uColor: { value: new THREE.Color(PALETTE.snowflake) },
            },
            vertexShader: /* glsl */ `
                uniform float uMotionTime;
                uniform vec3 uWind;
                ${sizeGLSL}
                varying float vAlpha;
                varying vec2 vDir;
                const float SPAN = 22.0;
                void main() {
                    vec3 w = normalize(vec3(uWind.x, -0.12, uWind.y));
                    vec3 side = normalize(cross(w, vec3(0.0, 1.0, 0.0)));
                    float speed = 2.2 + position.z * 1.2;
                    float s = mod(uMotionTime * speed + position.x * SPAN, SPAN);
                    vec3 p = w * (s - SPAN * 0.5) + side * (position.y - 0.5) * 16.0;
                    p.y += 0.5 + position.z * 4.5;
                    vec4 mv = viewMatrix * vec4(p, 1.0);
                    gl_Position = projectionMatrix * mv;
                    // Screen-space direction of the wind at this point
                    vec4 ahead = projectionMatrix * viewMatrix * vec4(p + w, 1.0);
                    vDir = normalize(ahead.xy / ahead.w - gl_Position.xy / gl_Position.w + 1e-5);
                    gl_PointSize = min(worldPointSize(0.6, mv), 64.0);
                    // Fade in and out along the path; only visible when the wind blows
                    vAlpha = sin(3.14159 * s / SPAN) * smoothstep(0.6, 0.9, uWind.z) * 0.55;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                varying float vAlpha;
                varying vec2 vDir;
                void main() {
                    vec2 c = gl_PointCoord - 0.5;
                    c.y = -c.y;
                    vec2 q = vec2(dot(c, vDir), dot(c, vec2(-vDir.y, vDir.x)));
                    // A thin capsule, brighter at its head
                    float d = length(vec2(max(abs(q.x) - 0.36, 0.0), q.y)) - 0.03;
                    float a = (1.0 - smoothstep(-0.01, 0.01, d)) * smoothstep(-0.4, 0.3, q.x) * vAlpha;
                    if (a < 0.01) discard;
                    gl_FragColor = vec4(uColor, a);
                    #include <colorspace_fragment>
                }
            `,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
        })
        this.points = new THREE.Points(geometry, material)
        this.points.frustumCulled = false
        this.points.renderOrder = 21
        scene.add(this.points)
    }
}

/* ------------------------------------------------------------------ */
/* Snow: fully GPU-animated, zero CPU work per frame                   */
/* ------------------------------------------------------------------ */

export class Snow {
    /**
     * Three size tiers: many tiny flakes, some medium, a few big ones.
     * Far flakes fade back, and flakes inside the tree's volume fade out so
     * the tree and star stay clean.
     */
    constructor(scene, count = 900) {
        const random = rng(42)
        const seeds = new Float32Array(count * 3)
        const tiers = new Float32Array(count)
        for (let i = 0; i < count; i++) {
            seeds[i * 3] = random() * 2 - 1
            seeds[i * 3 + 1] = random()
            seeds[i * 3 + 2] = random() * 2 - 1
            const r = random()
            tiers[i] = r < 0.08 ? 2 : r < 0.35 ? 1 : 0
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
        geometry.setAttribute('aTier', new THREE.BufferAttribute(tiers, 1))

        const material = new THREE.ShaderMaterial({
            uniforms: {
                uMotionTime: globals.uMotionTime,
                uWind: globals.uWind,
                uResY: pointUniforms.uResY,
                uColor: { value: new THREE.Color(PALETTE.snowflake) },
            },
            vertexShader: /* glsl */ `
                uniform float uMotionTime;
                uniform vec3 uWind;
                ${sizeGLSL}
                attribute float aTier;
                varying float vAlpha;
                varying float vSize;
                varying float vSoft;
                const float HEIGHT = 17.0;

                void main() {
                    float jitter = fract(position.x * 91.7 + position.z * 37.3);
                    float speed = 0.18 + aTier * 0.07 + jitter * 0.06;
                    float y = mod(position.y * HEIGHT - uMotionTime * speed, HEIGHT) - 5.5;
                    float t = uMotionTime * (0.35 + aTier * 0.08) + position.y * 40.0;
                    vec3 p = vec3(position.x * 13.0, y, position.z * 13.0);
                    // Drift with the same wind that sways the pines (wrapped in the snow volume)
                    p.xz = mod(p.xz + uWind.xy * uMotionTime * (0.22 + aTier * 0.05) + 13.0, 26.0) - 13.0;
                    float sway = 0.12 + 0.1 * uWind.z;
                    p.x += sin(t) * sway;
                    p.z += cos(t * 0.8) * sway * 0.8;

                    vec4 mv = viewMatrix * vec4(p, 1.0);
                    gl_Position = projectionMatrix * mv;
                    float size = aTier > 1.5 ? 0.12 : aTier > 0.5 ? 0.075 : 0.045;
                    vSize = min(worldPointSize(size, mv), 30.0);
                    gl_PointSize = vSize;
                    vSoft = aTier > 1.5 ? 2.0 : 1.0; // edge width in pixels

                    // Keep the tree and star clear: fade flakes inside a cone around them
                    float coneR = mix(2.7, 0.9, clamp(y / 5.2, 0.0, 1.0));
                    float clear = y > -0.5 && y < 5.4 ? smoothstep(coneR, coneR + 0.6, length(p.xz)) : 1.0;

                    float depth = -mv.z;
                    float tierAlpha = aTier > 1.5 ? 0.85 : aTier > 0.5 ? 0.75 : 0.5;
                    vAlpha = tierAlpha * clear
                           * smoothstep(2.0, 6.0, depth)
                           * (1.0 - 0.55 * smoothstep(18.0, 32.0, depth))
                           * smoothstep(-5.5, -3.5, y)
                           * (1.0 - smoothstep(HEIGHT - 8.0, HEIGHT - 5.5, y));
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                varying float vAlpha;
                varying float vSize;
                varying float vSoft;
                void main() {
                    // Crisp round disc, anti-aliased over ~1px (2px for big flakes)
                    float d = length(gl_PointCoord - 0.5);
                    float edge = vSoft / max(vSize, 1.0);
                    float a = (1.0 - smoothstep(0.5 - edge, 0.5, d)) * vAlpha;
                    if (a < 0.01) discard;
                    gl_FragColor = vec4(uColor, a);
                    #include <colorspace_fragment>
                }
            `,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
        })

        this.points = new THREE.Points(geometry, material)
        this.points.frustumCulled = false
        this.points.renderOrder = 20
        scene.add(this.points)
    }
}

/* ------------------------------------------------------------------ */
/* Motes: a few warm, slow fireflies drifting around the tree          */
/* ------------------------------------------------------------------ */

export class Motes {
    constructor(scene, count = 22) {
        const random = rng(7)
        const pos = new Float32Array(count * 3)
        const phase = new Float32Array(count)
        for (let i = 0; i < count; i++) {
            const a = random() * Math.PI * 2
            const r = 2.3 + random() * 1.9
            pos.set([Math.cos(a) * r, 0.4 + random() * 3.2, Math.sin(a) * r], i * 3)
            phase[i] = random()
        }
        const geometry = new THREE.BufferGeometry()
        geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
        geometry.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))

        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: globals.uTime,
                uMotionTime: globals.uMotionTime,
                uResY: pointUniforms.uResY,
                uColor: { value: new THREE.Color(PALETTE.mote) },
            },
            vertexShader: /* glsl */ `
                uniform float uTime;
                uniform float uMotionTime;
                ${sizeGLSL}
                attribute float aPhase;
                varying float vAlpha;
                void main() {
                    float t = uMotionTime * 0.22 + aPhase * 50.0;
                    vec3 p = position + vec3(sin(t * 0.8) * 0.4, sin(t * 1.1) * 0.25, cos(t * 0.7) * 0.4);
                    vec4 mv = modelViewMatrix * vec4(p, 1.0);
                    gl_Position = projectionMatrix * mv;
                    vAlpha = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(uTime * 0.7 + aPhase * 30.0), 2.0);
                    gl_PointSize = worldPointSize(0.15, mv);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uColor;
                varying float vAlpha;
                void main() {
                    float d = length(gl_PointCoord - 0.5) * 2.0;
                    float a = (pow(max(1.0 - d, 0.0), 3.0) * 0.7 + smoothstep(0.3, 0.2, d) * 0.5) * vAlpha;
                    gl_FragColor = vec4(uColor * a, 1.0);
                    #include <colorspace_fragment>
                }
            `,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
        })

        this.points = new THREE.Points(geometry, material)
        this.points.renderOrder = 15
        scene.add(this.points)
    }
}

/* ------------------------------------------------------------------ */
/* Bursts: pooled particles for click feedback (sparkles & snow puffs) */
/* ------------------------------------------------------------------ */

export class Bursts {
    constructor(scene, { count = 256, additive = true, gravity = 4, drag = 1.6, shape = 'sparkle' } = {}) {
        this.count = count
        this.gravity = gravity
        this.drag = drag
        this.cursor = 0
        this.alive = 0
        this.pos = new Float32Array(count * 3)
        this.vel = new Float32Array(count * 3)
        this.life = new Float32Array(count)
        this.maxLife = new Float32Array(count).fill(1)
        this.baseSize = new Float32Array(count)
        this.size = new Float32Array(count)
        this.col = new Float32Array(count * 3)

        const geometry = new THREE.BufferGeometry()
        this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)
        this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage)
        this.colAttr = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage)
        geometry.setAttribute('position', this.posAttr)
        geometry.setAttribute('aSize', this.sizeAttr)
        geometry.setAttribute('aColor', this.colAttr)

        const shapeGLSL =
            shape === 'sparkle'
                ? /* glsl */ `
                vec2 c = gl_PointCoord - 0.5;
                float d = length(c);
                float core = smoothstep(0.22, 0.0, d);
                float rays = max(smoothstep(0.07, 0.0, abs(c.x)), smoothstep(0.07, 0.0, abs(c.y))) * smoothstep(0.5, 0.0, d);
                float a = max(core, rays);
                gl_FragColor = vec4(vColor * a * 1.6, 1.0);`
                : /* glsl */ `
                float d = length(gl_PointCoord - 0.5);
                float a = smoothstep(0.5, 0.38, d); // crisp little flakes, not blurry blobs
                if (a < 0.01) discard;
                gl_FragColor = vec4(vColor, a * 0.95);`

        const material = new THREE.ShaderMaterial({
            uniforms: { uResY: pointUniforms.uResY },
            vertexShader: /* glsl */ `
                ${sizeGLSL}
                attribute float aSize;
                attribute vec3 aColor;
                varying vec3 vColor;
                void main() {
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    gl_Position = projectionMatrix * mv;
                    gl_PointSize = worldPointSize(aSize, mv);
                    vColor = aColor;
                }
            `,
            fragmentShader: /* glsl */ `
                varying vec3 vColor;
                void main() {
                    ${shapeGLSL}
                    #include <colorspace_fragment>
                }
            `,
            transparent: true,
            depthWrite: false,
            blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
            toneMapped: false,
        })

        this.points = new THREE.Points(geometry, material)
        this.points.frustumCulled = false
        this.points.renderOrder = 30
        scene.add(this.points)
    }

    emit(origin, { colors = ['#ffffff'], amount = 24, speed = 3, up = 2.5, size = 0.18, life = 1.1, spread = 0.2 } = {}) {
        const c = new THREE.Color()
        for (let k = 0; k < amount; k++) {
            const i = this.cursor
            this.cursor = (this.cursor + 1) % this.count
            const a = Math.random() * Math.PI * 2
            const u = Math.random() * 2 - 1
            const s = Math.sqrt(1 - u * u)
            const v = speed * (0.4 + Math.random() * 0.6)
            this.pos[i * 3] = origin.x + (Math.random() - 0.5) * spread
            this.pos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * spread
            this.pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * spread
            this.vel[i * 3] = Math.cos(a) * s * v
            this.vel[i * 3 + 1] = Math.abs(u) * v * 0.6 + up * (0.6 + Math.random() * 0.4)
            this.vel[i * 3 + 2] = Math.sin(a) * s * v
            this.maxLife[i] = life * (0.6 + Math.random() * 0.6)
            this.life[i] = this.maxLife[i]
            this.baseSize[i] = size * (0.6 + Math.random() * 0.8)
            c.set(colors[Math.floor(Math.random() * colors.length)])
            this.col[i * 3] = c.r
            this.col[i * 3 + 1] = c.g
            this.col[i * 3 + 2] = c.b
        }
        this.alive = this.count
        this.colAttr.needsUpdate = true
    }

    update(dt) {
        if (!this.alive) return
        let alive = 0
        const damp = Math.exp(-this.drag * dt)
        for (let i = 0; i < this.count; i++) {
            if (this.life[i] <= 0) {
                this.size[i] = 0
                continue
            }
            alive++
            this.life[i] -= dt
            this.vel[i * 3] *= damp
            this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * damp - this.gravity * dt
            this.vel[i * 3 + 2] *= damp
            this.pos[i * 3] += this.vel[i * 3] * dt
            this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt
            this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt
            const t = Math.max(this.life[i] / this.maxLife[i], 0)
            this.size[i] = this.baseSize[i] * Math.sin(Math.min(t * 3.0, 1) * Math.PI * 0.5) * (0.5 + 0.5 * t)
        }
        this.alive = alive
        this.posAttr.needsUpdate = true
        this.sizeAttr.needsUpdate = true
    }
}
