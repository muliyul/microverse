import {Buffer} from 'buffer';
import {pipeline, Writable} from 'stream';
import {describe, expect, it} from 'vitest';
import {Algorithm, Operators, type AlgorithmOptions, type GenerationInfo} from '../src';
import {StringOptimizer} from '../example';

let {Crossovers, Selectors} = Operators;

function createAlgorithm(opts: Partial<Extract<AlgorithmOptions<number>, {fitnessFn: unknown}>> = {}) {
    return new Algorithm<number>({
        population: [[1], [2], [3], [4]],
        crossover: Crossovers.Uniform,
        selector: Selectors.Truncation(2),
        fitnessFn: c => c[0],
        ...opts
    });
}

describe('Algorithm', function () {
    it('Constructor should throw an error if missing required options', function () {
        expect(() => {
            new Algorithm({
                population: [],
                crossover: Crossovers.Uniform,
                selector: Selectors.Truncation(2),
                mutator: function () {
                },
                fitnessFn: function () {
                    return 0;
                }
            })
        }).toThrow(Error);

        expect(() => {
            // @ts-expect-error crossover is required
            new Algorithm({
                population: [[1, 2, 3]],
                selector: Selectors.Truncation(2),
                mutator: function () {
                },
                fitnessFn: function () {
                    return 0;
                }
            })
        }).toThrow(Error);

        expect(() => {
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Truncation(2),
                mutator: function () {
                },
                fitnessFn: function () {
                    return 0;
                }
            })
        }).toThrow(Error);

        expect(() => {
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Truncation(2),
                fitnessFn: function () {
                    return 0;
                }
            })
        }).toThrow(Error);

        expect(() => {
            // @ts-expect-error fitnessFn is required
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Truncation(2),
                mutator: function () {
                }
            })
        }).toThrow(Error);
    });

    it('Should generate generations with the generator api', function () {
        return StringOptimizer('wubba lubba dub dub').generator().next().then(({value}) => {
            expect(Object.keys(value as GenerationInfo<string>).sort()).toEqual(['generation', 'leader', 'parents', 'population']);
        });
    });

    it('Should copy the best solutions to the next generation', function () {
        let gen = StringOptimizer('wubba lubba dub dub').generator();
        return gen.next().then(({value}) => {
            let info1 = value as GenerationInfo<string>;
            for (let i = 0; i < info1.parents.length; i++)
                expect(info1.population).toContainEqual(info1.parents[i]);
        });
    });

    it('Should emit evaluation, selection, crossover, generation events', function () {
        let alg = StringOptimizer('wubba lubba dub dub');
        let gen = alg.generator();
        let events = ['evaluation', 'selection', 'crossover', 'generation']
            .map(event => new Promise(resolve => alg.once(event, resolve)));
        gen.next();
        return Promise.all(events).then(results => {
            for (let i = 0; i < results.length; i++) {
                expect(results[i]).toBeDefined()
            }
        });
    });

    it('Should run without a mutator', function () {
        return new Algorithm({
            population: [[1, 2], [2, 3], [3, 4]],
            crossover: Crossovers.Uniform,
            selector: Selectors.Truncation(2),
            fitnessFn: c => c[0]
        }).run(3).then(info => {
            expect(info.solution._fitness).toBe(3);
        });
    });

    ['crossover', 'mutator'].forEach(operator => {
        let failing = () => new Algorithm({
            population: [[1], [2], [3], [4]],
            crossover: Crossovers.Uniform,
            selector: Selectors.Truncation(2),
            fitnessFn: c => c[0],
            [operator]: () => Promise.reject(new Error('boom'))
        });

        it(`Should reject when the ${operator} fails`, function () {
            return failing().run(1).then(
                () => { throw new Error('Expected run to reject'); },
                e => expect(e.message).toBe('boom')
            );
        });

        it(`Should emit an error event when the ${operator} fails`, async function () {
            let alg = failing();
            let emitted = new Promise<Error>(resolve => alg.once('error', resolve));
            //The returned promise is deliberately ignored, the listener takes care of the error
            alg.run(1);
            expect((await emitted).message).toBe('boom');
        });
    });

    describe('Iterations', function () {
        [0, 1, 3].forEach(iterations => {
            it(`Should run exactly ${iterations} generations`, function () {
                let generations = 0;
                let alg = createAlgorithm({stopCriteria: () => generations > 10});
                alg.on('generation', () => generations++);
                return alg.run(iterations).then(() => {
                    expect(generations).toBe(iterations);
                });
            });
        });
    });

    it('Should reject a failed run even when there is an error listener', function () {
        let emitted: Error[] = [];
        let alg = createAlgorithm({fitnessFn: () => Promise.reject(new Error('boom'))});
        alg.on('error', e => emitted.push(e));
        return alg.run(1).then(
            () => { throw new Error('Expected run to reject'); },
            e => {
                expect(e.message).toBe('boom');
                expect(emitted).toEqual([e]);
            }
        );
    });

    it('Should leave the global Promise alone', function () {
        expect((async () => {})().constructor).toBe(Promise);
    });

    describe('Stream', function () {
        let collect = (objectMode: boolean, chunks: any[], delay = 0) => new Writable({
            objectMode,
            highWaterMark: 1,
            write(chunk, _encoding, done) {
                chunks.push(chunk);
                setTimeout(done, delay);
            }
        });

        it('Should end an async iteration when the run is over', async function () {
            let alg = createAlgorithm();
            let run = alg.run(30);
            let generations: number[] = [];
            for await (let info of alg)
                generations.push(info.generation);
            await run;
            expect(generations).toEqual(Array.from({length: 30}, (_, i) => i));
        });

        it('Should pipe JSON lines to a byte stream', async function () {
            let chunks: Buffer[] = [];
            let alg = createAlgorithm();
            let finished = new Promise(resolve => {
                alg.pipe(collect(false, chunks)).on('finish', resolve);
            });
            await alg.run(3);
            await finished;
            let lines = Buffer.concat(chunks).toString().trim().split('\n').map(line => JSON.parse(line));
            expect(lines.map(info => info.generation)).toEqual([0, 1, 2]);
            expect(lines[0].leader).toEqual([4]);
        });

        it('Should support stream.pipeline to a byte stream', async function () {
            let chunks: Buffer[] = [];
            let alg = createAlgorithm();
            let finished = new Promise<void>((resolve, reject) => {
                pipeline(alg, collect(false, chunks), error => error ? reject(error) : resolve());
            });
            await alg.run(40);
            await finished;
            expect(Buffer.concat(chunks).toString().trim().split('\n').length).toBe(40);
        });

        it('Should pipe objects to an object stream and stop after unpipe', async function () {
            let chunks: any[] = [];
            let bytes: Buffer[] = [];
            let alg = createAlgorithm();
            let byteStream = collect(false, bytes);
            alg.pipe(collect(true, chunks));
            alg.pipe(byteStream);
            alg.unpipe(byteStream);
            let ended = new Promise(resolve => alg.once('end', resolve));
            await alg.run(3);
            await ended;
            expect(chunks.map(info => info.generation)).toContain(0);
            expect(chunks[0].leader).toBeInstanceOf(Array);
            expect(bytes).toEqual([]);
        });

        it('Should emit a single end event with the run info', async function () {
            for (let reading of [false, true]) {
                let ends: any[] = [];
                let alg = createAlgorithm();
                alg.on('end', info => ends.push(info));
                if (reading) alg.on('data', () => {});
                let info = await alg.run(3);
                await new Promise(resolve => setTimeout(resolve, 5));
                expect(ends.length).toBe(1);
                expect(ends[0]).toBe(info);
            }
        });

        it('Should be able to run again', async function () {
            let ends = 0;
            let generations = 0;
            let alg = createAlgorithm();
            alg.on('end', () => ends++).on('generation', () => generations++);
            await alg.run(3);
            await alg.run(2);
            expect(generations).toBe(5);
            expect(ends).toBe(2);
        });

        it('Should stop when destroyed and resolve with the best solution so far', async function () {
            let generations = 0;
            let alg = createAlgorithm();
            alg.on('generation', () => {
                if (++generations === 5) alg.destroy();
            });
            let info = await alg.run(50);
            expect(generations).toBe(5);
            expect(info.solution._fitness).toBe(4);
        });

        it('Should stop when an async iteration is abandoned', async function () {
            let generations = 0;
            let alg = createAlgorithm({stopCriteria: () => generations > 100});
            alg.on('generation', () => generations++);
            let run = alg.run();
            for await (let _ of alg) break;
            await run;
            expect(generations).toBeLessThan(50);
        });

        it('Should reject when destroyed with an error', async function () {
            let errors: Error[] = [];
            let alg = createAlgorithm();
            alg.on('error', e => errors.push(e));
            alg.once('generation', () => alg.destroy(new Error('boom')));
            let rejection = await alg.run(50).then(() => null, e => e);
            expect(rejection.message).toBe('boom');
            expect(errors.length).toBe(1);
        });

        it('Should not buffer generations nobody reads', async function () {
            let alg = createAlgorithm();
            let buffered = 0;
            alg.on('generation', () => buffered = Math.max(buffered, alg.readableLength));
            await alg.run(100);
            expect(buffered).toBe(0);
        });

        it('Should wait for a slow reader without losing generations', async function () {
            let chunks: any[] = [];
            let buffered = 0;
            let alg = createAlgorithm();
            alg.on('generation', () => buffered = Math.max(buffered, alg.readableLength));
            let finished = new Promise(resolve => alg.pipe(collect(true, chunks, 1)).on('finish', resolve));
            await alg.run(60);
            await finished;
            expect(chunks.length).toBe(60);
            expect(buffered).toBeLessThanOrEqual(alg.readableHighWaterMark);
        });

        it('Should carry on when a paused reader is removed', async function () {
            let generations = 0;
            let alg = createAlgorithm();
            let listener = () => {};
            alg.on('generation', () => generations++);
            alg.on('data', listener).pause();
            let run = alg.run(60);
            await new Promise(resolve => setTimeout(resolve, 50));
            expect(generations).toBeLessThan(60);
            alg.removeListener('data', listener);
            await run;
            expect(generations).toBe(60);
        });
    });

    describe('Overlapping runs', function () {
        it('Should reject a second run without disturbing the first', async function () {
            let generations: number[] = [];
            let errors: Error[] = [];
            let alg = createAlgorithm();
            alg.on('generation', info => generations.push(info.generation));
            alg.on('error', e => errors.push(e));
            let run = alg.run(3);
            await expect(alg.run(3)).rejects.toThrow('already running');
            await expect(alg.generator().next()).rejects.toThrow('already running');
            expect((await run).leaders.length).toBe(4);
            expect(generations).toEqual([0, 1, 2]);
            expect(errors).toEqual([]);
        });

        it('Should be able to run again from an end listener and after a failure', async function () {
            let alg = createAlgorithm();
            let again = new Promise<unknown>((resolve, reject) => {
                alg.once('end', () => alg.run(2).then(resolve, reject));
            });
            await alg.run(1);
            await again;

            let fail = true;
            let failing = createAlgorithm({fitnessFn: async c => {
                if (fail) throw new Error('boom');
                return c[0];
            }});
            await expect(failing.run(1)).rejects.toThrow('boom');
            fail = false;
            expect((await failing.run(1)).solution._fitness).toBe(4);
        });
    });

    it('Should carry on from the current population but report only the latest run', async function () {
        let populations: number[][][] = [];
        let alg = createAlgorithm();
        alg.on('evaluation', info => populations.push(info.population.map(c => [...c])));
        let first = await alg.run(2);
        let second = await alg.run(1);
        expect([first.leaders.length, second.leaders.length]).toEqual([3, 2]);
        //Truncation only keeps 3 and 4
        expect(populations[2].every(c => c[0] >= 3)).toBe(true);
    });

    it('Should leave the given population alone', async function () {
        let population = [[1], [2], [3], [4]];
        await createAlgorithm({population}).run(2);
        expect(population.map(c => Object.keys(c))).toEqual([['0'], ['0'], ['0'], ['0']]);

        //Scores left by anything else are not reused
        let scored = population.map(c => Object.assign([...c], {_fitness: 100, _evaluated: true}));
        let {solution} = await createAlgorithm({
            population: scored,
            lazyEval: true,
            fitnessFn: c => -c[0]
        }).run(1);
        expect([...solution]).toEqual([1]);
        expect(solution._fitness).toBe(-1);
        expect(scored[0]._fitness).toBe(100);
    });

    it('Should evaluate survivors only once across runs with lazyEval', async function () {
        let evaluated = 0;
        let alg = createAlgorithm({
            lazyEval: true,
            fitnessFn: c => {
                evaluated++;
                return c[0];
            }
        });
        await alg.run(1);
        await alg.run(1);
        //4 to begin with, and then the 2 offspring
        expect(evaluated).toBe(6);
    });

    it('Should only accept a fraction as elitism', function () {
        for (let elitism of [-.1, 1, 2, NaN])
            expect(() => createAlgorithm({elitism}), String(elitism)).toThrow('Elitism must be a fraction');
        for (let elitism of [0, .5, undefined])
            expect(() => createAlgorithm({elitism}), String(elitism)).not.toThrow();
    });

    it('Should only accept a fraction and a selector factory as steadyState', function () {
        for (let replace of [-.1, 0, 1, 2, NaN, undefined as any])
            expect(() => createAlgorithm({steadyState: {replace}}), String(replace)).toThrow('steadyState.replace');
        let survivors = 'Roulette' as any;
        expect(() => createAlgorithm({steadyState: {replace: .5, survivors}})).toThrow('steadyState.survivors');
        for (let steadyState of [true, false, undefined, {replace: .5}, {replace: .5, survivors: Selectors.Rank}])
            expect(() => createAlgorithm({steadyState})).not.toThrow();
    });

    it('Should return native promises', async function () {
        let alg = createAlgorithm();
        expect(alg.generator().next()).toBeInstanceOf(Promise);
        let run = createAlgorithm().run(1);
        expect(run).toBeInstanceOf(Promise);
        await run;
    });

    it('Should start the state of the stop criteria over in each run', async function () {
        let generations: number[] = [];
        let alg = createAlgorithm({
            stopCriteria: (leader, population, {generation}) => {
                generations.push(generation);
                return generation === 2;
            }
        });
        await alg.run();
        await alg.run();
        expect(generations).toEqual([0, 1, 2, 0, 1, 2]);
    });

    it('Should let timers fire while running', async function () {
        let generations = 0;
        let alg = createAlgorithm({stopCriteria: () => generations > 20000});
        alg.on('generation', () => generations++);
        setTimeout(() => alg.destroy(), 5);
        await alg.run();
        expect(generations).toBeLessThan(20000);
    });

    ['fitnessFn', 'selector', 'crossover', 'mutator'].forEach(operator => {
        it(`Should reject when the ${operator} throws`, async function () {
            let alg = createAlgorithm({[operator]: () => { throw new Error('boom'); }});
            await expect(alg.run(1)).rejects.toThrow('boom');
        });
    });

    it('Should accept operators that return promises', async function () {
        let later = <T>(result: T) => new Promise<T>(resolve => setTimeout(resolve, 1, result));
        let alg = createAlgorithm({
            fitnessFn: c => later(c[0]),
            selector: population => later(population.slice(-2)),
            crossover: () => later([7]),
            mutator: async c => {
                await later(null);
                return [c[0] + 1];
            }
        });
        let {leaders} = await alg.run(2);
        expect(leaders.map(c => c[0])).toEqual([1, 4, 8]);
    });

    it('Should keep the offspring when the mutator returns nothing', async function () {
        for (let nothing of [undefined, null, false] as const) {
            let alg = createAlgorithm({crossover: () => [7], mutator: () => nothing});
            expect((await alg.run(2)).solution[0]).toBe(7);
        }
    });

    it('Should call fitnessFn as a method of the algorithm', async function () {
        let contexts = new Set<unknown>();
        let alg = createAlgorithm({
            fitnessFn: function (this: unknown, c) {
                contexts.add(this);
                return c[0];
            }
        });
        await alg.run(1);
        expect([...contexts][0]).toBe(alg);
    });

    it('Should score the whole population with a single call to fitnessBatchFn', async function () {
        let sizes: number[] = [];
        let contexts = new Set<unknown>();
        let alg = new Algorithm<number>({
            population: [[1], [4], [2], [3]],
            crossover: () => [7],
            selector: Selectors.Truncation(2),
            lazyEval: true,
            fitnessBatchFn: async function (this: unknown, chromosomes) {
                contexts.add(this);
                sizes.push(chromosomes.length);
                return chromosomes.map(c => c[0]);
            }
        });
        let {leaders} = await alg.run(2);
        expect(leaders.slice(1).map(c => c._fitness)).toEqual([4, 7]);
        //The parents survive, and keep their fitness
        expect(sizes).toEqual([4, 2]);
        expect([...contexts][0]).toBe(alg);
    });

    it('Should reject when the fitnessBatchFn throws', async function () {
        let alg = new Algorithm<number>({
            population: [[1], [2], [3]],
            crossover: Crossovers.Uniform,
            selector: Selectors.Truncation(2),
            fitnessBatchFn: () => { throw new Error('boom'); }
        });
        await expect(alg.run(1)).rejects.toThrow('boom');
    });

    it('Should not accept both fitnessFn and fitnessBatchFn', function () {
        // @ts-expect-error only one of them is allowed
        expect(() => new Algorithm<number>({
            population: [[1], [2], [3]],
            crossover: Crossovers.Uniform,
            selector: Selectors.Truncation(2),
            fitnessFn: c => c[0],
            fitnessBatchFn: chromosomes => chromosomes.map(c => c[0])
        })).toThrow('not both');
    });
});
