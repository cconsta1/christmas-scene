import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import Stage from './Stage.js'
import { clamp, damp, lerp, smoothstep, reducedMotion } from './motion.js'
import { height, groundTiles, rangeGeometry, craters, heaps, MAX_CRATERS } from './terrain.js'
import GroomMap from './GroomMap.js'
import { snowMaterial, rangeMaterial } from './snow.js'
import Day, { air } from './Day.js'
import Physics, { block } from './Physics.js'
import Groomer from './Groomer.js'
import Blade from './Blade.js'
import Things from './Things.js'
import { Forest, Lift } from './Props.js'
import { ChristmasTree, TREE } from './Christmas.js'
import { Confetti, Fireworks, Shock } from './Party.js'
import { Fire, Halos, Plume } from './shaders.js'
import { Spray, Flakes } from './Spray.js'
import HillAudio from './HillAudio.js'

const SUN = new THREE.Vector3(-0.8, 0.44, -0.42).normalize()
const FLAME = new THREE.Color(0xff8a00)
const LAMPLIGHT = new THREE.Color(1, 0.5, 0.14)

const load = (url) => new GLTFLoader().loadAsync(url).then((g) => g.scene)

async function main() {
    const canvas = document.querySelector('canvas')
    const [machine, pines, props, festive, life] = await Promise.all([
        load('/models/groomer.glb'),
        load('/models/pines.glb'),
        load('/models/props.glb'),
        load('/models/festive.glb'),
        load('/models/life.glb'),
        document.fonts.load('900 80px "Anybody Title"', 'CORDUY'),
    ])

    // Three sizes of machine: phone, tablet, computer
    const touch = matchMedia('(pointer: coarse)').matches
    const mobile = Math.min(window.innerWidth, window.innerHeight) < 600
    const stage = new Stage(canvas, { fov: 38, near: 1, far: 700, exposure: 1.0, maxPixelRatio: mobile ? 1.75 : touch ? 1.5 : 2 })
    const { scene, camera, renderer } = stage

    /* Light and air ------------------------------------------------------ */

    const sun = new THREE.DirectionalLight()
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(touch || mobile ? 2048 : 4096)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.06
    sun.shadow.radius = 2.5
    const hemisphere = new THREE.HemisphereLight()
    scene.add(sun, sun.target, hemisphere)
    const day = new Day(scene, { sun, hemisphere, direction: SUN })

    // Reflections come from the same sky the scene is lit by
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envScene = new THREE.Scene()
    envScene.add(day.sky.clone(), new THREE.Mesh(new THREE.CircleGeometry(500, 24).rotateX(-Math.PI / 2).translate(0, -6, 0), new THREE.MeshBasicMaterial({ color: 0xc99bb4 })))
    scene.environment = pmrem.fromScene(envScene, 0, 1, 700).texture

    /* The hill ----------------------------------------------------------- */

    const groom = new GroomMap(renderer, mobile ? 2048 : touch ? 3072 : 4096)
    const snow = snowMaterial(groom)
    const snowUniforms = snow.userData.uniforms
    snowUniforms.uSun.value.copy(SUN)
    for (const geometry of groundTiles(mobile ? 320 : touch ? 480 : 640, 8)) {
        const tile = new THREE.Mesh(geometry, snow)
        tile.receiveShadow = true
        tile.castShadow = !touch
        scene.add(tile)
    }
    if (touch) {
        // Phones and tablets: the hill casts its shadow from a much coarser copy, held just under the surface
        const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
        for (const geometry of groundTiles(152, 4)) {
            const tile = new THREE.Mesh(geometry.translate(0, -0.45, 0), unseen)
            tile.castShadow = true
            scene.add(tile)
        }
        renderer.shadowMap.autoUpdate = false
    }
    const range = new THREE.Mesh(rangeGeometry(), rangeMaterial())
    range.frustumCulled = false
    scene.add(range)

    const physics = new Physics(touch ? 300 : 400)
    for (const model of [machine, props, festive, life]) model.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true
    })

    const hut = props.getObjectByName('Hut')
    hut.position.set(9, height(9, -58) - 0.1, -58)
    hut.rotation.y = -0.25
    hut.scale.setScalar(1.35)
    scene.add(hut)

    // The snow gun. Knock it and it fills the hill again.
    const gun = life.getObjectByName('SnowGun')
    const fan = life.getObjectByName('Fan')
    gun.position.set(38, height(38, 27) - 0.1, 27)
    gun.rotation.y = 0.9
    gun.scale.setScalar(1.5)
    fan.position.set(0, 2.35 + 1.13 * Math.sin(0.42), -0.15 - 1.13 * Math.cos(0.42))
    fan.rotation.order = 'XYZ'
    fan.rotation.x = 0.42
    gun.add(fan)
    scene.add(gun)
    scene.updateMatrixWorld(true)

    const forest = new Forest(scene, pines, touch, physics)
    forest.plant()
    const tree = new ChristmasTree(scene, festive, forest)
    const things = new Things(scene, physics, { festive, props, life, baubles: tree.baubles, small: touch })
    const fireworks = new Fireworks(scene, touch ? 3000 : 6000)
    const confetti = new Confetti(scene, SUN, touch ? 2200 : 5000)
    const shock = new Shock(scene)
    const fire = new Fire(scene)
    const lift = new Lift(scene, props)
    const spray = new Spray(scene)
    const flakes = new Flakes(scene, touch || mobile ? 700 : 1500)

    const hutSolid = { x: 9, z: -58, w: 3.6, d: 2.95, yaw: hut.rotation.y, top: 6 }
    const gunSolid = { x: 38, z: 27, w: 1.9, d: 2.2, yaw: gun.rotation.y, top: 5, gun: true }
    const solids = [...lift.solids, hutSolid, gunSolid]
    for (const o of solids) {
        if (o.r) physics.post(o.x, o.z, o.r, 10)
        else physics.wall(o.x, height(o.x, o.z) + o.top / 2, o.z, [o.w, o.top / 2, o.d], o.yaw)
    }

    // Lamps: pools of light on the snow, and a halo round each
    const windows = [-1.45, 1.45].map((x) => hut.localToWorld(new THREE.Vector3(x, 1.75, 2.35)))
    const halos = new Halos(scene, [
        ...things.lanterns.map((t) => ({ p: t.p, t, size: 4, color: LAMPLIGHT, day: 0.05, night: 0.5 })),
        ...windows.map((p) => ({ p, size: 4.6, color: LAMPLIGHT, day: 0.04, night: 0.45 })),
        { p: tree.tip, size: 6, color: LAMPLIGHT, day: 0.08, night: 0.6 },
    ])
    const pools = snowUniforms.uLights.value
    const out = hut.localToWorld(new THREE.Vector3(0, 0, 4.6))
    pools[8].set(out.x, out.z, 11, 0)
    pools[9].set(TREE.x, TREE.z, 15, 0)
    const lampMaterials = new Set()
    for (const model of [machine, props, life]) model.traverse((o) => o.material?.name === 'Lamp' && lampMaterials.add(o.material))
    for (const mesh of things.kinds.lantern.meshes) if (mesh.material.name === 'Lamp') lampMaterials.add(mesh.material)
    for (const material of lampMaterials) material.emissive.setRGB(1, 0.55, 0.18)

    const smoke = new Plume(scene, { from: hut.localToWorld(new THREE.Vector3(1.5, 5.6, -0.7)), along: new THREE.Vector3(0.5, 1.5, 0.1), count: 26, life: 7, spread: 2.2, size: 0.9, grow: 4.5, color: 0xffffff, alpha: 0.42 })
    const mouth = gun.localToWorld(new THREE.Vector3(0, 3.0, -1.4))
    const jet = new Plume(scene, { from: mouth, along: new THREE.Vector3(0, 0.42, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), gun.rotation.y).multiplyScalar(9), count: touch ? 60 : 110, life: 2.6, spread: 7, size: 0.7, grow: 4.2, color: 0xffffff, alpha: 0.3, fall: 1.5 })

    const parked = () => (stage.portrait ? { x: 5, z: 41, heading: 0.9 } : { x: 14, z: 37, heading: 1.05 })
    const groomer = new Groomer(scene, machine, parked())
    const audio = new HillAudio()
    const blade = new Blade(scene, groomer, snowUniforms, physics)

    const title = () => {
        const wide = !stage.portrait
        groom.write(wide ? ['CORDUROY'] : ['CORDU', 'ROY'], { family: '"Anybody Title"', width: wide ? 54 : 31, x: wide ? -4 : 0, top: wide ? 16 : 5, stretch: wide ? 2.9 : 2.5 })
    }
    title()

    /* Trouble ------------------------------------------------------------ */

    let shake = 0
    let flash = 0
    let slideRest = 0
    let honking = false
    const event = { x: 0, y: 0, z: 0, pull: 0, mix: 0, sky: 0, tip: 0 } // something worth looking at
    const watch = (x, y, z, pull, sky = 0) => {
        if (event.sky && !sky && event.pull > 0.4) return // a display outranks a bang
        if (Math.hypot(groomer.position.x - x, groomer.position.z - z) < 75) Object.assign(event, { x, y, z, pull, sky })
    }

    const slide = (z) => {
        const x = groomer.position.x
        if (slideRest > 0) return
        slideRest = 9
        things.avalanche(Math.sign(x), z)
        audio.rumble()
        shake = Math.max(shake, 0.5)
    }

    function explode(x, y, z, power) {
        const hole = { x, z, r: 4.4 * power, depth: 1.15 * power }
        const index = craters.length < MAX_CRATERS ? craters.push(hole) - 1 : 0
        craters[index] = hole
        groom.crater(index, hole)
        spray.explosion(x, height(x, z), z, power)
        fire.blast(x, y + 0.8, z, 5 * power)
        fireworks.burst(x, y + 0.5, z, FLAME, 110, 34, { other: LAMPLIGHT, life: 0.8, width: 0.2, tail: 0.12, weight: 14 })
        confetti.burst(x, y + 1, z, reducedMotion ? 60 : touch ? 170 : 380, 44 * power)
        if (!reducedMotion) {
            fireworks.comets(x, y + 1, z, touch ? 5 : 7)
            shock.burst(x, y, z, 17 * power)
        }
        physics.reshape(x, z, hole.r + 1)
        audio.boom()
        watch(x, y, z, 1)
        const near = Math.max(0, 1 - Math.hypot(groomer.position.x - x, groomer.position.z - z) / 60)
        shake = Math.min(1.5, shake + 0.25 + near)
        flash = Math.max(flash, near)
        groomer.blast(x, z, power, reducedMotion)
        things.blast(x, y, z, power)
        blade.blast(x, z, hole.r, spray)
        for (const t of forest.items) {
            const dx = t.x - x
            const dz = t.z - z
            const d = Math.hypot(dx, dz) || 1
            if (d > 24 || t.down) continue
            const push = (25 - d) * 0.8
            forest.hit(t, (dx / d) * push, (dz / d) * push, spray)
            if (d < 9 * power) forest.fell(t, (dx / d) * push, (dz / d) * push)
        }
        if (Math.hypot(TREE.x - x, TREE.z - z) < 17) things.shed(30, (TREE.x - x) * 0.4, (TREE.z - z) * 0.4)
        if (Math.abs(x) > 62) slide(z)
    }
    const launch = (x, y, z) => {
        fireworks.launch(x, y, z)
        confetti.burst(x, y + 1, z, touch ? 120 : 260, 40)
        watch(x, y + 9, z, 3.4, 1)
        spray.puff(x, y, z, 30, 6, 1.2)
        audio.fwump(0.8)
    }

    // The sound travels outward, and things react when it reaches them
    const waves = []
    function honk(on) {
        if (on === honking) return
        honking = on
        audio.unlock()
        audio.honk(on)
        groomer.horn = on ? 1 : 0
        if (!on) return
        const { x, z } = groomer.position
        waves.push({ x, z, r: 0 })
        things.honk(x, z)
        tree.honk()
        if (Math.hypot(TREE.x - x, TREE.z - z) < 24) things.shed(1)
        if (Math.abs(x) > 40 && Math.abs(x) < 112) slide(z)
    }
    function spread(dt) {
        for (const wave of waves) {
            const from = wave.r
            wave.r += 62 * dt
            for (const t of forest.items) {
                const dx = t.x - wave.x
                const dz = t.z - wave.z
                const d = Math.hypot(dx, dz)
                if (t.down || d < from || d >= wave.r) continue
                const push = 4.5 * (1 - d / 34)
                forest.hit(t, (dx / (d || 1)) * push, (dz / (d || 1)) * push, spray)
            }
        }
        if (waves.length && waves[0].r > 34) waves.shift()
    }

    /* Hands -------------------------------------------------------------- */

    const keys = new Set()
    const startButton = document.getElementById('start')
    const DRIVE = { ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ShiftLeft: 'boost', ShiftRight: 'boost' }
    window.addEventListener('keydown', (e) => {
        if (e.metaKey || e.ctrlKey) return
        if (!started && (DRIVE[e.code] || e.code === 'KeyH' || e.code === 'Space' || e.code === 'Enter')) {
            e.preventDefault()
            begin()
        }
        if (e.code === 'KeyH' || (e.code === 'Space' && !e.target.closest('button, a'))) {
            e.preventDefault()
            return honk(true)
        }
        if (e.code === 'KeyB' && !e.repeat && started) moveBlade()
        if (e.code === 'KeyM' && !e.repeat) audio.toggle()
        if (e.code === 'KeyR' && !e.repeat && started) refresh()
        if (!DRIVE[e.code]) return
        keys.add(DRIVE[e.code])
        e.preventDefault()
    })
    window.addEventListener('keyup', (e) => {
        if (e.code === 'KeyH' || e.code === 'Space') honk(false)
        keys.delete(DRIVE[e.code])
    })
    window.addEventListener('blur', () => {
        keys.clear()
        honk(false)
    })
    const toot = () => {
        honk(true)
        setTimeout(() => honk(false), 450)
    }
    const moveBlade = () => {
        if (!groomer.running || blade.backing) return
        audio.unlock()
        blade.toggle(audio)
    }

    const pointers = new Map()
    let hold = null // a mouse held down: drive toward it
    let stick = null // a thumb: drive the way it is pushed, from wherever it landed
    const REACH = 54
    const orbit = { yaw: 0, tilt: 0.44, zoom: 1, wantYaw: 0, wantTilt: 0.44, wantZoom: 1 }
    const FAR = 4 // zoomed right out, the whole run from above
    let pinch = null
    let tap = null // fingers down together, and how far they have moved: a tap honks, two fingers move the blade
    let second = null // a finger put down while another drives: it can honk without stopping the machine
    const still = (touch) => touch.moved < 14 && performance.now() - touch.at < 320
    const ring = document.getElementById('stick')
    const nub = ring.firstElementChild
    const showStick = () => {
        ring.hidden = !stick?.driving
        if (ring.hidden) return
        ring.style.transform = `translate(${stick.x}px, ${stick.y}px)`
        nub.style.transform = `translate(${stick.dx}px, ${stick.dy}px)`
    }
    // Keeps Safari from waiting to see whether a touch is a scroll, a zoom or a text selection
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('pointerdown', (e) => {
        canvas.setPointerCapture(e.pointerId)
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (stick?.driving && !second) {
            second = { id: e.pointerId, at: performance.now(), moved: 0 }
            return
        }
        const first = pointers.size === 1 && e.button === 0
        if (first) tap = { at: performance.now(), moved: 0, fingers: 1, touch: e.pointerType !== 'mouse' }
        else if (tap) tap.fingers = pointers.size
        second = null
        hold = first && e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null
        stick = first && !hold && started ? { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, driving: false } : null
        pinch = null
        showStick()
    })
    canvas.addEventListener('pointermove', (e) => {
        const p = pointers.get(e.pointerId)
        if (!p) return
        const dx = e.clientX - p.x
        const dy = e.clientY - p.y
        p.x = e.clientX
        p.y = e.clientY
        if (tap) tap.moved += Math.hypot(dx, dy)
        if (second?.id === e.pointerId) {
            second.moved += Math.hypot(dx, dy)
            if (second.moved < 14) return
            // Both fingers mean to look around
            second = stick = null
            showStick()
        }
        if (hold) {
            hold.x = p.x
            hold.y = p.y
            return
        }
        if (stick) {
            stick.dx = p.x - stick.x
            stick.dy = p.y - stick.y
            const far = Math.hypot(stick.dx, stick.dy)
            if (far > 6) stick.driving = true
            if (far > REACH) {
                // The base is towed along, so turning back is always a short move
                const over = 1 - REACH / far
                stick.x += stick.dx * over
                stick.y += stick.dy * over
                stick.dx -= stick.dx * over
                stick.dy -= stick.dy * over
            }
            return showStick()
        }
        orbit.wantYaw -= (dx * 0.005) / pointers.size
        orbit.wantTilt = clamp(orbit.wantTilt + (dy * 0.004) / pointers.size, 0.16, 1.2)
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()]
            const d = Math.hypot(a.x - b.x, a.y - b.y)
            if (pinch) orbit.wantZoom = clamp((orbit.wantZoom * pinch) / d, 0.6, FAR)
            pinch = d
        }
    })
    const letGo = (e) => {
        pointers.delete(e.pointerId)
        const lifted = e.type === 'pointerup'
        if (second?.id === e.pointerId) {
            if (lifted && still(second)) toot()
            second = null
            return
        }
        hold = stick = pinch = second = null
        showStick()
        if (pointers.size) return
        if (lifted && started && tap?.touch && still(tap)) {
            if (tap.fingers === 1) toot()
            else if (tap.fingers === 2) moveBlade()
        }
        tap = null
    }
    canvas.addEventListener('pointerup', letGo)
    canvas.addEventListener('pointercancel', letGo)
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault()
        orbit.wantZoom = clamp(orbit.wantZoom * Math.exp(e.deltaY * 0.0012), 0.6, FAR)
    }, { passive: false })

    /* Controls ----------------------------------------------------------- */

    let snowing = null
    const refresh = () => (snowing ??= 0)
    if (!touch) document.getElementById('keys').textContent = 'Arrow keys drive. H honks. B moves the blade.'

    let started = false
    function begin() {
        if (started || startButton.disabled) return
        started = true
        document.getElementById('intro').hidden = true
        audio.unlock()
        audio.whenReady(() => audio.crank())
        setTimeout(() => {
            for (const p of groomer.wake()) spray.puff(p.x, p.y, p.z, 34, 6, 1)
        }, 600)
    }
    startButton.addEventListener('click', begin)

    function refill() {
        groom.clear()
        craters.length = 0
        groomer.combed = 0
        blade.reset()
        physics.reshapeAll()
        things.reset(groomer.position)
        tree.settled = false
        forest.refresh()
    }

    /* Every frame -------------------------------------------------------- */

    const focus = new THREE.Vector3(0, height(0, 8), 8)
    const wantFocus = new THREE.Vector3()
    const wantCamera = new THREE.Vector3()
    const ndc = new THREE.Vector3()
    let intro = 1 // 1 = title framing, 0 = following the machine
    let bladeMix = 0
    let clearance = 0
    let distance = 0
    let hitCooldown = 0
    let handled = 0

    function command() {
        if (!groomer.running || groomer.shedding < 0.6) return { throttle: 0, steer: 0 }
        if (keys.size && [...keys].some((k) => k !== 'boost')) {
            return {
                throttle: (keys.has('f') ? 1 : 0) - (keys.has('b') ? 1 : 0) || (keys.has('l') || keys.has('r') ? 0.18 : 0),
                steer: (keys.has('l') ? 1 : 0) - (keys.has('r') ? 1 : 0),
                boost: keys.has('boost'),
            }
        }
        const c = Math.cos(orbit.yaw)
        const s = Math.sin(orbit.yaw)
        if (stick) {
            const push = Math.hypot(stick.dx, stick.dy)
            if (push < 7) return { throttle: 0, steer: 0 }
            // The hill is seen at a slant, so up the screen is further than it looks
            const dy = stick.dy * 1.25
            const out = groomer.steerToward(stick.dx * c + dy * s, -stick.dx * s + dy * c, clamp(push / (REACH * 0.8), 0.3, 1))
            out.boost = out.throttle > 0.93
            return out
        }
        if (hold) {
            // Drive toward the pointer: its offset from the machine, turned into the hill's plane
            ndc.copy(groomer.position).project(camera)
            const mx = (ndc.x * 0.5 + 0.5) * window.innerWidth
            const my = (0.5 - ndc.y * 0.5) * window.innerHeight
            const dx = hold.x - mx
            const dy = (hold.y - my) / Math.max(0.45, Math.sin(orbit.tilt))
            const reach = Math.hypot(dx, dy)
            if (reach < 26) return { throttle: 0, steer: 0 }
            const strength = clamp(reach / (Math.min(window.innerWidth, window.innerHeight) * 0.34), 0.25, 1)
            const out = groomer.steerToward(dx * c + dy * s, -dx * s + dy * c, strength)
            out.boost = strength === 1 && out.throttle > 0.95 && reach > Math.min(window.innerWidth, window.innerHeight) * 0.6
            return out
        }
        return { throttle: 0, steer: 0 }
    }

    /** Things that do not move, or not until they are hit hard enough */
    function collide(dt, throttle) {
        const p = groomer.position
        const vel = groomer.velocity
        hitCooldown -= dt
        const knock = (speed) => {
            if (speed < 2 || hitCooldown > 0) return
            audio.knock()
            groomer.pitch.velocity += 1.2
            shake = Math.max(shake, speed * 0.02)
            hitCooldown = 0.3
        }
        for (const solid of solids) {
            if (p.y > height(solid.x, solid.z) + (solid.top ?? 9)) continue
            const speed = block(groomer, solid)
            if (speed > 1 && solid.gun) refresh()
            knock(speed)
        }
        for (const item of forest.items) {
            if (item.down || Math.abs(item.x - p.x) > 8 || Math.abs(item.z - p.z) > 8 || p.y > item.y + 5 * item.scale) continue
            const strength = forest.strength(item)
            const speed = block(groomer, forest.solid(item), strength)
            // Leaning on it for a moment does it too, so no pine can pin the machine
            item.strain = Math.max(0, (item.strain ?? 0) + (speed >= 0 && throttle ? 2 : -1) * dt)
            const gives = !item.town && item.strain > 0.3
            if (speed > strength || gives) {
                item.strain = 0
                const k = Math.sign(throttle || 1) * 6
                const [px, pz] = speed > strength ? [vel.x, vel.z] : [groomer.forwardX * k, groomer.forwardZ * k]
                forest.hit(item, px, pz, spray)
                forest.fell(item, px, pz)
                audio.snap(item.scale)
                vel.multiplyScalar(1 - 0.09 * item.scale)
                groomer.roll.velocity += (Math.random() - 0.5) * 1.5 * item.scale
                shake = Math.max(shake, 0.12 * item.scale)
                continue
            }
            if (speed > 0.8 && forest.hit(item, vel.x * 0.4, vel.z * 0.4, spray)) audio.rustle()
            if (item.town && speed > 3) things.shed(3, vel.x * 0.3, vel.z * 0.3)
            knock(speed)
        }
        // A big snowball or an avalanche takes trees with it
        for (const t of [...things.boulders, ...things.kinds.ball.list]) {
            if (t.gone || t.off || t.resting || t.scale < 0.8) continue
            const speed = Math.hypot(t.was.x, t.was.z)
            if (speed < 5) continue
            for (const item of forest.items) {
                if (item.down || Math.abs(item.x - t.p.x) > 3 || Math.hypot(item.x - t.p.x, item.z - t.p.z) > t.scale + 0.5) continue
                if (forest.hit(item, t.was.x, t.was.z, spray)) audio.rustle()
                if (speed * t.scale > forest.strength(item) * 2.4 && forest.fell(item, t.was.x, t.was.z)) audio.snap(item.scale)
            }
        }
        groomer.sync()
    }

    let sprayDebt = 0
    function throwSnow(dt, input) {
        const p = groomer.position
        // Spinning tracks throw as much as moving ones
        const pace = Math.max(Math.abs(groomer.speed), groomer.spin * 1.6)
        if (groomer.landed) {
            const hit = groomer.landed
            groomer.landed = 0
            if (hit > 3.5) {
                for (const side of [-1.6, 1.6]) spray.puff(p.x - groomer.forwardZ * side, p.y, p.z + groomer.forwardX * side, 26, 3 + hit * 0.3, 1.2)
                groom.dent(p.x, p.z, 2.6, Math.min(0.45, hit * 0.035))
                audio.fwump(hit / 14)
            }
        }
        if (!groomer.grounded || pace < 1) return
        sprayDebt += dt * (pace * 16 + Math.abs(groomer.slip) * 60)
        while (sprayDebt > 1) {
            sprayDebt--
            const fx = groomer.forwardX
            const fz = groomer.forwardZ
            const side = Math.random() < 0.5 ? -1 : 1
            const front = groomer.speed > 1 && blade.down && Math.random() < 0.6
            const along = front ? 3.6 : -3.9
            const across = side * (front ? 2 + Math.random() * 0.4 : Math.random() * 2.2)
            spray.emit(
                p.x + fx * along - fz * across,
                p.y + 0.3,
                p.z + fz * along + fx * across,
                groomer.velocity.x * (front ? 0.75 : 0.25) - fz * side * (1 + pace * 0.22) * Math.random() * 1.6,
                (front ? 1.4 : 0.7) + pace * 0.16 * Math.random() * 1.4,
                groomer.velocity.z * (front ? 0.75 : 0.25) + fx * side * (1 + pace * 0.22) * Math.random() * 1.6,
                0.14 + Math.random() ** 2 * 0.6,
                0.5 + Math.random() * 0.8
            )
        }
    }

    function moveCamera(dt) {
        const { position: p, velocity } = groomer
        intro = damp(intro, started ? 0 : 1, started ? 1.3 : 100, dt)
        // Look over the cab at what the blade is holding
        bladeMix = damp(bladeMix, blade.down ? 1 : 0, 2, dt)
        // Zooming out climbs as well, until you are looking down on what you have drawn
        const high = smoothstep(1.3, FAR, orbit.zoom)
        for (const [value, want] of [['yaw', 'wantYaw'], ['tilt', 'wantTilt'], ['zoom', 'wantZoom']]) orbit[value] = damp(orbit[value], orbit[want], 9, dt)

        // Look a little ahead of where the machine is going
        wantFocus.set(p.x + velocity.x * 0.42, p.y + 0.8, p.z + velocity.z * 0.42)
        const titleZ = stage.portrait ? 24 : 21
        const phone = stage.portrait && window.innerWidth < 600 // the panel takes the bottom third
        const short = window.innerHeight < 480 // a phone on its side: leave room for the panel
        if (intro > 0.001) wantFocus.lerp(ndc.set(0, height(0, titleZ) + (short ? -1.4 : phone ? -4.4 : 1.6), titleZ), intro)
        if (groomer.returned) {
            // Cut rather than fly the camera across the whole map
            groomer.returned = false
            focus.copy(wantFocus).setY(height(p.x, p.z) + 6)
            clearance = 0
        }
        // Pull back and lean toward an explosion or a display, then settle again
        event.pull = Math.max(0, event.pull - dt * 0.6)
        event.mix = damp(event.mix, Math.min(1, event.pull * 1.6), event.pull ? 4.5 : 1.6, dt)
        event.tip = damp(event.tip, event.pull ? event.sky : 0, 2.2, dt)
        if (event.mix > 0.001) wantFocus.lerp(ndc.set(event.x, event.y, event.z), event.mix * 0.42)
        focus.lerp(wantFocus, 1 - Math.exp(-4.2 * dt))

        const follow = (stage.portrait ? 30 : 23) + Math.min(8, Math.abs(groomer.speed) * 0.36)
        const titleDistance = phone ? 69 : stage.portrait ? 60 : Math.max(short ? 54 : 46, 88 / camera.aspect)
        distance = lerp(follow * orbit.zoom, titleDistance, intro) + event.mix * 11 * (1 - intro * 0.6)
        const lean = orbit.tilt + 0.2 * bladeMix * (1 - smoothstep(0.55, 0.95, orbit.tilt))
        const tilt = lerp(lerp(lerp(lean, 1.2, high), 0.19, intro), 0.15, event.tip * 0.85)
        const yaw = orbit.yaw * (1 - high)
        wantCamera.set(Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)).multiplyScalar(distance).add(focus)
        // Rise over any cliff standing between the camera and the machine
        let rise = 0
        for (let i = 1; i <= 8; i++) {
            const t = i / 8
            const ground = height(lerp(focus.x, wantCamera.x, t), lerp(focus.z, wantCamera.z, t)) + 1.2 + t * 1.6
            rise = Math.max(rise, (ground - lerp(focus.y, wantCamera.y, t)) / t)
        }
        clearance = damp(clearance, rise, rise > clearance ? 7 : 1.8, dt)
        wantCamera.y += clearance
        camera.position.copy(wantCamera)
        shake = damp(shake, 0, 3.4, dt)
        if (!reducedMotion && shake > 0.01) {
            const t = performance.now() / 1000
            camera.position.x += Math.sin(t * 47) * shake * 0.5
            camera.position.y += Math.sin(t * 59 + 1) * shake * 0.6
        }
        camera.lookAt(focus)

        // Keep the shadow map on what is in view, snapped so shadows do not crawl
        const span = lerp(lerp(42, 62, intro), 90, high)
        const cam = sun.shadow.camera
        if (Math.abs(cam.right - span) > 0.5) {
            cam.left = cam.bottom = -span
            cam.right = cam.top = span
            cam.near = 10
            cam.far = 420
            cam.updateProjectionMatrix()
        }
        const texel = (span * 2) / sun.shadow.mapSize.x
        const snap = Math.max(texel * 8, 1)
        sun.target.position.set(Math.round(focus.x / snap) * snap, Math.round(focus.y / snap) * snap, Math.round((focus.z - 10 * (1 - high)) / snap) * snap)
        sun.position.copy(sun.target.position).addScaledVector(SUN, 200)
        day.sky.position.copy(camera.position)
    }

    stage.onResize((w, h) => {
        const pixels = (h * stage.pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
        spray.material.uniforms.uScale.value = pixels
        flakes.uniforms.uScale.value = pixels
        for (const part of [halos, smoke, jet]) part.uniforms.uScale.value = pixels
    })

    // Turned round on the start screen: comb the name again to fit
    let upright = stage.portrait
    stage.onResize(() => {
        if (started || upright === stage.portrait) return
        upright = stage.portrait
        groom.clear()
        title()
        const { x, z, heading } = parked()
        groomer.position.set(x, height(x, z), z)
        groomer.heading = heading
        groomer.returned = true
    })

    /** The hour, and every lamp that depends on it */
    function light(dt, time) {
        day.update(dt, time, started && !reducedMotion)
        const night = air.uNight.value
        document.body.classList.toggle('is-night', night > 0.6)
        const flicker = reducedMotion ? 1 : 0.94 + 0.06 * Math.sin(time * 9) * Math.sin(time * 5.3)
        for (const material of lampMaterials) material.emissiveIntensity = 0.8 + 3.4 * night
        things.lanterns.forEach((t, i) => pools[i].set(t.p.x, t.p.z, 9, t.gone ? 0 : (0.12 + 0.95 * night) * flicker))
        pools[8].w = 0.1 + 0.8 * night
        pools[9].w = 0.05 + 0.5 * night
        const flame = fire.brightest
        if (flame) pools[10].set(flame.mesh.position.x, flame.mesh.position.z, 26, 2.2 * (1 - flame.age))
        else pools[10].w = 0
        for (const lamp of halos.lamps) if (lamp.t) lamp.hidden = lamp.t.gone
        halos.update()
        snowUniforms.uHead.value.set(groomer.position.x + groomer.forwardX * 1.5, groomer.position.z + groomer.forwardZ * 1.5, groomer.forwardX, groomer.forwardZ)
        snowUniforms.uHeadOn.value = groomer.running ? night * night * 1.5 : 0
        fan.rotation.z = -time * (snowing === null ? 9 : 26)
        jet.uniforms.uForce.value = damp(jet.uniforms.uForce.value, snowing === null ? 1 : 1.9, 3, dt)
    }

    let beat = 0
    function update(dt, time) {
        // Shadows at half rate are not noticed. Steering at half rate is.
        if (touch) renderer.shadowMap.needsUpdate = (beat++ & 1) === 0
        const input = blade.drive(command())
        const jumped = groomer.returned
        groomer.update(dt, input)
        collide(dt, input.throttle)
        // Pushing things is work
        groomer.velocity.multiplyScalar(Math.exp(-Math.min(2.4, physics.burden() * 0.14) * dt))
        blade.update(dt, input, { spray, audio })

        physics.drive(groomer, jumped || groomer.returned)
        physics.step(dt)
        physics.shrug(dt, groomer)
        things.update(dt, { groomer, map: groom, spray, audio, explode, launch })
        spread(dt)
        slideRest -= dt
        forest.update(dt, groomer)
        tree.update(dt, time, things)
        fire.update(dt)
        shock.update(dt)
        confetti.update(dt)
        light(dt, time)
        fireworks.update(dt, audio)
        flash = damp(flash, 0, 11, dt)
        renderer.toneMappingExposure = 1 + (reducedMotion ? 0 : flash * 0.55)
        if (!reducedMotion) lift.update(dt, time)
        throwSnow(dt, input)
        spray.update(dt)
        groomer.groom(groom)

        if (snowing !== null) {
            // A quick heavy fall fills every track, then the hill starts over
            snowing += dt
            flakes.uniforms.uHeavy.value = smoothstep(0, 0.6, snowing) * (1 - smoothstep(2.6, 4, snowing))
            snowUniforms.uFresh.value = smoothstep(0.5, 2.8, snowing)
            if (snowing > 2.9 && handled !== 1) {
                handled = 1
                refill()
            }
            if (snowing > 2.95) snowUniforms.uFresh.value = 0
            if (snowing > 4) {
                snowing = null
                handled = 0
            }
        }
        groom.flush()

        flakes.uniforms.uTime.value = reducedMotion ? 0 : time
        flakes.uniforms.uCenter.value.copy(camera.position).lerp(focus, 0.5)
        moveCamera(dt)
        audio.drive({ speed: groomer.speed, throttle: input.throttle, grounded: groomer.grounded, lift: smoothstep(1.3, FAR, orbit.zoom), load: blade.load, spin: groomer.spin })
    }

    if (import.meta.env.DEV) window.__app = { begin, audio, blade, heaps, stage, groomer, groom, things, physics, confetti, forest, tree, fireworks, fire, craters, orbit, day, solids, height, block, refresh }
    // Land the camera before the first frame rather than sliding into place
    for (let i = 0; i < 60; i++) moveCamera(0.1)
    if (reducedMotion) lift.update(0.01, 0)
    await stage.start(update)
    startButton.disabled = false
    startButton.textContent = 'Start'
}

main().then(() => sessionStorage.removeItem('retried')).catch((error) => {
    console.error(error)
    // A busy phone can drop the graphics context while loading. That deserves one more go.
    const gl = document.querySelector('canvas').getContext('webgl2')
    if (gl?.isContextLost() && !sessionStorage.getItem('retried')) {
        sessionStorage.setItem('retried', '1')
        return location.reload()
    }
    if (gl) document.querySelector('.failed').textContent = 'The graphics stopped while loading. Close a few tabs and reload.'
    document.querySelector('.failed').hidden = false
})
