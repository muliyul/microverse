import type { Chromosome, EvaluatedChromosome, FitnessBatchFn, FitnessOptions, FitnessStats } from './types';

type Scored = { _fitness?: number };

/** The fitness to compare by. A missing or `NaN` fitness is the worst. */
function score({ _fitness }: Scored): number {
    return _fitness == null || Number.isNaN(_fitness) ? -Infinity : _fitness;
}

/** Ascending, for sorting from the worst to the best. */
export function byFitness(a: Scored, b: Scored): number {
    const [x, y] = [score(a), score(b)];
    return x < y ? -1 : x > y ? 1 : 0;
}

async function evaluateBatch<G>(chromosomes: Chromosome<G>[], fitnessBatchFn: FitnessBatchFn<G>): Promise<void> {
    //The function gets its own array, it may reorder it
    const scores = await fitnessBatchFn(chromosomes.slice());
    if (!scores || scores.length !== chromosomes.length)
        throw new Error(`fitnessBatchFn must return a fitness for each of the ${chromosomes.length} chromosomes, `
            + `got ${scores ? scores.length : scores}`);
    chromosomes.forEach((c, i) => {
        c._fitness = scores[i];
        c._evaluated = true;
    });
}

/** Scores the population, and returns it sorted from the worst to the best. */
export async function evaluate<G>(
    population: Chromosome<G>[],
    { fitnessFn, fitnessBatchFn }: FitnessOptions<G>,
    lazyEval?: boolean
): Promise<EvaluatedChromosome<G>[]> {
    const pending = population.filter(c => !lazyEval || !c._evaluated);
    if (fitnessBatchFn) {
        if (pending.length)
            await evaluateBatch(pending, fitnessBatchFn);
    } else {
        await Promise.all(pending.map(async c => {
            c._fitness = await fitnessFn!(c);
            c._evaluated = true;
        }));
    }
    return (population as EvaluatedChromosome<G>[]).slice().sort(byFitness);
}

/** Expects a sorted population. A single infinite fitness would make every value useless, so only finite ones count. */
export function fitnessStats(population: Scored[]): FitnessStats {
    const scores = population.map(score).filter(Number.isFinite);
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    const fitnessMean = mean(scores);
    const fitnessVariance = mean(scores.map(s => (s - fitnessMean) ** 2));
    const middle = scores.length / 2;
    return {
        fitnessMean,
        //The two middle values, which are the same one when the length is odd
        fitnessMedian: mean([scores[Math.ceil(middle) - 1], scores[Math.floor(middle)]]),
        fitnessVariance,
        fitnessStdDev: Math.sqrt(fitnessVariance)
    };
}

/** A copy that keeps its current fitness, whatever happens to the original. */
export function snapshot<C extends Chromosome>(chromosome: C): C {
    return Object.assign(chromosome.slice(), chromosome);
}

/** A copy that has yet to be evaluated. */
export function unevaluated<G>(chromosome: Chromosome<G>): Chromosome<G> {
    const copy = snapshot(chromosome);
    delete copy._fitness;
    delete copy._evaluated;
    return copy;
}

/** Roulette needs non-negative weights, while fitness can be anywhere from -Infinity to Infinity. */
export function fitnessWeights(population: Scored[]): number[] {
    const scores = population.map(score);
    if (scores.includes(Infinity))
        return scores.map(s => s === Infinity ? 1 : 0);
    //Negative fitness is measured from the worst finite one, positive fitness is used as is
    const base = scores.reduce((min, s) => Number.isFinite(s) && s < min ? s : min, 0);
    return scores.map(s => Number.isFinite(s) ? s - base : 0);
}
