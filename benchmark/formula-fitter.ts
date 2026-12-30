/// <reference lib="dom" />
import {Algorithm, mulberry32, Operators, type FitnessOptions} from '../src';
import gpuFitness from '../example/formula-fitter.gpu';

const nGenes = 8;

export interface Row {
    points: number;
    population: number;
    /** Milliseconds to score the population once. */
    cpu: number;
    gpu: number;
    /** Milliseconds for a whole generation, including selection, crossover and mutation. */
    cpuGeneration: number;
    gpuGeneration: number;
    /** The largest relative difference between a fitness on the CPU and on the GPU. */
    error: number;
}

/**
 * What the shader does, in a plain loop over typed arrays.
 * The fitnessFn of the example is written for clarity, beating that one would say little about the GPU.
 */
function cpuFitness(target: [number, number][]) {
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
    let warmup = performance.now() + 100;
    do await fn(); while (performance.now() < warmup);
    let times: number[] = [];
    let end = performance.now() + 500;
    while (times.length < 5 || performance.now() < end) {
        let start = performance.now();
        await fn();
        times.push(performance.now() - start);
    }
    return times.sort((a, b) => a - b)[times.length >> 1];
}

export async function measure(device: GPUDevice, points: number, size: number): Promise<Row> {
    let random = mulberry32(1);
    let target = Array.from({length: points}, (_, i): [number, number] => {
        let x = 2 * i / points - 1;
        return [x, Math.sin(3 * x)];
    });
    let population = Array.from({length: size}, () => Array.from({length: nGenes}, () => random() * 2 - 1));
    let fitnessFn = cpuFitness(target);
    let fitnessBatchFn = gpuFitness(device, target);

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
    let actual = await fitnessBatchFn(population);
    return {
        points,
        population: size,
        error: Math.max(...expected.map((e, i) => Math.abs((actual[i] - e) / e))),
        cpu: await time(() => population.map(fitnessFn)),
        gpu: await time(() => fitnessBatchFn(population)),
        cpuGeneration: await generation({fitnessFn}),
        gpuGeneration: await generation({fitnessBatchFn})
    };
}

export async function getDevice(): Promise<{device: GPUDevice, name: string}> {
    let adapter = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
    if (!adapter)
        throw new Error('WebGPU is not available');
    let {vendor, architecture} = adapter.info;
    return {device: await adapter.requestDevice(), name: `${vendor} ${architecture}`};
}
