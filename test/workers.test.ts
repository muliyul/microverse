import {describe, expect, it, onTestFinished} from 'vitest';
import {Algorithm, mulberry32, Operators, type FitnessOptions} from '../src';
import {workerFitness, type WorkerFitnessOptions} from '../src/workers';

/** A module that works the same in node and in browsers, without a file. */
const moduleUrl = (code: string) => new URL(`data:text/javascript,${encodeURIComponent(code)}`);

function create(code: string, opts: WorkerFitnessOptions = {}) {
    let fitnessBatchFn = workerFitness(moduleUrl(code), {workers: 2, ...opts});
    onTestFinished(() => fitnessBatchFn.terminate());
    return fitnessBatchFn;
}

const sum = 'export default c => c.reduce((s, g) => s + g, 0)';

describe('workerFitness', function () {
    it('Should return the scores in order, whatever the number of chromosomes', async function () {
        let fitnessBatchFn = create(sum, {workers: 3});
        for (let n of [1, 2, 3, 4, 10])
            expect(await fitnessBatchFn(Array.from({length: n}, (_, i) => [i, .5]))).toEqual(
                Array.from({length: n}, (_, i) => i + .5));
        expect(await fitnessBatchFn([])).toEqual([]);
    });

    it('Should support any gene that can be copied, and async functions', async function () {
        let fitnessBatchFn = create('export default async c => c.map(g => g.name).join("").length');
        expect(await fitnessBatchFn([[{name: 'ab'}, {name: 'c'}], []])).toEqual([3, 0]);
    });

    it('Should pass the data', async function () {
        let fitnessBatchFn = create('export default (c, {goal}) => -Math.abs(c[0] - goal[0])', {
            data: {goal: Float64Array.of(5)}
        });
        expect(await fitnessBatchFn([[5], [7]])).toEqual([-0, -2]);
    });

    it('Should score in more than one thread', async function () {
        let fitnessBatchFn = create('let id = Math.random(); export default () => id', {workers: 4});
        expect(new Set(await fitnessBatchFn(Array(8).fill([1]))).size).toBe(4);
    });

    it('Should score concurrent batches', async function () {
        let fitnessBatchFn = create(sum);
        expect(await Promise.all([1, 2, 3].map(n => fitnessBatchFn([[n], [n * 10], [n * 100]])))).toEqual(
            [[1, 10, 100], [2, 20, 200], [3, 30, 300]]);
    });

    it('Should reject when the function throws, and carry on', async function () {
        let fitnessBatchFn = create('export default c => { if (c[0] < 0) throw new RangeError("boom"); return c[0]; }');
        await expect(fitnessBatchFn([[1], [-1], [2]])).rejects.toThrow('boom');
        expect(await fitnessBatchFn([[1], [2]])).toEqual([1, 2]);
    });

    it('Should reject when what was thrown can not be copied', async function () {
        await expect(create('export default () => { throw () => "boom"; }')([[1]])).rejects.toThrow('boom');
    });

    it('Should reject when the module is not usable', async function () {
        await expect(create('export let fitness = 1')([[1]])).rejects.toThrow('default export');
        await expect(create('throw new Error("broken")')([[1]])).rejects.toThrow('broken');
        await expect(create('oops(')([[1]])).rejects.toThrow();
    });

    it('Should reject when the genes or the data can not be copied', async function () {
        let fitnessBatchFn = create(sum);
        await expect(fitnessBatchFn([[1], [() => 1]])).rejects.toThrow();
        expect(await fitnessBatchFn([[1]])).toEqual([1]);
        await expect(create(sum, {data: () => 1})([[1]])).rejects.toThrow();
    });

    it('Should reject when a worker crashes, and start again', async function () {
        let fitnessBatchFn = create(`export default c => c[0] < 0
            ? new Promise(() => setTimeout(() => { throw new Error("crash"); }))
            : c[0]`);
        await expect(fitnessBatchFn([[1], [-1]])).rejects.toThrow('crash');
        expect(await fitnessBatchFn([[1], [2]])).toEqual([1, 2]);
    });

    it('Should reject what is being scored when terminated, and start again', async function () {
        let fitnessBatchFn = create('export default c => c[0] < 0 ? new Promise(() => {}) : c[0]');
        let pending = fitnessBatchFn([[-1], [-1]]);
        fitnessBatchFn.terminate();
        await expect(pending).rejects.toThrow('terminated');
        expect(await fitnessBatchFn([[1], [2]])).toEqual([1, 2]);
    });

    it('Should only accept a positive number of workers', function () {
        for (let workers of [0, -1, 1.5, NaN])
            expect(() => workerFitness(moduleUrl(sum), {workers})).toThrow('positive integer');
    });

    it('Should evolve the same as without workers', async function () {
        let run = async (fitness: FitnessOptions<number>) => {
            let random = mulberry32(1);
            let {leaders} = await new Algorithm<number>({
                population: Array.from({length: 20}, () => [random(), random()]),
                random,
                selector: Operators.Selectors.Roulette(4),
                crossover: Operators.Crossovers.Uniform,
                mutator: c => { c[0] += random() - .5; },
                ...fitness
            }).run(30);
            return leaders;
        };
        expect(await run({fitnessBatchFn: create(sum)})).toEqual(
            await run({fitnessFn: c => c.reduce((s, g) => s + g, 0)}));
    });
});
