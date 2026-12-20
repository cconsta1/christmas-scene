import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { globals } from './core/materials.js'
import { lerp } from './core/utils.js'
import Sound from './core/Sound.js'
import Sky from './world/Sky.js'
import Island from './world/Island.js'
import Tree from './world/Tree.js'
import Gifts from './world/Gifts.js'
import Snowman from './world/Snowman.js'
import Decor from './world/Decor.js'
import Clouds from './world/Clouds.js'
import Forest from './world/Forest.js'
import { PALETTE } from './core/palette.js'
import { Snow, Motes, Bursts, Streaks, pointUniforms } from './world/Particles.js'
import { outlineUniforms } from './core/outline.js'

import { reducedMotion } from './core/motion.js'
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export default class App {
    constructor(canvas) {
        this.canvas = canvas
        this.sound = new Sound()

        this.initRenderer()
        this.initCamera()
        this.initWorld()
        this.initInteraction()
        this.initUI()

        this.resize()
        window.addEventListener('resize', () => this.resize())
        // Dev-only handle for debugging and perf checks (stripped from production builds)
        if (import.meta.env.DEV) window.__app = this

        this.start()
    }

    /* ---------------------------------------------------------------- */

    initRenderer() {
        const dpr = window.devicePixelRatio || 1
        this.renderer = new THREE.WebGLRenderer({
            canvas: this.canvas,
            // On high-DPR screens MSAA costs a lot and buys little: at 2x the ink
            // outlines are already ~3 device pixels wide and read clean without it
            antialias: dpr < 2,
            powerPreference: 'high-performance',
        })
        this.renderer.toneMapping = THREE.NeutralToneMapping
        this.renderer.toneMappingExposure = 1.12
        this.maxPixelRatio = Math.min(dpr, 2)
        this.pixelRatio = this.maxPixelRatio
        this.scene = new THREE.Scene()
    }

    initCamera() {
        this.camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 120)
        this.target = new THREE.Vector3(0, 1.2, 0)
        this.home = { radius: 21, phi: 1.24, theta: 0.3 }

        this.controls = new OrbitControls(this.camera, this.canvas)
        this.controls.target.copy(this.target)
        this.controls.enableDamping = true
        this.controls.dampingFactor = 0.06
        this.controls.enablePan = false
        this.controls.rotateSpeed = 0.55
        this.controls.zoomSpeed = 0.6
        this.controls.minPolarAngle = 0.35
        this.controls.maxPolarAngle = 1.5
        this.controls.autoRotateSpeed = 0.5 // ~2 minutes per lazy orbit
        this.controls.enabled = false

        let idleTimer = null
        this.controls.addEventListener('start', () => {
            this.controls.autoRotate = false
            clearTimeout(idleTimer)
        })
        this.controls.addEventListener('end', () => {
            clearTimeout(idleTimer)
            idleTimer = setTimeout(() => (this.controls.autoRotate = !reducedMotion), 6000)
        })
    }

    initWorld() {
        const scene = this.scene
        this.sky = new Sky(scene)
        this.clouds = new Clouds(scene)
        this.island = new Island(scene)
        this.tree = new Tree(scene)
        this.island.addShadow(0, 0, 2.7, 0.55)

        this.bursts = new Bursts(scene, { additive: true, gravity: 3.5 })
        this.puffs = new Bursts(scene, { additive: false, gravity: 2.5, drag: 3, shape: 'puff', count: 160 })

        const ctx = { island: this.island, bursts: this.bursts, puffs: this.puffs, sound: this.sound, camera: this.camera }
        this.gifts = new Gifts(scene, ctx)
        this.snowman = new Snowman(scene, ctx)
        this.decor = new Decor(scene, ctx)
        this.forest = new Forest(scene, ctx)
        this.snow = new Snow(scene, window.innerWidth < 700 ? 550 : 900)
        this.motes = new Motes(scene)
        this.streaks = new Streaks(scene)
        if (new URLSearchParams(location.search).get('quality') === 'low') this.setLowQuality()

        // Tree + star interactions
        const treeItem = {
            click: (hit) => {
                this.tree.poke(this.camera)
                this.sound.arpeggio()
                this.bursts.emit(hit.point, {
                    colors: [PALETTE.gold, PALETTE.red, PALETTE.cream, PALETTE.peri],
                    amount: 22,
                    speed: 2.6,
                    up: 1.5,
                    size: 0.2,
                })
                this.puffs.emit(new THREE.Vector3(0, 3.2, 0), {
                    colors: PALETTE.puff,
                    amount: 30,
                    speed: 2.4,
                    up: 0.4,
                    size: 0.14,
                    life: 1.3,
                    spread: 2.2,
                })
            },
        }
        const starItem = {
            click: () => {
                this.tree.pokeStar()
                this.sound.sparkle()
                this.bursts.emit(this.tree.starWorldPosition, {
                    colors: [PALETTE.star.body, PALETTE.star.core, PALETTE.gold],
                    amount: 40,
                    speed: 4,
                    up: 1.2,
                    size: 0.26,
                    life: 1.4,
                })
            },
        }
        this.tree.body.userData.interactive = treeItem
        this.tree.bulbs.userData.interactive = treeItem
        this.tree.baubles.userData.interactive = treeItem
        this.tree.starMesh.userData.interactive = starItem

        this.interactives = []
        scene.traverse((o) => o.isMesh && o.userData.interactive && this.interactives.push(o))
    }

    /* ---------------------------------------------------------------- */

    initInteraction() {
        this.raycaster = new THREE.Raycaster()
        this.pointer = new THREE.Vector2(10, 10)
        this.hovered = null
        this.hoverDirty = false
        let down = null

        this.canvas.addEventListener('pointermove', (e) => {
            this.setPointer(e)
            this.hoverDirty = e.pointerType === 'mouse'
        })
        this.canvas.addEventListener('pointerdown', (e) => {
            this.sound.unlock()
            down = { x: e.clientX, y: e.clientY, t: performance.now() }
        })
        this.canvas.addEventListener('pointerup', (e) => {
            if (!down) return
            const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y)
            const quick = performance.now() - down.t < 600
            down = null
            if (moved > 8 || !quick || this.intro) return
            this.setPointer(e)
            const hit = this.pick()
            if (hit) {
                this.resolveItem(hit).click(hit)
                this.hideHint()
            }
        })
        this.canvas.addEventListener('pointerleave', () => {
            this.pointer.set(10, 10)
            this.hoverDirty = true
        })
    }

    setPointer(e) {
        this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1)
    }

    /** An interactive mesh can stand for several items (the merged pines) */
    resolveItem(hit) {
        const item = hit.object.userData.interactive
        return item.resolve ? item.resolve(hit) : item
    }

    setHover(item, on) {
        if (item.setHover) item.setHover(on)
        else if (item.bouncy) item.bouncy.hoverTarget = on ? 1 : 0
    }

    pick() {
        this.raycaster.setFromCamera(this.pointer, this.camera)
        return this.raycaster.intersectObjects(this.interactives, false)[0] || null
    }

    updateHover() {
        if (!this.hoverDirty) return
        this.hoverDirty = false
        const hit = this.intro ? null : this.pick()
        const item = hit ? this.resolveItem(hit) : null
        if (item === this.hovered) return
        if (this.hovered) this.setHover(this.hovered, false)
        this.hovered = item
        if (item) this.setHover(item, true)
        this.canvas.style.cursor = item ? 'pointer' : ''
    }

    /* ---------------------------------------------------------------- */

    initUI() {
        this.loader = document.getElementById('loader')
        const button = document.querySelector('.sound-toggle')
        button.addEventListener('click', () => {
            this.sound.unlock()
            this.sound.toggle()
        })
        // A tiny hint that fades in once, and out after the first interaction
        this.hint = document.querySelector('.hint')
        const coarse = window.matchMedia('(pointer: coarse)').matches
        this.hint.textContent = `${coarse ? 'Tap' : 'Click'} the trees ✦`
        this.sound.onChange((on) => {
            button.setAttribute('aria-pressed', String(on))
            button.setAttribute('aria-label', on ? 'Mute sound' : 'Unmute sound')
            button.classList.toggle('is-off', !on)
        })
    }

    /* ---------------------------------------------------------------- */

    resize() {
        const w = window.innerWidth
        const h = window.innerHeight
        const aspect = w / h
        this.camera.aspect = aspect
        this.camera.updateProjectionMatrix()

        // Frame the island nicely on tall phones too
        this.home.radius = (this.home.baseRadius ??= this.home.radius) * Math.max(1, 0.75 / aspect)
        this.controls.minDistance = this.home.radius * 0.55
        this.controls.maxDistance = this.home.radius * 1.35

        this.renderer.setPixelRatio(this.pixelRatio)
        this.renderer.setSize(w, h)
        pointUniforms.uResY.value = h * this.pixelRatio
        outlineUniforms.uViewport.value.set(w, h)
    }

    setPixelRatio(pr) {
        this.pixelRatio = pr
        this.resize()
    }

    /** Drop resolution a notch if we can't hold a smooth frame rate */
    adaptQuality(dt) {
        this.perf ??= { time: 0, frames: 0, warmup: 3 }
        const p = this.perf
        if (p.warmup > 0) {
            p.warmup -= dt
            return
        }
        p.time += dt
        p.frames++
        if (p.time < 2) return
        const avg = p.time / p.frames
        p.time = 0
        p.frames = 0
        if (avg > 1 / 42) {
            if (this.pixelRatio > 1) this.setPixelRatio(Math.max(1, this.pixelRatio - 0.25))
            else this.setLowQuality()
        }
    }

    /**
     * Last resort when even DPR 1 can't hold a smooth frame: drop the extra
     * atmosphere (far clouds, wisps, star rays, streaks) and thin the snow.
     * Also forced with ?quality=low for testing.
     */
    setLowQuality() {
        if (this.lowQuality) return
        this.lowQuality = true
        this.clouds.setLowQuality()
        this.tree.rays.visible = false
        this.streaks.points.visible = false
        const snow = this.snow.points.geometry
        snow.setDrawRange(0, Math.floor(snow.attributes.position.count * 0.6))
    }

    /* ---------------------------------------------------------------- */

    placeCamera(radius, phi, theta) {
        this.camera.position.setFromSphericalCoords(radius, phi, theta).add(this.target)
        this.camera.lookAt(this.target)
    }

    async start() {
        const { radius, theta } = this.home
        this.intro = reducedMotion ? null : { t: 0, duration: 3.4, from: { radius: radius * 2.3, phi: 0.55, theta: theta - 1.6 } }
        if (this.intro) this.placeCamera(this.intro.from.radius, this.intro.from.phi, this.intro.from.theta)
        else this.finishIntro()

        // Compile every shader up-front so the first frames don't hitch
        try {
            await this.renderer.compileAsync(this.scene, this.camera)
        } catch (e) {
            console.warn('compileAsync unavailable, compiling lazily', e)
        }

        this.last = performance.now()
        this.renderer.setAnimationLoop(() => this.tick())

        requestAnimationFrame(() => {
            this.loader?.classList.add('is-hidden')
            document.body.classList.add('is-ready')
        })
        this.hintTimers = [
            setTimeout(() => this.hint.classList.add('is-shown'), reducedMotion ? 1200 : 4200),
            setTimeout(() => this.hideHint(), 19000),
        ]
    }

    hideHint() {
        this.hintTimers?.forEach(clearTimeout)
        this.hint?.classList.remove('is-shown')
    }

    finishIntro() {
        this.intro = null
        this.placeCamera(this.home.radius, this.home.phi, this.home.theta)
        this.controls.enabled = true
        this.controls.autoRotate = !reducedMotion
        this.controls.update()
    }

    tick() {
        const now = performance.now()
        const dt = Math.min((now - this.last) / 1000, 1 / 20)
        this.last = now
        globals.uTime.value += dt
        if (!reducedMotion) globals.uMotionTime.value += dt
        const time = globals.uTime.value
        // Slow gusts; no wind at all when the user prefers reduced motion
        globals.uWind.value.z = reducedMotion ? 0 : 0.75 + 0.25 * Math.sin(time * 0.21) * Math.sin(time * 0.13 + 1)

        if (this.intro) {
            const it = this.intro
            it.t += dt
            const k = easeInOutCubic(Math.min(it.t / it.duration, 1))
            this.placeCamera(
                lerp(it.from.radius, this.home.radius, k),
                lerp(it.from.phi, this.home.phi, k),
                lerp(it.from.theta, this.home.theta, k)
            )
            if (it.t >= it.duration) this.finishIntro()
        } else {
            this.controls.update(dt)
        }

        this.updateHover()
        this.tree.update(dt, time)
        this.gifts.update(dt)
        this.snowman.update(dt, time, this.camera)
        this.decor.update(dt, time)
        this.forest.update(dt, time)
        this.bursts.update(dt)
        this.puffs.update(dt)
        this.sky.update(this.camera)

        this.renderer.render(this.scene, this.camera)
        this.adaptQuality(dt)
    }
}
