import * as THREE from 'three'
import { HALF, MAX_HEAPS } from './terrain.js'
import { U_OFFSET } from './GroomMap.js'
import { air } from './Day.js'

export const SNOW = new THREE.Color(0.9, 0.9, 0.89)
const RIDGE = 0.3 // metres between ridges
export const MAX_LIGHTS = 11

/** Standard lit snow, plus everything the groom map knows about it */
export function snowMaterial(groom) {
    const uniforms = {
        uGroom: { value: groom.target.texture },
        uTexel: { value: 1 / groom.size },
        uFresh: { value: 0 },
        uHeapCount: { value: 0 },
        uHeaps: { value: Array.from({ length: MAX_HEAPS }, () => new THREE.Vector4()) },
        uHeapShape: { value: Array.from({ length: MAX_HEAPS }, () => new THREE.Vector4(1, 0, 1, 1)) },
        uSun: { value: new THREE.Vector3() },
        uLights: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, 0, 1, 0)) }, // x, z, reach, strength
        uHead: { value: new THREE.Vector4(0, 0, 0, -1) }, // where the headlamps are, and which way they look
        uHeadOn: { value: 0 },
        ...air,
    }
    const material = new THREE.MeshStandardMaterial({ color: SNOW, roughness: 0.82, envMapIntensity: 0.35 })
    material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms)
        const common = /* glsl */ `
            uniform sampler2D uGroom;
            uniform float uTexel;
            uniform float uFresh;
            uniform vec3 uSun;
            varying vec3 vGround;
            varying float vRock;
            varying vec2 vHeap;
            varying vec4 vLamp; // warm pools, headlamps, cloud shadow, distance to the lamps
            uniform float uTime;
            uniform float uNight;
            uniform vec4 uHead;
            vec4 groomAt(vec2 xz) { return texture2D(uGroom, xz / ${(HALF * 2).toFixed(1)} + 0.5) * vec4(1.0 - uFresh, 1.0, 1.0, 1.0); }
        `
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${common}\nuniform int uHeapCount;\nuniform vec4 uHeaps[${MAX_HEAPS}];\nuniform vec4 uHeapShape[${MAX_HEAPS}];\nuniform vec4 uLights[${MAX_LIGHTS}];\nuniform float uHeadOn;`)
            .replace(
                '#include <begin_vertex>',
                /* glsl */ `
                vec3 transformed = position;
                // Wider than the texture, so narrow berms do not alias against the mesh
                vec2 o = vec2(0.34, 0.0);
                float press = groomAt(position.xz).r * 0.4 + (groomAt(position.xz + o.xy).r + groomAt(position.xz - o.xy).r + groomAt(position.xz + o.yx).r + groomAt(position.xz - o.yx).r) * 0.15;
                transformed.y -= press;
                // Heaps left by the blade: x, z, height, then heading and half sizes
                vHeap = vec2(0.0);
                for (int i = 0; i < uHeapCount; i++) {
                    vec2 to = position.xz - uHeaps[i].xy;
                    vec4 s = uHeapShape[i];
                    float along = dot(to, s.xy) / s.w, across = (to.y * s.x - to.x * s.y) / s.z;
                    float left = 1.0 - along * along - across * across;
                    if (left <= 0.0) continue;
                    float h = uHeaps[i].z * (1.0 - uFresh);
                    transformed.y += h * left * left;
                    vHeap -= 4.0 * h * left * (along / s.w * s.xy + across / s.z * vec2(-s.y, s.x));
                }
                vGround = position;
                vLamp = vec4(0.0);
                for (int i = 0; i < ${MAX_LIGHTS}; i++) {
                    vec2 to = (position.xz - uLights[i].xy) / uLights[i].z;
                    float near = max(0.0, 1.0 - dot(to, to));
                    vLamp.x += uLights[i].w * near * near;
                }
                vec2 ahead = position.xz - uHead.xy;
                float reach = dot(ahead, uHead.zw);
                float off = abs(dot(ahead, vec2(-uHead.w, uHead.z))) / (1.6 + max(reach, 0.0) * 0.42);
                vLamp.y = uHeadOn * smoothstep(1.0, 0.35, off) * smoothstep(0.0, 4.0, reach) * exp(-max(reach, 0.0) * 0.065);
                // Clouds going over, seen only as their shadows
                vec2 sky = position.xz * 0.021 + vec2(uTime * 0.045, uTime * 0.02);
                vLamp.z = smoothstep(0.15, 0.95, sin(sky.x + 1.3 * sin(sky.y * 1.7)) * sin(sky.y * 1.3 + 1.1 * sin(sky.x * 0.8)));
                vRock = (1.0 - smoothstep(0.66, 0.8, normal.y)) * smoothstep(58.0, 66.0, max(abs(position.x), -position.z - 4.0));`
            )
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                /* glsl */ `#include <common>
                ${common}
                float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
                float vnoise(vec2 p) {
                    vec2 i = floor(p), f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
                }
                // Nearest-cell tilt: flat planes with hard edges, the way rock breaks
                vec3 facet(vec2 p) {
                    vec2 cell = floor(p), f = fract(p), best = vec2(0.0);
                    float near = 9.0;
                    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
                        vec2 o = vec2(x, y), at = o + vec2(hash(cell + o), hash(cell + o + 31.7)) - f;
                        float d = dot(at, at);
                        if (d < near) { near = d; best = cell + o; }
                    }
                    return vec3(hash(best + 3.3), hash(best + 8.1), hash(best + 14.9));
                }
                float gCombed;
                float gPress;
                vec2 gSlope;`
            )
            .replace(
                '#include <normal_fragment_maps>',
                /* glsl */ `
                {
                    vec2 xz = vGround.xz;
                    float footprint = length(fwidth(xz)) * 0.7;
                    float e = uTexel * ${(HALF * 2).toFixed(1)};
                    vec4 c = groomAt(xz);
                    vec4 px = groomAt(xz + vec2(e, 0.0)), nx = groomAt(xz - vec2(e, 0.0));
                    vec4 pz = groomAt(xz + vec2(0.0, e)), nz = groomAt(xz - vec2(0.0, e));

                    // Pressed-down edges and berms
                    vec2 slope = -vec2(px.r - nx.r, pz.r - nz.r) / (2.0 * e);

                    slope += vHeap;

                    // Corduroy, from the comb's lateral coordinate
                    vec2 gu = vec2(px.g - nx.g, pz.g - nz.g) / (2.0 * e);
                    float clean = 1.0 - smoothstep(1.15, 1.5, length(gu));
                    gCombed = c.b * (1.0 - uFresh);
                    gPress = c.r;
                    float buried = 1.0 - smoothstep(0.26, 0.4, c.r);
                    float k = ${((Math.PI * 2) / RIDGE).toFixed(4)};
                    float phase = (c.g - ${U_OFFSET.toFixed(1)}) * k;
                    float sharp = 1.0 - smoothstep(0.05, 0.17, footprint);
                    slope += gCombed * clean * buried * sharp * -0.62 * sin(phase) * gu;

                    // Untouched powder: soft wind texture
                    float loose = (1.0 - gCombed) * (1.0 - smoothstep(0.03, 0.14, footprint));
                    vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * xz * vec2(0.8, 3.4);
                    if (loose > 0.01) {
                    float n0 = vnoise(q) + 0.4 * vnoise(q * 3.1);
                    slope += loose * 0.02 * vec2(vnoise(q + vec2(0.12, 0.0)) + 0.4 * vnoise((q + vec2(0.12, 0.0)) * 3.1) - n0, vnoise(q + vec2(0.0, 0.12)) + 0.4 * vnoise((q + vec2(0.0, 0.12)) * 3.1) - n0) / 0.12;
                    }

                    gSlope = slope;
                    vec3 world = inverseTransformDirection(normal, viewMatrix);
                    // Rock breaks into facets
                    float bare = smoothstep(0.1, 0.6, vRock) * (1.0 - 0.8 * gCombed);
                    vec2 r1 = vec2((vGround.x + vGround.z) * 0.55, vGround.y * 0.9), r2 = vec2((vGround.x - vGround.z) * 0.8 + 9.0, vGround.y * 1.7);
                    if (bare > 0.0) {
                        vec3 chip = facet(r1 * vec2(0.62, 0.9));
                        vec3 small = facet(r2 * 1.3);
                        world += bare * (1.25 * (chip - 0.5) + 0.5 * (small - 0.5));
                    }
                    world = normalize(world - vec3(slope.x, 0.0, slope.y) * world.y);
                    normal = normalize((viewMatrix * vec4(world, 0.0)).xyz);
                }`
            )
            .replace(
                '#include <color_fragment>',
                /* glsl */ `#include <color_fragment>
                {
                    vec4 c = groomAt(vGround.xz);
                    // Packed snow is a touch bluer, so a combed line still reads from the lift
                    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.8, 0.885, 0.97), c.b * (1.0 - uFresh));
                    // Bare rock on the cliff faces, in broken bands; combing packs snow onto it
                    if (vRock > 0.01) {
                    float strata = facet(vec2((vGround.x + vGround.z) * 0.14, vGround.y * 0.55)).x * 0.7 + facet(vec2((vGround.x - vGround.z) * 0.5, vGround.y * 1.2)).y * 0.3;
                    float rock = smoothstep(0.5, 0.56, vRock * 0.62 + strata * 0.42) * (1.0 - 0.9 * c.b * (1.0 - uFresh));
                    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.17, 0.2, 0.25), vec3(0.4, 0.42, 0.45), strata), rock);
                    }
                    if (c.a > 0.01) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.05, 0.06), c.a * (1.0 - uFresh) * smoothstep(0.15, 0.75, c.a + 0.45 * vnoise(vGround.xz * 1.7) - 0.2) * 0.85);
                    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 0.87, 0.97), smoothstep(0.2, 0.55, c.r));
                    // Loose snow running over the surface in the wind
                    vec2 run = vGround.xz * vec2(0.16, 0.95) + vec2(-uTime * 1.5, 0.35 * sin(vGround.x * 0.2 + uTime * 0.4));
                    float drift = smoothstep(0.62, 0.95, vnoise(run) * 0.7 + 0.3 * vnoise(run * 2.7)) * smoothstep(0.35, 0.7, vnoise(vGround.xz * 0.05 + uTime * 0.12));
                    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), drift * 0.4 * (1.0 - smoothstep(0.1, 0.4, length(fwidth(vGround.xz)))));
                }`
            )
            .replace(
                '#include <lights_fragment_end>',
                /* glsl */ `#include <lights_fragment_end>
                reflectedLight.directDiffuse *= 1.0 - 0.62 * vLamp.z;`
            )
            .replace(
                '#include <opaque_fragment>',
                /* glsl */ `
                {
                    // Lamps on the snow. The ridges catch them from the side.
                    float comb = clamp(1.0 + 0.9 * (gSlope.x + gSlope.y), 0.35, 1.7);
                    float face = clamp(1.0 + 1.3 * dot(gSlope, uHead.zw), 0.3, 1.9);
                    outgoingLight += diffuseColor.rgb * (vec3(1.0, 0.42, 0.1) * vLamp.x * comb + vec3(1.0, 0.8, 0.5) * vLamp.y * face);
                    // Individual crystals catching the sun, only where it actually shines
                    float close = 1.0 - smoothstep(0.03, 0.12, length(fwidth(vGround.xz)));
                    if (close > 0.01) {
                    vec2 cell = floor(vGround.xz * 16.0);
                    float h = hash(cell);
                    vec3 facet = normalize(vec3(hash(cell + 7.1) - 0.5, 0.75, hash(cell + 3.7) - 0.5));
                    vec3 toCamera = normalize(cameraPosition - vGround);
                    float glint = pow(max(dot(facet, normalize(toCamera + uSun)), 0.0), 220.0) * step(0.72, h);
                    float lit = clamp(dot(reflectedLight.directDiffuse, vec3(0.6)), 0.0, 1.0);
                    outgoingLight += vec3(1.0, 0.93, 0.82) * glint * lit * close * 2.2;
                    }
                }
                #include <opaque_fragment>`
            )
    }
    material.userData.uniforms = uniforms
    return material
}

/** Peaks: snow that thins to rock where it is steep */
export function rangeMaterial() {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, envMapIntensity: 0.3 })
    material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vUp; varying vec3 vAt;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = normal; vAt = position;')
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vUp; varying vec3 vAt;')
            .replace(
                '#include <color_fragment>',
                /* glsl */ `#include <color_fragment>
                float steep = normalize(vUp).y + 0.05 * sin(vAt.y * 0.7 + vAt.x * 0.12) + 0.04 * sin(vAt.x * 0.45 + vAt.z * 0.3);
                diffuseColor.rgb = mix(vec3(0.15, 0.21, 0.28), vec3(0.84, 0.88, 0.94), smoothstep(0.6, 0.72, steep));`
            )
    }
    return material
}
