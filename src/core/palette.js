/**
 * The whole scene's colour system, in one place.
 *
 * Lighting is "hue-shifted": instead of darkening an object's colour towards
 * grey, each toon band multiplies it by a light colour that gets cooler and
 * more saturated as it falls into shadow (periwinkle-white -> lavender ->
 * violet -> indigo). Warm gold from the tree and lanterns is mixed in on top,
 * which gives the scene its warm/cool split.
 *
 * Keep src/style.css (--bg and the loader gradient) in sync with `sky`.
 */
export const PALETTE = {
    // Toon light ramp (multiplies albedo)
    light: {
        hi: '#f4f3ff',
        lit: '#dfe1ff', // periwinkle-white
        mid: '#b4a8ff', // soft saturated lavender
        shadow: '#7a6af0', // saturated violet leaning blue
        under: '#4632c4', // deep indigo for down-facing surfaces
        rim: '#d8ccff',
    },
    // Warm light
    warm: {
        glow: '#ffc27a', // tree light on nearby surfaces
        pool: '#ffcf7a', // lantern pools on the snow
        halo: '#ffb35c',
    },

    sky: {
        zenith: '#0b0730',
        horizon: '#5e43c8',
        below: '#120a3c',
        glow: '#c24fc9', // violet-magenta glow behind the island
        fog: '#2a1d6e',
        moon: '#fff4d6',
        moonCrater: '#f0dcae',
        star: '#fff6dc',
    },
    clouds: {
        farBody: '#2a1d78',
        farTop: '#4a36a6',
        nearBody: '#3d2b9a',
        nearTop: '#8a66dc',
        wisp: '#7f63d6',
    },

    snow: '#ffffff', // snow colour comes from the light ramp
    rock: '#8c6fe8',
    rockTip: '#4c35a0',

    tree: { body: '#3fae5c', hem: '#1d6a45', trunk: '#8a5a3c' },
    pines: { hem: '#174a48', greens: ['#2f8070', '#2e8a63', '#2b7480'], trunk: '#6e4433' },
    bush: '#2e8a63',
    stone: '#7d6cc4',

    red: '#e8414f',
    peri: '#8f86ff',
    gold: '#ffc24b',
    cream: '#fff1d0',
    warmWhite: '#fff1d0',
    bulbRed: '#ff5a4f',

    star: { body: '#ffcc4d', halo: '#ffc04d', core: '#fff3c4' },
    lantern: { metal: '#2e2450', lamp: '#ffd27a' },
    snowman: { coal: '#241c35', carrot: '#ff8a3d', blush: '#ff9eb5', wood: '#7a4a35' },
    snowflake: '#f4f2ff',
    puff: ['#ffffff', '#e4e6ff'],
    mote: '#ffc24b',

    // Tinted outlines: a dark shade of each object's own hue (no pure black)
    ink: {
        tree: '#0e3b26',
        pine: '#0b3232',
        snow: '#2e2290',
        rock: '#1c0f58',
        red: '#5c0e22',
        peri: '#2b2380',
        gold: '#7a4300',
        cream: '#6b4a2a',
        wood: '#3a1e12',
        metal: '#120a2a',
        snowman: '#3b30a0',
        star: '#a35200',
        carrot: '#8a3300',
        hover: '#fff1b8', // hovered pines get a bright warm outline
    },
}
