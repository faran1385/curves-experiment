import {WebGPUContext} from "./WebgpuContext.ts";
import {parseSwp} from "./SWPImporter.ts";
import {PerspectiveCamera} from "./Camera/PerspectiveCamera.ts";
import {OrbitControls} from "./Controls/OrbitControls.ts";
import {BSpline} from "./Curves/BSpline.ts";
import {Bezier} from "./Curves/Bezier.ts";
import {mat4, vec3} from "gl-matrix";
import {Circle} from "./Curves/Circle.ts";
import {SurfaceGeneration} from "./SurfaceGeneration/SurfaceGeneration.ts";

const gpu = await WebGPUContext.create("viewport");
gpu.resize();

const device = gpu.device
const res = await fetch("/swp/florus.swp");
const text = await res.text();
const swp = await parseSwp(text)

// --- Camera uniform: mat4x4 (64) + vec4 position (16) = 80 bytes ---
const cameraBuffer = device.createBuffer({
    size: 80,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
})

// --- Light uniform: vec4 position + vec4 color = 32 bytes ---
const lightBuffer = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
});
// Arbitrary light: position (2,3,4), white, intensity 1
device.queue.writeBuffer(lightBuffer, 0, new Float32Array([
    2.0, 3.0, 4.0, 0.0,
    1.0, 1.0, 1.0, 1.0,
]));

const camera = new PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100000);
camera.setPosition(0, 0, 3)
const controls = new OrbitControls(camera, gpu.ctx.canvas as HTMLElement)


const c = swp.curves[0]

const points = c.type !== "circ" ? c.cps.map(cps => {
    return [cps.x, cps.y, cps.z];
}) : []
const curve = c.type === "circ" ? new Circle(c.radius) : c.type.startsWith("bsp") ? new BSpline(3, points) : new Bezier([points]);
const count = 1000;


const add = (a: vec3, b: vec3): vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: vec3, s: number): vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: vec3, b: vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: vec3, b: vec3): vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const norm = (a: vec3): number => Math.sqrt(dot(a, a));
const normalize = (a: vec3): vec3 => {
    const n = norm(a);
    return n === 0 ? [0, 0, 0] : [a[0] / n, a[1] / n, a[2] / n];
};

function frenetFrame(r1: vec3, r2: vec3): { T: vec3; N: vec3; B: vec3 } {
    const c = cross(r1, r2);
    const cn = norm(c);
    const T = normalize(r1);
    if (cn === 0) {
        const up: vec3 = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const B = normalize(cross(T, up));
        const N = cross(B, T);
        return {T, N, B};
    }
    const B: vec3 = [c[0] / cn, c[1] / cn, c[2] / cn];
    const N = cross(B, T);
    return {T, N, B};
}


const SEGMENTS = count;
const sampleCount = 1000;


const frames: { P: vec3; T: vec3; N: vec3; B: vec3 }[] = [];
for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS;
    const P = curve.getPointAt(t) as vec3;
    const r1 = curve.getDerivative(t, 1) as vec3;
    const r2 = curve.getDerivative(t, 2) as vec3;
    const {T, N, B} = frenetFrame(r1, r2);

    frames.push({P, T, N, B});
}
const surfaceGeneration = new SurfaceGeneration();
const vertexData = surfaceGeneration.generalizedCylinder(frames,SEGMENTS,12,0.01);


let depthTexture: GPUTexture | null = null;

