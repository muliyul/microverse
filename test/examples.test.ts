import {describe, expect, it} from 'vitest';
import {StringOptimizer, FormulaFitter, GeneticProgramming, evaluate, toFormula} from '../example';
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
