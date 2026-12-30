/// <reference types="node" preserve="true" />
import { Readable } from 'stream';
import async = require('async');
import Bluebird = require('bluebird');
import type {
    AlgorithmEvents,
    AlgorithmOptions,
    Callback,
    Chromosome,
    Crossover,
    EvaluatedChromosome,
    FitnessFn,
    GenerationInfo,
    Mutator,
    RunInfo,
    Selector,
    StopCriteria
} from './types';

//Requiring this library has always replaced the global Promise with bluebird
globalThis.Promise = Bluebird as unknown as PromiseConstructor;

/** The subset of promisified `async` functions used here */
interface AsyncPromises {
    filterPromise<T>(items: T[], fn: (item: T, done: Callback<boolean>) => void): Bluebird<T[]>;
    eachPromise<T>(items: T[], fn: (item: T, done: Callback<unknown>) => void): Bluebird<void>;
    sortByPromise<T>(items: T[], fn: (item: T, done: Callback<number>) => void): Bluebird<T[]>;
    timesPromise<T>(n: number, fn: (i: number, done: Callback<T>) => void): Bluebird<T[]>;
    nextTickPromise<A, R>(fn: (arg: A, done: Callback<R>) => void, arg: A): Bluebird<R>;
}

const asyncPromises = Bluebird.promisifyAll(async, { suffix: 'Promise' }) as unknown as AsyncPromises;

function verifyOptions(opts: AlgorithmOptions): void {
    if (!Array.isArray(opts.population)) {
        throw new Error('Population must be non-empty array');
    } else if (opts.population.length <= 2) {
        throw new Error('Population size must be greater than 2');
    }
    if (!opts.fitnessFn)
        throw new Error('An evaluation function must be provided!');
    if (!opts.selector)
        throw new Error('A selector function must be provided!');
    if (!opts.crossover)
        throw new Error('A crossover function must be provided!');
}

//Typed events; the trailing overloads keep the regular stream events available
export interface Algorithm<G = any> {
    on<E extends keyof AlgorithmEvents>(event: E, listener: (info: AlgorithmEvents<G>[E]) => void): this;
    on(event: string | symbol, listener: (...args: any[]) => void): this;
    once<E extends keyof AlgorithmEvents>(event: E, listener: (info: AlgorithmEvents<G>[E]) => void): this;
    once(event: string | symbol, listener: (...args: any[]) => void): this;
}

export class Algorithm<G = any> extends Readable {
    protected _population: Chromosome<G>[];
    protected _populationSize: number;
    protected _stopCriteria: StopCriteria<G>;
    protected _fitnessFn: FitnessFn<G>;
    protected _selector: Selector<G>;
    protected _crossover: Crossover<G>;
    protected _mutator: Mutator<G>;
    protected _lazyEval: boolean | undefined;
    protected _steadyState: boolean | undefined;
    protected _generation: number;
    protected _memo: Chromosome<G>[];
    protected _currentLeader: Chromosome<G>;
    protected _best: Chromosome<G>;

    constructor(opts: AlgorithmOptions<G>) {
        verifyOptions(opts);
        super({ objectMode: true });

        this._population = opts.population.slice();
        this._populationSize = this._population.length;
        this._stopCriteria = opts.stopCriteria ? opts.stopCriteria : () => false;
        this._fitnessFn = opts.fitnessFn;
        this._selector = opts.selector;
        this._crossover = opts.crossover;
        this._mutator = opts.mutator ? opts.mutator : (_chromosome, done) => done();
        this._lazyEval = opts.lazyEval;
        this._steadyState = opts.steadyState;

        this._generation = 0;
        this._memo = [this._population[0]];
        this._currentLeader = this._population[0];
        this._best = this._population[0];
    }

    _read(_size: number): void {
        //TODO: figure out what this is for
    }

    /**
     * Runs until the stop criteria is met, or for the given number of iterations.
     *
     * Failures are emitted as `error` events: without an `error` listener the
     * promise rejects, with one it resolves to `true` instead of a `RunInfo`.
     */
    run(iterations?: number): Bluebird<RunInfo<G>> {
        return runAsync(() => this.generator(), iterations).then(() => {
            const info: RunInfo<G> = {
                leaders: this._memo,
                solution: this._best as EvaluatedChromosome<G>
            };
            this.emit('end', info);
            return info;
        }).catch(e => this.emit('error', e) as unknown as RunInfo<G>);
    }

