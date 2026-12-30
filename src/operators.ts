import { fitnessWeights } from './fitness';
import { mulberry32 } from './random';
import type { Random } from './types';

//Used when an operator is called without a generator, the algorithm always provides one
const defaultRandom = mulberry32();

type Scored = { _fitness: number };

/** Selects the fittest chromosomes. */
function truncation(nParents: number) {
    return async <T>(population: T[]): Promise<T[]> => {
        return population.slice(-nParents);
    }
}

function pickRandom<T>(items: T[], random: Random): T {
    return items[Math.floor(random() * items.length)];
}

//Selectors may return the same parent more than once, in which case there might not be a distinct second parent
function pickParents<P>(parents: P[], random: Random): [P, P] {
    let p1 = pickRandom(parents, random);
    let others = parents.filter(p => p !== p1);
    return [p1, others.length ? pickRandom(others, random) : p1];
}

/** Picks with a chance proportional to the weight, the same item may be picked more than once. */
function spin<T>(population: T[], weights: number[], nParents: number, random: Random): T[] {
    let total = 0;
    //Where the share of each item ends, ascending
    let ends = weights.map(w => total += w);
    return Array.from({ length: nParents }, () => {
        //Nothing to tell the items apart
        if (!(total > 0))
            return pickRandom(population, random);
        let r = random() * total;
        //Binary search for the first share that ends after r
        let low = 0;
        let high = ends.length - 1;
        while (low < high) {
            let middle = (low + high) >> 1;
            if (ends[middle] > r)
                high = middle;
            else
                low = middle + 1;
        }
        return population[low];
    });
}

/** Spins once, with evenly spaced pointers instead of a single one. */
function spinEvenly<T>(population: T[], weights: number[], nParents: number, random: Random): T[] {
    let total = weights.reduce((sum, w) => sum + w, 0);
    //Nothing to tell the chromosomes apart
    if (!(total > 0))
        return spinEvenly(population, population.map(() => 1), nParents, random);
    let offset = random();
    let parents: T[] = [];
    let i = 0;
    let sum = weights[0];
    for (let n = 0; n < nParents; n++) {
        let pointer = (n + offset) / nParents * total;
        //Rounding errors must not push the last pointer off the wheel
        while (sum <= pointer && i < population.length - 1)
            sum += weights[++i];
        parents.push(population[i]);
    }
    return parents;
}

const selectors = {
    Truncation: truncation,
    /** @deprecated Renamed to `Truncation`. To keep the fittest whatever the selector does, use the `elitism` option. */
    Elitism: truncation,
    Roulette: function (nParents: number) {
        return async function <T extends Scored>(population: T[], random: Random = defaultRandom): Promise<T[]> {
            return spin(population, fitnessWeights(population), nParents, random);
        }
    },
    Rank: function (nParents: number) {
        return async function <T extends Scored>(population: T[], random: Random = defaultRandom): Promise<T[]> {
            //The population is sorted by fitness, so the position is the rank
            return spin(population, population.map((_, i) => i + 1), nParents, random);
        };
    },
    /** Each parent is the fittest of `size` chromosomes picked at random. A larger size favors fitter chromosomes. */
    Tournament: function (nParents: number, size: number = 2) {
        if (!Number.isInteger(size) || size < 1)
            throw new Error('Tournament size must be a positive integer');
        return async function <T>(population: T[], random: Random = defaultRandom): Promise<T[]> {
            return Array.from({ length: nParents }, () => {
                //The population is sorted by fitness, so the highest position wins
                let winner = 0;
                for (let i = 0; i < size; i++)
                    winner = Math.max(winner, Math.floor(random() * population.length));
                return population[winner];
            });
        };
    },
    /** Ignores the fitness, every chromosome is as likely to be selected. */
    UniformRandom: function (nParents: number) {
        return async function <T>(population: T[], random: Random = defaultRandom): Promise<T[]> {
            return Array.from({ length: nParents }, () => pickRandom(population, random));
        };
    },
    /** Like Roulette, but the number of times each chromosome is selected stays close to its share of the fitness. */
    StochasticUniversal: function (nParents: number) {
        return async function <T extends Scored>(population: T[], random: Random = defaultRandom): Promise<T[]> {
            return spinEvenly(population, fitnessWeights(population), nParents, random);
        };
    }
};

const crossovers = {
    SinglePoint: async function <G>(parents: G[][], random: Random = defaultRandom): Promise<G[]> {
        //Select 2 distinct parents at random
        let [p1, p2] = pickParents(parents, random);
        //Only cut where both parents have genes
        let dnaLength = Math.min(p1.length, p2.length);
        let singlePoint = Math.floor(random() * dnaLength);
        return p1.slice(0, singlePoint).concat(p2.slice(singlePoint));
    },
    DoublePoint: async function <G>(parents: G[][], random: Random = defaultRandom): Promise<G[]> {
        //Select 2 distinct parents at random
        let [p1, p2] = pickParents(parents, random);
        //Only cut where both parents have genes
        let dnaLength = Math.min(p1.length, p2.length);
        let firstPoint = Math.floor(random() * Math.max(0, dnaLength - 2));
        let secondPoint = firstPoint + Math.floor(random() * (dnaLength - firstPoint + 1));
        return p1.slice(0, firstPoint).concat(p2.slice(firstPoint, secondPoint), p1.slice(secondPoint));
    },
    Uniform: async function <G>(parents: G[][], random: Random = defaultRandom): Promise<G[]> {
        let dnaLength = parents[0].length;
        let dna: G[] = [];
        for (let i = 0; i < dnaLength; i++) {
            //Shorter parents have no gene to offer at this position
            dna.push(pickRandom(parents.filter(p => i < p.length), random)[i]);
        }
        return dna;
    },
    Arithmetic: async function (parents: number[][], random: Random = defaultRandom): Promise<number[]> {
        //Select 2 distinct parents at random
        let [p1, p2] = pickParents(parents, random);

        let dna = p1.map((x, i) => {
            return p2[i] ? x + p2[i] : x;
        });

        return dna;
    },
    Variable: async function <G>(parents: G[][], random: Random = defaultRandom): Promise<G[]> {
        //Anywhere from a single gene to almost twice the length, averaging the original length
        let maxLength = Math.max(0, 2 * parents[0].length - 1);
        let dnaLength = maxLength && 1 + Math.floor(random() * maxLength);
        let donors = parents.filter(p => p.length);
        let dna: G[] = [];
        for (let i = 0; i < dnaLength; i++) {
            let donor = pickRandom(donors, random);
            //Start over from the first gene when the donor runs out
            dna.push(donor[i % donor.length]);
        }
        return dna;
    }
};

export const Operators = {
    Selectors: selectors,
    Crossovers: crossovers
};
