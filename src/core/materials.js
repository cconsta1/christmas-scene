import * as THREE from 'three'
import { PALETTE } from './palette.js'

const L = PALETTE.light

/**
 * Uniforms shared (by reference) between every material in the scene.
 * Change a value once and the whole world reacts — time, fog, lighting mood.
 */
export const globals = {
    uTime: { value: 0 },
    // Advances only when motion is allowed (frozen for prefers-reduced-motion)
    uMotionTime: { value: 0 },
    uFogColor: { value: new THREE.Color(PALETTE.sky.fog) },
    uFogRange: { value: new THREE.Vector2(20, 46) },
    uKeyDir: { value: new THREE.Vector3(0.45, 0.85, 0.55).normalize() },
    // Hue-shifted toon light ramp: cooler and more saturated as it gets darker
    uLightHi: { value: new THREE.Color(L.hi) },
    uLightLit: { value: new THREE.Color(L.lit) },
    uLightMid: { value: new THREE.Color(L.mid) },
    uLightShadow: { value: new THREE.Color(L.shadow) },
    uLightUnder: { value: new THREE.Color(L.under) },
    uRimColor: { value: new THREE.Color(L.rim) },
    uGlowPos: { value: new THREE.Vector3(0, 1.8, 0) },
    uGlowColor: { value: new THREE.Color(PALETTE.warm.glow) },
    uGlowStrength: { value: 1.0 },
    // Tree "flash" wave, triggered when you poke the tree
    uFlash: { value: 0 },
    uFlashY: { value: 0 },
}

/* ------------------------------------------------------------------ */
/* GLSL                                                                */
/* ------------------------------------------------------------------ */

export const commonGLSL = /* glsl */ `
uniform float uTime;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform vec3 uKeyDir;
uniform vec3 uLightHi;
uniform vec3 uLightLit;
uniform vec3 uLightMid;
uniform vec3 uLightShadow;
uniform vec3 uLightUnder;
uniform vec3 uRimColor;
uniform vec3 uGlowPos;
uniform vec3 uGlowColor;
uniform float uGlowStrength;
uniform float uFlash;
uniform float uFlashY;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

// Slow, calm breathing twinkle (shared formula with the halo sprites)
float twinkle(float phase) {
    return 0.75 + 0.25 * sin(uTime * (0.6 + phase * 0.5) + phase * 6.2831);
}

float flashAt(float y) {
    float d = (y - uFlashY) * 1.6;
    return uFlash * exp(-d * d);
}

// Crisp band edge that stays anti-aliased at any zoom level
float band(float x, float edge) {
    float w = max(fwidth(x), 1e-4) * 0.75;
    return smoothstep(edge - w, edge + w, x);
}

// Hue-shifted 4-band toon light: shadow (violet) / mid (lavender) / lit
// (periwinkle-white) / highlight, plus deep indigo on down-facing surfaces
vec3 toonLight(vec3 n) {
    float ndl = dot(n, uKeyDir);
    vec3 light = mix(uLightShadow, uLightMid, band(ndl, 0.0));
    light = mix(light, uLightLit, band(ndl, 0.4));
    light = mix(light, uLightHi, band(ndl, 0.8) * 0.6);
    return mix(uLightUnder, light, band(n.y, -0.35));
}

// Toon light + warm gold from the tree (two crisp rings) + a thin crisp rim
vec3 cozyShade(vec3 albedo, vec3 n, vec3 wp, vec3 V, float rimAmount) {
    vec3 col = albedo * toonLight(n);

    vec3 L = uGlowPos - wp;
    float d2 = dot(L, L);
    float facing = dot(n, L * inversesqrt(d2)) * 0.5 + 0.5;
    float g = facing * facing / (1.0 + d2 * 0.16);
    float glow = uGlowStrength * (smoothstep(0.16, 0.18, g) * 0.16 + smoothstep(0.34, 0.36, g) * 0.2);
    col = mix(col, albedo * uGlowColor, glow);

    float fres = 1.0 - max(dot(n, V), 0.0);
    col += uRimColor * band(fres, 0.8) * rimAmount;
    return col;
}

vec3 cozyFog(vec3 col, vec3 wp) {
    float d = distance(wp, cameraPosition);
    return mix(col, uFogColor, smoothstep(uFogRange.x, uFogRange.y, d) * 0.6);
}
`

