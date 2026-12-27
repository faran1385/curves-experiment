type ControlPoint =
    [number, number] |
    [number, number, number] |
    [number, number, number, number]

type Segments = ControlPoint[][]

export class Bezier {

    private segments: Segments;

    constructor(segments: Segments) {
        this.segments = segments;
    }



    getPointAt(u: number) {
        const segmentCount = this.segments.length;

        if (u < 0 || u > 1) {
            throw new Error("Parameter must be between 0 and 1");
        }

        const t = u === 1 ? 1 : u * segmentCount - Math.floor(u * segmentCount);

        const segmentIndex = Math.min(
            Math.floor(segmentCount * u),
            segmentCount - 1
        );

        return this.evaluateBezier(this.segments[segmentIndex], t)
    }

    private evaluateBezier(cps: number[][], t: number) {
        const work = cps.map(p => [...p]);

        for (let k = 1; k < work.length; k++) {
            for (let i = 0; i < work.length - k; i++) {
                for (let d = 0; d < work[0].length; d++) {
                    work[i][d] =
                        (1 - t) * work[i][d] +
                        t * work[i + 1][d];
                }
            }
        }

        return work[0];
    }

    getDerivative(u: number, derivativeLevel: number = 1) {
        const segmentCount = this.segments.length;

        if (u < 0 || u > 1) {
            throw new Error("Parameter must be between 0 and 1");
        }

        if (!Number.isInteger(derivativeLevel) || derivativeLevel < 0) {
            throw new Error("Invalid derivative level");
        }

        const segmentIndex = Math.min(
            Math.floor(u * segmentCount),
            segmentCount - 1
        );

        const t = u === 1
            ? 1
            : u * segmentCount - segmentIndex;

        const cps = this.segments[segmentIndex];

        const degree = cps.length - 1;
        const dim = cps[0].length;

        if (derivativeLevel === 0) {
            return this.evaluateBezier(
                cps.map(p => [...p]),
                t
            );
        }

        if (derivativeLevel > degree) {
            return Array(dim).fill(0);
        }

        // Copy control points so we don't mutate the original.
        let current: number[][] = cps.map(p => [...p]);

        // Repeatedly calculate derivative control points.
        for (let k = 0; k < derivativeLevel; k++) {
            const next: number[][] = [];

            for (let i = 0; i < current.length - 1; i++) {
                const point: number[] = [];

                for (let d = 0; d < dim; d++) {
                    point[d] =
                        (degree - k) *
                        (current[i + 1][d] - current[i][d]);
                }

                next.push(point);
            }

            current = next;
        }

        // Evaluate the reduced-degree Bezier curve.
        const result = this.evaluateBezier(current, t);

        // Convert from local t derivatives to global u derivatives.
        const scale = Math.pow(segmentCount, derivativeLevel);

        return result.map(value => value * scale);
    }

}