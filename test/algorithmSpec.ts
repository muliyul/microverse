import Bluebird = require('bluebird');
import {expect} from 'chai';
import {Algorithm, Operators, type Callback, type GenerationInfo} from '../src';
import {StringOptimizer} from '../example';

let {Crossovers, Selectors} = Operators;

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
});
