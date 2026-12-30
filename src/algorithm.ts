/// <reference types="node" preserve="true" />
import { Readable } from 'stream';
import { promisify } from 'util';
import async = require('async');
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

type Iteratee<T, R> = (item: T, done: Callback<R>) => void;

const filter = promisify(async.filter as any) as <T>(items: T[], fn: Iteratee<T, boolean>) => Promise<T[]>;
const each = promisify(async.each as any) as <T>(items: T[], fn: Iteratee<T, unknown>) => Promise<void>;
const sortBy = promisify(async.sortBy as any) as <T>(items: T[], fn: Iteratee<T, number>) => Promise<T[]>;
const times = promisify(async.times as any) as <T>(n: number, fn: Iteratee<number, T>) => Promise<T[]>;
const nextTick = promisify(async.nextTick as any) as <A, R>(fn: Iteratee<A, R>, arg: A) => Promise<R>;

/** Lets timers and I/O run between generations, promises alone would block them for the whole run. */
const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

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
    /** The run info delivered with the stream's own `end` event */
    protected _result: RunInfo<G> | undefined;
    protected _ended = false;
    protected _aborted = false;
    protected _abortError: Error | null = null;
    /** Whether the stream buffer is full, in which case the run waits for the reader */
    protected _full = false;
    protected _onRead: () => void = () => {};
    protected _pipingBytes = false;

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
        this._full = false;
        this._onRead();
    }

    _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
        //Streams are also destroyed after a regular end, that doesn't abort anything
        if (!this._ended) {
            this._aborted = true;
            //Node aborts streams when breaking out of `for await`, that's a stop rather than a failure
            this._abortError = error && error.name === 'AbortError' ? null : error;
        }
        this._onRead();
        callback(error);
    }

    on<E extends keyof AlgorithmEvents>(event: E, listener: (info: AlgorithmEvents<G>[E]) => void): this;
    on(event: string | symbol, listener: (...args: any[]) => void): this;
    on(event: string | symbol, listener: (...args: any[]) => void): this {
        if (event === 'data' && this._pipingBytes) {
            const writeLine = (info: GenerationInfo<G>) => listener.call(this, JSON.stringify(info) + '\n');
            //Same as `once` does, this allows removing it by the original listener (when unpiping)
            writeLine.listener = listener;
            return super.on(event, writeLine);
        }
        return super.on(event, listener);
    }

    once<E extends keyof AlgorithmEvents>(event: E, listener: (info: AlgorithmEvents<G>[E]) => void): this;
    once(event: string | symbol, listener: (...args: any[]) => void): this;
    once(event: string | symbol, listener: (...args: any[]) => void): this {
        return super.once(event, listener);
    }

    emit(event: string | symbol, ...args: any[]): boolean {
        //The stream emits `end` by itself once everything was read
        if (event === 'end' && !args.length && this._result)
            return super.emit(event, this._result);
        return super.emit(event, ...args);
    }

    /** Object streams receive the generation events, other streams receive them as lines of JSON. */
    pipe<T extends NodeJS.WritableStream>(destination: T, options?: { end?: boolean }): T {
        const state = (destination as any)._writableState;
        this._pipingBytes = !(state && state.objectMode);
        try {
            return super.pipe(destination, options);
        } finally {
            this._pipingBytes = false;
        }
    }

    protected _hasReader(): boolean {
        return this.listenerCount('data') + this.listenerCount('readable') > 0;
    }

    /** Resolves when the reader (if there is one) can take another generation. */
    protected _waitForReader(): Promise<void> {
        return new Promise<void>(resolve => {
            const check = () => {
                if (this._full && !this._aborted && this._hasReader())
                    return;
                this._onRead = () => {};
                this.removeListener('removeListener', check);
                resolve();
            };
            this._onRead = check;
            this.on('removeListener', check);
            check();
        });
    }

    protected _finish(info: RunInfo<G>): RunInfo<G> | Promise<RunInfo<G>> {
        if (this._aborted) {
            //Settle after the stream has emitted its own `error` and `close` events
            return nextTurn().then(() => {
                if (this._abortError)
                    throw this._abortError;
                return info;
            });
        }
        if (this._ended) {
            //A stream can only end once, but the algorithm can run again
            this.emit('end', info);
            return info;
        }

        this._ended = true;
        this._result = info;
        if (this._hasReader()) {
            this.push(null);
            return info;
        }
        return new Promise<RunInfo<G>>(resolve => {
            this.once('end', () => resolve(info));
            this.once('close', () => resolve(info));
            this.push(null);
            //Nobody is reading, so the stream has to be drained for it to end
            this.resume();
        });
    }

    /**
     * Runs until the stop criteria is met, or for at most the given number of generations.
     *
     * The promise rejects when an operator fails. The failure is also emitted as an
     * `error` event if there is a listener for it. Destroying the algorithm stops the run
     * after the current generation.
     *
     * If the algorithm is being read as a stream, the run waits for slow readers.
     */
    run(iterations?: number): Promise<RunInfo<G>> {
        const result = this._iterate(iterations).then(() => {
            const info: RunInfo<G> = {
                leaders: this._memo,
                solution: this._best as EvaluatedChromosome<G>
            };
            return this._finish(info);
        }).catch((e): RunInfo<G> => {
            if (this.listenerCount('error') > 0) {
                //The listener knows about it, so ignoring the returned promise is fine
                result.catch(() => {});
                //The stream itself emits the error it was destroyed with
                if (e !== this._abortError)
                    this.emit('error', e);
            }
            throw e;
        });
        return result;
    }

    protected _iterate(iterations?: number): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            const gen = this.generator();
            let i = 0;

            //Not a chain of nested promises, which would keep growing for as long as the algorithm runs
            const next = (): void => {
                try {
                    if (this._aborted || i++ >= (iterations ?? Infinity))
                        return resolve();
                    const result = gen.next();
                    if (result.done)
                        return resolve();
                    result.value.then(() => this._waitForReader()).then(next, reject);
                } catch (e) {
                    reject(e);
                }
            };

            next();
        });
    }

    *generator(): Generator<Promise<GenerationInfo<G>>, void, unknown> {
        this._generation = 0;
        this._currentLeader = this._population[0];
        this._best = this._population[0];
        this._memo = [this._population[0]];

        //This is to allow asynchronous generations in a synchronous pattern
        let lastPromise: Promise<unknown> = Promise.resolve();

        do {
            const generation: Promise<GenerationInfo<G>> = lastPromise.then(nextTurn).then(() => {
                return filter(this._population, (c, done) => {
                    //Filter out the evaluated chromosomes
                    done(null, this._lazyEval ? !c._evaluated : true);
                });
            }).then(unevaluated => {
                //Evaluate the rest
                return each(unevaluated, (c, done) => {
                    this._fitnessFn(c, (e, fitness) => {
                        if (e) return done(e);
                        c._evaluated = true;
                        done(null, c._fitness = fitness);
                    });
                });
            }).then(() => {
                //Sort the population
                return sortBy(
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
                return nextTick(this._selector, sortedPopulation);
            }).then(parents => {
                this.emit('selection', { parents });

                const nOffsprings = this._steadyState ? parents.length : this._populationSize - parents.length;
                //Perform crossover and mutation
                return times<Chromosome<G>>(nOffsprings, (_i, done) => {
                    nextTick(this._crossover, parents).then(offspring => {
                        this.emit('crossover', { parents, offspring });
                        return nextTick(this._mutator, offspring)
                            .then(mutatedOffspring => mutatedOffspring ? mutatedOffspring : offspring);
                    }).then(offspring => done(null, offspring), done);
                }).then(offsprings => {
                    if (this._steadyState) {
                        //Remove the worst individuals from the population
                        this._population.splice(0, parents.length);
                        this._population = this._population.concat(offsprings);
                    } else
                        this._population = (parents as Chromosome<G>[]).concat(offsprings);
                    return parents;
                });
            }).then(parents => {
                const event: GenerationInfo<G> = {
                    generation: this._generation++,
                    leader: this._currentLeader as EvaluatedChromosome<G>,
                    parents,
                    population: this._population
                };

                this.emit('generation', event);
                //Without a reader nothing would ever leave the buffer
                if (!this._ended && !this._aborted && this._hasReader())
                    this._full = !this.push(event);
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
