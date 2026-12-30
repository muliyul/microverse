/** Node-style callback. Call with no arguments to signal "no result". */
export type Callback<T> = (error?: any, result?: T) => void;

/** Returns a number from 0 (inclusive) to 1 (exclusive), like `Math.random`. */
export type Random = () => number;

/** An array of genes, annotated by the algorithm once it has been evaluated. */
export type Chromosome<G = any> = G[] & {
    _fitness?: number;
    _evaluated?: boolean;
};

export type EvaluatedChromosome<G = any> = Chromosome<G> & { _fitness: number };

export type FitnessFn<G = any> = (chromosome: Chromosome<G>, done: Callback<number>) => void;

export type Selector<G = any> = (
    population: EvaluatedChromosome<G>[],
    done: Callback<EvaluatedChromosome<G>[]>,
    random: Random
) => void;

export type Crossover<G = any> = (parents: EvaluatedChromosome<G>[], done: Callback<G[]>, random: Random) => void;

/** Pass a falsy result to leave the chromosome unchanged. */
export type Mutator<G = any> = (
    chromosome: Chromosome<G>,
    done: Callback<G[] | false | null>,
    random: Random
) => void;

/** Synchronous; return a truthy value to stop the algorithm. */
export type StopCriteria<G = any> = (leader: EvaluatedChromosome<G>, population: Chromosome<G>[]) => unknown;

export interface AlgorithmOptions<G = any> {
    /** Initial population, must contain more than 2 chromosomes. It is copied, not modified. */
    population: G[][];
    /** Lowest fitness is `-Infinity`, highest is `Infinity`. */
    fitnessFn: FitnessFn<G>;
    selector: Selector<G>;
    crossover: Crossover<G>;
    mutator?: Mutator<G>;
    stopCriteria?: StopCriteria<G>;
    /** Evaluate each solution only once. */
    lazyEval?: boolean;
    /** Replace only the worst individuals in each generation. */
    steadyState?: boolean;
    /**
     * Passed to the selector, crossover and mutator, `mulberry32()` by default.
     * Use `mulberry32(seed)` for reproducible runs.
     */
    random?: Random;
}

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
