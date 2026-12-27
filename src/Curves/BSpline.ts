type Point = ([number, number] | [number, number, number]);

export class BSpline {
    private dim: number = 0;
    private p: number = 0;
    private n: number = 0;
    private cps: Point[] = [];
    private knotArray: number[];
    private interval: [number, number];

    constructor(p: number, ctrlPoints: Point[]) {
        this.dim = ctrlPoints[0].length;
        this.p = p;
        this.n = ctrlPoints.length - 1
        this.cps = ctrlPoints;

        this.knotArray = this.generateKnot();

        this.interval = [this.knotArray[this.p], this.knotArray[this.n + 1]];
    }

    private coxDeBoor(
        p: number,
        ui: number,
        u: number,
        knot: number[],
        prevUIPlus1Val: number,
        prevUiVal: number,
    ) {

        const lhdenom = ((knot[ui + p]) - knot[ui]);
        const lh = !lhdenom ? 0 : ((u - knot[ui]) / lhdenom) * prevUiVal;
        const rhdenom = (knot[ui + 1 + p] - knot[ui + 1]);
        const rh = !rhdenom ? 0 : ((knot[ui + p + 1] - u) / rhdenom) * prevUIPlus1Val
        return lh + rh
    }

    private pieceWiseCheck = (ui: number, u: number, knot: number[]) => {

        return knot[ui] <= u && u < knot[ui + 1] ? 1 : 0;
    };

    private generateKnot() {
        const p = this.p;
        const n = this.n;

        const knotArray: number[] = []
        for (let i = 0; i <= n + p + 1; i++) {
            if (0 <= i && i <= p) {
                knotArray[i] = 0;
            } else if (p < i && i < n + 1) {
                knotArray[i] = (i - p) / (n - p + 1)
            } else if (n + 1 <= i && i <= p + n + 1) {
                knotArray[i] = 1;
            }
        }

        return knotArray
    }


    getPointAt = (t: number) => {


        let u = (1 - t) * this.interval[0] + t * this.interval[1];

        if (t === 1) {
            return this.cps[this.cps.length - 1]
        }

        const N = this.getNip(this.n, u, this.p, this.knotArray)

        const v: number[] = Array(this.dim).fill(0);
        for (let i = 0; i <= this.n; i++) {

            for (let j = 0; j < this.dim; j++) {
                v[j] += N.get(i) * this.cps[i][j];
            }
        }

        return v
    }

    private getNip(n: number, u: number, p: number, knot: number[]) {
        const N = new Map<number, number>();

        for (let j = 0; j <= p; j++) {
            for (let i = 0; i <= p + n - j; i++) {
                if (j !== 0) {
                    N.set(i, this.coxDeBoor(j, i, u, knot, N.get(i + 1), N.get(i)))
                } else {
                    N.set(i, this.pieceWiseCheck(i, u, knot))
                }
            }
        }

        return N
    }

    private getNi(u: number, derivativeLevel: number) {
        const originalKnot = Array.from(this.knotArray);
        const maxDerivative = Math.min(derivativeLevel, this.p);

        // Map<derivativeLevel, Map<index, basisValue>>
        const m = new Map<number, Map<number, number>>();

        for (let dl = 0; dl <= maxDerivative; dl++) {
            const degree = this.p - dl;

            // Remove dl knots from each end.
            const knot = originalKnot.slice(
                dl,
                originalKnot.length - dl
            );

            // Degree-zero basis functions.
            let previous = new Map<number, number>();

            for (let i = 0; i <= knot.length - 2; i++) {
                previous.set(
                    i,
                    this.pieceWiseCheck(i, u, knot)
                );
            }

            // Ordinary Cox-de Boor recurrence.
            for (let k = 1; k <= degree; k++) {
                const current = new Map<number, number>();

                for (let i = 0; i <= knot.length - k - 2; i++) {
                    current.set(
                        i,
                        this.coxDeBoor(
                            k,
                            i,
                            u,
                            knot,
                            previous.get(i + 1) ?? 0,
                            previous.get(i) ?? 0,
                        )
                    );
                }

                previous = current;
            }

            m.set(dl, previous);
        }

        return m;
    }

    private getQi(derivativeLevel: number) {
        const knot = Array.from(this.knotArray);
        const maxDerivative = Math.min(derivativeLevel, this.p);

        // Map<dimension, Map<derivativeLevel, Map<index, value>>>
        const m = new Map<number, Map<number, Map<number, number>>>();

        for (let d = 0; d < this.dim; d++) {
            const levels = new Map<number, Map<number, number>>();

            // Original control points: Q^0 = P
            const original = new Map<number, number>();

            for (let i = 0; i <= this.n; i++) {
                original.set(i, this.cps[i][d]);
            }

            levels.set(0, original);

            // Derivative control points
            for (let dl = 1; dl <= maxDerivative; dl++) {
                const previous = levels.get(dl - 1);
                const current = new Map<number, number>();

                for (let i = 0; i <= this.n - dl; i++) {
                    const denom =
                        knot[i + this.p + 1] - knot[i + dl];

                    const coefficient = denom === 0
                        ? 0
                        : (this.p - dl + 1) / denom;

                    const diff =
                        previous.get(i + 1) - previous.get(i);

                    current.set(i, coefficient * diff);
                }

                levels.set(dl, current);
            }

            m.set(d, levels);
        }

        return m;
    }

    getDerivative(u: number, derivativeLevel: number) {
        if (!Number.isInteger(derivativeLevel) || derivativeLevel < 0) {
            throw new Error("Invalid derivative level");
        }

        if (derivativeLevel > this.p) {
            return Array(this.dim).fill(0);
        }

        const qi = this.getQi(derivativeLevel);
        const ni = this.getNi(u, derivativeLevel);

        const result = Array(this.dim).fill(0);

        for (let d = 0; d < this.dim; d++) {
            const controlPoints = qi.get(d).get(derivativeLevel);
            const basisFunctions = ni.get(derivativeLevel);

            for (const [i, point] of controlPoints) {
                result[d] += point * (basisFunctions.get(i) ?? 0);
            }
        }

        return result;
    }
}