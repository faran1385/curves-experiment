import {mat4, vec3} from "gl-matrix";
import GUI from "lil-gui";
import {DEPTH_FORMAT, WebGPUContext} from "./WebgpuContext.ts";
import {parseSwp} from "./SWPImporter.ts";
import {PerspectiveCamera} from "./Camera/PerspectiveCamera.ts";
import {OrbitControls} from "./Controls/OrbitControls.ts";
import {BSpline} from "./Curves/BSpline.ts";
import {Bezier} from "./Curves/Bezier.ts";
import {Circle} from "./Curves/Circle.ts";
import {sampleFrames} from "./Curves/frames.ts";
import {generalizedCylinder, surfaceRevolution} from "./SurfaceGeneration/SurfaceGeneration.ts";
import {lineShader, litShader} from "./shaders.ts";
import type {CurveObj} from "./swp-types.ts";

// Expected in public/swp/
const SWP_FILES = [
    "circles.swp", "core.swp.swp", "flircle.swp", "florus.swp", "gentorus.swp",
    "norm.swp", "tor.swp", "weird.swp", "weirder.swp", "wineglass.swp",
];

async function fetchCurves(file: string) {
    const res = await fetch(`${import.meta.env.BASE_URL}swp/${file}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    const {curves} = parseSwp(await res.text());
    if (!curves.length) throw new Error(`${file}: no curves`);
    return curves;
}

export async function createCurvesExperiment(canvas: HTMLCanvasElement, guiContainer?: HTMLElement) {
    const gpu = await WebGPUContext.create(canvas);
    const {device} = gpu;
    let curves: CurveObj[] = [];

    const params = {
        file: "florus.swp", curve: -1, degree: 3, segments: 1000, radius: 1, // curve -1 = all
        surface: "tube", tubeRadius: 0.01, sides: 12, slices: 48,
        showFrames: true, frameCount: 40, frameLength: 0.15,
        tangent: "#ff0000", normal: "#00ff00", binormal: "#0000ff",
        background: "#0d0d14",
    };

    const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

    // ---- pipelines ----
    const uniform = (size: number) =>
        device.createBuffer({size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
    const cameraBuffer = uniform(64);
    const lightBuffer = uniform(48);

    const pipeline = (code: string, topology: GPUPrimitiveTopology, depthWriteEnabled: boolean) => {
        const module = device.createShaderModule({code});
        return device.createRenderPipeline({
            layout: "auto",
            vertex: {
                module,
                buffers: [{
                    arrayStride: 24,
                    attributes: [
                        {shaderLocation: 0, offset: 0, format: "float32x3"},
                        {shaderLocation: 1, offset: 12, format: "float32x3"},
                    ],
                }],
            },
            fragment: {module, targets: [{format: gpu.format}]},
            primitive: {topology},
            depthStencil: {format: DEPTH_FORMAT, depthWriteEnabled, depthCompare: "less-equal"},
        });
    };
    const bind = (p: GPURenderPipeline, buffers: GPUBuffer[]) => device.createBindGroup({
        layout: p.getBindGroupLayout(0),
        entries: buffers.map((buffer, binding) => ({binding, resource: {buffer}})),
    });
    const lit = pipeline(litShader, "triangle-list", true);
    const lines = pipeline(lineShader, "line-list", false);
    const litGroup = bind(lit, [cameraBuffer, lightBuffer]);
    const lineGroup = bind(lines, [cameraBuffer]);

    // ---- geometry ----
    type Mesh = { buffer: GPUBuffer; count: number } | null;
    let surfaceMesh: Mesh = null;
    let frameMesh: Mesh = null;

    const upload = (data: Float32Array<ArrayBuffer>): Mesh => {
        if (!data.length) return null;
        const buffer = device.createBuffer({
            size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(buffer, 0, data);
        return {buffer, count: data.length / 6};
    };

    const makeCurve = (c: CurveObj) => {
        if (c.type === "circ") return new Circle(params.curve < 0 ? c.radius : params.radius);
        const points = c.cps.map((p): vec3 => [p.x, p.y, p.z]);
        return c.type.startsWith("bsp")
            ? new BSpline(Math.min(params.degree, points.length - 1), points)
            : new Bezier([points]);
    };

    function rebuild() {
        const visible = params.curve < 0 ? curves : [curves[params.curve]];
        const sampled = visible.map(c => sampleFrames(makeCurve(c), params.segments));

        surfaceMesh?.buffer.destroy();
        frameMesh?.buffer.destroy();
        const surfaces = params.surface === "none" ? [] : sampled.map(frames => params.surface === "tube"
            ? generalizedCylinder(frames, params.sides, params.tubeRadius)
            : surfaceRevolution(frames, params.slices));
        const merged = new Float32Array(surfaces.reduce((n, s) => n + s.length, 0));
        surfaces.reduce((offset, s) => (merged.set(s, offset), offset + s.length), 0);
        surfaceMesh = upload(merged);

        const verts: number[] = [];
        const colors = [params.tangent, params.normal, params.binormal].map(rgb);
        const stride = Math.max(1, Math.floor(params.segments / params.frameCount));
        for (const frames of sampled) for (let i = 0; params.showFrames && i <= params.segments; i += stride) {
            const {P, T, N, B} = frames[i];
            [T, N, B].forEach((axis, k) => {
                const end = vec3.scaleAndAdd([0, 0, 0], P, axis, params.frameLength);
                verts.push(P[0], P[1], P[2], ...colors[k], end[0], end[1], end[2], ...colors[k]);
            });
        }
        frameMesh = upload(new Float32Array(verts));
    }

    device.queue.writeBuffer(lightBuffer, 0, new Float32Array([
        2, 3, 4, 0,           // position
        1, 1, 1, 1,           // color, intensity
        0.8, 0.8, 0.8, 0.1,   // base color, ambient
    ]));

    // ---- camera ----
    const camera = new PerspectiveCamera(58.31, 1, 0.1, 100000);
    camera.setPosition(0, 0, 3);
    const controls = new OrbitControls(camera, canvas);

    // ---- gui ----
    const gui = new GUI({title: "Curves", container: guiContainer});
    let curveFolder: GUI | null = null;

    function buildCurveFolder() {
        curveFolder?.destroy();
        const folder = curveFolder = gui.addFolder("Curve");
        const options = {
            all: -1,
            ...Object.fromEntries(curves.map((c, i) => [`${i}: ${c.name} (${c.type})`, i])),
        };
        folder.add(params, "curve", options).onChange(selectCurve);
        folder.add(params, "segments", 8, 2000, 1).onChange(rebuild);
        const visible = params.curve < 0 ? curves : [curves[params.curve]];
        const maxDegree = Math.max(0, ...visible.map(c =>
            c.type !== "circ" && c.type.startsWith("bsp") ? Math.min(5, c.cps.length - 1) : 0));
        if (maxDegree) folder.add(params, "degree", 1, maxDegree, 1).onChange(rebuild);
        const c = curves[params.curve];
        if (c?.type === "circ") folder.add(params, "radius", 0.05, 3).onChange(rebuild);
    }

    function selectCurve() {
        const c = curves[params.curve];
        if (c?.type === "circ") params.radius = c.radius;
        buildCurveFolder();
        rebuild();
    }

    let request = 0;
    async function loadFile() {
        const id = ++request;
        try {
            const next = await fetchCurves(params.file);
            if (id !== request) return; // a newer selection won
            curves = next;
            params.curve = -1;
            params.degree = 3;
            selectCurve();
            gui.title("Curves");
        } catch (error) {
            console.error(error);
            if (id === request) gui.title(`Could not load ${params.file}`);
        }
    }
    gui.add(params, "file", SWP_FILES).onChange(loadFile);

    const surface = gui.addFolder("Surface");
    surface.add(params, "surface", ["tube", "revolution", "none"]).name("type").onChange(rebuild);
    surface.add(params, "tubeRadius", 0.001, 0.3).onChange(rebuild);
    surface.add(params, "sides", 3, 64, 1).name("tube sides").onChange(rebuild);
    surface.add(params, "slices", 3, 128, 1).name("revolution slices").onChange(rebuild);
    surface.addColor(params, "background");

    const frameFolder = gui.addFolder("Frenet frames");
    frameFolder.add(params, "showFrames").onChange(rebuild);
    frameFolder.add(params, "frameCount", 1, 200, 1).onChange(rebuild);
    frameFolder.add(params, "frameLength", 0.01, 0.5).onChange(rebuild);
    for (const key of ["tangent", "normal", "binormal"] as const) frameFolder.addColor(params, key).onChange(rebuild);

    await loadFile();

    // ---- loop ----
    let raf = 0;
    const viewProj = mat4.create();

    function render() {
        const depth = gpu.getDepthView();
        camera.setAspect(canvas.width / canvas.height);
        controls.update();
        mat4.mul(viewProj, camera.getProjectionMatrix(), camera.getViewMatrix());
        device.queue.writeBuffer(cameraBuffer, 0, viewProj as Float32Array<ArrayBuffer>);

        const [r, g, b] = rgb(params.background);
        const encoder = device.createCommandEncoder();
        const pass = encoder.beginRenderPass({
            colorAttachments: [{
                view: gpu.ctx.getCurrentTexture().createView(),
                clearValue: {r, g, b, a: 1}, loadOp: "clear", storeOp: "store",
            }],
            depthStencilAttachment: {view: depth, depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "store"},
        });
        for (const [p, group, mesh] of [[lit, litGroup, surfaceMesh], [lines, lineGroup, frameMesh]] as const) {
            if (!mesh) continue;
            pass.setPipeline(p);
            pass.setBindGroup(0, group);
            pass.setVertexBuffer(0, mesh.buffer);
            pass.draw(mesh.count);
        }
        pass.end();
        device.queue.submit([encoder.finish()]);
        raf = requestAnimationFrame(render);
    }

    render();

    return function dispose() {
        cancelAnimationFrame(raf);
        controls.dispose();
        gui.destroy();
        device.destroy();
    };
}
