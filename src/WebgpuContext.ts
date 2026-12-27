export const DEPTH_FORMAT: GPUTextureFormat = "depth24plus";

export class WebGPUContext {
    readonly device: GPUDevice;
    readonly ctx: GPUCanvasContext;
    readonly format: GPUTextureFormat;
    readonly canvas: HTMLCanvasElement;
    private depth: GPUTexture | null = null;

    private constructor(device: GPUDevice, canvas: HTMLCanvasElement) {
        this.device = device;
        this.canvas = canvas;
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.ctx = canvas.getContext("webgpu") as GPUCanvasContext;
        this.ctx.configure({device, format: this.format});
    }

    static async create(canvas: HTMLCanvasElement) {
        const adapter = await navigator.gpu?.requestAdapter();
        if (!adapter) throw new Error("No WebGPU adapter available");
        return new WebGPUContext(await adapter.requestDevice(), canvas);
    }

    // Keeps the backing size and depth texture matched to the CSS size
    getDepthView() {
        const width = Math.max(1, this.canvas.clientWidth);
        const height = Math.max(1, this.canvas.clientHeight);
        if (!this.depth || this.depth.width !== width || this.depth.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
            this.depth?.destroy();
            this.depth = this.device.createTexture({
                size: [width, height], format: DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT,
            });
        }
        return this.depth.createView();
    }
}
