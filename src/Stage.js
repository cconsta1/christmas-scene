import * as THREE from 'three'

/** Renderer, resize, frame loop and adaptive resolution */
export default class Stage {
    constructor(canvas, { fov = 40, near = 0.5, far = 600, exposure = 1, maxPixelRatio = 2 } = {}) {
        this.canvas = canvas
        this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
        this.renderer.toneMapping = THREE.NeutralToneMapping
        this.renderer.toneMappingExposure = exposure
        this.renderer.shadowMap.enabled = true
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
        this.scene = new THREE.Scene()
        this.camera = new THREE.PerspectiveCamera(fov, 1, near, far)
        this.fov = fov
        this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxPixelRatio)
        this.resizers = []
        this.perf = { time: 0, frames: 0, warmup: 2.5 }
        window.addEventListener('resize', () => this.resize())
        // iOS can take the GPU away from a page in the background. The tracks live there, so start over.
        canvas.addEventListener('webglcontextrestored', () => location.reload())
    }

    get portrait() {
        return window.innerWidth < window.innerHeight
    }

    onResize(fn) {
        this.resizers.push(fn)
    }

    resize() {
        const w = window.innerWidth
        const h = window.innerHeight
        this.camera.aspect = w / h
        // Hold the horizontal view on narrow screens instead of cropping it away
        this.camera.fov = w / h < 1 ? Math.min(62, this.fov * 1.45) : this.fov
        this.camera.updateProjectionMatrix()
        this.renderer.setPixelRatio(this.pixelRatio)
        this.renderer.setSize(w, h, false)
        this.resizers.forEach((fn) => fn(w, h))
    }

    async start(update) {
        this.resize()
        try {
            await this.renderer.compileAsync(this.scene, this.camera)
        } catch {
            // Shaders compile on first use instead
        }
        let last = performance.now()
        this.renderer.setAnimationLoop(() => {
            const now = performance.now()
            const raw = (now - last) / 1000
            last = now
            update(Math.min(raw, 1 / 20), now / 1000)
            this.renderer.render(this.scene, this.camera)
            if (raw < 0.25) this.adapt(raw)
        })
        requestAnimationFrame(() => document.body.classList.add('is-ready'))
        if (new URLSearchParams(location.search).has('fps')) this.meter()
    }

    /** ?fps in the address shows the frame rate and resolution, for checking on a real phone */
    meter() {
        const out = document.body.appendChild(document.createElement('output'))
        out.style.cssText = 'position:fixed;left:12px;top:60px;padding:4px 8px;background:#fff;font-variant-numeric:tabular-nums'
        let frames = 0
        let from = performance.now()
        const tick = (now) => {
            frames++
            if (now - from > 500) {
                out.textContent = `${Math.round((frames * 1000) / (now - from))} fps at ${this.pixelRatio}x`
                frames = 0
                from = now
            }
            requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
    }

    /** Give up resolution before giving up frame rate */
    adapt(dt) {
        const p = this.perf
        if ((p.warmup -= dt) > 0) return
        p.time += dt
        if (++p.frames < 90) return
        const average = p.time / p.frames
        p.time = p.frames = 0
        if (p.capped || average < 1 / 48) return
        // Two steps down and no faster means the browser is holding the rate
        // (Low Power Mode runs at 30), so sharpness was given up for nothing
        p.first ??= { average, pixelRatio: this.pixelRatio }
        if (this.pixelRatio <= p.first.pixelRatio - 0.5) {
            if (average > p.first.average * 0.92) {
                p.capped = true
                this.pixelRatio = p.first.pixelRatio
                return this.resize()
            }
            p.first = { average, pixelRatio: this.pixelRatio }
        }
        if (this.pixelRatio <= 0.75) return
        this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25)
        this.resize()
    }
}
