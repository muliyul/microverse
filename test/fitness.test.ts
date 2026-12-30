import {describe, expect, it} from 'vitest';
import {byFitness, evaluate, fitnessStats, fitnessWeights, snapshot, unevaluated} from '../src/fitness';
import type {Chromosome} from '../src';

let scored = (_fitness?: number) => ({_fitness});

describe('Fitness', function () {
    it('Should rank a missing or NaN fitness with the worst', function () {
        for (let invalid of [NaN, undefined]) {
            expect(byFitness(scored(invalid), scored(-1000))).toBe(-1);
            expect(byFitness(scored(-1000), scored(invalid))).toBe(1);
            expect(byFitness(scored(invalid), scored(-Infinity))).toBe(0);
        }
    });

    it('Should give a missing or NaN fitness no share of the roulette', function () {
        expect(fitnessWeights([NaN, undefined, 1, 3].map(scored))).toEqual([0, 0, 1, 3]);
        expect(fitnessWeights([NaN, -3, -1].map(scored))).toEqual([0, 0, 2]);
        expect(fitnessWeights([NaN, 2, Infinity].map(scored))).toEqual([0, 0, 1]);
    });

    it('Should describe the fitness of a population', function () {
        expect(fitnessStats([2, 4, 4, 4, 5, 5, 7, 9].map(scored))).toEqual({
            fitnessMean: 5, fitnessMedian: 4.5, fitnessVariance: 4, fitnessStdDev: 2
        });
        expect(fitnessStats([-3, 0, 9].map(scored))).toMatchObject({fitnessMean: 2, fitnessMedian: 0, fitnessVariance: 26});
        expect(fitnessStats([scored(7)])).toEqual({
            fitnessMean: 7, fitnessMedian: 7, fitnessVariance: 0, fitnessStdDev: 0
        });
    });

    it('Should only describe finite fitness', function () {
        expect(fitnessStats([NaN, undefined, -Infinity, 1, 3, Infinity].map(scored))).toEqual({
            fitnessMean: 2, fitnessMedian: 2, fitnessVariance: 1, fitnessStdDev: 1
        });
        expect(fitnessStats([NaN, -Infinity].map(scored))).toEqual({
            fitnessMean: NaN, fitnessMedian: NaN, fitnessVariance: NaN, fitnessStdDev: NaN
        });
    });

    it('Should skip evaluated chromosomes only when lazy', async function () {
        let population = (): Chromosome<number>[] => [Object.assign([1], {_fitness: 50, _evaluated: true}), [2]];
        let evaluateAll = (lazyEval: boolean) =>
            evaluate(population(), {fitnessFn: c => c[0]}, lazyEval);
        expect((await evaluateAll(false)).map(c => c._fitness)).toEqual([1, 2]);
        expect((await evaluateAll(true)).map(c => c._fitness)).toEqual([2, 50]);
    });

    it('Should score a batch in order, without the evaluated chromosomes when lazy', async function () {
        let batches: number[][] = [];
        let evaluateAll = (lazyEval: boolean) => evaluate<number>(
            [Object.assign([1], {_fitness: 50, _evaluated: true}), [3], [2]],
            {fitnessBatchFn: batch => {
                batches.push(batch.map(c => c[0]));
                return Float32Array.from(batch, c => c[0]);
            }},
            lazyEval
        );
        expect((await evaluateAll(false)).map(c => c._fitness)).toEqual([1, 2, 3]);
        expect((await evaluateAll(true)).map(c => c._fitness)).toEqual([2, 3, 50]);
        expect(batches).toEqual([[1, 3, 2], [3, 2]]);
    });

    it('Should not call for an empty batch', async function () {
        let fitnessBatchFn = () => { throw new Error('boom'); };
        let evaluated = Object.assign([1], {_fitness: 50, _evaluated: true});
        expect(await evaluate([evaluated], {fitnessBatchFn}, true)).toEqual([evaluated]);
    });

    it('Should reject a batch with missing scores', async function () {
        for (let scores of [[1], [1, 2, 3], undefined]) {
            let fitnessBatchFn = () => scores as number[];
            await expect(evaluate([[1], [2]], {fitnessBatchFn})).rejects.toThrow('each of the 2 chromosomes');
        }
    });

    it('Should copy a chromosome with or without its fitness', function () {
        let original = Object.assign([1, 2], {_fitness: 5, _evaluated: true, label: 'a'});
        let kept = snapshot(original);
        let cleared = unevaluated(original);
        original._fitness = 9;
        original[0] = 0;
        expect(kept).toEqual(Object.assign([1, 2], {_fitness: 5, _evaluated: true, label: 'a'}));
        expect(cleared).toEqual(Object.assign([1, 2], {label: 'a'}));
    });
});
