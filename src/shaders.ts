const camera = /* wgsl */`
struct Camera { viewProj : mat4x4f };
@group(0) @binding(0) var<uniform> camera : Camera;
`;

export const lineShader = camera + /* wgsl */`
struct VSOut { @builtin(position) clip : vec4f, @location(0) color : vec3f };

@vertex
fn vs(@location(0) position : vec3f, @location(1) color : vec3f) -> VSOut {
  return VSOut(camera.viewProj * vec4f(position, 1.0), color);
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4f { return vec4f(in.color, 1.0); }
`;

export const litShader = camera + /* wgsl */`
struct Light { position : vec4f, color : vec4f, material : vec4f }; // material = base rgb, ambient
@group(0) @binding(1) var<uniform> light : Light;

struct VSOut {
  @builtin(position) clip : vec4f,
  @location(0) worldPos : vec3f,
  @location(1) worldNormal : vec3f,
};

@vertex
fn vs(@location(0) position : vec3f, @location(1) normal : vec3f) -> VSOut {
  return VSOut(camera.viewProj * vec4f(position, 1.0), position, normal);
}

@fragment
fn fs(in : VSOut) -> @location(0) vec4f {
  let N = normalize(in.worldNormal);
  let L = normalize(light.position.xyz - in.worldPos);
  let diff = max(dot(N, L), 0.0);
  let base = light.material.rgb;
  return vec4f(base * light.color.rgb * light.color.a * diff + base * light.material.a, 1.0);
}
`;
