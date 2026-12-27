import type {PerspectiveCamera} from "./Camera/PerspectiveCamera.ts";

const camPreDef = new Float32Array(36)

export function updateCam(camera: PerspectiveCamera, cameraBuffer: GPUBuffer, device: GPUDevice) {

    camPreDef.set(camera.getViewMatrix(), 0)
    camPreDef.set(camera.getProjectionMatrix(), 16)
    camPreDef.set(camera.getPosition(), 32)

    device.queue.writeBuffer(cameraBuffer, 0, camPreDef)
}

