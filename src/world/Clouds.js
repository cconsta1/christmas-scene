import * as THREE from 'three'
import { globals } from '../core/materials.js'
import { PALETTE } from '../core/palette.js'

const C = PALETTE.clouds

/**
 * A sea of flat, painterly clouds below the floating island.
 * Each layer is an open cylinder around the island (real geometry, so the
 * two layers parallax when you orbit). The cloud shapes are a cheap union
 * of circles per cell with crisp anti-aliased toon edges and a lighter top
 * band, drifting slowly. No textures, no noise octaves.
 */
const LAYERS = [
    // radius, bottom, top, base height of the bank, cell width, drift speed, colours
    { radius: 46, y0: -26, y1: -6, base: -13.5, cell: 10, speed: 0.05, body: C.farBody, top: C.farTop, seed: 3.1, opacity: 1 },
    { radius: 36, y0: -22, y1: -4, base: -11, cell: 8, speed: -0.09, body: C.nearBody, top: C.nearTop, seed: 7.4, opacity: 1 },
    // Thin wisps drifting behind the island
    { radius: 29, y0: -9, y1: -4, base: -6.6, cell: 7, speed: 0.22, body: C.wisp, top: C.wisp, seed: 1.9, opacity: 0.6, wisp: true },
]

function cloudMaterial(layer) {
    const cells = Math.round((Math.PI * 2 * layer.radius) / layer.cell)
    return new THREE.ShaderMaterial({
        uniforms: {
            uMotionTime: globals.uMotionTime,
            uBody: { value: new THREE.Color(layer.body) },
            uTop: { value: new THREE.Color(layer.top) },
            uOpacity: { value: layer.opacity },
        },
        defines: {
            RADIUS: layer.radius.toFixed(2),
            CELL: ((Math.PI * 2 * layer.radius) / cells).toFixed(4),
            CELLS: cells.toFixed(1),
            BASE: layer.base.toFixed(2),
            BOTTOM: layer.y0.toFixed(2),
            SPEED: layer.speed.toFixed(3),
            SEED: layer.seed.toFixed(2),
            ...(layer.wisp && { WISP: '' }),
        },
        vertexShader: /* glsl */ `
            varying vec3 vPos;
            void main() {
                vPos = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: /* glsl */ `
            uniform float uMotionTime;
            uniform vec3 uBody;
            uniform vec3 uTop;
            uniform float uOpacity;
            varying vec3 vPos;

            float hash11(float p) {
                p = fract(p * 0.1031 + SEED);
                p *= p + 33.33;
                p *= p + p;
                return fract(p);
            }

            #ifdef WISP
            // One long, thin wisp in some cells
            float cellSdf(vec2 p, float ci) {
                float id = mod(ci, CELLS);
                if (hash11(id) < 0.45) return 1e3;
                vec2 c = vec2((ci + 0.5) * CELL, BASE + (hash11(id + 3.0) - 0.5) * 2.0);
                vec2 r = vec2(2.2 + hash11(id + 5.0) * 2.4, 0.16 + hash11(id + 9.0) * 0.12);
                vec2 q = (p - c) / r;
                return (length(q) - 1.0) * r.y;
            }
            #else
            // Signed distance to the puffy top edge of the cloud bank in one cell
            float cellSdf(vec2 p, float ci) {
                float id = mod(ci, CELLS);
                float baseY = BASE + (hash11(id) - 0.5) * 2.4;
                float d = p.y - baseY; // everything below the base line is cloud
                for (int i = 0; i < 4; i++) {
                    float fi = float(i);
                    float r = 1.3 + hash11(id * 4.0 + fi + 1.0) * 1.6;
                    vec2 c = vec2((ci + (fi + 0.5) / 4.0) * CELL + (hash11(id + fi * 7.0) - 0.5) * 1.2, baseY + r * 0.1);
                    d = min(d, length(p - c) - r);
                }
                return d;
            }
            #endif

            void main() {
                float u = atan(vPos.z, vPos.x) * RADIUS + uMotionTime * SPEED;
                vec2 p = vec2(u, vPos.y);
                float ci = floor(u / CELL);
                float d = min(cellSdf(p, ci), min(cellSdf(p, ci - 1.0), cellSdf(p, ci + 1.0)));

                float w = fwidth(d);
                float inside = 1.0 - smoothstep(-w, w, d);
                if (inside < 0.01) discard;
                // Lighter lit band along the top of every puff
                float topBand = smoothstep(-0.6 - w, -0.6 + w, d);
                vec3 col = mix(uBody, uTop, topBand);
                #ifdef WISP
                    float alpha = inside * uOpacity;
                #else
                    float alpha = inside * uOpacity * smoothstep(BOTTOM, BOTTOM + 8.0, vPos.y);
                #endif
                gl_FragColor = vec4(col, alpha);
                #include <colorspace_fragment>
            }
        `,
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
    })
}

export default class Clouds {
    constructor(scene) {
        this.meshes = LAYERS.map((layer, i) => {
            const geometry = new THREE.CylinderGeometry(layer.radius, layer.radius, layer.y1 - layer.y0, 96, 1, true)
            geometry.translate(0, (layer.y0 + layer.y1) / 2, 0)
            const mesh = new THREE.Mesh(geometry, cloudMaterial(layer))
            mesh.renderOrder = -900 + i // after the sky, before everything else
            mesh.frustumCulled = false
            scene.add(mesh)
            return mesh
        })
    }

    /** Low quality tier: keep only the near bank (the one that reads most) */
    setLowQuality() {
        this.meshes.forEach((m, i) => (m.visible = i === 1))
    }
}
