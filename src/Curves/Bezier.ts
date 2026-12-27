import {vec3} from "gl-matrix";
import type {Curve} from "./Curve.ts";

export class Bezier implements Curve {
    private readonly segments: vec3[][];

    constructor(segments: vec3[][]) {
        this.segments = segments;
    }

    // Global u in [0,1] -> segment control points and local t.
    private locate(u: number) {
        if (u < 0 || u > 1) throw new Error("Parameter must be between 0 and 1");
        const count = this.segments.length;
        const index = Math.min(Math.floor(u * count), count - 1);
        return {cps: this.segments[index], t: u === 1 ? 1 : u * count - index};
    }

    // De Casteljau
    private evaluate(cps: vec3[], t: number): vec3 {
        const work = cps.map(p => [p[0], p[1], p[2]] as [number, number, number]);
        for (let k = 1; k < work.length; k++) {
            for (let i = 0; i < work.length - k; i++) {
                vec3.lerp(work[i], work[i], work[i + 1], t);
            }
        }
        return work[0];
    }

    getPointAt(u: number) {
        const {cps, t} = this.locate(u);
        return this.evaluate(cps, t);
    }

    getDerivative(u: number, level: 1 | 2): vec3 {
        const {cps, t} = this.locate(u);
        const degree = cps.length - 1;
        if (level > degree) return [0, 0, 0];

        let current = cps;
        for (let k = 0; k < level; k++) {
            current = current.slice(1).map((next, i) => {
                const d: vec3 = [0, 0, 0];
                vec3.sub(d, next, current[i]);
                return vec3.scale(d, d, degree - k);
            });
        }

        // local t derivative -> global u derivative
        const out = this.evaluate(current, t);
        return vec3.scale(out, out, Math.pow(this.segments.length, level));
    }
}
