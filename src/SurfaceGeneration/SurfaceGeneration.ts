import {vec3} from "gl-matrix";

export class SurfaceGeneration {
    constructor() {
    }


    private generateTriangles(profileSamples: [vec3, vec3][][], sampleAlong: number, samples: number) {
        const vertexData: number[] = [];

        for (let i = 0; i < sampleAlong; i++) {
            for (let j = 0; j < samples; j++) {

                const nextJ = (j + 1) % samples;

                const a = profileSamples[i][j][0];
                const b = profileSamples[i][nextJ][0];
                const c = profileSamples[i + 1][j][0];
                const d = profileSamples[i + 1][nextJ][0];

                const na = profileSamples[i][j][1];
                const nb = profileSamples[i][nextJ][1];
                const nc = profileSamples[i + 1][j][1];
                const nd = profileSamples[i + 1][nextJ][1];

                vertexData.push(...a, ...na, ...d, ...nd, ...b, ...nb);
                vertexData.push(...a, ...na, ...c, ...nc, ...d, ...nd);
            }
        }

        return vertexData;
    }

    private generateNormals(profileSamples: [vec3, vec3][][], sampleAlong: number, samples: number) {
        for (let i = 0; i <= sampleAlong; i++) {
            for (let j = 0; j < samples; j++) {

                // Tangent along the sweep curve
                let t1: vec3;

                if (i === sampleAlong) {
                    t1 = vec3.sub(
                        vec3.create(),
                        profileSamples[i][j][0],
                        profileSamples[i - 1][j][0]
                    );
                } else {
                    t1 = vec3.sub(
                        vec3.create(),
                        profileSamples[i + 1][j][0],
                        profileSamples[i][j][0]
                    );
                }

                vec3.normalize(t1, t1);

                // Tangent around the circle (periodic)
                const nextJ = (j + 1) % samples;
                const prevJ = (j - 1 + samples) % samples;

                const t2 = vec3.sub(
                    vec3.create(),
                    profileSamples[i][nextJ][0],
                    profileSamples[i][prevJ][0]
                );

                vec3.normalize(t2, t2);

                // Surface normal
                vec3.cross(
                    profileSamples[i][j][1],
                    t1,
                    t2
                );

                vec3.normalize(
                    profileSamples[i][j][1],
                    profileSamples[i][j][1]
                );
            }
        }
    }

    surfaceRevolution(frames: { P: vec3; T: vec3; N: vec3; B: vec3 }[], sampleAlong: number, samples: number) {
        const profileSamples: [vec3, vec3][][] = [];

        for (let i = 0; i <= sampleAlong; i++) {
            const P = frames[i].P;

            const dataSamples: [vec3, vec3][] = [];

            for (let j = 0; j <= samples; j++) {
                const theta = (j / samples) * Math.PI * 2;

                const x = P[0] * Math.cos(theta);
                const y = P[1];
                const z = -P[0] * Math.sin(theta);

                dataSamples.push([vec3.fromValues(x, y, z), vec3.create()]);
            }

            profileSamples.push(dataSamples);
        }

        this.generateNormals(profileSamples, sampleAlong, samples);
        return this.generateTriangles(profileSamples, sampleAlong, samples);
    }


    generalizedCylinder(frames: {
        P: vec3;
        T: vec3;
        N: vec3;
        B: vec3
    }[], sampleAlong: number, circleCount: number, radius: number) {
        const profileSamples: [vec3, vec3][][] = [];

        for (let j = 0; j <= sampleAlong; j++) {
            const samples: [vec3, vec3][] = [];

            const V = frames[j].P;
            const N = frames[j].N;
            const B = frames[j].B;

            for (let i = 0; i < circleCount; i++) {
                const theta = (i / circleCount) * Math.PI * 2;

                const x = radius * Math.cos(theta);
                const y = radius * Math.sin(theta);

                const position = vec3.add(
                    vec3.create(),
                    V,
                    vec3.add(
                        vec3.create(),
                        vec3.scale(vec3.create(), N, x),
                        vec3.scale(vec3.create(), B, y),
                    )
                );

                samples.push([position, vec3.create()]);
            }

            profileSamples.push(samples);
        }

        this.generateNormals(profileSamples, sampleAlong, circleCount);
        return this.generateTriangles(profileSamples, sampleAlong, circleCount);
    }
}