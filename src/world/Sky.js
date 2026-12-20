import * as THREE from 'three'
import { globals } from '../core/materials.js'

/** Clean night sky: a 3-stop purple gradient, sparse calm stars and a flat cartoon moon */
export default class Sky {
    constructor(scene) {
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: globals.uTime,
                uZenith: { value: new THREE.Color('#140f38') },
                uHorizon: { value: new THREE.Color('#5a4799') },
                uBelow: { value: new THREE.Color('#151033') },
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
                uniform vec3 uHorizon;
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
                    float tw = 0.75 + 0.25 * sin(uTime * (0.5 + h * 0.8) + h * 40.0);
                    return smoothstep(0.14, 0.06, dist) * tw;
                }

                void main() {
                    vec3 d = normalize(vDir);
                    float h = d.y;

                    // below -> horizon -> zenith, all one purple family
                    vec3 col = mix(uHorizon, uZenith, smoothstep(0.0, 0.7, h));
                    col = mix(col, uBelow, smoothstep(0.0, -0.35, h));

                    float stars = starLayer(d, 70.0, 0.955);
                    col += vec3(1.0, 0.96, 0.9) * stars * smoothstep(-0.05, 0.3, h) * 0.85;

                    // Flat moon disc with one tight halo
                    float md = dot(d, uMoonDir);
                    float disc = smoothstep(0.9975, 0.9978, md);
                    col = mix(col, uMoonColor * 1.2, disc);
                    col += uMoonColor * pow(max(md, 0.0), 400.0) * 0.3;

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
