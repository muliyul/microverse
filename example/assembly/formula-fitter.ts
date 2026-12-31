//AssemblyScript, compiled to the WebAssembly in ../formula-fitter.wasm.ts (which has the command to do it)

/** The squared error of two points at once. */
// @ts-ignore: decorator
@inline
function squaredError(x: v128, y: v128, genes: usize, length: i32): v128 {
    let fx = f64x2.splat(0);
    for (let i = length - 1; i >= 0; i--)
        fx = f64x2.add(f64x2.mul(fx, x), v128.load64_splat(genes + (<usize>i << 3)));
    let diff = f64x2.sub(fx, y);
    return f64x2.mul(diff, diff);
}

/** The arguments are addresses in the memory, where there are 64 bit floats, and how many of them there are. */
export function fitness(xs: usize, ys: usize, nPoints: i32, genes: usize, length: i32): f64 {
    let sums = f64x2.splat(0);
    let end = xs + (<usize>(nPoints & ~1) << 3);
    for (; xs < end; xs += 16, ys += 16)
        sums = f64x2.add(sums, squaredError(v128.load(xs), v128.load(ys), genes, length));
    let sum = f64x2.extract_lane(sums, 0) + f64x2.extract_lane(sums, 1);
    //The last point has no pair when their number is odd
    if (nPoints & 1)
        sum += f64x2.extract_lane(squaredError(v128.load64_zero(xs), v128.load64_zero(ys), genes, length), 0);
    return -Math.sqrt(sum / length);
}
