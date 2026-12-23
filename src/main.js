import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import Stage from './Stage.js'
import { clamp, damp, lerp, smoothstep, reducedMotion } from './motion.js'
import { height, groundTiles, rangeGeometry, normalAt, craters, heaps, MAX_CRATERS } from './terrain.js'
import GroomMap from './GroomMap.js'
import { snowMaterial, rangeMaterial } from './snow.js'
import Groomer from './Groomer.js'
import Blade from './Blade.js'
import { Forest, Gates, Balls, Lift } from './Props.js'
import Boxes from './Boxes.js'
import { ChristmasTree, Fireworks, TREE } from './Christmas.js'
import { Spray, Flakes } from './Spray.js'
import HillAudio from './HillAudio.js'

const SUN = new THREE.Vector3(-0.8, 0.44, -0.42).normalize()
const HORIZON = new THREE.Color(0xfff0d6)
const FIRE = new THREE.Color(0xff8a00)
const RED = new THREE.Color(0xe01b0e)
const HAZE = new THREE.Color(0xb4d3e8)

const load = (url) => new GLTFLoader().loadAsync(url).then((g) => g.scene)

async function main() {
    const canvas = document.querySelector('canvas')
    const [machine, pines, props, festive] = await Promise.all([
        load('/models/groomer.glb'),
        load('/models/pines.glb'),
        load('/models/props.glb'),
        load('/models/festive.glb'),
        document.fonts.load('900 80px "Anybody Title"', 'CORDUY'),
    ])

    // Three sizes of machine: phone, tablet, computer
    const touch = matchMedia('(pointer: coarse)').matches
    const mobile = Math.min(window.innerWidth, window.innerHeight) < 600
    const stage = new Stage(canvas, { fov: 38, near: 1, far: 700, exposure: 1.0, maxPixelRatio: mobile ? 1.75 : touch ? 1.5 : 2 })
    const { scene, camera, renderer } = stage

    /* Light and air ------------------------------------------------------ */

    scene.fog = new THREE.Fog(HAZE, 90, 760)
    const sky = new THREE.Mesh(
        new THREE.SphereGeometry(600, 32, 24),
        new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            uniforms: { uSun: { value: SUN }, uHorizon: { value: HORIZON }, uHaze: { value: HAZE } },
            vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
            fragmentShader: /* glsl */ `
                uniform vec3 uSun, uHorizon, uHaze;
                varying vec3 vDir;
                void main() {
                    vec3 d = normalize(vDir);
                    float h = d.y;
                    vec3 zenith = vec3(0.07, 0.3, 0.6);
                    vec3 c = mix(uHaze, zenith, smoothstep(-0.04, 0.55, h));
                    float toward = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
                    c = mix(c, uHorizon, exp(-abs(h) * 9.0) * (0.6 + 0.4 * toward));
                    float s = max(dot(d, uSun), 0.0);
                    c += vec3(1.0, 0.72, 0.42) * (0.35 * pow(s, 24.0) + 6.0 * smoothstep(0.9994, 0.9998, s));
                    gl_FragColor = vec4(c, 1.0);
                    #include <tonemapping_fragment>
                    #include <colorspace_fragment>
                }`,
        })
    )
    sky.frustumCulled = false
    scene.add(sky)

    // Reflections come from the same sky the scene is lit by
    const pmrem = new THREE.PMREMGenerator(renderer)
    const envScene = new THREE.Scene()
    envScene.add(sky.clone(), new THREE.Mesh(new THREE.CircleGeometry(500, 24).rotateX(-Math.PI / 2).translate(0, -6, 0), new THREE.MeshBasicMaterial({ color: 0xa9c6de })))
    scene.environment = pmrem.fromScene(envScene, 0, 1, 700).texture
    scene.environmentIntensity = 0.75

    const sun = new THREE.DirectionalLight(0xffd09a, 4.5)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(touch || mobile ? 2048 : 4096)
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.06
    sun.shadow.radius = 2.5
    scene.add(sun, sun.target)
    scene.add(new THREE.HemisphereLight(0x9cc6f2, 0xd8dde6, 0.72))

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

    const shade = (o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true
    }
    machine.traverse(shade)
    props.traverse(shade)
    festive.traverse(shade)

    const hut = props.getObjectByName('Hut')
    hut.position.set(9, height(9, -58) - 0.1, -58)
    hut.rotation.y = -0.25
    hut.scale.setScalar(1.35)
    scene.add(hut)

    const forest = new Forest(scene, pines, touch)
    const gates = new Gates(scene)
    const tree = new ChristmasTree(scene, festive, forest)
    const balls = new Balls(scene, props, festive, tree.baubles)
    const boxes = new Boxes(scene, festive)
    const fireworks = new Fireworks(scene)
    const lift = new Lift(scene, props)
    const spray = new Spray(scene)
    const flakes = new Flakes(scene, touch || mobile ? 700 : 1500)
    const solids = [...lift.solids, { x: 9, z: -58, r: 4.6 }, { x: TREE.x, z: TREE.z, r: 2.4 }]

    const parked = () => (stage.portrait ? { x: 5, z: 41, heading: 0.9 } : { x: 14, z: 37, heading: 1.05 })
    const groomer = new Groomer(scene, machine, parked())
    const audio = new HillAudio()
    const blade = new Blade(scene, groomer, snowUniforms)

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
        balls.avalanche(Math.sign(x), z)
        audio.rumble()
        shake = Math.max(shake, 0.5)
    }

    function explode(x, y, z, power) {
        const hole = { x, z, r: 4.4 * power, depth: 1.15 * power }
        const index = craters.length < MAX_CRATERS ? craters.push(hole) - 1 : 0
        craters[index] = hole
        groom.crater(index, hole)
        spray.explosion(x, height(x, z), z, power)
        fireworks.burst(x, y + 0.5, z, FIRE, 46, 21)
        audio.boom()
        watch(x, y, z, 1)
        const near = Math.max(0, 1 - Math.hypot(groomer.position.x - x, groomer.position.z - z) / 60)
        shake = Math.min(1.5, shake + 0.25 + near)
        flash = Math.max(flash, near)
        groomer.blast(x, z, power, reducedMotion)
        balls.blast(x, y, z, power)
        boxes.blast(x, y, z, power)
        blade.blast(x, z, hole.r, spray)
        for (const t of forest.items) {
            const dx = t.x - x
            const dz = t.z - z
            const d = Math.hypot(dx, dz) || 1
            if (d < 24) forest.hit(t, (dx / d) * (25 - d) * 0.8, (dz / d) * (25 - d) * 0.8, spray)
        }
        for (const gate of gates.items) {
            const dx = gate.x - x
            const dz = gate.z - z
            const d = Math.hypot(dx, dz) || 1
            if (d < 22) gates.hit(gate, (dx / d) * (16 - d) * 1.6, (dz / d) * (16 - d) * 1.6)
        }
        if (Math.hypot(TREE.x - x, TREE.z - z) < 17) balls.shed(30, (TREE.x - x) * 0.4, (TREE.z - z) * 0.4)
        if (Math.abs(x) > 62) slide(z)
    }
    const launch = (x, y, z) => {
        fireworks.launch(x, y, z)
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
        honkButton.setAttribute('aria-pressed', on)
        if (!on) return
        const { x, z } = groomer.position
        waves.push({ x, z, r: 0 })
        seek = 2.6
        for (const b of boxes.strays) setTimeout(() => {
            if (b.home) return
            boxes.hop(b)
            spray.puff(b.p.x, b.p.y - b.h, b.p.z, 10, 3, 0.8)
            audio.jingle(clamp((b.p.x - groomer.position.x) / 40, -1, 1))
        }, Math.min(900, Math.hypot(b.p.x - x, b.p.z - z) * 12))
        balls.honk(x, z)
        tree.honk()
        if (Math.hypot(TREE.x - x, TREE.z - z) < 24) balls.shed(1)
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
                if (d < from || d >= wave.r) continue
                const push = 4.5 * (1 - d / 34)
                forest.hit(t, (dx / (d || 1)) * push, (dz / (d || 1)) * push, spray)
            }
        }
        if (waves.length && waves[0].r > 34) waves.shift()
    }

    /* Hands -------------------------------------------------------------- */

    const keys = new Set()
    const pad = document.getElementById('pad')
    const honkButton = document.getElementById('honk')
    const bladeButton = document.getElementById('blade')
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
        if (!DRIVE[e.code]) return
        keys.add(DRIVE[e.code])
        if (!e.repeat) closeOutro()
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
    honkButton.addEventListener('pointerdown', (e) => {
        honkButton.setPointerCapture(e.pointerId)
        honk(true)
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) honkButton.addEventListener(type, () => honk(false))
    // Keyboard and assistive tech press it without a pointer
    honkButton.addEventListener('click', (e) => {
        if (e.detail) return
        honk(true)
        setTimeout(() => honk(false), 450)
    })

    // On the way down of the finger, not the way up: it is a lever, not a link
    const moveBlade = () => {
        if (!groomer.running || blade.backing) return
        audio.unlock()
        blade.toggle(audio)
    }
    bladeButton.addEventListener('pointerdown', moveBlade)
    bladeButton.addEventListener('click', (e) => e.detail || moveBlade())
    let shownBlade = ''
    function showBlade() {
        const label = blade.down ? 'Raise blade' : 'Drop blade'
        const load = blade.load.toFixed(2)
        if (shownBlade === label + load) return
        shownBlade = label + load
        if (bladeButton.textContent !== label) bladeButton.firstElementChild.textContent = label
        bladeButton.style.setProperty('--load', load)
    }

    const pointers = new Map()
    let hold = null // a mouse held down: drive toward it
    let stick = null // a thumb: drive the way it is pushed, from wherever it landed
    const REACH = 54
    const orbit = { yaw: 0, tilt: 0.31, zoom: 1, wantYaw: 0, wantTilt: 0.31, wantZoom: 1 }
    let pinch = null
    const ring = document.getElementById('stick')
    const nub = ring.firstElementChild
    const showStick = () => {
        ring.hidden = !stick
        if (!stick) return
        ring.style.transform = `translate(${stick.x}px, ${stick.y}px)`
        nub.style.transform = `translate(${stick.dx}px, ${stick.dy}px)`
    }
    // Keeps Safari from waiting to see whether a touch is a scroll, a zoom or a text selection
    canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('pointerdown', (e) => {
        canvas.setPointerCapture(e.pointerId)
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        const first = pointers.size === 1 && e.button === 0
        hold = first && e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null
        stick = first && !hold && started ? { x: e.clientX, y: e.clientY, dx: 0, dy: 0 } : null
        pinch = null
        showStick()
        closeOutro()
    })
    canvas.addEventListener('pointermove', (e) => {
        const p = pointers.get(e.pointerId)
        if (!p) return
        const dx = e.clientX - p.x
        const dy = e.clientY - p.y
        p.x = e.clientX
        p.y = e.clientY
        if (hold) {
            hold.x = p.x
            hold.y = p.y
            return
        }
        if (stick) {
            stick.dx = p.x - stick.x
            stick.dy = p.y - stick.y
            const far = Math.hypot(stick.dx, stick.dy)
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
            if (pinch) orbit.wantZoom = clamp((orbit.wantZoom * pinch) / d, 0.55, 2)
            pinch = d
        }
    })
    const letGo = (e) => {
        pointers.delete(e.pointerId)
        hold = stick = pinch = null
        showStick()
    }
    canvas.addEventListener('pointerup', letGo)
    canvas.addEventListener('pointercancel', letGo)
    canvas.addEventListener('wheel', (e) => {
        e.preventDefault()
        orbit.wantZoom = clamp(orbit.wantZoom * Math.exp(e.deltaY * 0.0012), 0.55, 2)
    }, { passive: false })

    /* Controls ----------------------------------------------------------- */

    const status = document.getElementById('status')
    const viewButton = document.getElementById('view')
    let aloft = false
    viewButton.addEventListener('click', () => {
        aloft = !aloft
        viewButton.setAttribute('aria-pressed', aloft)
    })
    let snowing = null
    document.getElementById('fresh').addEventListener('click', () => (snowing ??= 0))
    audio.bindToggle(document.getElementById('sound'))

    /* The errand --------------------------------------------------------- */

    const HOME = 11 // metres from the tree
    const TOTAL = boxes.strays.length
    let started = false
    let finished = false
    let delivered = 0
    let clock = 0
    let seek = 0
    const marks = Array.from({ length: TOTAL }, () => document.getElementById('marks').appendChild(Object.assign(document.createElement('i'), { hidden: true })))
    const tally = () => {
        clearTimeout(aside)
        status.textContent = `${delivered} of ${TOTAL} home`
    }
    // A word about the machine, then back to the score
    let aside = 0
    const say = (text) => {
        tally()
        status.textContent = text
        aside = setTimeout(tally, 2600)
    }
    const outroCard = document.getElementById('outro')
    let outro = false
    function closeOutro() {
        if (!outro) return
        outro = false
        outroCard.hidden = true
        pad.hidden = false
    }
    document.getElementById('again').addEventListener('click', () => {
        closeOutro()
        snowing ??= 0
    })

    function begin() {
        if (started || startButton.disabled) return
        started = true
        document.getElementById('intro').hidden = true
        document.body.classList.add('is-playing')
        document.getElementById('strip').inert = false
        pad.hidden = false
        status.textContent = touch ? 'Drag to drive' : 'Arrow keys drive, B moves the blade, H honks'
        audio.unlock()
        audio.whenReady(() => audio.crank())
        setTimeout(() => {
            for (const p of groomer.wake()) spray.puff(p.x, p.y, p.z, 34, 6, 1)
        }, 600)
    }
    startButton.addEventListener('click', begin)

    let rolling = false
    function deliver() {
        if (!rolling && groomer.combed > 4) {
            rolling = true
            tally()
        }
        for (const b of boxes.strays) {
            if (Math.hypot(b.p.x - TREE.x, b.p.z - TREE.z) > HOME) continue
            b.home = true
            delivered++
            tally()
            audio.home(delivered)
            tree.honk()
            fireworks.burst(b.p.x, b.p.y + 5, b.p.z, RED, 90, 9)
            if (delivered === TOTAL) finish()
        }
    }

    function finish() {
        finished = true
        const time = `${Math.floor(clock / 60)}:${String(Math.floor(clock % 60)).padStart(2, '0')}`
        document.getElementById('time').textContent = time
        setTimeout(() => {
            if (!finished) return
            outro = true
            outroCard.hidden = false
            pad.hidden = true
        }, 1800)
        tree.honk(14)
        const y = height(TREE.x, TREE.z)
        fireworks.launch(TREE.x - 12, y, TREE.z - 4, 34)
        fireworks.launch(TREE.x + 13, y, TREE.z - 4, 34)
        watch(TREE.x, y + 9, TREE.z, 6, 1)
    }

    /** Arrows to the presents still out there: above them, or at the edge of the screen */
    function point(dt) {
        seek = Math.max(0, seek - dt)
        const strays = seek ? boxes.strays : []
        const w = window.innerWidth
        const h = window.innerHeight
        const foot = h - 60
        marks.forEach((mark, i) => {
            const b = strays[i]
            mark.hidden = !b
            if (!b) return
            ndc.copy(b.p).setY(b.p.y + b.h * 2.4).project(camera)
            const behind = ndc.z > 1 ? -1 : 1
            const x = (ndc.x * behind * 0.5 + 0.5) * w
            const y = (0.5 - ndc.y * behind * 0.5) * h
            const inside = behind > 0 && x > 30 && x < w - 30 && y > 76 && y < foot
            const cy = (foot + 50) / 2
            const dx = x - w / 2
            const dy = y - cy
            const fit = inside ? 1 : Math.min((w / 2 - 34) / Math.abs(dx || 1), (cy - 80) / Math.abs(dy || 1))
            const angle = inside ? Math.PI / 2 : Math.atan2(dy, dx)
            mark.style.transform = `translate(${w / 2 + dx * fit}px, ${cy + dy * fit}px) rotate(${angle}rad)`
        })
    }

    /* Every frame -------------------------------------------------------- */

    const focus = new THREE.Vector3(0, height(0, 8), 8)
    const wantFocus = new THREE.Vector3()
    const wantCamera = new THREE.Vector3()
    const ndc = new THREE.Vector3()
    const nrm = new THREE.Vector3()
    let intro = 1 // 1 = title framing, 0 = following the machine
    let liftMix = 0
    let outroMix = 0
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

    function collide(dt) {
        const p = groomer.position
        const vel = groomer.velocity
        hitCooldown -= dt
        for (const solid of solids) {
            for (const end of [1.6, -1.6]) {
                const cx = p.x + groomer.forwardX * end
                const cz = p.z + groomer.forwardZ * end
                const dx = cx - solid.x
                const dz = cz - solid.z
                const d = Math.hypot(dx, dz)
                const reach = solid.r + 1.7
                if (d >= reach) continue
                const nx = dx / d
                const nz = dz / d
                p.x += nx * (reach - d)
                p.z += nz * (reach - d)
                const into = vel.x * nx + vel.z * nz
                if (into < 0) {
                    vel.x -= nx * into * 1.35
                    vel.z -= nz * into * 1.35
                    if (into < -2 && hitCooldown < 0) {
                        audio.knock()
                        groomer.pitch.velocity += 1.2
                        hitCooldown = 0.3
                    }
                }
            }
        }
        const near = (x, z, r) => {
            for (const end of [1.8, -1.4]) {
                if (Math.hypot(p.x + groomer.forwardX * end - x, p.z + groomer.forwardZ * end - z) < r) return true
            }
            return false
        }
        for (const tree of forest.items) {
            const touching = Math.abs(tree.x - p.x) < 6 && Math.abs(tree.z - p.z) < 6 && near(tree.x, tree.z, 1.5 + tree.scale * 0.7)
            if (touching && !tree.touching && vel.length() > 0.8) {
                if (forest.hit(tree, vel.x, vel.z, spray)) audio.rustle()
                vel.multiplyScalar(0.9)
            } else if (touching) {
                // Held down while the machine is on top of it
                tree.lx.velocity += vel.x * 2.4 * dt
                tree.lz.velocity += vel.z * 2.4 * dt
                tree.awake = true
            }
            tree.touching = touching
        }
        for (const gate of gates.items) {
            const touching = near(gate.x, gate.z, 2.5)
            if (touching && !gate.touching && gates.hit(gate, vel.x, vel.z)) {
                audio.twang()
                vel.multiplyScalar(0.96)
            }
            gate.touching = touching
        }
        for (const ball of balls.items) {
            if (ball.asleep || ball.held || ball.v.lengthSq() < 4) continue
            for (const tree of forest.items) {
                if (Math.hypot(ball.p.x - tree.x, ball.p.z - tree.z) < ball.r + 0.4 && !tree.struck) {
                    tree.struck = 0.6
                    if (forest.hit(tree, ball.v.x, ball.v.z, spray)) audio.rustle()
                }
            }
            for (const gate of gates.items) {
                if (Math.hypot(ball.p.x - gate.x, ball.p.z - gate.z) < ball.r + 1 && gates.hit(gate, ball.v.x * 0.6, ball.v.z * 0.6)) audio.twang()
            }
        }
        for (const tree of forest.items) if (tree.struck) tree.struck = Math.max(0, tree.struck - dt)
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
        liftMix = damp(liftMix, aloft ? 1 : 0, 2.4, dt)
        // Look over the cab at what the blade is holding
        bladeMix = damp(bladeMix, blade.down ? 1 : 0, 2, dt)
        outroMix = damp(outroMix, outro && !aloft ? 1 : 0, 1.6, dt)
        for (const [value, want] of [['yaw', 'wantYaw'], ['tilt', 'wantTilt'], ['zoom', 'wantZoom']]) orbit[value] = damp(orbit[value], orbit[want], 9, dt)

        // Look a little ahead of where the machine is going
        wantFocus.set(p.x + velocity.x * 0.42, p.y + 0.8, p.z + velocity.z * 0.42)
        const titleZ = stage.portrait ? 24 : 21
        const phone = stage.portrait && window.innerWidth < 600 // the panel takes the bottom third
        const short = window.innerHeight < 480 // a phone on its side: leave room for the panel
        if (intro > 0.001) wantFocus.lerp(ndc.set(0, height(0, titleZ) + (short ? -1.4 : phone ? -4.4 : 1.6), titleZ), intro)
        if (liftMix > 0.001) {
            // The whole run from above, sliding along if the machine is up on the cliffs
            const ox = p.x - clamp(p.x, -42, 42)
            const oz = p.z - clamp(p.z, -40, 45)
            wantFocus.lerp(ndc.set(ox, ox || oz ? height(ox, oz + 2) * 0.5 : 0, oz + 2), liftMix * 0.86)
        }
        if (groomer.returned) {
            // Cut rather than fly the camera across the whole map
            groomer.returned = false
            focus.copy(wantFocus).setY(height(p.x, p.z) + 6)
            clearance = 0
        }
        // Pull back and lean toward an explosion or a display, then settle again
        event.pull = Math.max(0, event.pull - dt * 0.6)
        event.mix = damp(event.mix, Math.min(1, event.pull * 1.6), event.pull ? 4.5 : 1.6, dt)
        event.tip = damp(event.tip, event.pull && !aloft ? event.sky : 0, 2.2, dt)
        if (event.mix > 0.001) wantFocus.lerp(ndc.set(event.x, event.y, event.z), event.mix * 0.42 * (1 - liftMix))
        // The last picture: tree, fireworks, and clean snow below for the words
        if (outroMix > 0.001) wantFocus.lerp(ndc.set(TREE.x + (stage.portrait ? 1 : -6), height(TREE.x, TREE.z) + (stage.portrait ? 1 : 4), TREE.z + 6), outroMix)
        focus.lerp(wantFocus, 1 - Math.exp(-4.2 * dt))

        const follow = (stage.portrait ? 33 : 26) + Math.min(9, Math.abs(groomer.speed) * 0.42)
        const titleDistance = phone ? 69 : stage.portrait ? 60 : Math.max(short ? 54 : 46, 88 / camera.aspect)
        const above = 88 * Math.max(1, 1.25 / camera.aspect)
        distance = lerp(lerp(follow * orbit.zoom, titleDistance, intro) + event.mix * 13 * (1 - intro * 0.6), above, liftMix)
        distance = lerp(distance, stage.portrait ? 62 : 46, outroMix)
        const tilt = lerp(lerp(lerp(orbit.tilt + 0.26 * bladeMix * (1 - smoothstep(0.5, 0.9, orbit.tilt)), 0.19, intro), 0.13, Math.max(event.tip * 0.8, outroMix)), 1.22, liftMix)
        const yaw = orbit.yaw * (1 - liftMix) * (1 - outroMix)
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
        const span = lerp(lerp(46, 62, intro), 100, liftMix)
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
        sun.target.position.set(Math.round(focus.x / snap) * snap, Math.round(focus.y / snap) * snap, Math.round((focus.z - 12 * (1 - liftMix)) / snap) * snap)
        sun.position.copy(sun.target.position).addScaledVector(SUN, 200)
        sky.position.copy(camera.position)
    }

    stage.onResize((w, h) => {
        const pixels = (h * stage.pixelRatio) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
        spray.material.uniforms.uScale.value = pixels
        flakes.uniforms.uScale.value = pixels
        fireworks.uniforms.uScale.value = pixels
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

    let beat = 0
    function update(dt, time) {
        // Shadows at half rate are not noticed. Steering at half rate is.
        if (touch) renderer.shadowMap.needsUpdate = (beat++ & 1) === 0
        const input = blade.drive(command())
        if (started && !finished) clock += dt

        groomer.update(dt, input)
        collide(dt)
        blade.update(dt, input, { spray, audio, say })
        showBlade()
        balls.update(dt, { groomer, map: groom, spray, audio })
        boxes.update(dt, { groomer, balls, spray, audio, explode, launch })
        spread(dt)
        deliver()
        slideRest -= dt
        forest.update(dt)
        tree.update(dt, time, balls)
        fireworks.update(dt, audio)
        flash = damp(flash, 0, 11, dt)
        renderer.toneMappingExposure = 1 + (reducedMotion ? 0 : flash * 0.55)
        gates.update(dt, groomer)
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
                groom.clear()
                craters.length = 0
                groomer.combed = 0
                boxes.reset()
                tree.settled = false
                balls.reset()
                gates.reset()
                blade.reset()
                forest.refresh()
                delivered = clock = 0
                finished = false
                tally()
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
        point(dt)
        audio.drive({ speed: groomer.speed, throttle: input.throttle, grounded: groomer.grounded, lift: liftMix, load: blade.load, spin: groomer.spin })
    }

    if (import.meta.env.DEV) window.__app = { begin, status, audio, gates, blade, heaps, stage, groomer, groom, balls, boxes, forest, tree, fireworks, craters, orbit, normalAt, nrm, set aloft(v) { aloft = v } }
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
