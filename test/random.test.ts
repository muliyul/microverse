import {describe, expect, it} from 'vitest';
import {Algorithm, mulberry32, Operators, type Random} from '../src';
import {FormulaFitter, StringOptimizer} from '../example';

let {Crossovers, Selectors} = Operators;

describe('Random', function () {
    it('Should match the reference mulberry32 sequence', function () {
        let take = (random: Random) => [random(), random(), random()];
        expect(take(mulberry32(0))).toEqual([0.26642920868471265, 0.0003297457005828619, 0.2232720274478197]);
        expect(take(mulberry32(1))).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
    });

    it('Should start from a random seed by default', function () {
        expect(mulberry32()()).not.toBe(mulberry32()());
    });

    it('Should reproduce a run for every built-in operator given the same seed', async function () {
        let run = (selector: Exclude<keyof typeof Selectors, 'Elitism'>, crossover: keyof typeof Crossovers, seed: number) => {
            let random = mulberry32(seed);
            let population = Array.from({length: 10}, () => Array.from({length: 6}, random));
            let history: number[][][] = [];
            let alg = new Algorithm<number>({
                population,
                random,
                selector: Selectors[selector](4),
                crossover: Crossovers[crossover],
                mutator: (c, random) => c.map(gene => random() < .1 ? random() : gene),
                fitnessFn: c => c.reduce((sum, gene) => sum + gene, 0)
            });
            alg.on('generation', info => history.push(info.population.map(c => [...c])));
            return alg.run(5).then(() => history);
        };
        for (let selector of ['Roulette', 'Rank', 'Tournament', 'UniformRandom', 'StochasticUniversal'] as const) {
            for (let crossover of Object.keys(Crossovers) as (keyof typeof Crossovers)[]) {
                //Simultaneous runs must not influence each other
                let [a, b, other] = await Promise.all([
                    run(selector, crossover, 42), run(selector, crossover, 42), run(selector, crossover, 43)
                ]);
                expect(a, `${selector} ${crossover}`).toEqual(b);
                expect(a, `${selector} ${crossover}`).not.toEqual(other);
            }
        }
    });

    it('Should reproduce the examples given the same seed', async function () {
        let target = Array.from({length: 5}, (_, x): [number, number] => [x, x * x]);
        for (let create of [
            () => StringOptimizer('wubba', mulberry32(7)),
            () => FormulaFitter(target, mulberry32(7))
        ]) {
            let [a, b] = await Promise.all([create().run(20), create().run(20)]);
            expect(a.leaders).toEqual(b.leaders);
        }
    });
});
