import * as THREE from 'three'
import { air } from './Day.js'
import { height } from './terrain.js'

const BRIGHT = [0xff2a18, 0xffb000, 0xffffff, 0x19c8e6, 0xff3f8e].map((h) => new THREE.Color(h))
const PAPER = [0xe0140a, 0xffb200, 0xffffff, 0x0f9fd0, 0xf0388a, 0x17a05a].map((h) => new THREE.Color(h))
const GOLD = new THREE.Color(0xffa21a)
const pick = (list) => list[Math.floor(Math.random() * list.length)]

/** A quad drawn many times. Each copy is written once, when it is thrown, and flies in the vertex shader. */
class Thrown {
    constructor(scene, max, sizes, material) {
        this.max = max
        this.head = 0
        this.clock = 0
        this.until = 0.5 // drawn from the first frame, so the first bang does not wait for a compile
        this.uniforms = material.uniforms
        this.geo = new THREE.InstancedBufferGeometry()
        this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
        this.geo.setIndex([0, 1, 2, 0, 2, 3])
        this.geo.instanceCount = max
        for (const [name, size] of Object.entries(sizes)) this.geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage))
        this.mesh = new THREE.Mesh(this.geo, material)
        this.mesh.frustumCulled = false
        scene.add(this.mesh)
    }

    write(values, life) {
        const i = this.head
        this.head = (i + 1) % this.max
        for (const name in values) {
            const attribute = this.geo.attributes[name]
            attribute.array.set(values[name], i * attribute.itemSize)
            attribute.needsUpdate = true
        }
        this.until = Math.max(this.until, this.clock + life)
    }

    update(dt) {
        this.clock += dt
        this.uniforms.uClock.value = this.clock
        this.mesh.visible = this.clock < this.until
    }
}

/** Paper: thrown hard, stopped by the air, then it flutters down and lies on the snow for a while */
export class Confetti extends Thrown {
    constructor(scene, sun, max) {
        super(scene, max, { from: 4, vel: 3, tint: 3, own: 2 }, new THREE.ShaderMaterial({
            side: THREE.DoubleSide,
            uniforms: { uClock: { value: 0 }, uSun: { value: sun }, uNight: air.uNight },
            vertexShader: /* glsl */ `
                attribute vec4 from;
                attribute vec3 vel, tint;
                attribute vec2 own; // seed, and the moment it lands
                uniform float uClock;
                uniform vec3 uSun;
                varying vec3 vTint;
                varying float vLit;
                mat3 turn(vec3 a, float r) {
                    float s = sin(r), c = cos(r), o = 1.0 - c;
                    return mat3(o*a.x*a.x+c, o*a.x*a.y+a.z*s, o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s, o*a.y*a.y+c, o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s, o*a.y*a.z-a.x*s, o*a.z*a.z+c);
                }
                void main() {
                    float age = uClock - from.w;
                    float life = 9.0 + own.x * 4.0;
                    float t = clamp(age, 0.0, own.y);
                    float sink = 2.0 + 1.8 * own.x;
                    float gone = (1.0 - exp(-2.2 * t)) / 2.2;
                    vec3 p = from.xyz + vel * gone;
                    p.y += sink * (gone - t);
                    p.xz += 0.5 * smoothstep(0.3, 1.6, t) * vec2(sin(t * (2.0 + own.x * 3.0) + own.x * 40.0), cos(t * (1.6 + own.x * 2.0) + own.x * 70.0));
                    vec3 axis = normalize(vec3(sin(own.x * 91.0), 0.35, cos(own.x * 57.0)));
                    float size = step(0.0, age) * (1.0 - smoothstep(life - 1.4, life, age)) * (0.75 + 0.5 * own.x);
                    vec3 leaf = vec3(position.x * 0.17, 0.0, (position.y - 0.5) * 0.24) * size;
                    float flat_ = smoothstep(own.y - 0.12, own.y, age);
                    mat3 tumble = turn(axis, t * (5.0 + 9.0 * own.x) + own.x * 30.0);
                    mat3 lie = turn(vec3(0.0, 1.0, 0.0), own.x * 60.0);
                    vec3 n = normalize(mix(tumble * vec3(0.0, 1.0, 0.0), vec3(0.0, 1.0, 0.0), flat_));
                    float sun = abs(dot(n, uSun));
                    vLit = 0.42 + 0.62 * sun + 1.6 * pow(sun, 24.0) * (1.0 - flat_);
                    vTint = tint;
                    gl_Position = projectionMatrix * viewMatrix * vec4(p + mix(tumble * leaf, lie * leaf, flat_), 1.0);
                }`,
            fragmentShader: /* glsl */ `
                uniform float uNight;
                varying vec3 vTint;
                varying float vLit;
                void main() {
                    gl_FragColor = vec4(vTint * vLit * mix(1.25, 0.8, uNight), 1.0);
                    #include <tonemapping_fragment>
                    #include <colorspace_fragment>
                }`,
        }))
    }

