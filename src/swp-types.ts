export type Vec3 = { x: number; y: number; z: number };

export type CurveObj =
    | { name: string; type: "bez2" | "bez3" | "bsp2" | "bsp3"; dim: 2 | 3; steps: number; cps: Vec3[] }
    | { name: string; type: "circ"; dim: 2; steps: number; radius: number };

export type SurfaceObj =
    | { name: string; type: "srev"; steps: number; profile: string }
    | { name: string; type: "gcyl"; profile: string; sweep: string };

export interface ParseOptions {
    stripComments?: boolean;
    log?: boolean | ((msg: string) => void);
}

export interface ParseResult {
    ctrlPoints: Vec3[][];
    curves: CurveObj[];
    curveNames: string[];
    surfaces: SurfaceObj[];
    surfaceNames: string[];
    curveIndex: Map<string, number>;
    surfaceIndex: Map<string, number>;
}
