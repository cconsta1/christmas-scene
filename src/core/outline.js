import * as THREE from 'three'

/**
 * Ink outlines via the "inverted hull" trick: draw the back faces again,
 * pushed out along their normals by a fixed number of screen pixels.
 * One extra cheap draw per outlined mesh, no post-processing pass.
 *
 * Each outline is tinted with a dark shade of its object's own hue (deep green
 * for trees, deep violet for snow...) instead of black. Instanced meshes that
 * carry a per-instance `aTint` (baubles) get a per-instance ink automatically.
 */
export const outlineUniforms = {
    uViewport: { value: new THREE.Vector2(1, 1) }, // CSS pixels, so the width is DPR-independent
}

// Shared GLSL so meshes that deform in their vertex shader (wind, shake) can
// deform their outline identically: define OUTLINE_DEFORM and a function
// `vec3 deform(vec3 p, ...)` via the `deform` option.
const cache = new Map()

function outlineMaterial(width, color, tint, deform) {
    const key = `${width}|${color}|${tint}|${deform ? deform.key : ''}`
    if (cache.has(key)) return cache.get(key)
    const defines = {}
    if (tint) defines.USE_INK_TINT = ''
    if (deform) Object.assign(defines, { OUTLINE_DEFORM: '' }, deform.defines)
    const material = new THREE.ShaderMaterial({
        defines,
        uniforms: {
            ...outlineUniforms,
            ...(deform?.uniforms || {}),
            uWidth: { value: width },
            uInk: { value: new THREE.Color(color) },
        },
        vertexShader: /* glsl */ `
            uniform vec2 uViewport;
            uniform float uWidth;
            uniform vec3 uInk;
            varying vec3 vInk;
            #ifdef USE_INK_TINT
                attribute vec3 aTint;
            #endif
            ${deform?.glsl || ''}
            void main() {
                vec4 local = vec4(position, 1.0);
                vec3 n = normal;
                vInk = uInk;
                #ifdef OUTLINE_DEFORM
                    local.xyz = deform(local.xyz, n, vInk);
                #endif
                #ifdef USE_INSTANCING
                    local = instanceMatrix * local;
                    n = mat3(instanceMatrix) * n;
                #endif
                #ifdef USE_INK_TINT
                    vInk = aTint * 0.18; // a dark shade of each instance's own colour (linear)
                #endif
                vec4 clip = projectionMatrix * viewMatrix * modelMatrix * local;
                vec2 dir = (mat3(viewMatrix) * normalize(mat3(modelMatrix) * n)).xy;
                float len = length(dir);
                dir = len > 1e-4 ? dir / len : vec2(0.0);
                // Constant pixel width up close, thinning a little with distance
                float w = uWidth * clamp(24.0 / clip.w, 0.55, 1.0);
                clip.xy += dir * (w * 2.0 / uViewport) * clip.w;
                gl_Position = clip;
            }
        `,
        fragmentShader: /* glsl */ `
            varying vec3 vInk;
            void main() {
                gl_FragColor = vec4(vInk, 1.0);
                #include <colorspace_fragment>
            }
        `,
        side: THREE.BackSide,
    })
    cache.set(key, material)
    return material
}

const noRaycast = () => {}

/**
 * Attach an ink outline to a Mesh or InstancedMesh (follows its transform and animation).
 * @param color  ink colour (a dark shade of the object's hue)
 * @param options.geometry  optional simplified hull geometry (e.g. the island without drifts)
 * @param options.deform    optional { key, glsl, uniforms } vertex deformation shared with the mesh
 */
export function addOutline(mesh, width, color, { geometry = mesh.geometry, deform = null } = {}) {
    const tint = !!geometry.attributes.aTint
    const material = outlineMaterial(width, color, tint, deform)
    let hull
    if (mesh.isInstancedMesh) {
        hull = new THREE.InstancedMesh(geometry, material, mesh.count)
        hull.instanceMatrix = mesh.instanceMatrix
        hull.computeBoundingSphere()
    } else {
        hull = new THREE.Mesh(geometry, material)
    }
    hull.raycast = noRaycast
    hull.userData.outline = true
    mesh.add(hull)
    return hull
}

/** Standard widths so line weight stays consistent across the scene (CSS px) */
export const INK = { bold: 1.8, main: 1.5, small: 1.15 }
