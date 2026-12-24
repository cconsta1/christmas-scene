import * as THREE from 'three'
import { air } from './Day.js'

const NOISE = /* glsl */ `
    float hash31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
    float noise3(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
    }`

/** Sawn lake ice: deep colour in the middle, frost along the edges, light through the rims */
export function iceMaterial() {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.14, envMapIntensity: 1.4 })
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, air)
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vIn; varying float vOwn;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIn = position; vOwn = fract(float(gl_InstanceID) * 0.618);')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\nvarying vec3 vIn; varying float vOwn; uniform float uNight; uniform vec3 uSunlight; float gRim;\n${NOISE}`)
            .replace(
                '#include <color_fragment>',
                /* glsl */ `
                vec3 left = vec3(0.75, 0.39, 0.45) - abs(vIn);
                float edge = min(max(left.x, left.y), min(max(left.y, left.z), max(left.x, left.z)));
                float frost = 1.0 - smoothstep(0.0, 0.1, edge + 0.05 * noise3(vIn * 9.0 + vOwn * 40.0));
                // Two sets of cracks, seen at a slight depth
                vec3 deep = vIn * 2.3 + vOwn * 60.0;
                float crack = 1.0 - smoothstep(0.0, 0.035, abs(noise3(deep) - 0.5)) + 0.5 * (1.0 - smoothstep(0.0, 0.03, abs(noise3(deep * 2.1 + 7.0) - 0.5)));
                diffuseColor.rgb = mix(vec3(0.02, 0.24, 0.42), vec3(0.08, 0.52, 0.66), vIn.y + 0.5 + 0.25 * vOwn);
                diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.95, 1.0), clamp(frost + crack * 0.35, 0.0, 1.0));
                gRim = frost;`
            )
            .replace(
                '#include <opaque_fragment>',
                /* glsl */ `
                float glance = pow(1.0 - max(dot(normalize(vViewPosition), normal), 0.0), 2.5);
                outgoingLight += (vec3(0.05, 0.35, 0.45) + uSunlight * 0.25) * (glance * 0.7 + gRim * 0.12) * (1.0 - 0.45 * uNight);
                #include <opaque_fragment>`
            )
    }
    return material
}

/** Fireballs: a ball of noise that boils outward, breaks into rags and is gone */
export class Fire {
    constructor(scene, count = 16) {
        const geometry = new THREE.IcosahedronGeometry(1, 14)
        this.balls = Array.from({ length: count }, () => {
            const uniforms = { uAge: { value: 1 }, uSeed: { value: 0 } }
            const mesh = new THREE.Mesh(
                geometry,
                new THREE.ShaderMaterial({
                    uniforms,
                    side: THREE.DoubleSide,
                    vertexShader: /* glsl */ `
                        uniform float uAge, uSeed;
                        varying vec3 vAt;
                        varying float vBump;
                        ${NOISE}
                        void main() {
                            vAt = position;
                            float n = noise3(position * 2.2 + vec3(0.0, -uAge * 2.4, uSeed));
                            vBump = n;
                            vec3 p = position * (0.62 + 0.75 * n);
                            p.y += uAge * uAge * 0.55 * (0.5 + n);
                            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
                        }`,
                    fragmentShader: /* glsl */ `
                        uniform float uAge, uSeed;
                        varying vec3 vAt;
                        varying float vBump;
                        ${NOISE}
                        void main() {
                            vec3 p = vAt * 3.0 + vec3(0.0, -uAge * 3.4, uSeed);
                            float n = noise3(p) * 0.65 + noise3(p * 2.3 + 4.0) * 0.35;
                            float left = n - (uAge * 1.25 - 0.32);
                            if (left < 0.0) discard;
                            // White at the thick of it, out through yellow and orange to a dark crust at the torn edge
                            float heat = clamp(left * 1.25 + (vBump - 0.5) * 1.1 - uAge * 0.45, 0.0, 1.0);
                            vec3 c = mix(vec3(0.1, 0.008, 0.03), vec3(0.85, 0.05, 0.0), smoothstep(0.0, 0.2, heat));
                            c = mix(c, vec3(1.0, 0.3, 0.0), smoothstep(0.2, 0.5, heat));
                            c = mix(c, vec3(1.0, 0.72, 0.12), smoothstep(0.55, 0.8, heat));
                            c = mix(c, vec3(1.0, 0.97, 0.8), smoothstep(0.88, 1.0, heat));
                            gl_FragColor = vec4(c, 1.0);
                            #include <tonemapping_fragment>
                            #include <colorspace_fragment>
                        }`,
                })
            )
            mesh.visible = false
            mesh.frustumCulled = false
            scene.add(mesh)
            return { mesh, uniforms, age: 1, size: 1 }
        })
        this.next = 0
        // One drawn off to the side of the first frame, so the first bang does not wait for a compile
        this.balls[0].mesh.visible = true
        this.balls[0].mesh.scale.setScalar(0)
    }

    /** One big ball, and smaller ones that break out of it a moment later */
    blast(x, y, z, size) {
        this.burst(x, y, z, size)
        const from = Math.random() * 6.28
        for (let i = 0; i < 4; i++) {
            const a = from + i * 1.57
            const out = size * (0.55 + Math.random() * 0.25)
            this.burst(x + Math.cos(a) * out, y + size * (0.15 + Math.random() * 0.75), z + Math.sin(a) * out, size * (0.34 + Math.random() * 0.2), 0.07 + i * 0.05)
        }
    }

    burst(x, y, z, size, wait = 0) {
        const ball = this.balls[this.next++ % this.balls.length]
        ball.mesh.position.set(x, y, z)
        ball.mesh.rotation.y = Math.random() * 6.28
        ball.uniforms.uSeed.value = Math.random() * 50
        Object.assign(ball, { age: -wait, size })
        ball.mesh.visible = true
    }

