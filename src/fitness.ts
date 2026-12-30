import { call } from './call';
import type { Chromosome, EvaluatedChromosome, FitnessFn } from './types';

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

/** Scores the population, and returns it sorted from the worst to the best. */
export async function evaluate<G>(
    population: Chromosome<G>[],
    fitnessFn: FitnessFn<G>,
    lazyEval?: boolean
): Promise<EvaluatedChromosome<G>[]> {
    await Promise.all(population.filter(c => !lazyEval || !c._evaluated).map(async c => {
        c._fitness = await call<number>(done => fitnessFn(c, done));
        c._evaluated = true;
    }));
    return (population as EvaluatedChromosome<G>[]).slice().sort(byFitness);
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
