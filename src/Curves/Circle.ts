import type {vec3} from "gl-matrix";
import type {Curve} from "./Curve.ts";

export class Circle implements Curve {
    private readonly rad: number;

    constructor(rad: number) {
        this.rad = rad;
    }

    getPointAt(t: number): vec3 {
        const a = t * Math.PI * 2;
        return [Math.cos(a) * this.rad, Math.sin(a) * this.rad, 0];
    }

    getDerivative(t: number, level: 1 | 2): vec3 {
        const [x, y] = this.getPointAt(t) as [number, number, number];
        return level === 1 ? [-y, x, 0] : [-x, -y, 0];
    }
}