    update(dt) {
        for (const ball of this.balls) {
            if (!ball.mesh.visible) continue
            ball.age += dt / 0.95
            if (ball.age >= 1) ball.mesh.visible = false
            ball.uniforms.uAge.value = Math.max(0, ball.age)
            ball.mesh.scale.setScalar(ball.age < 0 ? 0 : ball.size * (0.35 + 0.65 * (1 - Math.exp(-7 * ball.age))))
        }
    }

    /** Light thrown on the snow, for as long as there is any */
    get brightest() {
        let best = null
        for (const ball of this.balls) if (ball.mesh.visible && ball.age >= 0 && ball.age < 0.8 && (!best || ball.age < best.age)) best = ball
        return best
    }
}

/** Soft halos round lamps. Each is { p, size, color, day, night }: how bright by day and by night. */
export class Halos {
    constructor(scene, lamps) {
        this.lamps = lamps
        const geo = (this.geo = new THREE.BufferGeometry())
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lamps.length * 3), 3))
        geo.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(lamps.flatMap((l) => [l.color.r, l.color.g, l.color.b])), 3))
        geo.setAttribute('look', new THREE.BufferAttribute(new Float32Array(lamps.flatMap((l) => [l.size, l.day, l.night])), 3))
        this.uniforms = { uScale: { value: 1 }, ...air }
        const points = new THREE.Points(
            geo,
            new THREE.ShaderMaterial({
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                uniforms: this.uniforms,
                vertexShader: /* glsl */ `
                    attribute vec3 tint, look;
                    uniform float uScale, uNight;
                    varying vec3 vTint;
                    void main() {
                        vec4 mv = modelViewMatrix * vec4(position, 1.0);
                        mv.xyz *= 1.0 - 0.9 / length(mv.xyz); // in front of its own lamp
                        gl_Position = projectionMatrix * mv;
                        gl_PointSize = look.x * uScale / -mv.z;
                        vTint = tint * mix(look.y, look.z, uNight);
                    }`,
                fragmentShader: /* glsl */ `
                    varying vec3 vTint;
                    void main() {
                        float d = length(gl_PointCoord - 0.5) * 2.0;
                        if (d > 1.0) discard;
                        gl_FragColor = vec4(vTint * pow(1.0 - d, 2.6), 1.0);
                        #include <colorspace_fragment>
                    }`,
            })
        )
        points.frustumCulled = false
        points.renderOrder = 6
        scene.add(points)
    }

    update() {
        const { position } = this.geo.attributes
        this.lamps.forEach((l, i) => position.setXYZ(i, l.p.x, l.hidden ? -500 : l.p.y + (l.up ?? 0), l.p.z))
        position.needsUpdate = true
    }
}

/** A steady stream of soft puffs, all of it in the vertex shader: chimney smoke, or snow from a gun */
export class Plume {
    constructor(scene, { from, along, count, life, spread, size, grow, color, alpha, fall = 0 }) {
        const seed = new Float32Array(count * 3).map(() => Math.random())
        const geo = new THREE.BufferGeometry()
        geo.setAttribute('position', new THREE.BufferAttribute(seed, 3))
        this.uniforms = {
            ...air,
            uScale: { value: 1 },
            uForce: { value: 1 },
            uFrom: { value: from },
            uAlong: { value: along },
            uShape: { value: new THREE.Vector4(life, spread, size, grow) },
            uColor: { value: new THREE.Color(color) },
            uAlpha: { value: alpha },
            uFall: { value: fall },
        }
        const points = new THREE.Points(
            geo,
            new THREE.ShaderMaterial({
                transparent: true,
                depthWrite: false,
                uniforms: this.uniforms,
                vertexShader: /* glsl */ `
                    uniform float uTime, uScale, uForce, uAlpha, uFall;
                    uniform vec3 uFrom, uAlong;
                    uniform vec4 uShape;
                    varying float vA;
                    void main() {
                        float t = fract(uTime / uShape.x + position.x);
                        vec3 side = vec3(position.y - 0.5, position.z - 0.5, fract(position.x * 17.0) - 0.5);
                        float gone = t * uShape.x;
                        vec3 p = uFrom + uAlong * uForce * gone + side * uShape.y * t * uForce;
                        p.x += 0.9 * t * t * sin(uTime * 0.5 + position.y * 3.0) + t * gone * 0.35;
                        p.y -= uFall * gone * gone;
                        vec4 mv = viewMatrix * vec4(p, 1.0);
                        gl_Position = projectionMatrix * mv;
                        gl_PointSize = (uShape.z + uShape.w * t) * uScale / -mv.z;
                        vA = uAlpha * smoothstep(0.0, 0.08, t) * (1.0 - t) * (1.0 - t);
                    }`,
                fragmentShader: /* glsl */ `
                    uniform vec3 uColor, uSunlight;
                    uniform float uNight;
                    varying float vA;
                    void main() {
                        vec2 p = gl_PointCoord * 2.0 - 1.0;
                        float d = dot(p, p);
                        if (d > 1.0) discard;
                        vec3 lit = mix(vec3(0.42, 0.42, 0.85), uSunlight * 0.6 + 0.45, clamp(0.5 - p.x * 0.4 - p.y * 0.4, 0.0, 1.0));
                        gl_FragColor = vec4(uColor * lit * (1.0 - 0.62 * uNight * uNight), vA * (1.0 - d) * (1.0 - d));
                        #include <colorspace_fragment>
                    }`,
            })
        )
        points.frustumCulled = false
        points.renderOrder = 4
        scene.add(points)
    }
}
