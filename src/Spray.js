import * as THREE from 'three'
import { height } from './terrain.js'

const MAX = 4200

/** Thrown snow: soft lit points on the GPU, plus solid clumps that bounce and settle */
export class Spray {
    constructor(scene) {
        this.head = 0
        this.life = new Float32Array(MAX)
        this.span = new Float32Array(MAX).fill(1)
        this.vel = new Float32Array(MAX * 3)
        this.size = new Float32Array(MAX)
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage))
        this.heat = new Float32Array(MAX)
        geo.setAttribute('look', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage))
        this.material = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: { uScale: { value: 1 }, uLit: { value: new THREE.Color(1, 0.96, 0.9) }, uShade: { value: new THREE.Color(0.62, 0.77, 0.93) } },
            vertexShader: /* glsl */ `
                attribute vec3 look;
                varying float vHeat;
                uniform float uScale;
                varying float vAlpha;
                void main() {
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    gl_Position = projectionMatrix * mv;
                    gl_PointSize = look.x * uScale / -mv.z;
                    vAlpha = look.y;
                    vHeat = look.z;
                }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uLit;
                uniform vec3 uShade;
                varying float vAlpha;
                varying float vHeat;
                void main() {
                    vec2 p = gl_PointCoord * 2.0 - 1.0;
                    float d = dot(p, p);
                    if (d > 1.0) discard;
                    float up = clamp(0.5 - p.y * 0.6 - p.x * 0.35, 0.0, 1.0);
                    vec3 c = mix(uShade, uLit, up);
                    // Above 0 it burns: white, yellow, orange, then smoke
                    if (vHeat > 0.0) {
                        vec3 smoke = mix(vec3(0.05, 0.055, 0.07), vec3(0.24, 0.23, 0.24), up);
                        c = mix(smoke, vec3(1.0, 0.16, 0.01), smoothstep(0.42, 0.6, vHeat));
                        c = mix(c, vec3(1.0, 0.62, 0.06), smoothstep(0.62, 0.8, vHeat));
                        c = mix(c, vec3(1.0, 0.97, 0.8), smoothstep(0.84, 0.97, vHeat - d * 0.12));
                    }
                    float soft = vHeat > 0.0 ? 1.0 - smoothstep(0.35, 1.0, d) : (1.0 - d) * (1.0 - d);
                    gl_FragColor = vec4(c, vAlpha * soft);
                    #include <colorspace_fragment>
                }`,
        })
        this.points = new THREE.Points(geo, this.material)
        this.points.frustumCulled = false
        this.points.renderOrder = 3
        scene.add(this.points)
        this.geo = geo
    }

    emit(x, y, z, vx, vy, vz, size, life, heat = 0) {
        const i = this.head
        this.head = (i + 1) % MAX
        this.life[i] = this.span[i] = life
        this.size[i] = size
        this.heat[i] = heat
        this.vel.set([vx, vy, vz], i * 3)
        this.geo.attributes.position.setXYZ(i, x, y, z)
    }

    spark(x, y, z) {
        for (let i = 0; i < 2; i++) this.emit(x, y, z, (Math.random() - 0.5) * 5, 1 + Math.random() * 4, (Math.random() - 0.5) * 5, 0.2, 0.3, 1.4)
    }

    /** Fire in the middle, a skirt of snow thrown out along the ground, smoke that hangs */
    explosion(x, y, z, power = 1) {
        for (let i = 0; i < 130; i++) {
            const a = Math.random() * 6.28
            const up = Math.random()
            const k = (4 + Math.random() * 13) * power
            this.emit(x, y + 0.4, z, Math.cos(a) * k * (1 - up * 0.7), up * k * 1.35 + 3, Math.sin(a) * k * (1 - up * 0.7), (1 + Math.random() * 2.1) * power, 0.7 + Math.random() * 1.2, 1)
        }
        for (let i = 0; i < 200; i++) {
            const a = Math.random() * 6.28
            const k = (8 + Math.random() * 16) * power
            this.emit(x + Math.cos(a) * 1.5, y, z + Math.sin(a) * 1.5, Math.cos(a) * k, 3 + Math.random() * 13 * power, Math.sin(a) * k, 0.4 + Math.random() ** 2 * 2, 0.9 + Math.random() * 1.3)
        }
    }

    puff(x, y, z, amount, force = 4, size = 0.8) {
        for (let i = 0; i < amount * 2; i++) {
            const a = Math.random() * 6.28
            const r = Math.random()
            this.emit(x + Math.cos(a) * r * 0.6, y + Math.random() * 0.5, z + Math.sin(a) * r * 0.6, Math.cos(a) * force * r, force * (0.3 + Math.random() * 0.8), Math.sin(a) * force * r, size * (0.15 + Math.random() ** 2), 0.6 + Math.random() * 0.9)
        }
    }

    update(dt) {
        const { position, look } = this.geo.attributes
        const drag = Math.exp(-1.7 * dt)
        for (let i = 0; i < MAX; i++) {
            if (this.life[i] <= 0) continue
            this.life[i] -= dt
            const k = i * 3
            this.vel[k] *= drag
            this.vel[k + 1] = this.vel[k + 1] * drag - (this.heat[i] ? 1.5 : 7.5) * dt
            this.vel[k + 2] *= drag
            const x = position.getX(i) + this.vel[k] * dt
            const z = position.getZ(i) + this.vel[k + 2] * dt
            let y = position.getY(i) + this.vel[k + 1] * dt
            const floor = this.vel[k + 1] < 0 ? height(x, z) + 0.05 : -Infinity
            if (y < floor) {
                y = floor
                this.vel[k] *= 0.8
                this.vel[k + 2] *= 0.8
            }
            position.setXYZ(i, x, y, z)
            const t = Math.max(0, this.life[i] / this.span[i])
            look.setXYZ(i, this.size[i] * (1.7 - 0.9 * t), Math.min(1, t * 1.8) * Math.min(1, (1 - t) * 12) * (this.heat[i] ? 0.95 : 0.8), this.heat[i] * Math.max(0.01, t))
        }
        position.needsUpdate = look.needsUpdate = true
    }
}

