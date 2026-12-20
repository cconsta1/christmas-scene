import * as THREE from 'three'

/**
 * Ink outlines via the "inverted hull" trick: draw the back faces again,
 * pushed out along their normals by a fixed number of screen pixels.
 * One extra cheap draw per outlined mesh, no post-processing pass.
 */
export const outlineUniforms = {
    uViewport: { value: new THREE.Vector2(1, 1) }, // CSS pixels, so the width is DPR-independent
    uInk: { value: new THREE.Color('#1b1433') },
}

const cache = new Map()

function outlineMaterial(width) {
    if (cache.has(width)) return cache.get(width)
    const material = new THREE.ShaderMaterial({
        uniforms: { ...outlineUniforms, uWidth: { value: width } },
        vertexShader: /* glsl */ `
            uniform vec2 uViewport;
            uniform float uWidth;
            void main() {
                vec4 local = vec4(position, 1.0);
                vec3 n = normal;
                #ifdef USE_INSTANCING
                    local = instanceMatrix * local;
                    n = mat3(instanceMatrix) * n;
                #endif
                vec4 clip = projectionMatrix * viewMatrix * modelMatrix * local;
                vec2 dir = (mat3(viewMatrix) * normalize(mat3(modelMatrix) * n)).xy;
                float len = length(dir);
                dir = len > 1e-4 ? dir / len : vec2(0.0);
                clip.xy += dir * (uWidth * 2.0 / uViewport) * clip.w;
                gl_Position = clip;
            }
        `,
        fragmentShader: /* glsl */ `
            uniform vec3 uInk;
            void main() {
                gl_FragColor = vec4(uInk, 1.0);
                #include <colorspace_fragment>
            }
        `,
        side: THREE.BackSide,
    })
    cache.set(width, material)
    return material
}

const noRaycast = () => {}

/** Attach an ink outline to a Mesh or InstancedMesh (follows its transform and animation) */
export function addOutline(mesh, width = 1.5, geometry = mesh.geometry) {
    const material = outlineMaterial(width)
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
