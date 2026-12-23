# Corduroy

Christmas on a ski hill, in the browser, built with Three.js. Three presents fell off in the night. You have a snow groomer, an air horn and far too much dynamite. Get them back to the tree.

![Corduroy: a snowed-under red groomer below the word CORDUROY combed into a mountain, with a Christmas tree behind](docs/corduroy.png)

| Do this | And |
| --- | --- |
| On a touch screen, drag anywhere | The groomer goes the way you push, like a thumb stick |
| With a mouse, hold on the hill | The groomer drives toward the pointer |
| Arrow keys or WASD, Shift to go faster | Same, from the keyboard |
| Honk button, H or Space | Lost presents jump and arrows point to them. Trees shed snow, snowmen turn round |
| Yellow button or B | Drops the blade, or raises it. Down, it gathers snow. Too much and the groomer stalls, then backs up and leaves a heap |
| Two-finger drag, right-drag, scroll | Look around and zoom |
| Lift view | See the hill, and what you have combed into it, from above |
| Fresh snow | Fills every track and crater, and puts everything back |

Things to try:

- Push a crate of dynamite. A knock lights the fuse, a hard one shortens it, and one blast sets off the next.
- Blow a present down from the cliffs instead of driving up for it.
- Honk close to the cliffs. That starts an avalanche.
- Hit a box of rockets.
- Drive through the slalom gates. They come apart.
- Fill the blade, then take the heap it leaves as a jump. Or put dynamite in it.
- Drive off the back of the mountain.

Works on iPhone, iPad and computers. It needs WebGL 2. There is no music: every sound comes from what you do, and on iPhone and iPad it plays even with the silent switch on, so use Mute in the game.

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
- **Crates and presents** ([`Boxes.js`](src/Boxes.js)): small rigid bodies, solved at their eight corners. Everything else loose is a sphere, so there is no physics engine to download. Craters change the terrain height itself, so you can drive into them.
- **Christmas** ([`Christmas.js`](src/Christmas.js)): the tree, its lights and the fireworks.
- **Models** ([`art/models.py`](art/models.py)): built by script in Blender. Rebuild with `blender -b --factory-startup -P art/models.py`.
- **Slalom gates and ski lift** ([`Props.js`](src/Props.js)): two poles and a panel, each its own body once hit. The lift runs on one loop of rope.
- **Frame rate** ([`Stage.js`](src/Stage.js)): resolution steps down before frame rate does. Add `?fps` to the address to see both.
- **Type**: [Anybody](https://github.com/Etcetera-Type-Co/Anybody), trimmed to the characters used, under the [SIL Open Font License](static/fonts/OFL.txt).
- **Reduced motion**: with `prefers-reduced-motion`, the lift and falling snow stay still, and explosions do not shake, flash or flip the groomer.

The first concept frame is in [`docs/directions`](docs/directions).

## License

[MIT](LICENSE) © Chrysovalantis Constantinou
