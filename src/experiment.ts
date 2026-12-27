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
import {SAMPLE_SWP} from "./sample.ts";
import type {CurveObj} from "./swp-types.ts";

async function loadDefaultSwp() {
    try {
        const res = await fetch(`${import.meta.env.BASE_URL}swp/florus.swp`);
        const curves = parseSwp(await res.text()).curves; // throws if the server sent HTML
        if (curves.length) return curves;
    } catch { /* fall back to the built-in sample */ }
    return parseSwp(SAMPLE_SWP).curves;
}

export async function createCurvesExperiment(canvas: HTMLCanvasElement, guiContainer?: HTMLElement) {
    const gpu = await WebGPUContext.create(canvas);
    const {device} = gpu;
    let curves = await loadDefaultSwp();

    const params = {
        curve: 0, degree: 3, segments: 1000, radius: 1, point: 0,
        surface: "tube", tubeRadius: 0.01, sides: 12, slices: 48,
        showFrames: true, frameCount: 40, frameLength: 0.15,
        tangent: "#ff0000", normal: "#00ff00", binormal: "#0000ff",
        baseColor: "#cccccc", ambient: 0.1, background: "#0d0d14",
        lightX: 2, lightY: 3, lightZ: 4, lightColor: "#ffffff", intensity: 1,
        fov: 58.31, near: 0.1, far: 100000,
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
        if (c.type === "circ") return new Circle(params.radius);
        const points = c.cps.map((p): vec3 => [p.x, p.y, p.z]);
        return c.type.startsWith("bsp")
            ? new BSpline(Math.min(params.degree, points.length - 1), points)
            : new Bezier([points]);
    };

    function rebuild() {
        const frames = sampleFrames(makeCurve(curves[params.curve]), params.segments);

        surfaceMesh?.buffer.destroy();
        frameMesh?.buffer.destroy();
        surfaceMesh = params.surface === "none" ? null : upload(params.surface === "tube"
            ? generalizedCylinder(frames, params.sides, params.tubeRadius)
            : surfaceRevolution(frames, params.slices));

        const verts: number[] = [];
        const colors = [params.tangent, params.normal, params.binormal].map(rgb);
        const stride = Math.max(1, Math.floor(params.segments / params.frameCount));
        for (let i = 0; params.showFrames && i <= params.segments; i += stride) {
            const {P, T, N, B} = frames[i];
            [T, N, B].forEach((axis, k) => {
                const end = vec3.scaleAndAdd([0, 0, 0], P, axis, params.frameLength);
                verts.push(P[0], P[1], P[2], ...colors[k], end[0], end[1], end[2], ...colors[k]);
            });
        }
        frameMesh = upload(new Float32Array(verts));
    }

    function updateLight() {
        device.queue.writeBuffer(lightBuffer, 0, new Float32Array([
            params.lightX, params.lightY, params.lightZ, 0,
            ...rgb(params.lightColor), params.intensity,
            ...rgb(params.baseColor), params.ambient,
        ]));
    }

    // ---- camera ----
    const camera = new PerspectiveCamera(params.fov, 1, params.near, params.far);
    camera.setPosition(0, 0, 3);
    const controls = new OrbitControls(camera, canvas);
    const updateLens = () => camera.setFov(params.fov).setNear(params.near).setFar(params.far);

    // ---- gui ----
    const gui = new GUI({title: "Curves", container: guiContainer});
    let curveFolder: GUI | null = null;

    function buildCurveFolder() {
        curveFolder?.destroy();
        const folder = curveFolder = gui.addFolder("Curve");
        const c = curves[params.curve];
        const options = Object.fromEntries(curves.map((x, i) => [`${i}: ${x.name} (${x.type})`, i]));
        folder.add(params, "curve", options).name("curve").onChange(selectCurve);
        folder.add(params, "segments", 8, 2000, 1).onChange(rebuild);
        if (c.type === "circ") {
            folder.add(params, "radius", 0.05, 3).onChange(rebuild);
            return;
        }
        if (c.type.startsWith("bsp")) {
            folder.add(params, "degree", 1, Math.min(5, c.cps.length - 1), 1).onChange(rebuild);
        }
        const points = folder.addFolder("Control points");
        const indices = c.cps.map((_, i) => i);
        let sliders: ReturnType<GUI["add"]>[] = [];
        const showPoint = () => {
            sliders.forEach(s => s.destroy());
            sliders = (["x", "y", "z"] as const).map(k =>
                points.add(c.cps[params.point], k).step(0.01).onChange(rebuild));
        };
        points.add(params, "point", indices).onChange(showPoint);
        showPoint();
    }

    function selectCurve() {
        const c = curves[params.curve];
        params.point = 0;
        params.degree = c.type === "circ" ? 3 : Math.min(3, c.cps.length - 1);
        if (c.type === "circ") params.radius = c.radius;
        buildCurveFolder();
        rebuild();
    }

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".swp";
    fileInput.onchange = async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
            const next = parseSwp(await file.text()).curves;
            if (!next.length) throw new Error("No curves in this file");
            curves = next;
            params.curve = 0;
            selectCurve();
        } catch (error) {
            console.error(error);
            gui.title(`Could not load ${file.name}`);
        }
        fileInput.value = "";
    };
    gui.add({load: () => fileInput.click()}, "load").name("Load .swp file");

    const surface = gui.addFolder("Surface");
    surface.add(params, "surface", ["tube", "revolution", "none"]).name("type").onChange(rebuild);
    surface.add(params, "tubeRadius", 0.001, 0.3).onChange(rebuild);
    surface.add(params, "sides", 3, 64, 1).name("tube sides").onChange(rebuild);
    surface.add(params, "slices", 3, 128, 1).name("revolution slices").onChange(rebuild);
    surface.addColor(params, "baseColor").onChange(updateLight);
    surface.addColor(params, "background");

    const frameFolder = gui.addFolder("Frenet frames");
    frameFolder.add(params, "showFrames").onChange(rebuild);
    frameFolder.add(params, "frameCount", 1, 200, 1).onChange(rebuild);
    frameFolder.add(params, "frameLength", 0.01, 0.5).onChange(rebuild);
    for (const key of ["tangent", "normal", "binormal"] as const) frameFolder.addColor(params, key).onChange(rebuild);

    const light = gui.addFolder("Light").close();
    for (const key of ["lightX", "lightY", "lightZ"] as const) light.add(params, key, -10, 10).onChange(updateLight);
    light.addColor(params, "lightColor").onChange(updateLight);
    light.add(params, "intensity", 0, 3).onChange(updateLight);
    light.add(params, "ambient", 0, 1).onChange(updateLight);

    const view = gui.addFolder("Camera").close();
    view.add(params, "fov", 15, 100).onChange(updateLens);
    view.add(params, "near", 0.01, 1).onChange(updateLens);
    view.add(params, "far", 10, 100000).onChange(updateLens);
    for (const key of ["rotateSpeed", "zoomSpeed", "panSpeed"] as const) view.add(controls, key, 0, 20);
    view.add(controls, "enableDamping");
    view.add(controls, "dampingFactor", 0.01, 1);
    view.add({
        reset: () => {
            controls.setTarget(0, 0, 0);
            camera.setPosition(0, 0, 3).lookAt(0, 0, 0);
        },
    }, "reset").name("Reset camera");

    selectCurve();
    updateLight();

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
