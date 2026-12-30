import { byFitness, evaluate, fitnessStats, snapshot, unevaluated } from './fitness';
import { mulberry32 } from './random';
import type {
    AlgorithmEvents,
    AlgorithmOptions,
    Chromosome,
    EvaluatedChromosome,
    FitnessStats,
    GenerationInfo,
    Mutator,
    Random,
    RunInfo
} from './types';

/** Receives the events of an evolution as they happen, `end` is up to whoever runs it. */
export type Report<G = any> = <E extends Exclude<keyof AlgorithmEvents, 'end'>>(
    event: E,
    info: AlgorithmEvents<G>[E]
) => void;

/** Browsers don't have `setImmediate`, and throttle nested timers. Messages are not throttled. */
function messageImmediate(): (callback: () => void) => void {
    const { port1, port2 } = new MessageChannel();
    const callbacks: (() => void)[] = [];
    port1.onmessage = () => callbacks.shift()!();
    return callback => {
        callbacks.push(callback);
        port2.postMessage(null);
    };
}

const immediate = typeof setImmediate === 'function' ? setImmediate : messageImmediate();

/** Lets timers, I/O and rendering run between generations, promises alone would block them for the whole run. */
export const nextTurn = () => new Promise<void>(resolve => { immediate(resolve); });

/**
 * One run of the genetic algorithm, from a starting population until it stops.
 * Knows nothing about streams, and shares no state with other evolutions.
 */
export class Evolution<G = any> {
    private readonly _opts: AlgorithmOptions<G>;
    private readonly _mutator: Mutator<G>;
    private readonly _random: Random;
    private readonly _report: Report<G>;
    private readonly _size: number;
    /** How many of the fittest always survive */
    private readonly _nElites: number;
    private readonly _leaders: Chromosome<G>[];
    private _population: Chromosome<G>[];
    private _best: Chromosome<G>;
    /** Of the latest generation, only the stop criteria needs it */
    private _stats: FitnessStats | undefined;

    /** Expects valid options, `Algorithm` verifies them. */
    constructor(opts: AlgorithmOptions<G>, report: Report<G> = () => {}) {
        this._opts = opts;
        this._mutator = opts.mutator ? opts.mutator : () => null;
        this._random = opts.random ? opts.random : mulberry32();
        this._report = report;
        this._population = opts.population.slice();
        this._size = this._population.length;
        //Keep at least the leader, and leave room for at least one offspring
        this._nElites = opts.elitism
            ? Math.min(Math.max(Math.round(opts.elitism * this._size), 1), this._size - 1)
            : 0;
        this._best = snapshot(this._population[0]);
        this._leaders = [this._best];
    }

    /** The current population, from which another evolution can carry on. */
    get population(): Chromosome<G>[] {
        return this._population;
    }

    /** The result so far. */
    get result(): RunInfo<G> {
        return { leaders: this._leaders, solution: this._best as EvaluatedChromosome<G> };
    }

    /**
     * Evolves one generation at a time, until the stop criteria is met.
     * The criteria is only checked when another generation is requested.
     */
    async *generations(): AsyncGenerator<GenerationInfo<G>, void, unknown> {
        const { stopCriteria } = this._opts;
        const start = performance.now();
        for (let generation = 0; ; generation++) {
            await nextTurn();
            const info = await this._evolve(generation);
            //Whoever receives the info may change it
            const { leader } = info;
            yield info;
            if (stopCriteria && stopCriteria(leader, this._population.slice(), {
                generation,
                runDuration: performance.now() - start,
                ...this._stats!
            }))
                return;
        }
    }

    private async _evolve(generation: number): Promise<GenerationInfo<G>> {
        const population = await evaluate(this._population, this._opts, this._opts.lazyEval);
        const leader = population[population.length - 1];
        //The leader may survive and be evaluated again, the result keeps the fitness it led with
        const record = snapshot(leader);
        this._leaders.push(record);
        //On a tie the latest leader wins. The initial best was not evaluated by this evolution
        if (generation === 0 || byFitness(record, this._best) >= 0)
            this._best = record;
        this._population = population;
        if (this._opts.stopCriteria)
            this._stats = fitnessStats(population);
        this._report('evaluation', { leader, population });

        const parents = await this._opts.selector(population, this._random);
        this._report('selection', { parents });

        const survivors: Chromosome<G>[] = this._survivors(population, parents);
        const nOffsprings = this._size - survivors.length;
        const offsprings = await Promise.all(Array.from({ length: nOffsprings }, () => this._reproduce(parents)));
        this._population = survivors.concat(offsprings);

        const info: GenerationInfo<G> = { generation, leader, parents, population: this._population };
        this._report('generation', info);
        return info;
    }

    /** Everyone but the worst in a steady state, otherwise the parents. The elites survive either way. */
    private _survivors(
        population: EvaluatedChromosome<G>[],
        parents: EvaluatedChromosome<G>[]
    ): EvaluatedChromosome<G>[] {
        if (this._opts.steadyState)
            return population.slice(Math.min(parents.length, this._size - this._nElites));
        if (!this._nElites)
            return parents;
        const elites = population.slice(-this._nElites);
        const others = parents.filter(p => !elites.includes(p));
        return elites.concat(others.slice(0, this._size - elites.length));
    }

    private async _reproduce(parents: EvaluatedChromosome<G>[]): Promise<Chromosome<G>> {
        const crossed = await this._opts.crossover(parents, this._random);
        //Mutating a parent in place would change a chromosome that was already evaluated
        const offspring = (parents as G[][]).includes(crossed) ? unevaluated(crossed) : crossed;
        this._report('crossover', { parents, offspring });
        const mutated = await this._mutator(offspring, this._random);
        return mutated ? mutated : offspring;
    }
}
