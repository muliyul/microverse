import {describe, expect, it} from 'vitest';
import {mulberry32, Operators, type AlgorithmOptions, type EvaluationInfo, type RunState} from '../src';
import {Evolution, type Report} from '../src/evolution';

let {Crossovers, Selectors} = Operators;

function createEvolution(opts: Partial<Extract<AlgorithmOptions<number>, {fitnessFn: unknown}>> = {}, report?: Report<number>) {
    return new Evolution<number>({
        population: [[1], [2], [3], [4]],
        crossover: Crossovers.Uniform,
        selector: Selectors.Truncation(2),
        fitnessFn: c => c[0],
        ...opts
    }, report);
}

async function evolve(evolution: Evolution<number>, generations: number) {
    let gen = evolution.generations();
    for (let i = 0; i < generations; i++)
        await gen.next();
    return evolution.result;
}

describe('Evolution', function () {
    it('Should report the real fitness when selecting by rank', async function () {
        let seenByStopCriteria: number[] = [];
        let evolution = createEvolution({
            population: [[100], [200], [300], [400]],
            selector: Selectors.Rank(2),
            stopCriteria: leader => {
                seenByStopCriteria.push(leader._fitness);
                return true;
            }
        });
        let generations = 0;
        for await (let _ of evolution.generations())
            generations++;
        expect(generations).toBe(1);
        expect(evolution.result.solution._fitness).toBe(400);
        expect(seenByStopCriteria).toEqual([400]);
    });

    it('Should return the best solution found, even if later generations are worse', async function () {
        let evolution = createEvolution({
            //Keeps only the worst chromosomes
            selector: population => population.slice(0, 2)
        });
        let {leaders, solution} = await evolve(evolution, 3);
        expect(leaders[1]._fitness).toBe(4);
        expect(leaders[3]._fitness).toBeLessThan(4);
        expect([...solution]).toEqual([4]);
        expect(solution._fitness).toBe(4);
    });

    describe('Elitism', function () {
        let population = Array.from({length: 10}, (_, i) => [i + 1]);
        //The next population after one generation, offspring are 0
        let next = async (opts: Parameters<typeof createEvolution>[0]) => {
            let evolution = createEvolution({population, crossover: () => [0], ...opts});
            await evolve(evolution, 1);
            return evolution.population.map(c => c[0]);
        };
        let worst = (n: number) => (population: any[]) => population.slice(0, n);

        it('Should keep the fittest even if they were not selected', async function () {
            expect(await next({selector: worst(2)})).toEqual([1, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
            expect(await next({selector: worst(2), elitism: .3})).toEqual([8, 9, 10, 1, 2, 0, 0, 0, 0, 0]);
        });

        it('Should not keep an elite twice when it is also a parent', async function () {
            let selector = (population: any[]) => [population[9], population[9], population[0]];
            expect(await next({selector, elitism: .2})).toEqual([9, 10, 1, 0, 0, 0, 0, 0, 0, 0]);
        });

        it('Should keep the size of the population when the elites and parents do not fit', async function () {
            expect(await next({selector: worst(5), elitism: .8})).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 1, 2]);
        });

        it('Should keep at least the leader, and make room for at least one offspring', async function () {
            expect(await next({selector: worst(1), elitism: .001})).toEqual([10, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
            expect(await next({selector: () => [], elitism: .999})).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 0]);
        });

        it('Should never replace the elites in a steady state', async function () {
            let steady = {steadyState: true, selector: worst(9)};
            expect(await next(steady)).toEqual([10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            expect(await next({...steady, elitism: .3})).toEqual([8, 9, 10, 0, 0, 0, 0, 0, 0, 0]);
            //Nothing to protect, only the worst are replaced
            expect(await next({...steady, selector: worst(2), elitism: .3})).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 0, 0]);
        });

        it('Should never lose the leader', async function () {
            let {leaders} = await evolve(createEvolution({
                population,
                selector: Selectors.Roulette(2),
                mutator: c => [c[0] + Math.random() - .5],
                elitism: .1
            }), 50);
            let fitness = leaders.slice(1).map(l => l._fitness!);
            expect(fitness).toEqual([...fitness].sort((a, b) => a - b));
        });
    });

    describe('Steady state', function () {
        let population = Array.from({length: 10}, (_, i) => [i + 1]);
        let next = async (opts: Parameters<typeof createEvolution>[0]) => {
            let evolution = createEvolution({population, crossover: () => [0], ...opts});
            await evolve(evolution, 1);
            return evolution.population.map(c => c[0]);
        };

        it('Should replace the given part of the population, whatever the number of parents', async function () {
            for (let nParents of [1, 2, 9]) {
                let selector = Selectors.Truncation(nParents);
                expect(await next({selector, steadyState: {replace: .3}})).toEqual([4, 5, 6, 7, 8, 9, 10, 0, 0, 0]);
            }
        });

        it('Should replace at least one chromosome and keep at least one', async function () {
            expect(await next({steadyState: {replace: .001}})).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 0]);
            expect(await next({steadyState: {replace: .999}})).toEqual([10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        });

        it('Should let a selector pick the survivors', async function () {
            let survivors = (count: number) => (population: any[]) => population.slice(0, count);
            expect(await next({steadyState: {replace: .7, survivors}})).toEqual([1, 2, 3, 0, 0, 0, 0, 0, 0, 0]);
        });

        it('Should keep distinct survivors with every selector', async function () {
            for (let [name, survivors] of Object.entries(Selectors)) {
                for (let seed = 0; seed < 20; seed++) {
                    let result = await next({steadyState: {replace: .2, survivors}, random: mulberry32(seed)});
                    let kept = result.filter(gene => gene);
                    expect(result.length, name).toBe(10);
                    expect(kept.length, name).toBe(8);
                    expect(new Set(kept).size, name).toBe(8);
                }
            }
        });

        it('Should ask again only for the missing survivors', async function () {
            let calls: [number, number[]][] = [];
            let survivors = (count: number) => (population: any[]) => {
                calls.push([count, population.map(c => c[0])]);
                return [population[0], population[0]];
            };
            expect(await next({steadyState: {replace: .7, survivors}, elitism: .1}))
                .toEqual([1, 2, 10, 0, 0, 0, 0, 0, 0, 0]);
            expect(calls).toEqual([[2, [1, 2, 3, 4, 5, 6, 7, 8, 9]], [1, [2, 3, 4, 5, 6, 7, 8, 9]]]);
        });

        it('Should not keep more than needed when the selector returns too many', async function () {
            let survivors = () => (population: any[]) => population;
            expect(await next({steadyState: {replace: .7, survivors}})).toEqual([8, 9, 10, 0, 0, 0, 0, 0, 0, 0]);
        });

        it('Should never replace the elites', async function () {
            expect(await next({steadyState: {replace: .9}, elitism: .4})).toEqual([7, 8, 9, 10, 0, 0, 0, 0, 0, 0]);
        });

        it('Should keep the size of the population when a chromosome is in it more than once', async function () {
            let shared = [5];
            let evolution = createEvolution({
                population,
                crossover: () => shared,
                steadyState: {replace: .5, survivors: Selectors.Roulette}
            });
            for await (let {generation, population} of evolution.generations()) {
                expect(population.length).toBe(10);
                if (generation === 10) break;
            }
        });

        it('Should fail when the selector picks nobody from the population', async function () {
            for (let picked of [[], [[1]]]) {
                let survivors = () => () => picked as any[];
                await expect(next({steadyState: {replace: .5, survivors}})).rejects.toThrow('steadyState.survivors');
            }
        });
    });

    it('Should treat a missing or NaN fitness as the worst', async function () {
        for (let invalid of [NaN, undefined]) {
            for (let position of [0, 1, 2, 3]) {
                let order: number[] = [];
                let population = [[3], [1], [2]];
                population.splice(position, 0, [9]);
                let evolution = createEvolution({
                    population,
                    fitnessFn: c => c[0] === 9 ? invalid as number : c[0]
                }, (event, info) => {
                    if (event === 'evaluation')
                        order = (info as EvaluationInfo<number>).population.map(c => c[0]);
                });
                let {solution} = await evolve(evolution, 1);
                expect(order).toEqual([9, 1, 2, 3]);
                expect(solution[0]).toBe(3);
            }
        }
    });

    it('Should only check the stop criteria against evaluated leaders', async function () {
        let seen: number[] = [];
        let gen = createEvolution({
            stopCriteria: leader => {
                seen.push(leader._fitness);
                return seen.length === 2;
            }
        }).generations();
        //Requested all at once, without waiting for the previous generation
        let results = await Promise.all([gen.next(), gen.next(), gen.next()]);
        expect(results.map(r => r.done)).toEqual([false, false, true]);
        expect(seen).toEqual([4, 4]);
    });

    it('Should replace the worst in a steady state without changing the evaluated population', async function () {
        let evaluated: number[][] = [];
        let evolution = createEvolution({
            steadyState: true,
            crossover: () => [7]
        }, (event, info) => {
            if (event === 'evaluation')
                evaluated = (info as EvaluationInfo<number>).population;
        });
        await evolve(evolution, 1);
        expect(evaluated.map(c => c[0])).toEqual([1, 2, 3, 4]);
        expect(evolution.population.map(c => c[0])).toEqual([3, 4, 7, 7]);
    });

    it('Should keep the best solution when later generations have no usable fitness', async function () {
        for (let invalid of [NaN, undefined]) {
            let generation = 0;
            let evolution = createEvolution({
                fitnessFn: c => generation ? invalid as number : c[0]
            }, event => {
                if (event === 'generation') generation++;
            });
            let {solution} = await evolve(evolution, 3);
            expect([...solution]).toEqual([4]);
            expect(solution._fitness).toBe(4);
        }
    });

    it('Should record the fitness each leader had when it led', async function () {
        let generation = 0;
        let evolution = createEvolution({
            fitnessFn: () => 10 - generation
        }, event => {
            if (event === 'generation') generation++;
        });
        let {leaders, solution} = await evolve(evolution, 3);
        expect(leaders.slice(1).map(c => c._fitness)).toEqual([10, 9, 8]);
        expect(solution).toBe(leaders[1]);
    });

    it('Should not mutate a parent returned by the crossover', async function () {
        for (let lazyEval of [false, true]) {
            let evolution = createEvolution({
                lazyEval,
                crossover: parents => parents[1],
                mutator: c => {
                    c[0] = 0;
                    return c;
                }
            });
            let {solution} = await evolve(evolution, 2);
            expect([...solution]).toEqual([4]);
            expect(solution._fitness).toBe(4);
            expect(evolution.population.map(c => c[0])).toEqual([3, 4, 0, 0]);
        }
    });

    it('Should give the stop criteria the state of the run', async function () {
        let states: RunState[] = [];
        let evolution = createEvolution({
            //The offspring are far worse, but they are only evaluated in the next generation
            crossover: () => [-96],
            stopCriteria: (leader, population, state) => {
                states.push(state);
                return state.generation === 1;
            }
        });
        for await (let _ of evolution.generations())
            await new Promise(resolve => setTimeout(resolve, 20));
        expect(states).toMatchObject([
            {generation: 0, fitnessMean: 2.5, fitnessMedian: 2.5, fitnessVariance: 1.25, fitnessStdDev: Math.sqrt(1.25)},
            {generation: 1, fitnessMean: -46.25, fitnessMedian: -46.5}
        ]);
        //Timers may fire slightly early
        expect(states[0].runDuration).toBeGreaterThan(15);
        expect(states[1].runDuration - states[0].runDuration).toBeGreaterThan(15);
    });

    it('Should report events in order', async function () {
        let events: string[] = [];
        await evolve(createEvolution({}, event => events.push(event)), 1);
        expect(events).toEqual(['evaluation', 'selection', 'crossover', 'crossover', 'generation']);
    });
});
