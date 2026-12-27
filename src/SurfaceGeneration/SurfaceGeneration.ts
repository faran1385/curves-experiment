import {vec3} from "gl-matrix";
import type {Frame} from "../Curves/frames.ts";

type Vertex = [position: vec3, normal: vec3];

// rows = along the sweep, cols = around (periodic)
function build(rows: number, cols: number, place: (out: vec3, i: number, j: number) => void) {
    const grid: Vertex[][] = Array.from({length: rows + 1}, (_, i) =>
        Array.from({length: cols}, (_, j): Vertex => {
            const position = vec3.create();
            place(position, i, j);
            return [position, vec3.create()];
        }));

    const t1 = vec3.create(), t2 = vec3.create();
    for (let i = 0; i <= rows; i++) {
        for (let j = 0; j < cols; j++) {
            const [a, b] = i === rows ? [i - 1, i] : [i, i + 1];
            vec3.normalize(t1, vec3.sub(t1, grid[b][j][0], grid[a][j][0]));
            vec3.normalize(t2, vec3.sub(t2, grid[i][(j + 1) % cols][0], grid[i][(j - 1 + cols) % cols][0]));
            const normal = grid[i][j][1];
            vec3.normalize(normal, vec3.cross(normal, t1, t2));
        }
    }

    const data: number[] = [];
    const push = (...verts: Vertex[]) => verts.forEach(([p, n]) => data.push(p[0], p[1], p[2], n[0], n[1], n[2]));
    for (let i = 0; i < rows; i++) {
        for (let j = 0; j < cols; j++) {
            const next = (j + 1) % cols;
            const a = grid[i][j], b = grid[i][next], c = grid[i + 1][j], d = grid[i + 1][next];
            push(a, d, b, a, c, d);
        }
    }
    return new Float32Array(data);
}

export function surfaceRevolution(frames: Frame[], slices: number) {
    return build(frames.length - 1, slices, (out, i, j) => {
        const P = frames[i].P;
        const theta = (j / slices) * Math.PI * 2;
        vec3.set(out, P[0] * Math.cos(theta), P[1], -P[0] * Math.sin(theta));
    });
}

export function generalizedCylinder(frames: Frame[], sides: number, radius: number) {
    const offset = vec3.create(), b = vec3.create();
    return build(frames.length - 1, sides, (out, i, j) => {
        const {P, N, B} = frames[i];
        const theta = (j / sides) * Math.PI * 2;
        vec3.scale(offset, N, radius * Math.cos(theta));
        vec3.scale(b, B, radius * Math.sin(theta));
        vec3.add(out, P, vec3.add(offset, offset, b));
    });
}
