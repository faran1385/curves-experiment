import {vec3} from "gl-matrix";
import type {Curve} from "./Curve.ts";

export class BSpline implements Curve {
    private readonly p: number;
    private readonly cps: vec3[];
    private readonly knots: number[];

    constructor(p: number, ctrlPoints: vec3[]) {
        this.p = p;
        this.cps = ctrlPoints;
        this.knots = this.generateKnots();
    }

    // Clamped uniform knot vector on [0,1]
    private generateKnots() {
        const p = this.p;
        const n = this.cps.length - 1;
        const knots: number[] = [];
        for (let i = 0; i <= n + p + 1; i++) {
            knots[i] = i <= p ? 0 : i < n + 1 ? (i - p) / (n - p + 1) : 1;
        }
        return knots;
    }

    // All degree-`degree` basis functions at u (Cox-de Boor)
    private basis(degree: number, u: number, knot: number[]) {
        let previous: number[] = [];
        for (let i = 0; i <= knot.length - 2; i++) {
            previous[i] = knot[i] <= u && u < knot[i + 1] ? 1 : 0;
        }
        for (let k = 1; k <= degree; k++) {
            const current: number[] = [];
            for (let i = 0; i <= knot.length - k - 2; i++) {
                const lhd = knot[i + k] - knot[i];
                const rhd = knot[i + k + 1] - knot[i + 1];
                const lh = !lhd ? 0 : ((u - knot[i]) / lhd) * previous[i];
                const rh = !rhd ? 0 : ((knot[i + k + 1] - u) / rhd) * previous[i + 1];
                current[i] = lh + rh;
            }
            previous = current;
        }
        return previous;
    }

    private combine(points: vec3[], weights: number[]): vec3 {
        const out: vec3 = [0, 0, 0];
        points.forEach((point, i) => vec3.scaleAndAdd(out, out, point, weights[i] ?? 0));
        return out;
    }

    getPointAt(t: number) {
        if (t === 1) return this.cps[this.cps.length - 1];
        return this.combine(this.cps, this.basis(this.p, t, this.knots));
    }

    getDerivative(u: number, level: 1 | 2): vec3 {
        if (level > this.p) return [0, 0, 0];

        // Derivative control points
        let q = this.cps;
        for (let dl = 1; dl <= level; dl++) {
            q = q.slice(1).map((next, i) => {
                const denom = this.knots[i + this.p + 1] - this.knots[i + dl];
                const d: vec3 = [0, 0, 0];
                vec3.sub(d, next, q[i]);
                return vec3.scale(d, d, denom === 0 ? 0 : (this.p - dl + 1) / denom);
            });
        }

        const knot = this.knots.slice(level, this.knots.length - level);
        return this.combine(q, this.basis(this.p - level, u, knot));
    }
}