/** Slow flakes around the camera. Vertex shader only. */
export class Flakes {
    constructor(scene, count) {
        const box = 46
        const seed = new Float32Array(count * 3)
        for (let i = 0; i < seed.length; i++) seed[i] = Math.random() * box
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(seed, 3))
        this.uniforms = { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uScale: { value: 1 }, uHeavy: { value: 0 } }
        const material = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms: this.uniforms,
            vertexShader: /* glsl */ `
                uniform float uTime, uScale, uHeavy;
                uniform vec3 uCenter;
                varying float vA;
                void main() {
                    float own = fract(position.x * 7.31 + position.y * 3.17);
                    vec3 p = position + vec3(uTime * 1.3 + sin(uTime * 0.7 + own * 20.0) * 0.5, -uTime * (1.1 + own + uHeavy * 0.0), uTime * 0.5 + cos(uTime * 0.6 + own * 30.0) * 0.4);
                    p = mod(p - uCenter, ${box.toFixed(1)}) - ${(box / 2).toFixed(1)} + uCenter;
                    vec4 mv = viewMatrix * vec4(p, 1.0);
                    gl_Position = projectionMatrix * mv;
                    gl_PointSize = clamp((0.035 + 0.05 * own) * (1.0 + uHeavy) * uScale / -mv.z, 1.0, 18.0);
                    float show = step(own * 0.999, 0.22 + uHeavy);
                    vA = show * smoothstep(1.0, 6.0, -mv.z) * smoothstep(${(box / 2).toFixed(1)}, ${(box / 3).toFixed(1)}, abs(p.y - uCenter.y)) * 0.85;
                }`,
            fragmentShader: /* glsl */ `
                varying float vA;
                void main() {
                    float d = length(gl_PointCoord - 0.5) * 2.0;
                    if (vA <= 0.0 || d > 1.0) discard;
                    gl_FragColor = vec4(1.0, 0.99, 0.97, vA * (1.0 - d * d));
                }`,
        })
        const points = new THREE.Points(geo, material)
        points.frustumCulled = false
        points.renderOrder = 4
        scene.add(points)
    }
}
