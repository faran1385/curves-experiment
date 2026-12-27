import {vec3,mat4} from "gl-matrix"


export abstract class Camera {
    protected position = vec3.fromValues(0, 0, 0);
    protected target = vec3.fromValues(0, 0, 0);
    protected up = vec3.fromValues(0, 1, 0);

    private viewMatrix = mat4.create();
    private projectionMatrix = mat4.create();


    constructor() {

    }

    setPosition(x: number, y: number, z: number): this {
        vec3.set(this.position, x, y, z);
        return this;
    }

    lookAt(x: number, y: number, z: number): this {
        vec3.set(this.target, x, y, z);
        return this;
    }

    setUp(x: number, y: number, z: number): this {
        vec3.set(this.up, x, y, z);
        return this;
    }

    getPosition() {
        return this.position;
    }

    getViewMatrix() {
            mat4.lookAt(this.viewMatrix, this.position, this.target, this.up);
        return this.viewMatrix;
    }

    getProjectionMatrix() {
        this.updateProjectionMatrix(this.projectionMatrix);
        return this.projectionMatrix;
    }

    protected abstract updateProjectionMatrix(out: mat4): void;
}