function ensureDepth() {
    const w = gpu.ctx.canvas.width;
    const h = gpu.ctx.canvas.height;
    if (!depthTexture || depthTexture.width !== w || depthTexture.height !== h) {
        depthTexture?.destroy();
        depthTexture = device.createTexture({
            size: [w, h],
            format: "depth24plus",
            usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
    }
}

const TBN_LEN = 0.15;
const tbnVerts: number[] = [];

const pushLine = (a: vec3, b: vec3, color: [number, number, number]) => {
    tbnVerts.push(a[0], a[1], a[2], color[0], color[1], color[2]);
    tbnVerts.push(b[0], b[1], b[2], color[0], color[1], color[2]);
};

const STRIDE = Math.max(1, Math.floor(SEGMENTS / 40));
for (let i = 0; i <= SEGMENTS; i += STRIDE) {
    const {P, T, N, B} = frames[i];
    pushLine(P, add(P, scale(T, TBN_LEN)), [1, 0, 0]);
    pushLine(P, add(P, scale(N, TBN_LEN)), [0, 1, 0]);
    pushLine(P, add(P, scale(B, TBN_LEN)), [0, 0, 1]);
}

const tbnData = new Float32Array(tbnVerts);
const tbnBuffer = device.createBuffer({
    size: tbnData.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(tbnBuffer, 0, tbnData);

const lineShader = /* wgsl */`
struct Camera { viewProj : mat4x4<f32> };
@group(0) @binding(0) var<uniform> camera : Camera;

struct VSIn {
  @location(0) position : vec3<f32>,
  @location(1) color    : vec3<f32>,
};
struct VSOut {
  @builtin(position) clip : vec4<f32>,
  @location(0) color : vec3<f32>,
};

@vertex
fn vs(in : VSIn) -> VSOut {
  var out : VSOut;
  out.clip = camera.viewProj * vec4<f32>(in.position, 1.0);
  out.color = in.color;
  return out;
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4<f32> {
  return vec4<f32>(in.color, 1.0);
}
`;

const vertices = new Float32Array(vertexData);

const vertexBuffer = device.createBuffer({
    size: vertices.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
});
device.queue.writeBuffer(vertexBuffer, 0, vertices);

// --- Lit surface shader ---
const xS = device.createShaderModule({
    code: /* wgsl */`
struct Camera {
  viewProj : mat4x4<f32>,
  position : vec4f,
};

struct Light {
  position : vec4f,
  color    : vec4f,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> light  : Light;

struct VertexInput {
  @location(0) position : vec3<f32>,
  @location(1) normal   : vec3<f32>,
};

struct VertexOutput {
  @builtin(position) clipPosition : vec4<f32>,
  @location(0) worldPos    : vec3<f32>,
  @location(1) worldNormal : vec3<f32>,
};

@vertex
fn vs_main(in : VertexInput) -> VertexOutput {
  var out : VertexOutput;
  out.worldPos     = in.position;
  out.worldNormal  = in.normal;
  out.clipPosition = camera.viewProj * vec4<f32>(in.position, 1.0);
  return out;
}

@fragment
fn fs_main(in : VertexOutput) -> @location(0) vec4<f32> {
  let N = normalize(in.worldNormal);
  let L = normalize(light.position.xyz - in.worldPos);
  let diff = max(dot(N, L), 0.0);

  let baseColor = vec3<f32>(0.8, 0.8, 0.8);
  let lit = baseColor * light.color.rgb * light.color.a * diff
          + baseColor * 0.1;

  return vec4<f32>(lit, 1.0);
}`
});

const lineModule = device.createShaderModule({code: lineShader});

const linePipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: {
        module: lineModule,
        entryPoint: "vs",
        buffers: [{
            arrayStride: 6 * 4,
            attributes: [
                {shaderLocation: 0, offset: 0, format: "float32x3"},
                {shaderLocation: 1, offset: 3 * 4, format: "float32x3"},
            ],
        }],
    },
    fragment: {
        module: lineModule,
        entryPoint: "fs",
        targets: [{format: gpu.ctx.getCurrentTexture().format}],
    },
    primitive: {topology: "line-list"},
    depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: false,
        depthCompare: "less-equal",
    },
});

const lineBindGroup = device.createBindGroup({
    layout: linePipeline.getBindGroupLayout(0),
    entries: [{binding: 0, resource: {buffer: cameraBuffer}}],
});


// --- Lit pipeline: explicit bind group layout with camera + light ---
const litBindGroupLayout = device.createBindGroupLayout({
    entries: [
        {
            binding: 0,
            visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
            buffer: {type: "uniform"},
        },
        {
            binding: 1,
            visibility: GPUShaderStage.FRAGMENT,
            buffer: {type: "uniform"},
        },
    ],
});

const xP = device.createRenderPipeline({
    layout: device.createPipelineLayout({
        bindGroupLayouts: [litBindGroupLayout],
    }),
    vertex: {
        module: xS,
        entryPoint: "vs_main",
        buffers: [{
            arrayStride: 6 * 4, // pos(3) + normal(3)
            attributes: [
                {shaderLocation: 0, offset: 0, format: "float32x3"},
                {shaderLocation: 1, offset: 3 * 4, format: "float32x3"},
            ],
        }],
    },
    fragment: {
        module: xS,
        entryPoint: "fs_main",
        targets: [{format: gpu.ctx.getCurrentTexture().format}],
    },
    primitive: {topology: "triangle-list"},
    depthStencil: {
        format: "depth24plus",
        depthWriteEnabled: true,
        depthCompare: "less-equal",
    },
})

const xB = device.createBindGroup({
    layout: litBindGroupLayout,
    entries: [
        {binding: 0, resource: {buffer: cameraBuffer}},
        {binding: 1, resource: {buffer: lightBuffer}},
    ],
});


function render() {
    ensureDepth();
    controls.update();

    // camera uniform: viewProj (16 floats) + position (4 floats) = 20 floats
    const viewProj = mat4.mul(mat4.create(), camera.getProjectionMatrix(), camera.getViewMatrix());
    const camData = new Float32Array(20);
    camData.set(viewProj, 0);
    const pos = camera.getPosition();
    camData.set([pos[0], pos[1], pos[2], 0], 16);
    device.queue.writeBuffer(cameraBuffer, 0, camData);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
        colorAttachments: [{
            view: gpu.ctx.getCurrentTexture().createView(),
            clearValue: {r: 0.05, g: 0.05, b: 0.08, a: 1},
            loadOp: "clear",
            storeOp: "store",
        }],
        depthStencilAttachment: {
            view: depthTexture!.createView(),
            depthClearValue: 1,
            depthLoadOp: "clear",
            depthStoreOp: "store",
        },
    });

    pass.setPipeline(xP);
    pass.setBindGroup(0, xB);
    pass.setVertexBuffer(0, vertexBuffer);
    pass.draw(vertexData.length / 6);

    pass.setPipeline(linePipeline);
    pass.setBindGroup(0, lineBindGroup);
    pass.setVertexBuffer(0, tbnBuffer);
    pass.draw(tbnData.length / 6);

    pass.end();
    device.queue.submit([encoder.finish()]);
    requestAnimationFrame(render);
}

render();