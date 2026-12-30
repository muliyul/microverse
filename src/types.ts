/** Operators return their result, or a promise for it. They fail by throwing or rejecting. */
export type MaybePromise<T> = T | PromiseLike<T>;

/** Returns a number from 0 (inclusive) to 1 (exclusive), like `Math.random`. */
export type Random = () => number;

/** An array of genes, annotated by the algorithm once it has been evaluated. */
export type Chromosome<G = any> = G[] & {
    _fitness?: number;
    _evaluated?: boolean;
};

export type EvaluatedChromosome<G = any> = Chromosome<G> & { _fitness: number };

export type FitnessFn<G = any> = (chromosome: Chromosome<G>) => MaybePromise<number>;

/** Scores many chromosomes at once, returns their fitness in the same order. */
export type FitnessBatchFn<G = any> = (chromosomes: Chromosome<G>[]) => MaybePromise<ArrayLike<number>>;

/** Exactly one of the two. Lowest fitness is `-Infinity`, highest is `Infinity`. */
export type FitnessOptions<G = any> = {
    /** Scores one chromosome. */
    fitnessFn: FitnessFn<G>;
    fitnessBatchFn?: undefined;
} | {
    fitnessFn?: undefined;
    /** Called once per generation with every chromosome that needs a score, for scoring on a GPU or in workers. */
    fitnessBatchFn: FitnessBatchFn<G>;
};

export type Selector<G = any> = (
    population: EvaluatedChromosome<G>[],
    random: Random
) => MaybePromise<EvaluatedChromosome<G>[]>;

export type Crossover<G = any> = (parents: EvaluatedChromosome<G>[], random: Random) => MaybePromise<G[]>;

/** Return the mutated chromosome, or nothing (or a falsy value) to keep the one that was passed in. */
export type Mutator<G = any> = (
    chromosome: Chromosome<G>,
    random: Random
) => MaybePromise<G[] | false | null | void>;

/** Describes the finite fitness values of an evaluated population. `NaN` when there are none. */
export interface FitnessStats {
    fitnessMean: number;
    fitnessMedian: number;
    fitnessVariance: number;
    fitnessStdDev: number;
}

/** The state of a run after a generation. The fitness is that of the population the leader was in. */
export interface RunState extends FitnessStats {
    /** Starts from 0 in each run, same as in the `generation` event. */
    generation: number;
    /** Milliseconds since the run started, including the time it waited for readers. */
    runDuration: number;
}

/**
 * Synchronous; return a truthy value to stop the algorithm.
 * The population is the next one, offspring in it have not been evaluated yet.
 */
export type StopCriteria<G = any> = (
    leader: EvaluatedChromosome<G>,
    population: Chromosome<G>[],
    state: RunState
) => unknown;

export interface SteadyStateOptions<G = any> {
    /**
     * The part of the population to replace with offspring in each generation, between 0 and 1 (both exclusive).
     * At least one chromosome is replaced, and at least one survives.
     */
    replace: number;
    /**
     * Creates the selector that picks who survives, such as `Selectors.Roulette`. `Selectors.Truncation` by default,
     * which replaces the worst. Chromosomes only survive once, so the selector is called again with the ones that
     * were not picked yet, until there are enough.
     */
    survivors?: (count: number) => Selector<G>;
}

export type AlgorithmOptions<G = any> = FitnessOptions<G> & {
    /** Initial population, must contain more than 2 chromosomes. It is copied, not modified. */
    population: G[][];
    selector: Selector<G>;
    crossover: Crossover<G>;
    mutator?: Mutator<G>;
    stopCriteria?: StopCriteria<G>;
    /** Evaluate each solution only once. */
    lazyEval?: boolean;
    /**
     * Replace only some of the population in each generation. With `true` these are the worst,
     * as many as there are parents.
     */
    steadyState?: boolean | SteadyStateOptions<G>;
    /**
     * The part of the population that always survives, whatever the selector does: from 0 (inclusive, the default)
     * to 1 (exclusive). `0.1` keeps the fittest 10%. Anything above 0 keeps at least the leader.
     */
    elitism?: number;
    /**
     * Passed to the selector, crossover and mutator, `mulberry32()` by default.
     * Use `mulberry32(seed)` for reproducible runs.
     */
    random?: Random;
};

export interface EvaluationInfo<G = any> {
    leader: EvaluatedChromosome<G>;
    population: EvaluatedChromosome<G>[];
}

export interface SelectionInfo<G = any> {
    parents: EvaluatedChromosome<G>[];
}

export interface CrossoverInfo<G = any> {
    parents: EvaluatedChromosome<G>[];
    offspring: Chromosome<G>;
}

export interface GenerationInfo<G = any> {
    generation: number;
    leader: EvaluatedChromosome<G>;
    parents: EvaluatedChromosome<G>[];
    /** The next population; offspring in it have not been evaluated yet. */
    population: Chromosome<G>[];
}

export interface RunInfo<G = any> {
    /** Copies of the initial chromosome and the leader of each generation, with the fitness it led with. */
    leaders: Chromosome<G>[];
    /** The leader with the highest fitness across all generations, one of `leaders`. */
    solution: EvaluatedChromosome<G>;
}

export interface AlgorithmEvents<G = any> {
    evaluation: EvaluationInfo<G>;
    selection: SelectionInfo<G>;
    crossover: CrossoverInfo<G>;
    generation: GenerationInfo<G>;
    end: RunInfo<G>;
}
