import type {vec3} from "gl-matrix";

export interface Curve {
    getPointAt(t: number): vec3;
    getDerivative(t: number, level: 1 | 2): vec3;
}
