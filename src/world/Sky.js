import * as THREE from 'three'
import { globals } from '../core/materials.js'
import { PALETTE } from '../core/palette.js'

const S = PALETTE.sky

/**
 * Painted night sky. The island floats in the sky, so at the default camera
 * everything you see behind it is below the horizon: the moon, the big stars
 * and the warm violet-magenta glow all live there on purpose.
 */
export default class Sky {
    constructor(scene) {
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: globals.uTime,
                uZenith: { value: new THREE.Color(S.zenith) },
                uHorizon: { value: new THREE.Color(S.horizon) },
                uBelow: { value: new THREE.Color(S.below) },
                uGlow: { value: new THREE.Color(S.glow) },
                uMoonDir: { value: new THREE.Vector3(-0.565, -0.13, -0.815).normalize() },
                uMoonColor: { value: new THREE.Color(S.moon) },
                uCraterColor: { value: new THREE.Color(S.moonCrater) },
                uStarColor: { value: new THREE.Color(S.star) },
            },
            vertexShader: /* glsl */ `
                varying vec3 vDir;
                void main() {
                    vDir = position;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uTime;
                uniform vec3 uZenith;
                uniform vec3 uHorizon;
                uniform vec3 uBelow;
                uniform vec3 uGlow;
                uniform vec3 uMoonDir;
                uniform vec3 uMoonColor;
                uniform vec3 uCraterColor;
                uniform vec3 uStarColor;
                varying vec3 vDir;

                float hash13(vec3 p3) {
                    p3 = fract(p3 * 0.1031);
                    p3 += dot(p3, p3.zyx + 31.32);
                    return fract((p3.x + p3.y) * p3.z);
                }

                // Crisp mask from a signed distance, anti-aliased over one pixel
                float fill(float d) {
                    float w = min(fwidth(d), 0.02); // clamp: derivatives jump at cell borders
                    return 1.0 - smoothstep(-w, w, d);
                }

                // A few big, hand-drawn 4-point sparkles
                float bigStars(vec3 d) {
                    vec3 p = d * 6.0;
                    vec3 cell = floor(p);
                    float h = hash13(cell);
                    if (h < 0.86) return 0.0;
                    vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.3), hash13(cell + 7.7), hash13(cell + 3.1)) - 0.5) * 0.5;
                    vec3 o = p - c;
                    o -= d * dot(o, d);
                    vec3 t = normalize(cross(d, vec3(0.0, 1.0, 0.0)));
                    vec3 b = cross(t, d);
                    vec2 q = abs(vec2(dot(o, t), dot(o, b)));
                    float size = 0.07 + 0.06 * fract(h * 17.0);
                    float tw = 0.85 + 0.15 * sin(uTime * (0.4 + h) + h * 30.0);
                    // astroid: |x|^0.5 + |y|^0.5 = r^0.5 gives the curved 4-point shape
                    float s = sqrt(q.x) + sqrt(q.y) - sqrt(size * tw);
                    return fill(s);
                }

                float smallStars(vec3 d) {
                    vec3 p = d * 70.0;
                    vec3 cell = floor(p);
                    float h = hash13(cell);
                    if (h < 0.972) return 0.0;
                    vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.3), hash13(cell + 7.7), hash13(cell + 3.1)) - 0.5) * 0.6;
                    float tw = 0.7 + 0.3 * sin(uTime * (0.5 + h * 0.8) + h * 40.0);
                    return smoothstep(0.13, 0.07, length(p - c)) * tw;
                }

                void main() {
                    vec3 d = normalize(vDir);
                    float h = d.y;

                    // 3 stops in one saturated purple family: below -> horizon -> deep zenith
                    vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.6, h));
                    col = mix(col, uBelow, smoothstep(-0.02, -0.5, h));
                    // Warm violet-magenta glow, low behind the island (subtle, one soft band)
                    col = mix(col, uGlow, exp(-pow((h + 0.1) / 0.1, 2.0)) * 0.3);

                    float starMask = smoothstep(-0.6, -0.3, h);
                    col = mix(col, uStarColor, smallStars(d) * starMask * 0.8);
                    col = mix(col, uStarColor, bigStars(d) * starMask);

                    // Big, crisp, flat moon with two soft craters and a single tight halo
                    float md = dot(d, uMoonDir);
                    float ang = acos(clamp(md, -1.0, 1.0));
                    float R = 0.032;
                    col += uMoonColor * smoothstep(R * 1.9, R, ang) * 0.1;
                    vec3 moon = uMoonColor;
                    vec3 mt = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
                    vec3 mb = cross(mt, uMoonDir);
                    vec2 mq = vec2(dot(d, mt), dot(d, mb)) / R;
                    moon = mix(moon, uCraterColor, fill(length(mq - vec2(0.3, 0.25)) - 0.22));
                    moon = mix(moon, uCraterColor, fill(length(mq - vec2(-0.32, -0.2)) - 0.15));
                    moon = mix(moon, uCraterColor, fill(length(mq - vec2(0.05, -0.45)) - 0.1));
                    col = mix(col, moon, fill(ang - R));

                    gl_FragColor = vec4(col, 1.0);
                    #include <colorspace_fragment>
                }
            `,
            side: THREE.BackSide,
            depthWrite: false,
            depthTest: false,
            toneMapped: false,
        })

        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), this.material)
        this.mesh.renderOrder = -1000
        this.mesh.frustumCulled = false
        scene.add(this.mesh)
    }

    update(camera) {
        this.mesh.position.copy(camera.position)
    }
}
