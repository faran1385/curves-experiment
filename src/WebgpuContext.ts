// ============================================================
// WebGPUContext.ts — device, context, depth texture, resize
// ============================================================

export class WebGPUContext {
    readonly device: GPUDevice;
    readonly ctx: GPUCanvasContext;
    readonly format: GPUTextureFormat;
    readonly canvas: HTMLCanvasElement;
    private depthTexture: GPUTexture;

    private constructor(
        device: GPUDevice,
        ctx: GPUCanvasContext,
        format: GPUTextureFormat,
        canvas: HTMLCanvasElement,
        depthTexture: GPUTexture,
    ) {
        this.device = device;
        this.ctx = ctx;
        this.format = format;
        this.canvas = canvas;
        this.depthTexture = depthTexture;
    }

    // --------------------------------------------------------
    // Async factory – initializes WebGPU and depth texture
    // --------------------------------------------------------
    static async create(canvasId: string): Promise<WebGPUContext> {
        const canvas = document.getElementById(canvasId) as HTMLCanvasElement;
        if (!canvas) throw new Error(`Canvas #${canvasId} not found`);

        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('No WebGPU adapter available');

        const device = await adapter.requestDevice();
        const format = navigator.gpu.getPreferredCanvasFormat();

        const ctx = canvas.getContext('webgpu') as GPUCanvasContext;
        if (!ctx) throw new Error('Failed to get WebGPU context');
        ctx.configure({ device, format });

        // Match canvas backing size to CSS size once at startup
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;

        const depthTexture = device.createTexture({
            dimension: '2d',
            size: [canvas.width, canvas.height],
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
            format: 'depth32float',
        });

        const instance = new WebGPUContext(device, ctx, format, canvas, depthTexture);

        // Handle resize
        window.addEventListener('resize', () => instance.resize());

        return instance;
    }

    // --------------------------------------------------------
    // Resize canvas + recreate depth texture
    // --------------------------------------------------------
    resize(): void {
        const width = window.innerWidth;
        const height = window.innerHeight;

        this.canvas.width = width;
        this.canvas.height = height;

        this.depthTexture.destroy();
        this.depthTexture = this.device.createTexture({
            dimension: '2d',
            size: [width, height],
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
            format: 'depth32float',
        });
    }

    // --------------------------------------------------------
    // Access the current depth texture view (per frame)
    // --------------------------------------------------------
    getDepthView(): GPUTextureView {
        return this.depthTexture.createView();
    }
}