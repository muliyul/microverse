import {pipeline, Writable} from 'stream';
import {promisify} from 'util';
import {describe, expect, it} from 'vitest';
import {Algorithm, Operators, type AlgorithmOptions, type Callback, type GenerationInfo} from '../src';
import {StringOptimizer} from '../example';

let {Crossovers, Selectors} = Operators;

function createAlgorithm(opts: Partial<AlgorithmOptions<number>> = {}) {
    return new Algorithm<number>({
        population: [[1], [2], [3], [4]],
        crossover: Crossovers.Uniform,
        selector: Selectors.Elitism(2),
        fitnessFn: (c, done) => done(null, c[0]),
        ...opts
    });
}

describe('Algorithm', function () {
    it('Constructor should throw an error if missing required options', function () {
        expect(() => {
            new Algorithm({
                population: [],
                crossover: Crossovers.Uniform,
                selector: Selectors.Elitism(2),
                mutator: function (c, done) {
                },
                fitnessFn: function (c) {
                }
            })
        }).toThrow(Error);

        expect(() => {
            // @ts-expect-error crossover is required
            new Algorithm({
                population: [[1, 2, 3]],
                selector: Selectors.Elitism(2),
                mutator: function (c, done) {
                },
                fitnessFn: function (c) {
                }
            })
        }).toThrow(Error);

        expect(() => {
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Elitism(2),
                mutator: function (c, done) {
                },
                fitnessFn: function (c) {
                }
            })
        }).toThrow(Error);

        expect(() => {
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Elitism(2),
                fitnessFn: function (c) {
                }
            })
        }).toThrow(Error);

        expect(() => {
            // @ts-expect-error fitnessFn is required
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Elitism(2),
                mutator: function (c, done) {
                }
            })
        }).toThrow(Error);
    });

    it('Should generate generations with the generator api', function () {
        let generation = StringOptimizer('wubba lubba dub dub').generator().next().value as Promise<GenerationInfo<string>>;
        return generation.then(info => {
            expect(Object.keys(info).sort()).toEqual(['generation', 'leader', 'parents', 'population']);
        });
    });

    it('Should copy the best solutions to the next generation', function () {
        let gen = StringOptimizer('wubba lubba dub dub').generator();
        return (gen.next().value as Promise<GenerationInfo<string>>).then(info1 => {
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
            selector: Selectors.Elitism(2),
            fitnessFn: (c, done) => done(null, c[0])
        }).run(3).then(info => {
            expect(info.solution._fitness).toBe(3);
        });
    });

    it('Should report the real fitness when selecting by rank', function () {
        let seenByStopCriteria: number[] = [];
        return new Algorithm({
            population: [[100], [200], [300], [400]],
            crossover: Crossovers.Uniform,
            selector: Selectors.Rank(2),
            fitnessFn: (c, done) => done(null, c[0]),
            stopCriteria: leader => {
                seenByStopCriteria.push(leader._fitness);
                return true;
            }
        }).run().then(info => {
            expect(info.solution._fitness).toBe(400);
            expect(seenByStopCriteria).toEqual([400]);
        });
    });

    ['crossover', 'mutator'].forEach(operator => {
        let failing = () => new Algorithm({
            population: [[1], [2], [3], [4]],
            crossover: Crossovers.Uniform,
            selector: Selectors.Elitism(2),
            fitnessFn: (c, done) => done(null, c[0]),
            [operator]: (_: unknown, done: Callback<number[]>) => done(new Error('boom'))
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

    it('Should return the best solution found, even if later generations are worse', function () {
        let leaders: number[] = [];
        let alg = new Algorithm({
            population: [[1], [2], [3], [4]],
            crossover: Crossovers.Uniform,
            //Keeps only the worst chromosomes
            selector: (population, done) => done(null, population.slice(0, 2)),
            fitnessFn: (c, done) => done(null, c[0])
        });
        alg.on('evaluation', info => leaders.push(info.leader._fitness));
        return alg.run(3).then(info => {
            expect(leaders[0]).toBe(4);
            expect(leaders[leaders.length - 1]).toBeLessThan(4);
            expect(info.solution).toContain(4);
            expect(info.solution._fitness).toBe(4);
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
        let alg = createAlgorithm({fitnessFn: (_, done) => done(new Error('boom'))});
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
            let finished = promisify(pipeline)(alg, collect(false, chunks));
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

    it('Should return native promises', async function () {
        let alg = createAlgorithm();
        expect(alg.generator().next().value).toBeInstanceOf(Promise);
        let run = createAlgorithm().run(1);
        expect(run).toBeInstanceOf(Promise);
        await run;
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

    it('Should treat a missing or NaN fitness as the worst', async function () {
        for (let invalid of [NaN, undefined]) {
            for (let position of [0, 1, 2, 3]) {
                let order: number[] = [];
                let population = [[3], [1], [2]];
                population.splice(position, 0, [9]);
                let alg = createAlgorithm({
                    population,
                    fitnessFn: (c, done) => done(null, c[0] === 9 ? invalid : c[0])
                });
                alg.once('evaluation', info => order = info.population.map(c => c[0]));
                let info = await alg.run(1);
                expect(order).toEqual([9, 1, 2, 3]);
                expect(info.solution[0]).toBe(3);
            }
        }
    });

    it('Should call fitnessFn as a method of the algorithm', async function () {
        let contexts = new Set<unknown>();
        let alg = createAlgorithm({
            fitnessFn: function (this: unknown, c, done) {
                contexts.add(this);
                done(null, c[0]);
            }
        });
        await alg.run(1);
        expect([...contexts][0]).toBe(alg);
    });
});
