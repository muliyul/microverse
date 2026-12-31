import {describe, expect, it} from 'vitest';
import {
    StringOptimizer, FormulaFitter, GeneticProgramming, TravellingSalesman,
    evaluate, formulaScore, routeScore, toFormula, wasmFormulaFitness
} from '../example';
import {mulberry32, type EvaluatedChromosome} from '../src';

describe('Examples', function () {
    describe('StringOptimizer', function () {
        it('Should converge', function () {
            let alg = StringOptimizer('wubba lubba dub dub', mulberry32(1));
            let firstLeader: EvaluatedChromosome<string>;
            alg.once('generation', info => {
                //Recording the first population's leader
                firstLeader = info.leader;
            });
            return alg.run(2500).then(info => {
                expect(info.solution._fitness).toBeGreaterThan(firstLeader._fitness);
                console.log(info.solution.join(''))
            });
        });
    });

    describe('FormulaFitter', function () {
        it('Should converge', function () {
            let firstLeader: EvaluatedChromosome<number>;
            let target: [number, number][] = [];
            let range = 20;
            for (let x = 0; x < range; x++) {
                target.push([x, Math.pow(x, 2) + 3])
            }
            let alg = FormulaFitter(target, mulberry32(1));
            alg.once('generation', info => {
                //Recording the first population's leader
                firstLeader = info.leader;
            });
            return alg.run(2000).then(info => {
                expect(info.solution._fitness).toBeGreaterThan(firstLeader._fitness);
                let str = info.solution.map((c, i) => {
                    if (c) {
                        if (c !== 1)
                            if (i > 1)
                                return `${c}x^${i}`;
                            else if (i === 1)
                                return `${c}x`;
                            else
                                return `${c}`;
                        else if (i > 1)
                            return `x^${i}`;
                        else if (i === 1)
                            return `x`;
                        else
                            return `${c}`;
                    }
                    else {
                        return '';
                    }
                })
                    .filter(s => s).reverse().join(' + ');
                console.log(str);
            });
        });
    });

    describe('FormulaFitter with WebAssembly', function () {
        let points = (n: number) => Array.from({length: n}, (_, x): [number, number] => [x, x ** 2 + 3]);

        it('Should agree with JavaScript, whatever the length and the number of points', async function () {
            let random = mulberry32(1);
            let population = Array.from({length: 50}, (_, i) => Array.from({length: i % 6}, () => random() * 4 - 2));
            for (let n of [1, 2, 19, 20]) {
                let scores = await (await wasmFormulaFitness(points(n)))(population);
                expect(scores.length).toBe(50);
                population.forEach((dna, i) => {
                    if (dna.length)
                        expect(Math.abs(scores[i] / formulaScore(dna, points(n)) - 1)).toBeLessThan(1e-9);
                    else
                        expect(scores[i]).toBe(-Infinity);
                });
            }
        });

        it('Should make room for long chromosomes', async function () {
            let fitnessBatchFn = await wasmFormulaFitness([[1, 0], [1, 0]]);
            //More than a page of memory. The points have to survive the growth, so score a short one after it
            let scores = await fitnessBatchFn([Array(20000).fill(1), [2]]);
            expect(scores[0]).toBeCloseTo(-Math.sqrt(2 * 20000));
            expect(scores[1]).toBeCloseTo(-Math.sqrt(8));
        });

        it('Should converge', async function () {
            let target = points(20);
            let fitnessBatchFn = await wasmFormulaFitness(target);
            let {leaders, solution} = await FormulaFitter(target, mulberry32(1), {fitnessBatchFn}).run(200);
            expect(solution._fitness).toBeGreaterThan(leaders[1]._fitness!);
        });
    });

    describe('TravellingSalesman', function () {
        it('Should find the shortest route', async function () {
            //On a circle the shortest route is along the circle. The cities are not listed in that order
            let n = 15;
            let cities = Array.from({length: n}, (_, i): [number, number] => {
                let angle = 2 * Math.PI * (i * 4 % n) / n;
                return [Math.cos(angle), Math.sin(angle)];
            });
            let {solution} = await TravellingSalesman(cities, mulberry32(1)).run(200);
            expect([...solution].sort((a, b) => a - b)).toEqual(cities.map((_, i) => i));
            expect(-routeScore(solution, cities)).toBeCloseTo(n * 2 * Math.sin(Math.PI / n));
        });
    });

    describe('GeneticProgramming', function () {
        it('Should evaluate and print programs in prefix notation', function () {
            //Operand order matters for subtraction
            expect(evaluate(['-', '*', 'x', 'x', 3], 5)).toBe(22);
            expect(toFormula(['-', '*', 'x', 'x', 3])).toBe('((x * x) - 3)');
        });

        it('Should find the program', async function () {
            let f = (x: number) => x ** 3 - 2 * x + 1;
            let target: [number, number][] = [];
            for (let x = -3; x <= 3; x += .5)
                target.push([x, f(x)]);
            let {solution} = await GeneticProgramming(target, mulberry32(1)).run(200);
            console.log(toFormula(solution));
            //Including inputs that were not part of the examples
            for (let x of [-4.2, .3, 10])
                expect(evaluate(solution, x)).toBeCloseTo(f(x));
        });
    });
});