    burst(x, y, z, count, force) {
        for (let i = 0; i < count; i++) {
            const a = Math.random() * 6.283
            const up = 0.25 + 0.75 * Math.random()
            const k = force * (0.35 + 0.65 * Math.sqrt(Math.random()))
            const out = Math.sqrt(1 - up * up) * k
            const vx = Math.cos(a) * out
            const vy = up * k * 1.1
            const vz = Math.sin(a) * out
            const own = Math.random()
            const sink = 2 + 1.8 * own
            const floor = height(x + vx / 2.2, z + vz / 2.2) + 0.07
            const lands = Math.max(0.3, (y - floor + (vy + sink) / 2.2) / sink)
            const c = pick(PAPER)
            this.write({ from: [x, y, z, this.clock], vel: [vx, vy, vz], tint: [c.r, c.g, c.b], own: [own, lands] }, 13)
        }
    }
}

const DRAG = 1.5

/** Sparks drawn as the streak they leave, comets that burst, and rockets */
export class Fireworks extends Thrown {
    constructor(scene, max) {
        super(scene, max, { from: 4, vel: 4, tint: 3, look: 3 }, new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            // Part paint, part light: it reads on bright snow and glows at night
            blending: THREE.CustomBlending,
            blendSrc: THREE.OneFactor,
            blendDst: THREE.OneMinusSrcAlphaFactor,
            uniforms: { uClock: { value: 0 } },
            vertexShader: /* glsl */ `
                attribute vec4 from, vel; // when, and how heavy
                attribute vec3 tint, look; // life, width, seconds of tail
                uniform float uClock;
                varying vec3 vTint;
                varying vec2 vAt;
                varying float vA;
                vec3 at(float t) {
                    float gone = (1.0 - exp(-${DRAG.toFixed(1)} * t)) / ${DRAG.toFixed(1)};
                    return from.xyz + vel.xyz * gone - vec3(0.0, vel.w * (t - gone) / ${DRAG.toFixed(1)}, 0.0);
                }
                void main() {
                    float t = uClock - from.w;
                    vTint = tint;
                    vAt = position.xy;
                    vA = 0.0;
                    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
                    if (t < 0.0 || t > look.x) return;
                    float left = 1.0 - t / look.x;
                    vec3 head = (viewMatrix * vec4(at(t), 1.0)).xyz;
                    vec3 tail = (viewMatrix * vec4(at(max(0.0, t - look.z)), 1.0)).xyz;
                    vec3 along = head - tail;
                    along = length(along) > 0.01 ? along : vec3(0.0, 0.01, 0.0);
                    float wide = look.y * (0.35 + 0.65 * left);
                    vec3 side = normalize(cross(along, head));
                    head += normalize(along) * wide;
                    // Embers wink as they die
                    float wink = left < 0.45 ? step(0.35, fract(sin(floor(uClock * 22.0) * 12.9 + from.x * 78.2 + vel.x * 37.7) * 43758.5)) : 1.0;
                    vA = min(1.0, left * 2.6) * wink;
                    gl_Position = projectionMatrix * vec4(mix(tail, head, position.y) + side * position.x * wide * (0.3 + 0.7 * position.y), 1.0);
                }`,
            fragmentShader: /* glsl */ `
                varying vec3 vTint;
                varying vec2 vAt;
                varying float vA;
                void main() {
                    float across = 1.0 - vAt.x * vAt.x;
                    float a = vA * across * smoothstep(0.0, 0.75, vAt.y) * (1.0 - smoothstep(0.93, 1.0, vAt.y));
                    if (a < 0.01) discard;
                    vec3 c = mix(vTint, vec3(1.0, 0.98, 0.9), 0.85 * smoothstep(0.55, 1.0, across * vAt.y));
                    gl_FragColor = linearToOutputTexel(vec4(c, 1.0));
                    gl_FragColor = vec4(gl_FragColor.rgb * a, a * 0.6);
                }`,
        }))
        this.mesh.renderOrder = 5
        this.many = max / 6000
        this.shells = []
        this.quiet = 0
    }

    spark(x, y, z, vx, vy, vz, tint, { life, width, tail, weight = 5 }) {
        this.write({ from: [x, y, z, this.clock], vel: [vx, vy, vz, weight], tint: [tint.r, tint.g, tint.b], look: [life, width, tail] }, life)
    }

    burst(x, y, z, tint, count, speed, { other = tint, life = 1.3, width = 0.2, tail = 0.14, weight = 5, flat = 0 } = {}) {
        count = Math.round(count * this.many)
        const spin = Math.random() * 6.28
        for (let i = 0; i < count; i++) {
            const c = (1 - (2 * (i + 0.5)) / count) * (1 - flat)
            const a = i * 2.39996 + spin
            const s = Math.sqrt(1 - c * c)
            const inner = i % 3 === 0
            const k = speed * (inner ? 0.55 : 1) * (0.9 + Math.random() * 0.2)
            this.spark(x, y, z, Math.cos(a) * s * k, c * k, Math.sin(a) * s * k, inner ? other : tint, { life: life * (0.75 + Math.random() * 0.5), width, tail, weight })
        }
    }

    /** Something that flies and then bursts */
    shell(x, y, z, vx, vy, vz, t, tint, kind, wait = 0) {
        this.shells.push({ x, y, z, vx, vy, vz, t, tint, kind, wait, flying: false })
    }

    /** Burning bits thrown out of a blast, each with a small burst of its own */
    comets(x, y, z, count) {
        const from = Math.random() * 6.28
        for (let i = 0; i < count; i++) {
            const a = from + (i / count) * 6.28 + Math.random() * 0.5
            const k = 13 + Math.random() * 9
            this.shell(x, y, z, Math.cos(a) * k, 19 + Math.random() * 12, Math.sin(a) * k, 0.6 + Math.random() * 0.5, pick(BRIGHT), 'crackle')
        }
    }

    launch(x, y, z, count = 18) {
        for (let i = 0; i < count; i++) {
            const last = i > count - 4
            const a = Math.random() * 6.28
            const k = last ? 3 : 9
            this.shell(x, y, z, Math.cos(a) * k, 34 + Math.random() * 10, Math.sin(a) * k, 0.8 + Math.random() * 0.35, last ? GOLD : pick(BRIGHT), last ? 'willow' : i % 4 === 2 ? 'ring' : 'ball', i * 0.24 + Math.random() * 0.12 + (last ? 0.5 : 0))
        }
    }

    update(dt, audio) {
        super.update(dt)
        this.quiet -= dt
        this.shells = this.shells.filter((b) => {
            if ((b.wait -= dt) > 0) return true
            const crackle = b.kind === 'crackle'
            const weight = crackle ? 16 : 9
            if (!b.flying) {
                b.flying = true
                b.age = 0
                this.spark(b.x, b.y, b.z, b.vx, b.vy, b.vz, crackle ? GOLD : b.tint, { life: b.t * 1.05, width: crackle ? 0.34 : 0.26, tail: 0.34, weight })
                if (!crackle) audio.whistle()
            }
            if ((b.age += dt) < b.t) return true
            const gone = (1 - Math.exp(-DRAG * b.t)) / DRAG
            const x = b.x + b.vx * gone
            const y = b.y + b.vy * gone - (weight * (b.t - gone)) / DRAG
            const z = b.z + b.vz * gone
            if (crackle) this.burst(x, y, z, b.tint, 46, 11, { other: GOLD, life: 0.75, width: 0.15 })
            else if (b.kind === 'willow') this.burst(x, y, z, GOLD, 300, 17, { other: BRIGHT[2], life: 2.6, width: 0.2, tail: 0.34, weight: 7 })
            else if (b.kind === 'ring') {
                this.burst(x, y, z, b.tint, 90, 19, { flat: 0.94, life: 1.3 })
                this.burst(x, y, z, pick(BRIGHT), 60, 8, { life: 1.1 })
            } else this.burst(x, y, z, b.tint, 210, 17, { other: pick(BRIGHT), life: 1.6 })
            if (this.quiet <= 0) {
                this.quiet = 0.07
                audio.pop()
            }
            return false
        })
    }
}

