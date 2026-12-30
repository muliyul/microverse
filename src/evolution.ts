import { mulberry32 } from './random';
import type {
    AlgorithmEvents,
    AlgorithmOptions,
    Callback,
    Chromosome,
    EvaluatedChromosome,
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

/** Promise for the result of an operator, which rejects when it reports an error or throws. */
function call<R>(operator: (done: Callback<R>) => void): Promise<R> {
    return new Promise((resolve, reject) => {
        operator((error, result) => error ? reject(error) : resolve(result as R));
    });
}

/** Ascending. Chromosomes without a usable fitness are the worst. */
function byFitness(a: Chromosome, b: Chromosome): number {
    const [x, y] = [a, b].map(c => c._fitness == null || Number.isNaN(c._fitness) ? -Infinity : c._fitness);
    return x < y ? -1 : x > y ? 1 : 0;
}

/** Lets timers and I/O run between generations, promises alone would block them for the whole run. */
export const nextTurn = () => new Promise<void>(resolve => setImmediate(resolve));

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
    private readonly _leaders: Chromosome<G>[];
    private _population: Chromosome<G>[];
    private _best: Chromosome<G>;

    /** Expects valid options, `Algorithm` verifies them. */
    constructor(opts: AlgorithmOptions<G>, report: Report<G> = () => {}) {
        this._opts = opts;
        this._mutator = opts.mutator ? opts.mutator : (_chromosome, done) => done();
        this._random = opts.random ? opts.random : mulberry32();
        this._report = report;
        this._population = opts.population.slice();
        this._size = this._population.length;
        this._leaders = [this._population[0]];
        this._best = this._population[0];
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
        let generation = 0;
        let leader: EvaluatedChromosome<G>;
        do {
            await nextTurn();
            const info = await this._evolve(generation++);
            leader = info.leader;
            yield info;
        } while (!(stopCriteria && stopCriteria(leader, this._population.slice())));
    }

    private async _evolve(generation: number): Promise<GenerationInfo<G>> {
        const population = await this._evaluate();
        const leader = population[population.length - 1];
        this._leaders.push(leader);
        //On a tie the latest leader wins. The initial best has no fitness yet and is always replaced
        if (!(leader._fitness < this._best._fitness!))
            this._best = leader;
        this._population = population;
        this._report('evaluation', { leader, population });

        const parents = await call<EvaluatedChromosome<G>[]>(done => this._opts.selector(population, done, this._random));
        this._report('selection', { parents });

        const nOffsprings = this._opts.steadyState ? parents.length : this._size - parents.length;
        const offsprings = await Promise.all(Array.from({ length: nOffsprings }, () => this._reproduce(parents)));
        //Either replace the worst individuals, or everyone but the parents
        const survivors: Chromosome<G>[] = this._opts.steadyState ? population.slice(parents.length) : parents;
        this._population = survivors.concat(offsprings);

        const info: GenerationInfo<G> = { generation, leader, parents, population: this._population };
        this._report('generation', info);
        return info;
    }

    /** Sorted from the worst to the best. */
    private async _evaluate(): Promise<EvaluatedChromosome<G>[]> {
        const { fitnessFn, lazyEval } = this._opts;
        const unevaluated = this._population.filter(c => !lazyEval || !c._evaluated);
        await Promise.all(unevaluated.map(async c => {
            c._fitness = await call<number>(done => fitnessFn(c, done));
            c._evaluated = true;
        }));
        return (this._population as EvaluatedChromosome<G>[]).slice().sort(byFitness);
    }

    private async _reproduce(parents: EvaluatedChromosome<G>[]): Promise<Chromosome<G>> {
        const offspring = await call<G[]>(done => this._opts.crossover(parents, done, this._random));
        this._report('crossover', { parents, offspring });
        const mutated = await call<G[] | false | null>(done => this._mutator(offspring, done, this._random));
        return mutated ? mutated : offspring;
    }
}
