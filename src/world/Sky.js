import * as THREE from 'three'
import { globals } from '../core/materials.js'

/** Painterly night sky: gradient, warm horizon, twinkling stars and a soft moon */
export default class Sky {
    constructor(scene) {
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: globals.uTime,
                uZenith: { value: new THREE.Color('#0c0f2e') },
                uMid: { value: new THREE.Color('#2a2560') },
                uHorizon: { value: new THREE.Color('#5a3f78') },
                uHorizonGlow: { value: new THREE.Color('#d98a9a') },
                uBelow: { value: new THREE.Color('#171233') },
                uMoonDir: { value: new THREE.Vector3(-0.5, 0.2, -0.84).normalize() },
                uMoonColor: { value: new THREE.Color('#fff2d2') },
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
                uniform vec3 uMid;
                uniform vec3 uHorizon;
                uniform vec3 uHorizonGlow;
                uniform vec3 uBelow;
                uniform vec3 uMoonDir;
                uniform vec3 uMoonColor;
                varying vec3 vDir;

                float hash13(vec3 p3) {
                    p3 = fract(p3 * 0.1031);
                    p3 += dot(p3, p3.zyx + 31.32);
                    return fract((p3.x + p3.y) * p3.z);
                }

                float starLayer(vec3 d, float scale, float density) {
                    vec3 p = d * scale;
                    vec3 cell = floor(p);
                    float h = hash13(cell);
                    if (h < density) return 0.0;
                    vec3 c = cell + 0.5 + (vec3(hash13(cell + 1.3), hash13(cell + 7.7), hash13(cell + 3.1)) - 0.5) * 0.6;
                    float dist = length(p - c);
                    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 3.0) + h * 40.0);
                    return smoothstep(0.16, 0.0, dist) * tw;
                }

                void main() {
                    vec3 d = normalize(vDir);
                    float h = d.y;

                    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
                    col = mix(col, uZenith, smoothstep(0.2, 0.85, h));
                    col += uHorizonGlow * exp(-abs(h - 0.02) * 10.0) * 0.35;
                    col = mix(col, uBelow, smoothstep(0.0, -0.4, h));

                    // Stars, fading out near the horizon
                    float stars = starLayer(d, 70.0, 0.93) + starLayer(d, 140.0, 0.96) * 0.6;
                    col += vec3(1.0, 0.96, 0.9) * stars * smoothstep(0.05, 0.4, h) * 0.9;

                    // Moon with a cosy halo
                    float md = dot(d, uMoonDir);
                    float disc = smoothstep(0.9975, 0.9979, md);
                    float craters = 0.88 + 0.12 * sin(d.x * 600.0) * sin(d.y * 520.0);
                    col = mix(col, uMoonColor * craters * 1.3, disc);
                    col += uMoonColor * (pow(max(md, 0.0), 300.0) * 0.35 + pow(max(md, 0.0), 24.0) * 0.08);

                    gl_FragColor = vec4(col, 1.0);
                    #include <colorspace_fragment>
                }
            `,
            side: THREE.BackSide,
            depthWrite: false,
            depthTest: false,
            toneMapped: false,
        })

        this.mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), this.material)
        this.mesh.renderOrder = -1000
        this.mesh.frustumCulled = false
        scene.add(this.mesh)
    }

    update(camera) {
        this.mesh.position.copy(camera.position)
    }
}
