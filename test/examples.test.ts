import {describe, expect, it} from 'vitest';
import {StringOptimizer, FormulaFitter} from '../example';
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
});
