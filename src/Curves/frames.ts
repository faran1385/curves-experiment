import {vec3} from "gl-matrix";
import type {Curve} from "./Curve.ts";

export type Frame = { P: vec3; T: vec3; N: vec3; B: vec3 };

// Plain arrays (not vec3.create) keep double precision, as in the original helpers.
function frenetFrame(P: vec3, r1: vec3, r2: vec3): Frame {
    const T: vec3 = [0, 0, 0], N: vec3 = [0, 0, 0], B: vec3 = [0, 0, 0];
    vec3.normalize(T, r1);
    vec3.cross(B, r1, r2);
    if (vec3.length(B) === 0) {
        vec3.cross(B, T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    }
    vec3.normalize(B, B);
    vec3.cross(N, B, T);
    return {P, T, N, B};
}

export function sampleFrames(curve: Curve, segments: number): Frame[] {
    return Array.from({length: segments + 1}, (_, i) => {
        const t = i / segments;
        return frenetFrame(curve.getPointAt(t), curve.getDerivative(t, 1), curve.getDerivative(t, 2));
    });
}
