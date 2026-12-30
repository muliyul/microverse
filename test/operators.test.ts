import {describe, expect, it} from 'vitest';
import {Operators} from '../src';
let {Crossovers, Selectors} = Operators;

//Replaces Math.random with a repeating sequence. Throws when called too often, so that
//an endless synchronous loop fails the test instead of freezing the test run.
function withRandom(values: number[], fn: () => void) {
    let original = Math.random;
    let calls = 0;
    Math.random = () => {
        if (calls >= 1000) throw new Error('Math.random was called too many times');
        return values[calls++ % values.length];
    };
    try {
        fn();
    } finally {
        Math.random = original;
    }
}

describe('Operators', function () {
    describe('Crossovers', function () {
        it('Should perform a uniform crossover', () => new Promise<void>((resolve, reject) => {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];
            let c3 = [7, 8, 9];

            Crossovers.Uniform([c1, c2, c3], (e, offspring) => {
                if (e) return reject(e);
                let allPossibilities = c1.concat(c2).concat(c3);
                expect(offspring!.length).toBe(c1.length);
                for (let i = 0; i < offspring!.length; i++)
                    expect(allPossibilities).toContain(offspring![i]);
                resolve();
            })
        }));

        it('Should perform a single point crossover', () => new Promise<void>((resolve, reject) => {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];

            Crossovers.SinglePoint([c1, c2], (e, offspring) => {
                if (e) return reject(e);
                let allPossibilities = c1.concat(c2);
                expect(offspring!.length).toBe(c1.length);
                for (let i = 0; i < offspring!.length; i++)
                    expect(allPossibilities).toContain(offspring![i]);
                resolve();
            })
        }));

        it('Should perform a double point crossover', () => new Promise<void>((resolve, reject) => {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];

            Crossovers.DoublePoint([c1, c2], (e, offspring) => {
                if (e) return reject(e);
                let allPossibilities = c1.concat(c2);
                expect(offspring!.length).toBe(c1.length);
                for (let i = 0; i < offspring!.length; i++)
                    expect(allPossibilities).toContain(offspring![i]);
                resolve();
            })
        }));
        it('Should perform an arithmetic crossover', () => new Promise<void>((resolve, reject) => {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];
            Crossovers.Arithmetic([c1, c2], (e, offspring) => {
                if (e) return reject(e);
                expect(offspring!.length).toBe(c1.length);
                for (let i = 0; i < offspring!.length; i++) {
                    expect(c1[i] + c2[i]).toBe(offspring![i]);
                }
                resolve();
            })
        }));

        it('Should keep the chromosome length and gene positions in a double point crossover', function () {
            for (let length of [1, 2, 3, 8]) {
                let c1 = Array.from({length}, (_, i) => `a${i}`);
                let c2 = Array.from({length}, (_, i) => `b${i}`);
                for (let first of [0, .3, .6, .99]) {
                    for (let second of [0, .3, .6, .99]) {
                        withRandom([0, 0, first, second], () => {
                            Crossovers.DoublePoint([c1, c2], (e, offspring) => {
                                if (e) throw e;
                                expect(offspring!.map(gene => gene && gene.slice(1)))
                                    .toEqual(c1.map(gene => gene.slice(1)));
                            });
                        });
                    }
                }
            }
        });

        it('Should only use existing genes when parents have different lengths', function () {
            let long = [1, 2, 3, 4, 5];
            let short = [6, 7];
            for (let name of ['Uniform', 'SinglePoint', 'DoublePoint'] as const) {
                for (let parents of [[long, short], [short, long]]) {
                    for (let i = 0; i < 100; i++) {
                        Crossovers[name](parents, (e, offspring) => {
                            if (e) throw e;
                            expect(offspring, name).not.toContain(undefined);
                            expect([long.length, short.length], name).toContain(offspring!.length);
                        });
                    }
                }
            }
        });

        it('Should create shorter and longer offspring from existing genes in a variable crossover', function () {
            let vary = (length: number, parents: string[][]) => {
                let result: string[] = [];
                //The first random number decides the length, the rest pick the parents
                withRandom([length, 0, .99], () => {
                    Crossovers.Variable(parents, (e, offspring) => {
                        if (e) throw e;
                        result = offspring!;
                    });
                });
                return result;
            };
            let parents = [['a', 'b', 'c'], ['x', 'y', 'z']];
            expect(vary(0, parents)).toHaveLength(1);
            expect(vary(.5, parents)).toHaveLength(3);
            expect(vary(.99, parents)).toHaveLength(5);
            for (let length of [0, .5, .99]) {
                expect(vary(length, parents)).not.toContain(undefined);
                expect(vary(length, [['a', 'b', 'c'], ['x']])).not.toContain(undefined);
            }
        });

        it('Should cross a parent with itself when no distinct parent was selected', function () {
            let parent = [1, 2, 3];
            let results: any[] = [];
            withRandom([0, .5, .9], () => {
                Crossovers.SinglePoint([parent, parent], (e, offspring) => results.push(e || offspring));
                Crossovers.DoublePoint([parent, parent], (e, offspring) => results.push(e || offspring));
                Crossovers.Arithmetic([parent, parent], (e, offspring) => results.push(e || offspring));
            });
            expect(results).toEqual([[1, 2, 3], [1, 2, 3], [2, 4, 6]]);
        });
    });

    describe('Selectors', function () {
        it('Should select based on pure fitness score', () => new Promise<void>((resolve, reject) => {
            let population: number[][] = [];
            for (let i = 0; i < 5; i++) {
                let x = [1, 2, 3];
                population.push(x);
            }
            let potentialParents = population.slice(-2);
            Selectors.Elitism(2)(population, (e, parents) => {
                if (e) return reject(e);
                expect(parents).toEqual(potentialParents);
                resolve();
            })
        }));

        it('Should select according to Roulette Wheel selection algorithm', () => new Promise<void>((resolve, reject) => {
            let population: (number[] & {_fitness: number})[] = [];
            for (let i = 0; i < 5; i++) {
                let x = Object.assign([1, 2, 3], {_fitness: i});
                population.push(x);
            }
            let nParents = 2;
            Selectors.Roulette(nParents)(population, (e, parents) => {
                if (e) return reject(e);
                expect(parents!.length).toBe(nParents);
                resolve();
            })
        }));

        describe('Roulette', function () {
            let spin = (fitnesses: number[], randoms: number[]) => {
                let selected: number[] = [];
                withRandom(randoms, () => {
                    Selectors.Roulette(randoms.length)(fitnesses.map(_fitness => ({_fitness})), (e, parents) => {
                        if (e) throw e;
                        selected = parents!.map(p => p._fitness);
                    });
                });
                return selected;
            };

            it('Should give fitter chromosomes a larger share when fitness is negative', function () {
                expect(spin([-4, -3, -1], [0, .2, .3, .99])).toEqual([-3, -3, -1, -1]);
            });

            it('Should select evenly when every fitness is the same', function () {
                expect(spin([0, 0], [0, .4, .6]).length).toBe(3);
                expect(spin([-2, -2], [0, .4, .6]).length).toBe(3);
            });

            it('Should support the documented infinite fitness bounds', function () {
                expect(spin([-Infinity, -3, -1], [0, .99])).toEqual([-1, -1]);
                expect(spin([1, 2, Infinity], [0, .99])).toEqual([Infinity, Infinity]);
            });

            it('Should stay proportional to fitness when it is positive', function () {
                expect(spin([1, 3], [0, .2, .3, .99])).toEqual([1, 1, 3, 3]);
            });
        });

        it('Should select by rank without changing the fitness', function () {
            let population = [{_fitness: -500}, {_fitness: 1}, {_fitness: 1000}];
            //Ranks 1, 2 and 3 own 1/6, 2/6 and 3/6 of the wheel
            withRandom([.1, .2, .45, .55], () => {
                Selectors.Rank(4)(population, (e, parents) => {
                    if (e) throw e;
                    expect(parents!.map(p => p._fitness)).toEqual([-500, 1, 1, 1000]);
                });
            });
            expect(population.map(c => c._fitness)).toEqual([-500, 1, 1000]);
        });

        it('Should select according to Rank selection algorithm', () => new Promise<void>((resolve, reject) => {
            let population: (number[] & {_fitness: number})[] = [];
            for (let i = 0; i < 5; i++) {
                let x = Object.assign([1, 2, 3], {_fitness: i});
                population.push(x);
            }
            let nParents = 2;
            Selectors.Rank(nParents)(population, (e, parents) => {
                if (e) return reject(e);
                expect(parents!.length).toBe(nParents);
                resolve();
            });
        }));
    });
});