const vertexShader = /* glsl */ `
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

#ifdef USE_ACOLOR
attribute vec3 aColor;
varying vec3 vColor;
#endif

#ifdef USE_TINT
attribute vec3 aTint;
attribute float aPhase;
varying vec3 vTint;
varying float vPhase;
varying float vLocalY;
#endif

void main() {
    vLocalPos = position;
    vec4 local = vec4(position, 1.0);
    vec3 objNormal = normal;

    #ifdef USE_INSTANCING
        local = instanceMatrix * local;
        objNormal = mat3(instanceMatrix) * objNormal;
    #endif

    #ifdef USE_ACOLOR
        vColor = aColor;
    #endif

    #ifdef USE_TINT
        vTint = aTint;
        vPhase = aPhase;
        vLocalY = local.y;
    #endif

    vec4 world = modelMatrix * local;
    vWorldPos = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * objNormal);
    gl_Position = projectionMatrix * viewMatrix * world;
}
`

const fragmentShader = /* glsl */ `
${commonGLSL}

uniform vec3 uColor;
uniform float uEmissive;
uniform float uRim;
uniform vec3 uRibbonColor;
uniform float uRibbonWidth;
#ifdef USE_SNOW
uniform vec4 uShadows[MAX_SHADOWS];   // xy = ground position (x, z), z = radius, w = strength
uniform vec4 uPools[MAX_POOLS];       // warm light pools from lanterns: xy, radius, intensity
uniform vec3 uPoolColor;
uniform vec2 uPath[PATH_POINTS];      // trodden path across the snow (x, z polyline)
#endif

varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vLocalPos;

#ifdef USE_ACOLOR
varying vec3 vColor;
#endif

#ifdef USE_TINT
varying vec3 vTint;
varying float vPhase;
varying float vLocalY;
#endif

void main() {
    vec3 albedo = uColor;

    #ifdef USE_ACOLOR
        albedo *= vColor;
    #endif

    #ifdef USE_TINT
        albedo *= vTint;
    #endif

    #ifdef USE_RIBBON
        vec3 ap = abs(vLocalPos);
        float ribbon = max(step(ap.x, uRibbonWidth), step(ap.z, uRibbonWidth));
        albedo = mix(albedo, uRibbonColor, ribbon);
    #endif

    #ifdef FLAT_SHADED
        vec3 n = normalize(cross(dFdx(vWorldPos), dFdy(vWorldPos)));
    #else
        vec3 n = normalize(vNormal);
    #endif

    vec3 V = normalize(cameraPosition - vWorldPos);

    #ifdef USE_BULB
        // Cartoon bulbs: flat glowing colour with a crisp warm-white hot spot
        float tw = twinkle(vPhase) + flashAt(vLocalY) * 2.5;
        float facing = max(dot(n, V), 0.0);
        vec3 col = vTint * (0.7 + 1.0 * tw);
        col = mix(col, vec3(1.0, 0.97, 0.9) * (0.9 + 0.6 * tw), band(facing, 0.8) * 0.7);
    #else
        vec3 col = cozyShade(albedo, n, vWorldPos, V, uRim);
    #endif

    #ifdef USE_SPEC
        // Cartoon highlight: one crisp white spot
        float spec = pow(max(dot(reflect(-uKeyDir, n), V), 0.0), 24.0);
        col += vec3(1.0, 0.98, 0.94) * band(spec, 0.5) * 0.85;
    #endif

    #ifdef USE_SNOW
        // Trodden path with footprints, drawn straight into the snow
        float onTop = smoothstep(5.95, 5.6, length(vWorldPos.xz)); // fade out before the rim
        float bestD = 1e9;
        float bestS = 0.0;
        float bestSide = 0.0;
        float total = 0.0;
        for (int i = 0; i < PATH_POINTS - 1; i++) {
            vec2 a = uPath[i];
            vec2 ab = uPath[i + 1] - a;
            float len = length(ab);
            vec2 dir = ab / len;
            vec2 ap = vWorldPos.xz - a;
            float t = clamp(dot(ap, dir), 0.0, len);
            vec2 off = ap - dir * t;
            float d = length(off);
            if (d < bestD) {
                bestD = d;
                bestS = total + t;
                bestSide = dir.x * off.y - dir.y * off.x;
            }
            total += len;
        }
        float u = bestS / total;
        float halfW = mix(0.34, 0.2, u);
        float aa = fwidth(bestD);
        float path = (1.0 - smoothstep(halfW - aa, halfW + aa, bestD)) * smoothstep(1.0, 0.88, u) * onTop;
        col *= mix(vec3(1.0), vec3(0.8, 0.78, 1.0), path);

        const float STRIDE = 0.42;
        float k = floor(bestS / STRIDE);
        float side = mod(k, 2.0) < 0.5 ? -1.0 : 1.0;
        vec2 fp = vec2(bestS - (k + 0.5) * STRIDE, bestSide - side * 0.1) / vec2(0.09, 0.05);
        float fl = length(fp);
        float print = 1.0 - smoothstep(1.0 - fwidth(fl), 1.0, fl);
        col = mix(col, albedo * uLightShadow, print * path * step(u, 0.84) * 0.8);

        // Contact shadows: a crisp dark core plus a short soft skirt
        float shade = 0.0;
        for (int i = 0; i < MAX_SHADOWS; i++) {
            vec4 s = uShadows[i];
            float d = length(vWorldPos.xz - s.xy);
            float core = 1.0 - smoothstep(s.z * 0.6, s.z * 0.72 + 0.001, d);
            float skirt = 1.0 - smoothstep(s.z * 0.72, s.z * 1.05 + 0.001, d);
            shade = max(shade, (core * 0.75 + skirt * 0.25) * s.w);
        }
        // Shadows take the (saturated, cool) shadow colour of the ramp, never grey
        col = mix(col, albedo * uLightShadow * 0.92, shade);

        // Lantern light pools: two flat warm-gold steps, the warm half of the warm/cool split
        for (int i = 0; i < MAX_POOLS; i++) {
            vec4 p = uPools[i];
            float d = length(vWorldPos.xz - p.xy) / max(p.z, 0.001);
            float pool = smoothstep(0.78, 0.72, d) * 0.5 + smoothstep(0.42, 0.37, d) * 0.35;
            col = mix(col, albedo * uPoolColor, clamp(pool * p.w, 0.0, 1.0));
        }
    #endif

    col += albedo * uEmissive;
    col = cozyFog(col, vWorldPos);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`