    *generator(): Generator<Bluebird<GenerationInfo<G>>, void, unknown> {
        this._generation = 0;
        this._currentLeader = this._population[0];
        this._best = this._population[0];
        this._memo = [this._population[0]];

        //This is to allow asynchronous generations in a synchronous pattern
        let lastPromise: Bluebird<unknown> = Bluebird.resolve();

        do {
            const generation: Bluebird<GenerationInfo<G>> = lastPromise.then(() => {
                return asyncPromises.filterPromise(this._population, (c, done) => {
                    //Filter out the evaluated chromosomes
                    done(null, this._lazyEval ? !c._evaluated : true);
                });
            }).then(unevaluated => {
                //Evaluate the rest
                return asyncPromises.eachPromise(unevaluated, (c, done) => {
                    this._fitnessFn(c, (e, fitness) => {
                        if (e) return done(e);
                        c._evaluated = true;
                        done(null, c._fitness = fitness);
                    });
                });
            }).then(() => {
                //Sort the population
                return asyncPromises.sortByPromise(
                    this._population as EvaluatedChromosome<G>[],
                    (c, done) => done(null, c._fitness)
                );
            }).then(sortedPopulation => {
                const leader = sortedPopulation[sortedPopulation.length - 1];
                this._currentLeader = leader;
                this._memo.push(leader);
                //On a tie the latest leader wins. The initial best has no fitness yet and is always replaced
                if (!(leader._fitness < this._best._fitness!))
                    this._best = leader;
                this._population = sortedPopulation;
                this.emit('evaluation', {
                    leader,
                    population: sortedPopulation
                });

                //Select new parents
                return asyncPromises.nextTickPromise(this._selector, sortedPopulation);
            }).tap(parents => {
                this.emit('selection', { parents });

                const nOffsprings = this._steadyState ? parents.length : this._populationSize - parents.length;
                //Perform crossover and mutation
                return asyncPromises.timesPromise<Chromosome<G>>(nOffsprings, (_i, done) => {
                    asyncPromises.nextTickPromise(this._crossover, parents).then(offspring => {
                        this.emit('crossover', { parents, offspring });
                        return asyncPromises.nextTickPromise(this._mutator, offspring)
                            .then(mutatedOffspring => mutatedOffspring ? mutatedOffspring : offspring);
                    }).then(offspring => done(null, offspring), done);
                }).then(offsprings => {
                    if (this._steadyState) {
                        //Remove the worst individuals from the population
                        this._population.splice(0, parents.length);
                        this._population = this._population.concat(offsprings);
                    } else
                        this._population = (parents as Chromosome<G>[]).concat(offsprings);
                });
            }).then(parents => {
                const event: GenerationInfo<G> = {
                    generation: this._generation++,
                    leader: this._currentLeader as EvaluatedChromosome<G>,
                    parents,
                    population: this._population
                };

                this.emit('generation', event);
                this.push(event);
                return event;
            });
            lastPromise = generation;
            yield generation;
        } while (!this._stopCriteria(this._currentLeader as EvaluatedChromosome<G>, this._population.slice()));
    }

    toString(): string {
        return `Leaders: ${JSON.stringify(this._memo, null, 2)}`;
    }
}

function runAsync<T>(
    generator: () => Generator<Bluebird<T>, void, unknown>,
    iterations?: number
): Bluebird<unknown> {
    let i = 0;

    function handle(gen: Generator<Bluebird<T>, void, unknown>, result: IteratorResult<Bluebird<T>, void>): Bluebird<unknown> {
        if (result.done || (iterations && i++ > iterations))
            return Bluebird.resolve<unknown>(result.value);

        return Bluebird.resolve(result.value).then(
            res => handle(gen, gen.next(res)),
            err => handle(gen, gen.throw(err))
        );
    }

    try {
        const gen = generator();
        return handle(gen, gen.next());
    } catch (ex) {
        return Bluebird.reject(ex);
    }
}
