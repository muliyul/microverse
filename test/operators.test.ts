import {describe, expect, it} from 'vitest';
import {Operators, type Random} from '../src';
let {Crossovers, Selectors} = Operators;

//A repeating sequence of random numbers. Throws when called too often, so that
//an endless synchronous loop fails the test instead of freezing the test run.
function sequence(values: number[]): Random {
    let calls = 0;
    return () => {
        if (calls >= 1000) throw new Error('random was called too many times');
        return values[calls++ % values.length];
    };
}

describe('Operators', function () {
    describe('Crossovers', function () {
        it('Should perform a uniform crossover', async function () {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];
            let c3 = [7, 8, 9];

            let offspring = await Crossovers.Uniform([c1, c2, c3]);
            let allPossibilities = c1.concat(c2).concat(c3);
            expect(offspring.length).toBe(c1.length);
            for (let i = 0; i < offspring.length; i++)
                expect(allPossibilities).toContain(offspring[i]);
        });

        it('Should perform a single point crossover', async function () {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];

            let offspring = await Crossovers.SinglePoint([c1, c2]);
            let allPossibilities = c1.concat(c2);
            expect(offspring.length).toBe(c1.length);
            for (let i = 0; i < offspring.length; i++)
                expect(allPossibilities).toContain(offspring[i]);
        });

        it('Should perform a double point crossover', async function () {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];

            let offspring = await Crossovers.DoublePoint([c1, c2]);
            let allPossibilities = c1.concat(c2);
            expect(offspring.length).toBe(c1.length);
            for (let i = 0; i < offspring.length; i++)
                expect(allPossibilities).toContain(offspring[i]);
        });
        it('Should perform an arithmetic crossover', async function () {
            let c1 = [1, 2, 3];
            let c2 = [4, 5, 6];
            let offspring = await Crossovers.Arithmetic([c1, c2]);
            expect(offspring.length).toBe(c1.length);
            for (let i = 0; i < offspring.length; i++) {
                expect(c1[i] + c2[i]).toBe(offspring[i]);
            }
        });

        it('Should keep the chromosome length and gene positions in a double point crossover', async function () {
            for (let length of [1, 2, 3, 8]) {
                let c1 = Array.from({length}, (_, i) => `a${i}`);
                let c2 = Array.from({length}, (_, i) => `b${i}`);
                for (let first of [0, .3, .6, .99]) {
                    for (let second of [0, .3, .6, .99]) {
                        let random = sequence([0, 0, first, second]);
                        let offspring = await Crossovers.DoublePoint([c1, c2], random);
                        expect(offspring.map(gene => gene && gene.slice(1)))
                            .toEqual(c1.map(gene => gene.slice(1)));
                    }
                }
            }
        });

        it('Should only use existing genes when parents have different lengths', async function () {
            let long = [1, 2, 3, 4, 5];
            let short = [6, 7];
            for (let name of ['Uniform', 'SinglePoint', 'DoublePoint'] as const) {
                for (let parents of [[long, short], [short, long]]) {
                    for (let i = 0; i < 100; i++) {
                        let offspring = await Crossovers[name](parents);
                        expect(offspring, name).not.toContain(undefined);
                        expect([long.length, short.length], name).toContain(offspring.length);
                    }
                }
            }
        });

        it('Should create shorter and longer offspring from existing genes in a variable crossover', async function () {
            //The first random number decides the length, the rest pick the parents
            let vary = (length: number, parents: string[][]) =>
                Crossovers.Variable(parents, sequence([length, 0, .99]));
            let parents = [['a', 'b', 'c'], ['x', 'y', 'z']];
            expect(await vary(0, parents)).toHaveLength(1);
            expect(await vary(.5, parents)).toHaveLength(3);
            expect(await vary(.99, parents)).toHaveLength(5);
            for (let length of [0, .5, .99]) {
                expect(await vary(length, parents)).not.toContain(undefined);
                expect(await vary(length, [['a', 'b', 'c'], ['x']])).not.toContain(undefined);
            }
        });

        it('Should cross a parent with itself when no distinct parent was selected', async function () {
            let parent = [1, 2, 3];
            let random = sequence([0, .5, .9]);
            expect(await Crossovers.SinglePoint([parent, parent], random)).toEqual([1, 2, 3]);
            expect(await Crossovers.DoublePoint([parent, parent], random)).toEqual([1, 2, 3]);
            expect(await Crossovers.Arithmetic([parent, parent], random)).toEqual([2, 4, 6]);
        });
    });

    it('Should reject when a built-in operator throws', async function () {
        let random = () => { throw new Error('boom'); };
        for (let crossover of Object.values(Crossovers))
            await expect(crossover([[1, 2], [3, 4]], random)).rejects.toThrow('boom');
        await expect(Selectors.Rank(1)([{_fitness: 1}], random)).rejects.toThrow('boom');
    });

    describe('Selectors', function () {
        it('Should select based on pure fitness score', async function () {
            let population: number[][] = [];
            for (let i = 0; i < 5; i++) {
                let x = [1, 2, 3];
                population.push(x);
            }
            let potentialParents = population.slice(-2);
            let parents = await Selectors.Truncation(2)(population);
            expect(parents).toEqual(potentialParents);
        });

        it('Should still support the previous name of Truncation', function () {
            expect(Selectors.Elitism).toBe(Selectors.Truncation);
        });

        it('Should select according to Roulette Wheel selection algorithm', async function () {
            let population: (number[] & {_fitness: number})[] = [];
            for (let i = 0; i < 5; i++) {
                let x = Object.assign([1, 2, 3], {_fitness: i});
                population.push(x);
            }
            let nParents = 2;
            let parents = await Selectors.Roulette(nParents)(population);
            expect(parents.length).toBe(nParents);
        });

        describe('Roulette', function () {
            let spin = async (fitnesses: number[], randoms: number[]) => {
                let population = fitnesses.map(_fitness => ({_fitness}));
                let parents = await Selectors.Roulette(randoms.length)(population, sequence(randoms));
                return parents.map(p => p._fitness);
            };

            it('Should give fitter chromosomes a larger share when fitness is negative', async function () {
                expect(await spin([-4, -3, -1], [0, .2, .3, .99])).toEqual([-3, -3, -1, -1]);
            });

            it('Should select evenly when every fitness is the same', async function () {
                expect((await spin([0, 0], [0, .4, .6])).length).toBe(3);
                expect((await spin([-2, -2], [0, .4, .6])).length).toBe(3);
            });

            it('Should support the documented infinite fitness bounds', async function () {
                expect(await spin([-Infinity, -3, -1], [0, .99])).toEqual([-1, -1]);
                expect(await spin([1, 2, Infinity], [0, .99])).toEqual([Infinity, Infinity]);
            });

            it('Should stay proportional to fitness when it is positive', async function () {
                expect(await spin([1, 3], [0, .2, .3, .99])).toEqual([1, 1, 3, 3]);
            });
        });

        it('Should select by rank without changing the fitness', async function () {
            let population = [{_fitness: -500}, {_fitness: 1}, {_fitness: 1000}];
            //Ranks 1, 2 and 3 own 1/6, 2/6 and 3/6 of the wheel
            let random = sequence([.1, .2, .45, .55]);
            let parents = await Selectors.Rank(4)(population, random);
            expect(parents.map(p => p._fitness)).toEqual([-500, 1, 1, 1000]);
            expect(population.map(c => c._fitness)).toEqual([-500, 1, 1000]);
        });

        it('Should select according to Rank selection algorithm', async function () {
            let population: (number[] & {_fitness: number})[] = [];
            for (let i = 0; i < 5; i++) {
                let x = Object.assign([1, 2, 3], {_fitness: i});
                population.push(x);
            }
            let nParents = 2;
            let parents = await Selectors.Rank(nParents)(population);
            expect(parents.length).toBe(nParents);
        });

        describe('Tournament', function () {
            let population = [1, 2, 3, 4].map(_fitness => ({_fitness}));

            it('Should select the fittest of each tournament', async function () {
                let parents = await Selectors.Tournament(2, 3)(population, sequence([.3, .6, 0, .1, 0, .2]));
                expect(parents.map(p => p._fitness)).toEqual([3, 1]);
            });

            it('Should hold tournaments of 2 by default', async function () {
                let parents = await Selectors.Tournament(2)(population, sequence([0, .3, .99, .6]));
                expect(parents.map(p => p._fitness)).toEqual([2, 4]);
            });

            it('Should reject an invalid size', function () {
                for (let size of [0, -1, 1.5, NaN])
                    expect(() => Selectors.Tournament(2, size)).toThrow('Tournament size');
            });
        });

        it('Should select uniformly at random regardless of fitness', async function () {
            let population = [-Infinity, 0, 5, 1000].map(_fitness => ({_fitness}));
            let parents = await Selectors.UniformRandom(4)(population, sequence([0, .25, .5, .75]));
            expect(parents).toEqual(population);
        });

        describe('StochasticUniversal', function () {
            let spin = async (fitnesses: number[], nParents: number, offset: number) => {
                let population = fitnesses.map(_fitness => ({_fitness}));
                //Throws if it takes more than a single random number
                let calls = 0;
                let random = () => {
                    if (calls++) throw new Error('random was called more than once');
                    return offset;
                };
                let parents = await Selectors.StochasticUniversal(nParents)(population, random);
                return parents.map(p => p._fitness);
            };

            it('Should select each chromosome in proportion to its fitness', async function () {
                for (let offset of [0, .5, .99])
                    expect(await spin([1, 3], 4, offset)).toEqual([1, 3, 3, 3]);
            });

            it('Should never select a chromosome without a share', async function () {
                for (let offset of [0, .5, .99]) {
                    expect(await spin([0, 0, 2], 2, offset)).toEqual([2, 2]);
                    expect(await spin([-Infinity, -3, -1], 2, offset)).toEqual([-1, -1]);
                    expect(await spin([1, 2, Infinity], 2, offset)).toEqual([Infinity, Infinity]);
                }
            });

            it('Should select evenly when every fitness is the same', async function () {
                let population = [{_fitness: 0}, {_fitness: 0}, {_fitness: 0}];
                let parents = await Selectors.StochasticUniversal(3)(population, () => .5);
                parents.forEach((p, i) => expect(p).toBe(population[i]));
            });

            it('Should stay on the wheel despite rounding errors', async function () {
                let parents = await spin(Array(10).fill(.1), 1000, 1 - Number.EPSILON / 2);
                expect(parents).toEqual(Array(1000).fill(.1));
            });
        });
    });
});
