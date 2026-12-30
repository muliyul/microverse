import {describe, expect, it} from 'vitest';
import {byFitness, evaluate, fitnessWeights, snapshot, unevaluated} from '../src/fitness';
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

    it('Should skip evaluated chromosomes only when lazy', async function () {
        let population = (): Chromosome<number>[] => [Object.assign([1], {_fitness: 50, _evaluated: true}), [2]];
        let evaluateAll = (lazyEval: boolean) =>
            evaluate(population(), (c, done) => done(null, c[0]), lazyEval);
        expect((await evaluateAll(false)).map(c => c._fitness)).toEqual([1, 2]);
        expect((await evaluateAll(true)).map(c => c._fitness)).toEqual([2, 50]);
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
