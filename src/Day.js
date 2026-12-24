import * as THREE from 'three'
import { smoothstep } from './motion.js'

/** Uniforms any shader can share */
export const air = {
    uTime: { value: 0 },
    uNight: { value: 0 }, // 0 by day, 1 with the lamps lit
    uSunlight: { value: new THREE.Color() },
}

const c = (r, g, b) => new THREE.Color(r, g, b)

// Four skies, in the order they come round. Seconds each one holds, then drifts to the next.
const SKIES = [
    { hold: 60, zenith: c(0.1, 0.16, 0.5), haze: c(0.78, 0.36, 0.42), horizon: c(1.15, 0.5, 0.16), sun: c(1, 0.5, 0.2), power: 6.6, above: c(0.36, 0.36, 1), below: c(0.85, 0.42, 0.55), fill: 1.15, fog: c(0.62, 0.34, 0.46), env: 0.42, night: 0.45 },
    { hold: 50, zenith: c(0.006, 0.016, 0.075), haze: c(0.03, 0.09, 0.27), horizon: c(0.06, 0.2, 0.4), sun: c(0.38, 0.58, 1), power: 2.1, above: c(0.12, 0.22, 0.78), below: c(0.1, 0.16, 0.4), fill: 1.1, fog: c(0.035, 0.085, 0.25), env: 0.16, night: 1 },
    { hold: 30, zenith: c(0.14, 0.27, 0.62), haze: c(0.92, 0.5, 0.58), horizon: c(1.1, 0.72, 0.42), sun: c(1, 0.62, 0.42), power: 5.4, above: c(0.4, 0.46, 1), below: c(0.8, 0.5, 0.6), fill: 1, fog: c(0.72, 0.46, 0.58), env: 0.5, night: 0.25 },
    { hold: 60, zenith: c(0.03, 0.24, 0.72), haze: c(0.4, 0.72, 0.98), horizon: c(0.95, 0.93, 0.8), sun: c(1, 0.83, 0.56), power: 5.4, above: c(0.36, 0.6, 1), below: c(0.7, 0.8, 0.95), fill: 0.85, fog: c(0.42, 0.68, 0.94), env: 0.7, night: 0 },
]
const DRIFT = 26

/** The hour of the day: one low sun, or moon, and the colour of everything it touches */
export default class Day {
    constructor(scene, { sun, hemisphere, direction }) {
        Object.assign(this, { scene, sun, hemisphere })
        this.clock = 0
        this.now = Object.fromEntries(Object.entries(SKIES[0]).map(([k, value]) => [k, value.isColor ? value.clone() : value]))
        this.uniforms = {
            ...air,
            uSun: { value: direction },
            uZenith: { value: this.now.zenith },
            uHaze: { value: this.now.haze },
            uHorizon: { value: this.now.horizon },
            uDisc: { value: this.now.sun },
        }
        scene.fog = new THREE.Fog(0xffffff, 70, 620)
        this.sky = new THREE.Mesh(
            new THREE.SphereGeometry(600, 32, 24),
            new THREE.ShaderMaterial({
                side: THREE.BackSide,
                depthWrite: false,
                uniforms: this.uniforms,
                vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
                fragmentShader: /* glsl */ `
                    uniform vec3 uSun, uZenith, uHaze, uHorizon, uDisc;
                    uniform float uNight, uTime;
                    varying vec3 vDir;
                    float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
                    void main() {
                        vec3 d = normalize(vDir);
                        float h = d.y;
                        vec3 c = mix(uHaze, uZenith, smoothstep(-0.03, 0.5, h));
                        float toward = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
                        c = mix(c, uHorizon, exp(-abs(h) * 7.0) * (0.35 + 0.65 * toward * toward));
                        float s = max(dot(d, uSun), 0.0);
                        c += uDisc * (0.4 * pow(s, 20.0) * (1.0 - 0.7 * uNight) + 5.0 * smoothstep(0.9992, 0.9996, s));
                        float dark = smoothstep(0.6, 1.0, uNight);
                        if (dark > 0.0 && h > 0.0) {
                            // Stars, each with its own flicker
                            vec3 cell = floor(d * 150.0);
                            float star = hash(cell);
                            float at = length(fract(d * 150.0) - 0.5);
                            c += dark * smoothstep(0.02, 0.2, h) * step(0.993, star) * smoothstep(0.42, 0.0, at) * (0.7 + 0.5 * sin(uTime * 2.0 + star * 900.0)) * 1.4;
                            // Northern lights: a curtain that folds
                            float a = d.x / (0.35 + h);
                            float fold = 0.19 + 0.1 * sin(a * 2.1 + uTime * 0.11) + 0.05 * sin(a * 5.3 - uTime * 0.17);
                            float ray = 0.65 + 0.35 * sin(a * 34.0 + 3.0 * sin(a * 7.0 + uTime * 0.3));
                            float veil = smoothstep(fold - 0.07, fold, h) * exp(-max(h - fold, 0.0) * 9.0) * ray * smoothstep(0.3, -0.5, d.z);
                            c += dark * veil * mix(vec3(0.03, 0.75, 0.42), vec3(0.2, 0.25, 0.9), smoothstep(fold, fold + 0.22, h)) * 0.75;
                        }
                        gl_FragColor = vec4(c, 1.0);
                        #include <tonemapping_fragment>
                        #include <colorspace_fragment>
                    }`,
            })
        )
        this.sky.frustumCulled = false
        scene.add(this.sky)
        this.length = SKIES.reduce((sum, s) => sum + s.hold + DRIFT, 0)
        this.apply()
    }

    apply() {
        let t = this.clock % this.length
        let i = 0
        while (t > SKIES[i].hold + DRIFT) t -= SKIES[i++].hold + DRIFT
        const from = SKIES[i]
        const to = SKIES[(i + 1) % SKIES.length]
        const k = smoothstep(from.hold, from.hold + DRIFT, t)
        const { now, scene, sun, hemisphere } = this
        for (const key of Object.keys(now)) {
            if (now[key].isColor) now[key].lerpColors(from[key], to[key], k)
            else now[key] = from[key] + (to[key] - from[key]) * k
        }
        sun.color.copy(now.sun)
        sun.intensity = now.power
        hemisphere.color.copy(now.above)
        hemisphere.groundColor.copy(now.below)
        hemisphere.intensity = now.fill
        scene.fog.color.copy(now.fog)
        scene.environmentIntensity = now.env
        air.uNight.value = now.night
        air.uSunlight.value.copy(now.sun)
    }

    /** `running` is false on the start screen, where it stays golden */
    update(dt, time, running) {
        air.uTime.value = time
        if (!running) return
        this.clock += dt
        this.apply()
    }
}
