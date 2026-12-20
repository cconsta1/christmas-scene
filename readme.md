# A Cozy Little Christmas

A tiny floating snow-island with a twinkly tree, bouncy gifts, glowing lanterns and a very polite snowman. Built with Three.js and hand-written GLSL. Everything is procedural, with no 3D models, textures or audio files, so the whole page loads in about **160 kB** (gzipped).

**[▶ Live demo](https://christmas-scene.vercel.app)**

![The floating snow island with its glowing Christmas tree, gifts, lanterns and snowman](docs/preview.png)

## Things to try

| Action | What happens |
| --- | --- |
| **Drag** | Orbit around the island. After a few idle seconds it drifts back into a slow orbit |
| **Scroll / pinch** | Zoom in and out |
| **Tap a gift** | It hops, spins and lands in a puff of snow |
| **Hover a small pine** | Its outline warms up and it does a little squash |
| **Tap a small pine** | It shakes on a spring and flings its snow off in a soft flurry; the snow grows back over ~9 seconds |
| **Tap the tree** | It wobbles, and a wave of light runs up through the bulbs |
| **Tap the star** | A burst of golden sparkles and a soft ring pulsing out |
| **Tap a lantern** | It flares up and hops |
| **Tap the snowman** | A happy twirl, a wave and a curious head tilt (he also blinks and turns his head to follow you) |
| **Speaker button** | Toggle the music-box lullaby and sound effects (the choice is remembered) |

## Features

- **One palette.** Every colour lives in [`src/core/palette.js`](src/core/palette.js). Shading is hue-shifted: lit snow is periwinkle-white and shadows get cooler and more saturated (never grey), against warm gold lantern pools and tree glow.
- **Toon shading from one shared shader.** Every solid object uses a single shader with a 4-band hue-shifted light ramp, a warm glow from the tree stepped into two rings, and a thin crisp rim. Each object's own look is switched on with `#define`s: gift ribbons, glowing bulbs, flat-shaded rocks, and the snow (contact shadows, light pools, a footprint path).
- **Ink outlines without post-processing.** Outlines use the inverted-hull trick, at a constant width in screen pixels, tinted a deep shade of each object's own hue (deep green on trees, deep violet on snow, deep red on gifts). Contact shadows, the lanterns' warm light pools and the path are computed directly in the snow shader. Glows are tight additive point sprites, not a bloom pass.
- **Painterly sky.** A saturated purple gradient with a warm magenta glow on the horizon, a flat moon, hand-drawn sparkle stars, and two layers of flat toon clouds (plus thin wisps) that drift and parallax as you orbit.
- **Wind and life.** One shared wind drives the pine sway (in the vertex shader, per-tree phase), the snow drift, a few wind-blown streaks and the snowman's scarf. Lanterns flicker slowly, their light pools breathe, and a faint sunburst turns behind the star.
- **GPU particles.** Snowfall and floating fairy dust are animated entirely in the vertex shader. Click sparkles use a small pooled system that only does work while particles are alive.
- **Springy animation.** Squash and stretch, hover puffs, and spins all run on small spring simulations.
- **Procedural sound.** The Web Audio API synthesizes the music-box chimes, a generative lullaby, soft wind and a reverb, so there are no audio files. Audio fully suspends when muted.
- **Fast on modest hardware.**
  - Instanced bulbs, baubles and pines.
  - Shaders are pre-compiled before the loader fades, so the first frames don't hitch.
  - Pixel ratio is capped at 2 and steps down automatically if the frame rate drops. If even 1x is too slow, a low tier drops the far clouds, wisps, star rays and streaks and thins the snow (force it with `?quality=low`).
  - Anti-aliasing (MSAA) is skipped on high-DPI screens.
  - Fewer snowflakes on small screens.
- **Accessible.** Respects `prefers-reduced-motion` (no fly-in intro, no auto-orbit, no sway, shake, bounce or drift: the scene holds still), and the sound button has proper labels and keyboard focus styles.

## Project structure

```
src/
├── index.html          page shell, loader and sound button
├── main.js             entry point
├── style.css
├── App.js              renderer, camera intro, controls, picking, frame loop
├── core/
│   ├── palette.js      every colour in the scene, in one place
│   ├── materials.js    the shared toon shader, wind + global uniforms
│   ├── outline.js      inverted-hull ink outlines (tinted per object)
│   ├── motion.js       prefers-reduced-motion flag
│   ├── Bouncy.js       spring-based squash & stretch
│   ├── Sound.js        procedural Web Audio sound kit
│   └── utils.js        seeded noise, island height, pine builder
└── world/
    ├── Sky.js          gradient sky, sparkle stars, moon
    ├── Clouds.js       flat toon cloud layers and wisps
    ├── Island.js       snowy top, rock base, blob shadows, light pools
    ├── Tree.js         scalloped tree, bulbs, baubles, star
    ├── Gifts.js
    ├── Snowman.js
    ├── Forest.js       interactive pines, bushes and stones
    ├── Decor.js        lanterns
    └── Particles.js    snow, streaks, motes, bursts, halos, star rays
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

Every colour is in [`src/core/palette.js`](src/core/palette.js): the snow light ramp (`light`), warm glow and pools (`warm`), sky, clouds, and the per-object outline inks (`ink`). If you change the sky's base colour, keep `--bg` in `src/style.css` in sync.

Other knobs live at the top of [`src/core/materials.js`](src/core/materials.js): `uGlowStrength` (the warm glow from the tree), `uWind` (wind direction and strength) and `uFogRange`.

## Browser support

Any browser with WebGL 2: current Chrome, Edge, Firefox and Safari (desktop and mobile).

## License

[MIT](LICENSE) © Chrysovalantis Constantinou