/** The front of a blast: a shell of squeezed air, gone in a third of a second */
export class Shock {
    constructor(scene, count = 5) {
        const geometry = new THREE.IcosahedronGeometry(1, 8)
        this.next = 0
        this.shells = Array.from({ length: count }, (_, i) => {
            const uniforms = { uAge: { value: 1 } }
            const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                uniforms,
                vertexShader: /* glsl */ `
                    varying float vRim;
                    void main() {
                        vec4 mv = modelViewMatrix * vec4(position, 1.0);
                        vRim = 1.0 - abs(dot(normalize(normalMatrix * position), normalize(mv.xyz)));
                        gl_Position = projectionMatrix * mv;
                    }`,
                fragmentShader: /* glsl */ `
                    uniform float uAge;
                    varying float vRim;
                    void main() {
                        gl_FragColor = vec4(1.0, 0.86, 0.66, pow(vRim, 5.0) * (1.0 - uAge) * (1.0 - uAge) * 0.5);
                    }`,
            }))
            mesh.renderOrder = 4
            mesh.scale.setScalar(0)
            mesh.frustumCulled = false
            mesh.visible = i === 0
            scene.add(mesh)
            return { mesh, uniforms, age: 1, size: 1 }
        })
    }

    burst(x, y, z, size) {
        const shell = this.shells[this.next++ % this.shells.length]
        shell.mesh.position.set(x, y, z)
        shell.mesh.visible = true
        Object.assign(shell, { age: 0, size })
    }

    update(dt) {
        for (const shell of this.shells) {
            if (!shell.mesh.visible) continue
            shell.age = Math.min(1, shell.age + dt / 0.3)
            shell.uniforms.uAge.value = shell.age
            shell.mesh.scale.setScalar(shell.size * (1 - (1 - shell.age) ** 2.4))
            if (shell.age === 1) shell.mesh.visible = false
        }
    }
}
