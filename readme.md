# Corduroy

Christmas on a ski hill, in the browser, built with Three.js. One hill, one snow groomer, an air horn and far too much dynamite. There is nothing to win: drive around and run into things.

![Corduroy: a snowed-under red groomer below the word CORDUROY combed into a mountain, with a Christmas tree behind](docs/corduroy.png)

| Do this | And |
| --- | --- |
| On a touch screen, drag anywhere | The groomer goes the way you push, like a thumb stick |
| With a mouse, hold on the hill | The groomer drives toward the pointer |
| Arrow keys or WASD, Shift to go faster | Same, from the keyboard |
| Tap the screen, H or Space | Trees shed snow, snowmen jump and turn round |
| Tap with two fingers, or B | Drops the blade, or raises it. Down, it gathers snow. Too much and the groomer stalls, then backs up and leaves a heap |
| Two-finger drag, right-drag, scroll | Look around and zoom. All the way out shows the hill, and what you have combed into it, from above |
| Bump the red snow gun, or R | Snow fills every track and crater, and everything goes back in its place |
| M | Mutes, on a keyboard |

Things to try:

- Push a crate of dynamite. A knock lights the fuse, a hard one shortens it, and one blast sets off the next.
- Drive through the wall of ice blocks.
- Knock down a pine. It takes some speed, and more for a big one.
- Stay for the night. Dusk, stars and northern lights, dawn and day take about four and a half minutes.
- Honk close to the cliffs. That starts an avalanche.
- Hit a box of rockets.
- Drive through the slalom gates. They come apart.
- Fill the blade, then take the heap it leaves as a jump. Or put dynamite in it.
- Drive off the back of the mountain.

Works on iPhone, iPad and computers. It needs WebGL 2. There is no music: every sound comes from what you do, and on iPhone and iPad it plays even with the silent switch on. Turn it down with the volume buttons.

## Run it

Needs Node.js 20.19 or newer.

```bash
npm install
npm run dev
npm run build     # static site in dist/
```

## How it works

- **Snow** ([`GroomMap.js`](src/GroomMap.js), [`snow.js`](src/snow.js)): a texture (4096² on computers, 3072² on tablets, 2048² on phones) records how far the snow is pressed down and how far each point was from the middle of the comb. The shader draws the ridges from that distance, so they stay sharp at any zoom.
- **Groomer** ([`Groomer.js`](src/Groomer.js)): a small hand-written vehicle model with sideways slip, suspension springs and flight.
- **Blade** ([`Blade.js`](src/Blade.js)): what it holds slows the machine. A heap it leaves is part of the hill: the terrain function and the snow shader use the same shape.
- **Physics** ([`Physics.js`](src/Physics.js), [`Things.js`](src/Things.js)): everything loose is a body in [Rapier](https://rapier.rs), asleep until something touches it. The groomer keeps its own driving model and pushes through that world with its true outline: blade, cab, tracks and tiller. Anything that stays against it is worked off to the side, so nothing rides along. Craters and heaps change the terrain for both.
- **Light** ([`Day.js`](src/Day.js), [`shaders.js`](src/shaders.js)): one clock drives the sky, the sun, the fog and the lamps. Lanterns, windows, headlamps and explosions light the snow inside its own shader, which costs far less than real lights. Ice, fireballs, smoke and glows are shaders too.
- **Confetti and fireworks** ([`Party.js`](src/Party.js)): each scrap and spark is written to the graphics card once, when it is thrown, and flies in the vertex shader. Confetti lands on the snow and stays there for a while.
- **Christmas** ([`Christmas.js`](src/Christmas.js)): the tree, its lights and its star.
- **Models** ([`art/models.py`](art/models.py)): built by script in Blender. Rebuild with `blender -b --factory-startup -P art/models.py`.
- **Forest and ski lift** ([`Props.js`](src/Props.js)): pines sway in the wind, bend when brushed, and fall when hit hard or leaned on. The lift runs on one loop of rope.
- **Frame rate** ([`Stage.js`](src/Stage.js)): resolution steps down before frame rate does. Add `?fps` to the address to see both.
- **Type**: [Anybody](https://github.com/Etcetera-Type-Co/Anybody), trimmed to the characters used, under the [SIL Open Font License](static/fonts/OFL.txt).
- **Reduced motion**: with `prefers-reduced-motion`, the lift and falling snow stay still, the hour stays at dusk, and explosions do not shake, flash or flip the groomer.

The first concept frame is in [`docs/directions`](docs/directions).

## License

[MIT](LICENSE) © Chrysovalantis Constantinou
