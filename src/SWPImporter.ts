// swp-parser.ts
// TypeScript port of parse.cpp / parse.h (MIT 6.837 SWP format).

import type {
    CurveObj,
    ParseOptions,
    ParseResult,
    SurfaceObj,
    Vec3,
} from "./swp-types";

export class SwpParseError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SwpParseError";
        // Restore prototype chain (needed for instanceof under some targets)
        Object.setPrototypeOf(this, SwpParseError.prototype);
    }
}

/* ------------------------------------------------------------------ */
/* Tokenizer                                                           */
/* ------------------------------------------------------------------ */

/**
 * Split SWP source into tokens. Each `[` and `]` becomes its own token;
 * everything else is whitespace-delimited. Mirrors `istream >>` plus the
 * single-char `in >> delim` reads in the C++ parser.
 */
export function tokenize(text: string, stripComments = true): string[] {
    let src = text;
    if (stripComments) {
        src = src.replace(/#[^\n]*/g, " ").replace(/\/\/[^\n]*/g, " ");
    }
    // Pad brackets with spaces, then split on whitespace.
    src = src.replace(/([\[\]])/g, " $1 ");
    return src.split(/\s+/).filter((t) => t.length > 0);
}

/* ------------------------------------------------------------------ */
/* Numeric token helpers (mimic `istream >> float/int`)                */
/* ------------------------------------------------------------------ */

const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const UINT_RE = /^\+?\d+$/;

function toFloat(tok: string | undefined, what: string): number {
    if (tok === undefined || !NUMBER_RE.test(tok)) {
        throw new SwpParseError(`expected float for ${what}, got "${tok ?? "<EOF>"}"`);
    }
    return parseFloat(tok);
}

function toUint(tok: string | undefined, what: string): number {
    if (tok === undefined || !UINT_RE.test(tok)) {
        throw new SwpParseError(`expected unsigned int for ${what}, got "${tok ?? "<EOF>"}"`);
    }
    return parseInt(tok, 10);
}

function expect(tok: string | undefined, want: string, ctx: string): string {
    if (tok !== want) {
        throw new SwpParseError(`expected "${want}" ${ctx}, got "${tok ?? "<EOF>"}"`);
    }
    return tok;
}

/* ------------------------------------------------------------------ */
/* Cursor                                                              */
/* ------------------------------------------------------------------ */

interface Cursor {
    i: number;
}

function next(tokens: string[], cur: Cursor, what: string): string {
    const tok = tokens[cur.i++];
    if (tok === undefined) throw new SwpParseError(`unexpected EOF while reading ${what}`);
    return tok;
}

/* ------------------------------------------------------------------ */
/* readCps — mirrors the C++ readCps()                                  */
/* ------------------------------------------------------------------ */

function readCps(
    tokens: string[],
    cur: Cursor,
    dim: 2 | 3,
    log: ((msg: string) => void) | null,
): Vec3[] {
    const n = toUint(next(tokens, cur, "num control points"), "num control points");
    if (log) log(`  ${n} cps`);

    const cps: Vec3[] = [];
    for (let k = 0; k < n; k++) {
        expect(tokens[cur.i], "[", `at point ${k}`);
        cur.i++; // consume '['

        let x: number, y: number, z = 0;
        if (dim === 2) {
            x = toFloat(tokens[cur.i++], `point ${k} x`);
            y = toFloat(tokens[cur.i++], `point ${k} y`);
        } else {
            x = toFloat(tokens[cur.i++], `point ${k} x`);
            y = toFloat(tokens[cur.i++], `point ${k} y`);
            z = toFloat(tokens[cur.i++], `point ${k} z`);
        }

        expect(tokens[cur.i], "]", `at point ${k}`);
        cur.i++; // consume ']'

        cps.push({ x, y, z });
    }
    return cps;
}

/* ------------------------------------------------------------------ */
/* resolveLog                                                          */
/* ------------------------------------------------------------------ */

function resolveLog(
    opts: ParseOptions,
): ((msg: string) => void) | null {
    if (opts.log === true) return (msg) => console.error(msg);
    if (typeof opts.log === "function") return opts.log;
    return null;
}

/* ------------------------------------------------------------------ */
/* parseSwp — mirrors parseFile() from parse.cpp                        */
/* ------------------------------------------------------------------ */

/**
 * Parse an SWP file's text into curve/surface descriptors.
 *
 * Note: the original C++ `parseFile` also *evaluated* Curves via
 * `evalBezier` / `evalBspline` / `evalCircle` / `makeSurfRev` /
 * `makeGenCyl`. Those live in curve.cpp / surf.cpp (not part of the
 * parse files), so this port stops at the parsed representation.
 * Feed `ctrlPoints` into your own evaluator / renderer.
 *
 * @throws {SwpParseError} on malformed input.
 */
export function parseSwp(text: string, opts: ParseOptions = {}): ParseResult {
    const stripComments = opts.stripComments !== false;
    const log = resolveLog(opts);
    const tokens = tokenize(text, stripComments);
    const cur: Cursor = { i: 0 };

    const ctrlPoints: Vec3[][] = [];
    const curves: CurveObj[] = [];
    const curveNames: string[] = [];
    const surfaces: SurfaceObj[] = [];
    const surfaceNames: string[] = [];
    const curveIndex = new Map<string, number>();
    const surfaceIndex = new Map<string, number>();

    /** Parallel to `Curves`: dimension of each curve. */
    const dims: Array<2 | 3> = [];

    let counter = 0;
    while (cur.i < tokens.length) {
        const objType = tokens[cur.i++];
        if (log) log(`>object ${counter++}`);

        const objName = next(tokens, cur, "object name");
        const named = objName !== ".";

        if (curveIndex.has(objName) || surfaceIndex.has(objName)) {
            throw new SwpParseError(`error, [${objName}] already exists`);
        }

        let cpsToAdd: Vec3[] = [];

        switch (objType) {
            /* ------------- Bézier / B-spline Curves ------------- */
            case "bez2":
            case "bez3":
            case "bsp2":
            case "bsp3": {
                const dim: 2 | 3 = objType.endsWith("3") ? 3 : 2;
                if (log) log(` reading ${objType} [${objName}]`);

                const steps = toUint(next(tokens, cur, "steps"), "steps");
                cpsToAdd = readCps(tokens, cur, dim, log);

                curves.push({ name: objName, type: objType, dim, steps, cps: cpsToAdd });
                curveNames.push(objName);
                dims.push(dim);
                if (named) curveIndex.set(objName, dims.length - 1);
                break;
            }

            /* ------------- Circle ------------------------------- */
            case "circ": {
                if (log) log(` reading circ [${objName}]`);
                const steps = toUint(next(tokens, cur, "steps"), "steps");
                const radius = toFloat(next(tokens, cur, "radius"), "radius");
                if (log) log(`  radius [${radius}]`);

                curves.push({ name: objName, type: "circ", dim: 2, steps, radius });
                curveNames.push(objName);
                dims.push(2);
                if (named) curveIndex.set(objName, dims.length - 1);
                break;
            }

            /* ------------- Surface of revolution ---------------- */
            case "srev": {
                if (log) log(` reading srev [${objName}]`);
                const steps = toUint(next(tokens, cur, "steps"), "steps");
                const profName = next(tokens, cur, "profile name");
                if (log) log(`  profile [${profName}]`);

                const it = curveIndex.get(profName);
                if (it === undefined) {
                    throw new SwpParseError(`failed: [${profName}] doesn't exist!`);
                }
                if (dims[it] !== 2) {
                    throw new SwpParseError(`failed: [${profName}] isn't 2d!`);
                }

                surfaces.push({ name: objName, type: "srev", steps, profile: profName });
                surfaceNames.push(objName);
                if (named) surfaceIndex.set(objName, surfaceNames.length - 1);
                break;
            }

            /* ------------- Generalized cylinder ----------------- */
            case "gcyl": {
                if (log) log(` reading gcyl [${objName}]`);
                const profName = next(tokens, cur, "profile name");
                const sweepName = next(tokens, cur, "sweep name");
                if (log) log(`  profile [${profName}], sweep [${sweepName}]`);

                const itP = curveIndex.get(profName);
                if (itP === undefined) {
                    throw new SwpParseError(`failed: [${profName}] doesn't exist!`);
                }
                if (dims[itP] !== 2) {
                    throw new SwpParseError(`failed: [${profName}] isn't 2d!`);
                }
                if (!curveIndex.has(sweepName)) {
                    throw new SwpParseError(`failed: [${sweepName}] doesn't exist!`);
                }

                surfaces.push({
                    name: objName,
                    type: "gcyl",
                    profile: profName,
                    sweep: sweepName,
                });
                surfaceNames.push(objName);
                if (named) surfaceIndex.set(objName, surfaceNames.length - 1);
                break;
            }

            /* ------------- Unknown ------------------------------- */
            default:
                throw new SwpParseError(`failed: type ${objType} unrecognized.`);
        }

        ctrlPoints.push(cpsToAdd);
    }

    return {
        ctrlPoints,
        curves,
        curveNames,
        surfaces,
        surfaceNames,
        curveIndex,
        surfaceIndex,
    };
}
