/// <reference lib="dom" />
import {Algorithm, mulberry32, Operators, type FitnessOptions} from '../src';
import gpuFitness from '../example/formula-fitter.gpu';
import wasmFitness from '../example/formula-fitter.wasm';

const nGenes = 8;

export interface Times {
    js: number;
    wasm: number;
    /** Missing without a device. */
    gpu?: number;
}

export interface Row {
    /** Milliseconds to score the population once. */
    fitness: Times;
    /** Milliseconds for a whole generation, including selection, crossover and mutation. */
    generation: Times;
    /** The largest relative difference from a fitness in JavaScript. */
    errors: {wasm: number, gpu?: number};
}

/**
 * What the shader and the WebAssembly do, in a plain loop over typed arrays.
 * The fitnessFn of the example is written for clarity, beating that one would say little about the others.
 */
export function jsFitness(target: [number, number][]) {
    let xs = Float64Array.from(target, p => p[0]);
    let ys = Float64Array.from(target, p => p[1]);
    return (dna: number[]) => {
        let sum = 0;
        for (let p = 0; p < xs.length; p++) {
            let y = 0;
            for (let i = dna.length - 1; i >= 0; i--)
                y = y * xs[p] + dna[i];
            sum += (y - ys[p]) * (y - ys[p]);
        }
        return -Math.sqrt(1 / dna.length * sum);
    };
}

/** The median time in milliseconds, after a warmup. */
async function time(fn: () => unknown): Promise<number> {
    let warmup = performance.now();
    let calls = 0;
    do {
        await fn();
        calls++;
    } while (performance.now() < warmup + 100);
    //Timers have a resolution of up to 0.1 ms in pages that are not isolated, so measure at least 10 ms at once
    let batch = Math.ceil(10 * calls / (performance.now() - warmup));
    let times: number[] = [];
    let end = performance.now() + 500;
    while (times.length < 5 || performance.now() < end) {
        let start = performance.now();
        for (let i = 0; i < batch; i++)
            await fn();
        times.push((performance.now() - start) / batch);
    }
    return times.sort((a, b) => a - b)[times.length >> 1];
}

export async function measure(device: GPUDevice | undefined, points: number, size: number): Promise<Row> {
    let random = mulberry32(1);
    let target = Array.from({length: points}, (_, i): [number, number] => {
        let x = 2 * i / points - 1;
        return [x, Math.sin(3 * x)];
    });
    let population = Array.from({length: size}, () => Array.from({length: nGenes}, () => random() * 2 - 1));
    let fitnessFn = jsFitness(target);
    let wasm = await wasmFitness(target);
    let gpu = device && gpuFitness(device, target);

    let generation = (fitness: FitnessOptions<number>) => {
        let generations = new Algorithm<number>({
            population,
            random: mulberry32(1),
            selector: Operators.Selectors.Truncation(10),
            crossover: Operators.Crossovers.SinglePoint,
            mutator: (dna, random) => { dna[Math.floor(random() * nGenes)] += random() - .5; },
            ...fitness
        }).generator();
        return time(() => generations.next());
    };

    let expected = population.map(fitnessFn);
    let error = (actual: ArrayLike<number>) => Math.max(...expected.map((e, i) => Math.abs((actual[i] - e) / e)));
    return {
        errors: {wasm: error(await wasm(population)), gpu: gpu && error(await gpu(population))},
        fitness: {
            js: await time(() => population.map(fitnessFn)),
            wasm: await time(() => wasm(population)),
            gpu: gpu && await time(() => gpu(population))
        },
        generation: {
            js: await generation({fitnessFn}),
            wasm: await generation({fitnessBatchFn: wasm}),
            gpu: gpu && await generation({fitnessBatchFn: gpu})
        }
    };
}

export async function getDevice(): Promise<{device: GPUDevice, name: string}> {
    let adapter = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
    if (!adapter)
        throw new Error('WebGPU is not available');
    let {vendor, architecture} = adapter.info;
    return {device: await adapter.requestDevice(), name: `${vendor} ${architecture}`};
}