const MAX_SHADOWS = 24
const MAX_POOLS = 4
const PATH_POINTS = 5
const vec4s = (n) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, 0))

/**
 * One "uber" shader for the whole world. Features are toggled with defines so
 * every variation still compiles to a small, fast program.
 */
export function cozyMaterial({
    color = '#ffffff',
    emissive = 0,
    rim = 0.18,
    vertexColors = false,
    tint = false,
    bulb = false,
    spec = false,
    flat = false,
    snow = false,
    ribbon = null,
    ribbonWidth = 0.08,
    side = THREE.FrontSide,
} = {}) {
    const defines = {}
    if (vertexColors) defines.USE_ACOLOR = ''
    if (tint || bulb) defines.USE_TINT = ''
    if (bulb) defines.USE_BULB = ''
    if (spec) defines.USE_SPEC = ''
    if (flat) defines.FLAT_SHADED = ''
    if (snow) Object.assign(defines, { USE_SNOW: '', MAX_SHADOWS, MAX_POOLS, PATH_POINTS })
    if (ribbon) defines.USE_RIBBON = ''

    return new THREE.ShaderMaterial({
        defines,
        side,
        uniforms: {
            ...globals,
            uColor: { value: new THREE.Color(color) },
            uEmissive: { value: emissive },
            uRim: { value: rim },
            uRibbonColor: { value: new THREE.Color(ribbon || '#ffffff') },
            uRibbonWidth: { value: ribbonWidth },
            ...(snow && {
                uShadows: { value: vec4s(MAX_SHADOWS) },
                uPools: { value: vec4s(MAX_POOLS) },
                uPoolColor: { value: new THREE.Color(PALETTE.warm.pool) },
                // From the front rim, winding up to the gifts under the tree
                uPath: {
                    value: [
                        [1.75, 6.0],
                        [1.0, 5.2],
                        [1.45, 4.25],
                        [0.6, 3.45],
                        [0.05, 2.95],
                    ].map(([x, z]) => new THREE.Vector2(x, z)),
                },
            }),
        },
        vertexShader,
        fragmentShader,
    })
}
