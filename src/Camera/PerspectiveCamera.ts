import {Camera} from "./Camera.ts";
import {mat4} from "gl-matrix";

export class PerspectiveCamera extends Camera {
    private fovY: number;
    private aspect: number;
    private near: number;
    private far: number;

    constructor(
        fovY: number,
        aspect: number,
        near: number,
        far: number,
    ) {
        super();
        this.fovY = fovY;
        this.aspect = aspect;
        this.near = near;
        this.far = far;
    }

    setFov(fovY: number): this {
        this.fovY = fovY;
        return this;
    }

    getFov(): number { return this.fovY; }
    getAspect(): number { return this.aspect; }
    getFar(): number { return this.far; }
    getNear(): number { return this.near; }

    setAspect(aspect: number): this {
        this.aspect = aspect;
        return this;
    }

    setNear(near: number): this {
        this.near = near;
        return this;
    }

    setFar(far: number): this {
        this.far = far;
        return this;
    }

    protected updateProjectionMatrix(out: Float32Array): void {
        mat4.perspective(out, this.fovY * Math.PI / 180, this.aspect, this.near, this.far);
    }
}
