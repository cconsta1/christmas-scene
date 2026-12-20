# A Cozy Little Christmas

A tiny floating snow-island with a twinkly tree, bouncy gifts, glowing lanterns and a very polite snowman. Built with Three.js and hand-written GLSL. Everything is procedural, with no 3D models, textures or audio files, so the whole page loads in about **150 kB**.

**[▶ Live demo](https://christmas-scene.vercel.app)**

![The floating snow island with its glowing Christmas tree, gifts, lanterns and snowman](docs/preview.png)

## Things to try

| Action | What happens |
| --- | --- |
| **Drag** | Orbit around the island. After a few idle seconds it drifts back into a slow orbit |
| **Scroll / pinch** | Zoom in and out |
| **Tap a gift** | It hops, spins and lands in a puff of snow |
| **Tap the tree** | It wobbles, and a wave of light runs up through the bulbs |
| **Tap the star** | A burst of golden sparkles |
| **Tap a lantern** | It flares up and hops |
| **Tap the snowman** | A happy twirl and a wave (he also blinks and turns his head to follow you) |
| **Speaker button** | Toggle the music-box lullaby and sound effects (the choice is remembered) |

## Features

- **Toon shading from one shared shader.** Every solid object uses a single shader with a 4-band toon ramp, a stepped sky-coloured ambient, a warm glow from the tree stepped into two rings, and a thin crisp rim. Each object's own look is switched on with `#define`s: gift ribbons, glowing bulbs, flat-shaded rocks, and the snow (contact shadows, light pools, a footprint path).
- **Ink outlines without post-processing.** Outlines use the inverted-hull trick, at a constant width in screen pixels. Contact shadows, the lanterns' warm light pools and the path are computed directly in the snow shader. Glows are tight additive point sprites, not a bloom pass.
- **GPU particles.** Snowfall and floating fairy dust are animated entirely in the vertex shader. Click sparkles use a small pooled system that only does work while particles are alive.
- **Springy animation.** Squash and stretch, hover puffs, and spins all run on small spring simulations.
- **Procedural sound.** The Web Audio API synthesizes the music-box chimes, a generative lullaby, soft wind and a reverb, so there are no audio files. Audio fully suspends when muted.
- **Fast on modest hardware.**
  - Instanced bulbs, baubles and pines.
  - Shaders are pre-compiled before the loader fades, so the first frames don't hitch.
  - Pixel ratio is capped at 2 and steps down automatically if the frame rate drops.
  - Anti-aliasing (MSAA) is skipped on high-DPI screens.
  - Fewer snowflakes on small screens.
- **Accessible.** Respects `prefers-reduced-motion` (no fly-in intro, no auto-orbit), and the sound button has proper labels and keyboard focus styles.

## Project structure

```
src/
├── index.html          page shell, loader and sound button
├── main.js             entry point
├── style.css
├── App.js              renderer, camera intro, controls, picking, frame loop
├── core/
│   ├── materials.js    the shared toon shader + global uniforms
│   ├── outline.js      inverted-hull ink outlines
│   ├── Bouncy.js       spring-based squash & stretch
│   ├── Sound.js        procedural Web Audio sound kit
│   └── utils.js        seeded noise, island height, pine builder
└── world/
    ├── Sky.js          gradient sky, twinkling stars, moon
    ├── Island.js       snowy top, rock base, blob shadows, light pools
    ├── Tree.js         scalloped tree, bulbs, baubles, star
    ├── Gifts.js
    ├── Snowman.js
    ├── Decor.js        small pines and lanterns
    └── Particles.js    snow, motes, click bursts, glow halos
```

## Getting started

Requires **Node.js 20.19+** (Vite 8).

```bash
npm install
npm run dev       # start the dev server
npm run build     # production build in dist/
npm run preview   # serve the production build locally
```

The site is a static build, so `dist/` can be deployed to any static host. The live demo runs on Vercel (build command `npm run build`, output directory `dist`).

## Tweaking the mood

Most of the look is controlled by the shared uniforms at the top of [`src/core/materials.js`](src/core/materials.js), including:

- `uKeyColor`: the moonlight colour
- `uSkyAmbient`: the sky-coloured fill light
- `uGlowColor` and `uGlowStrength`: the warm glow from the tree
- `uFogColor`: the distance haze

The sky colours are in [`src/world/Sky.js`](src/world/Sky.js).

## Browser support

Any browser with WebGL 2: current Chrome, Edge, Firefox and Safari (desktop and mobile).

## License

[MIT](LICENSE) © Chrysovalantis Constantinou
