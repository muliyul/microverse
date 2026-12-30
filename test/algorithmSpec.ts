import {pipeline, Writable} from 'stream';
import async = require('async');
import Bluebird = require('bluebird');
import {expect} from 'chai';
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
        }).to.throw(Error);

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
        }).to.throw(Error);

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
        }).to.throw(Error);

        expect(() => {
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Elitism(2),
                fitnessFn: function (c) {
                }
            })
        }).to.throw(Error);

        expect(() => {
            // @ts-expect-error fitnessFn is required
            new Algorithm({
                population: [[1, 2, 3]],
                crossover: Crossovers.Uniform,
                selector: Selectors.Elitism(2),
                mutator: function (c, done) {
                }
            })
        }).to.throw(Error);
    });

    it('Should generate generations with the generator api', function () {
        let generation = StringOptimizer('wubba lubba dub dub').generator().next().value as Bluebird<GenerationInfo<string>>;
        return generation.then(info => {
            expect(info).to.have.all.keys('generation', 'leader', 'parents', 'population');
        });
    });

    it('Should copy the best solutions to the next generation', function () {
        let gen = StringOptimizer('wubba lubba dub dub').generator();
        return (gen.next().value as Bluebird<GenerationInfo<string>>).then(info1 => {
            for (let i = 0; i < info1.parents.length; i++)
                expect(info1.population).to.deep.include(info1.parents[i]);
        });
    });

    it('Should emit evaluation, selection, crossover, generation events', function () {
        let alg = StringOptimizer('wubba lubba dub dub');
        let gen = alg.generator();
        let defers: Bluebird.Resolver<unknown>[] = [];
        for (let i = 0; i < 4; i++)
            defers.push(Bluebird.defer());
        alg.once('evaluation', info=>defers[0].resolve(info));
        alg.once('selection', info=>defers[1].resolve(info));
        alg.once('crossover', info=>defers[2].resolve(info));
        alg.once('generation', info=>defers[3].resolve(info));
        gen.next();
        return Bluebird.all(defers.map(p => p.promise)).then(results => {
            for (let i = 0; i < results.length; i++) {
                expect(results[i]).to.exist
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
            expect(info.solution._fitness).to.equal(3);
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
            expect(info.solution._fitness).to.equal(400);
            expect(seenByStopCriteria).to.deep.equal([400]);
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
                e => expect(e.message).to.equal('boom')
            );
        });

        it(`Should emit an error event when the ${operator} fails`, function (done) {
            let alg = failing();
            alg.once('error', e => {
                expect(e.message).to.equal('boom');
                done();
            });
            alg.run(1);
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
            expect(leaders[0]).to.equal(4);
            expect(leaders[leaders.length - 1]).to.be.below(4);
            expect(info.solution).to.include(4);
            expect(info.solution._fitness).to.equal(4);
        });
    });

    describe('Iterations', function () {
        [0, 1, 3].forEach(iterations => {
            it(`Should run exactly ${iterations} generations`, function () {
                let generations = 0;
                let alg = createAlgorithm({stopCriteria: () => generations > 10});
                alg.on('generation', () => generations++);
                return alg.run(iterations).then(() => {
                    expect(generations).to.equal(iterations);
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
                expect(e.message).to.equal('boom');
                expect(emitted).to.deep.equal([e]);
            }
        );
    });

    it('Should leave the global Promise and the async module alone', function () {
        expect((async () => {})().constructor).to.equal(Promise);
        expect(async).to.not.have.property('filterPromise');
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
            expect(generations).to.deep.equal(Array.from({length: 30}, (_, i) => i));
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
            expect(lines.map(info => info.generation)).to.deep.equal([0, 1, 2]);
            expect(lines[0].leader).to.deep.equal([4]);
        });

        it('Should support stream.pipeline to a byte stream', function (done) {
            let chunks: Buffer[] = [];
            let alg = createAlgorithm();
            pipeline(alg, collect(false, chunks), e => {
                expect(Buffer.concat(chunks).toString().trim().split('\n').length).to.equal(40);
                done(e);
            });
            alg.run(40);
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
            expect(chunks.map(info => info.generation)).to.include(0);
            expect(chunks[0].leader).to.be.an('array');
            expect(bytes).to.deep.equal([]);
        });

        it('Should emit a single end event with the run info', async function () {
            for (let reading of [false, true]) {
                let ends: any[] = [];
                let alg = createAlgorithm();
                alg.on('end', info => ends.push(info));
                if (reading) alg.on('data', () => {});
                let info = await alg.run(3);
                await new Promise(resolve => setTimeout(resolve, 5));
                expect(ends.length).to.equal(1);
                expect(ends[0]).to.equal(info);
            }
        });

        it('Should be able to run again', async function () {
            let ends = 0;
            let generations = 0;
            let alg = createAlgorithm();
            alg.on('end', () => ends++).on('generation', () => generations++);
            await alg.run(3);
            await alg.run(2);
            expect(generations).to.equal(5);
            expect(ends).to.equal(2);
        });

        it('Should stop when destroyed and resolve with the best solution so far', async function () {
            let generations = 0;
            let alg = createAlgorithm();
            alg.on('generation', () => {
                if (++generations === 5) alg.destroy();
            });
            let info = await alg.run(50);
            expect(generations).to.equal(5);
            expect(info.solution._fitness).to.equal(4);
        });

        it('Should stop when an async iteration is abandoned', async function () {
            let generations = 0;
            let alg = createAlgorithm({stopCriteria: () => generations > 100});
            alg.on('generation', () => generations++);
            let run = alg.run();
            for await (let _ of alg) break;
            await run;
            expect(generations).to.be.below(50);
        });

        it('Should reject when destroyed with an error', async function () {
            let errors: Error[] = [];
            let alg = createAlgorithm();
            alg.on('error', e => errors.push(e));
            alg.once('generation', () => alg.destroy(new Error('boom')));
            let rejection = await alg.run(50).then(() => null, e => e);
            expect(rejection.message).to.equal('boom');
            expect(errors.length).to.equal(1);
        });

        it('Should not buffer generations nobody reads', async function () {
            let alg = createAlgorithm();
            let buffered = 0;
            alg.on('generation', () => buffered = Math.max(buffered, alg.readableLength));
            await alg.run(100);
            expect(buffered).to.equal(0);
        });

        it('Should wait for a slow reader without losing generations', async function () {
            let chunks: any[] = [];
            let buffered = 0;
            let alg = createAlgorithm();
            alg.on('generation', () => buffered = Math.max(buffered, alg.readableLength));
            let finished = new Promise(resolve => alg.pipe(collect(true, chunks, 1)).on('finish', resolve));
            await alg.run(60);
            await finished;
            expect(chunks.length).to.equal(60);
            expect(buffered).to.be.at.most(alg.readableHighWaterMark);
        });

        it('Should carry on when a paused reader is removed', async function () {
            let generations = 0;
            let alg = createAlgorithm();
            let listener = () => {};
            alg.on('generation', () => generations++);
            alg.on('data', listener).pause();
            let run = alg.run(60);
            await new Promise(resolve => setTimeout(resolve, 50));
            expect(generations).to.be.below(60);
            alg.removeListener('data', listener);
            await run;
            expect(generations).to.equal(60);
        });
    });
});
