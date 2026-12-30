/// <reference types="node" preserve="true" />
import { Readable } from 'stream';
import { Evolution, nextTurn } from './evolution';
import { unevaluated } from './fitness';
import { mulberry32 } from './random';
import type { AlgorithmEvents, AlgorithmOptions, FitnessOptions, GenerationInfo, RunInfo } from './types';

function verifyOptions(opts: AlgorithmOptions): void {
    if (!Array.isArray(opts.population)) {
        throw new Error('Population must be non-empty array');
    } else if (opts.population.length <= 2) {
        throw new Error('Population size must be greater than 2');
    }
    if (!opts.fitnessFn && !opts.fitnessBatchFn)
        throw new Error('An evaluation function must be provided!');
    if (opts.fitnessFn && opts.fitnessBatchFn)
        throw new Error('Provide either fitnessFn or fitnessBatchFn, not both');
    if (!opts.selector)
        throw new Error('A selector function must be provided!');
    if (!opts.crossover)
        throw new Error('A crossover function must be provided!');
    if (opts.elitism !== undefined && !(opts.elitism >= 0 && opts.elitism < 1))
        throw new Error('Elitism must be a fraction of the population, from 0 (inclusive) to 1 (exclusive)');
    if (typeof opts.steadyState === 'object' && opts.steadyState) {
        const { replace, survivors } = opts.steadyState;
        if (!(replace > 0 && replace < 1))
            throw new Error('steadyState.replace must be a fraction of the population, between 0 and 1 (both exclusive)');
        if (survivors !== undefined && typeof survivors !== 'function')
            throw new Error('steadyState.survivors must be a function that creates a selector, like Selectors.Roulette');
    }
}

/** Runs evolutions, and delivers their generations as events and as a stream. */
export class Algorithm<G = any> extends Readable {
    protected _opts: AlgorithmOptions<G>;
    /** The latest evolution, the next one carries on from its population */
    protected _evolution: Evolution<G>;
    protected _running = false;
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

        //Operators are called as methods of the algorithm
        const fitness: FitnessOptions<G> = opts.fitnessBatchFn
            ? { fitnessBatchFn: opts.fitnessBatchFn.bind(this) }
            : { fitnessFn: opts.fitnessFn!.bind(this) };
        const { fitnessFn, fitnessBatchFn, ...rest } = opts;
        this._opts = {
            ...rest,
            ...fitness,
            selector: opts.selector.bind(this),
            crossover: opts.crossover.bind(this),
            mutator: opts.mutator && opts.mutator.bind(this),
            stopCriteria: opts.stopCriteria && opts.stopCriteria.bind(this),
            random: opts.random ? opts.random : mulberry32()
        };
        //The caller's chromosomes are left alone, they might be used by another algorithm
        this._evolution = this._createEvolution(opts.population.map(c => unevaluated(c)));
    }

    protected _createEvolution(population: G[][]): Evolution<G> {
        return new Evolution<G>({ ...this._opts, population }, (event, info) => {
            this.emit(event, info);
            if (event === 'generation')
                this._deliver(info as GenerationInfo<G>);
        });
    }

    /** Starts over from the current population. */
    protected _startEvolution(): Evolution<G> {
        if (this._running)
            throw new Error('The algorithm is already running');
        return this._evolution = this._createEvolution(this._evolution.population);
    }

    protected _deliver(info: GenerationInfo<G>): void {
        //Without a reader nothing would ever leave the buffer
        if (!this._ended && !this._aborted && this._hasReader())
            this._full = !this.push(info);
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
     *
     * Running again carries on from the current population, but only once the previous run
     * is over. Until then the promise rejects, without an `error` event.
     */
    run(iterations?: number): Promise<RunInfo<G>> {
        let evolution: Evolution<G>;
        try {
            evolution = this._startEvolution();
        } catch (e) {
            return Promise.reject(e);
        }
        const result = this._iterate(evolution, iterations).then(() => {
            return this._finish(evolution.result);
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

    protected async _iterate(evolution: Evolution<G>, iterations = Infinity): Promise<void> {
        this._running = true;
        try {
            const generations = evolution.generations();
            for (let i = 0; i < iterations && !this._aborted; i++) {
                if ((await generations.next()).done)
                    return;
                await this._waitForReader();
            }
        } finally {
            this._running = false;
        }
    }

    /** Evolves a generation each time one is requested, starting from the current population. */
    async *generator(): AsyncGenerator<GenerationInfo<G>, void, unknown> {
        yield* this._startEvolution().generations();
    }

    toString(): string {
        return `Leaders: ${JSON.stringify(this._evolution.result.leaders, null, 2)}`;
    }
}
