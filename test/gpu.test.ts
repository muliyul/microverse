/// <reference lib="dom" />
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {FormulaFitter, formulaScore, gpuFormulaFitness} from '../example';
import {mulberry32} from '../src';

//Node has no WebGPU. Browsers do, and there a missing adapter is a failure rather than a reason to skip
describe.skipIf(typeof navigator === 'undefined' || !('gpu' in navigator))('FormulaFitter on the GPU', function () {
    let target = Array.from({length: 20}, (_, x): [number, number] => [x, x ** 2 + 3]);
    let device: GPUDevice;

    beforeAll(async function () {
        let adapter = await navigator.gpu.requestAdapter();
        device = await adapter!.requestDevice();
    });

    afterAll(() => device?.destroy());

    it('Should agree with the CPU, whatever the length', async function () {
        let random = mulberry32(1);
        //More than one workgroup, and not a multiple of its size
        let population = Array.from({length: 150}, (_, i) => Array.from({length: i % 6}, () => random() * 4 - 2));
        let scores = await gpuFormulaFitness(device, target)(population);
        expect(scores.length).toBe(150);
        population.forEach((dna, i) => {
            let expected = formulaScore(dna, target);
            if (dna.length)
                expect(Math.abs(scores[i] / expected - 1)).toBeLessThan(1e-4);
            else
                expect(scores[i]).toBe(expected);
        });
    });

    it('Should converge', async function () {
        let fitnessBatchFn = gpuFormulaFitness(device, target);
        let {leaders, solution} = await FormulaFitter(target, mulberry32(1), {fitnessBatchFn}).run(200);
        expect(solution._fitness).toBeGreaterThan(leaders[1]._fitness!);
    });

    it('Should fail rather than return a perfect score', async function () {
        //Binding an empty buffer is not valid
        await expect(gpuFormulaFitness(device, [])([[1]])).rejects.toThrow();
    });
});
