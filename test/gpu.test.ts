/// <reference lib="dom" />
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {
    FormulaFitter, formulaScore, gpuFormulaFitness,
    gpuRouteFitness, routeScore, TravellingSalesman
} from '../example';
import {mulberry32} from '../src';
import {gpuFitness} from '../src/webgpu';

//Node has no WebGPU. Browsers do, and there a missing adapter is a failure rather than a reason to skip
describe.skipIf(typeof navigator === 'undefined' || !('gpu' in navigator))('WebGPU', function () {
    let device: GPUDevice;
    let uncaptured: string[] = [];

    beforeAll(async function () {
        let adapter = await navigator.gpu.requestAdapter();
        device = await adapter!.requestDevice();
        device.addEventListener('uncapturederror', e => uncaptured.push(e.error.message));
    });

    afterAll(function () {
        device?.destroy();
        expect(uncaptured).toEqual([]);
    });

    describe('gpuFitness', function () {
        let sum = (type: string) => `
            fn fitness(start: u32, length: u32) -> f32 {
                var sum = ${type}(0);
                for (var i = start; i < start + length; i++) {
                    sum += genes[i];
                }
                return f32(sum);
            }`;

        it('Should support every type of genes', async function () {
            expect([...await gpuFitness(device, {wgsl: sum('f32')})([[.5, 1], [-2]])]).toEqual([1.5, -2]);
            expect([...await gpuFitness(device, {genes: 'i32', wgsl: sum('i32')})([[5, -7], [1]])]).toEqual([-2, 1]);
            //More than a 32 bit float can hold exactly
            let wgsl = 'fn fitness(start: u32, length: u32) -> f32 { return f32(genes[start] - genes[start + 1]); }';
            expect([...await gpuFitness(device, {genes: 'u32', wgsl})([[2 ** 32 - 1, 2 ** 32 - 2]])]).toEqual([1]);
        });

        it('Should encode genes that are not numbers', async function () {
            let fitnessBatchFn = gpuFitness(device, {
                genes: 'u32',
                encode: (letter: string) => letter.charCodeAt(0),
                wgsl: sum('u32')
            });
            expect([...await fitnessBatchFn([['a', 'b'], ['c']])]).toEqual([97 + 98, 99]);
        });

        it('Should provide the data by name, used or not', async function () {
            let fitnessBatchFn = gpuFitness(device, {
                data: {a: Float32Array.of(.5), b: Int32Array.of(-1, -2), unused: Uint32Array.of(1)},
                wgsl: 'fn fitness(start: u32, length: u32) -> f32 { return a[0] + f32(b[1]) + f32(length); }'
            });
            //Several generations, the last one without any genes
            expect([...await fitnessBatchFn([[1], [1, 2]])]).toEqual([-.5, .5]);
            expect([...await fitnessBatchFn([[1, 2, 3]])]).toEqual([1.5]);
            expect([...await fitnessBatchFn([[], []])]).toEqual([-1.5, -1.5]);
        });

        it('Should score concurrent batches', async function () {
            let fitnessBatchFn = gpuFitness(device, {wgsl: sum('f32')});
            let results = await Promise.all([1, 2, 3].map(n => fitnessBatchFn([[n], [n * 10]])));
            expect(results.map(r => [...r])).toEqual([[1, 10], [2, 20], [3, 30]]);
        });

        it('Should point at the mistake in the shader', async function () {
            let wgsl = 'fn fitness(start: u32, length: u32) -> f32 {\n    return oops;\n}';
            await expect(gpuFitness(device, {wgsl})([[1]])).rejects.toThrow(/Invalid WGSL: 2:12 .*oops/);
        });

        it('Should reject instead of returning zeros when the GPU fails', async function () {
            //More buffers than a shader can have
            let data = Object.fromEntries(Array.from({length: 20}, (_, i) => [`data${i}`, Float32Array.of(1)]));
            await expect(gpuFitness(device, {data, wgsl: sum('f32')})([[1]])).rejects.toThrow();
        });

        it('Should not accept empty data', function () {
            expect(() => gpuFitness(device, {data: {a: Float32Array.of()}, wgsl: sum('f32')})).toThrow('empty: a');
        });
    });

    describe('FormulaFitter', function () {
        let target = Array.from({length: 20}, (_, x): [number, number] => [x, x ** 2 + 3]);

        it('Should agree with the CPU, whatever the length', async function () {
            let random = mulberry32(1);
            //More than one workgroup, and not a multiple of its size
            let population = Array.from({length: 150}, (_, i) => Array.from({length: i % 6}, () => random() * 4 - 2));
            let scores = await gpuFormulaFitness(device, target)(population);
            expect(scores.length).toBe(150);
            population.forEach((dna, i) => {
                if (dna.length)
                    expect(Math.abs(scores[i] / formulaScore(dna, target) - 1)).toBeLessThan(1e-4);
                else
                    expect(scores[i]).toBeLessThan(-1e38);
            });
        });

        it('Should converge', async function () {
            let fitnessBatchFn = gpuFormulaFitness(device, target);
            let {leaders, solution} = await FormulaFitter(target, mulberry32(1), {fitnessBatchFn}).run(200);
            expect(solution._fitness).toBeGreaterThan(leaders[1]._fitness!);
        });
    });

    describe('TravellingSalesman', function () {
        it('Should agree with the CPU', async function () {
            let random = mulberry32(1);
            let cities = Array.from({length: 15}, (): [number, number] => [random(), random()]);
            let fitnessBatchFn = gpuRouteFitness(device, cities);
            let {leaders} = await TravellingSalesman(cities, random, {fitnessBatchFn}).run(50);
            for (let leader of leaders.slice(1))
                expect(leader._fitness).toBeCloseTo(routeScore(leader, cities), 4);
        });
    });
});
