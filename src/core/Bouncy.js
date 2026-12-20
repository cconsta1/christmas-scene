import { reducedMotion } from './motion.js'

/**
 * Springy squash & stretch for any Object3D whose origin sits at its base.
 * jump() launches it, landing squashes it, hover makes it puff up a little.
 */
export default class Bouncy {
    constructor(object, { jumpSpeed = 4.2, gravity = 15, spinOnJump = Math.PI / 2, onLand = null } = {}) {
        this.object = object
        this.baseY = object.position.y
        this.baseRotY = object.rotation.y
        this.baseScale = object.scale.x
        this.jumpSpeed = jumpSpeed
        this.gravity = gravity
        this.spinOnJump = spinOnJump
        this.onLand = onLand

        this.y = 0
        this.vy = 0
        this.squash = 0
        this.squashV = 0
        this.hover = 0
        this.hoverV = 0
        this.hoverTarget = 0
        this.spin = 0
        this.spinV = 0
        this.spinTarget = 0
    }

    get airborne() {
        return this.y > 0.001 || this.vy > 0
    }

    jump(power = 1) {
        if (reducedMotion) return
        this.vy = this.airborne ? this.vy + this.jumpSpeed * 0.5 * power : this.jumpSpeed * power
        this.squashV += 7 * power // stretch on take-off
        this.spinTarget += this.spinOnJump * (Math.random() < 0.5 ? -1 : 1)
    }

    poke(amount = 1) {
        if (reducedMotion) return
        this.squashV -= 6 * amount
    }

    update(dt) {
        // Fixed sub-steps keep the springs stable on slow frames
        const steps = Math.ceil(dt / (1 / 120))
        const h = dt / steps
        for (let i = 0; i < steps; i++) {
            if (this.airborne) {
                this.vy -= this.gravity * h
                this.y += this.vy * h
                if (this.y <= 0) {
                    const impact = -this.vy
                    this.y = 0
                    this.vy = 0
                    this.squashV -= impact * 1.5
                    if (this.onLand && impact > 1) this.onLand(impact)
                }
            }
            this.squashV += (-170 * this.squash - 9 * this.squashV) * h
            this.squash += this.squashV * h

            const hoverTarget = reducedMotion ? 0 : this.hoverTarget
            this.hoverV += (120 * (hoverTarget - this.hover) - 12 * this.hoverV) * h
            this.hover += this.hoverV * h

            this.spinV += (40 * (this.spinTarget - this.spin) - 7 * this.spinV) * h
            this.spin += this.spinV * h
        }

        const s = Math.max(-0.6, Math.min(0.6, this.squash * 0.35))
        const hv = this.hover * 0.07
        const sy = (1 + s + hv) * this.baseScale
        const sxz = (1 - s * 0.5 + hv) * this.baseScale
        this.object.scale.set(sxz, sy, sxz)
        this.object.position.y = this.baseY + this.y
        this.object.rotation.y = this.baseRotY + this.spin
    }
}
