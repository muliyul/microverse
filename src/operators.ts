import type { Callback } from './types';

type Scored = { _fitness: number };

function pickRandom<T>(items: T[]): T {
    return items[Math.floor(Math.random() * items.length)];
}

//Selectors may return the same parent more than once, in which case there might not be a distinct second parent
function pickParents<P>(parents: P[]): [P, P] {
    let p1 = pickRandom(parents);
    let others = parents.filter(p => p !== p1);
    return [p1, others.length ? pickRandom(others) : p1];
}

function pickWeighted<T>(items: T[], weights: number[]): T {
    let total = weights.reduce((sum, w) => sum + w, 0);
    //Nothing to tell the items apart
    if (!(total > 0))
        return pickRandom(items);
    let r = Math.random() * total;
    let sum = 0;
    return items[weights.findIndex(w => (sum += w) > r)];
}

function spin<T>(population: T[], weights: number[], nParents: number): T[] {
    let parents: T[] = [];
    for (let i = 0; i < nParents; i++)
        parents.push(pickWeighted(population, weights));
    return parents;
}

//Roulette needs non-negative weights, while fitness can be anywhere from -Infinity to Infinity
function fitnessWeights(fitnesses: number[]): number[] {
    if (fitnesses.includes(Infinity))
        return fitnesses.map(f => f === Infinity ? 1 : 0);
    //Negative fitness is measured from the worst finite one, positive fitness is used as is
    let base = fitnesses.reduce((min, f) => Number.isFinite(f) && f < min ? f : min, 0);
    return fitnesses.map(f => Number.isFinite(f) ? f - base : 0);
}

const selectors = {
    Elitism: function (nParents: number) {
        return <T>(population: T[], done: Callback<T[]>): void => {
            done(null, population.slice(-nParents));
        }
    },
    Roulette: function (nParents: number) {
        return function <T extends Scored>(population: T[], done: Callback<T[]>): void {
            done(null, spin(population, fitnessWeights(population.map(c => c._fitness)), nParents));
        }
    },
    Rank: function (nParents: number) {
        return function <T extends Scored>(population: T[], done: Callback<T[]>): void {
            //The population is sorted by fitness, so the position is the rank
            done(null, spin(population, population.map((_, i) => i + 1), nParents));
        };
    }
};

const crossovers = {
    SinglePoint: function <G>(parents: G[][], done: Callback<G[]>): void {
        try {
            //Select 2 distinct parents at random
            let [p1, p2] = pickParents(parents);
            //Only cut where both parents have genes
            let dnaLength = Math.min(p1.length, p2.length);
            let singlePoint = Math.floor(Math.random() * dnaLength);
            let dna = p1.slice(0, singlePoint).concat(p2.slice(singlePoint));
            done(null, dna)
        } catch (e) {
            done(e);
        }
    },
    DoublePoint: function <G>(parents: G[][], done: Callback<G[]>): void {
        try {
            //Select 2 distinct parents at random
            let [p1, p2] = pickParents(parents);
            //Only cut where both parents have genes
            let dnaLength = Math.min(p1.length, p2.length);
            let firstPoint = Math.floor(Math.random() * Math.max(0, dnaLength - 2));
            let secondPoint = firstPoint + Math.floor(Math.random() * (dnaLength - firstPoint + 1));
            let dna = p1.slice(0, firstPoint).concat(p2.slice(firstPoint, secondPoint), p1.slice(secondPoint));
            done(null, dna)
        } catch (e) {
            done(e);
        }
    },
    Uniform: function <G>(parents: G[][], done: Callback<G[]>): void {
        try {
            let dnaLength = parents[0].length;
            let dna: G[] = [];
            for (let i = 0; i < dnaLength; i++) {
                //Shorter parents have no gene to offer at this position
                dna.push(pickRandom(parents.filter(p => i < p.length))[i]);
            }
            done(null, dna)
        } catch (e) {
            done(e)
        }
    },
    Arithmetic: function (parents: number[][], done: Callback<number[]>): void {
        try {
            //Select 2 distinct parents at random
            let [p1, p2] = pickParents(parents);

            let dna = p1.map((x, i) => {
                return p2[i] ? x + p2[i] : x;
            });

            done(null, dna);
        } catch (e) {
            done(e);
        }
    },
    Variable: function <G>(parents: G[][], done: Callback<G[]>): void {
        try {
            //Anywhere from a single gene to almost twice the length, averaging the original length
            let maxLength = Math.max(0, 2 * parents[0].length - 1);
            let dnaLength = maxLength && 1 + Math.floor(Math.random() * maxLength);
            let donors = parents.filter(p => p.length);
            let dna: G[] = [];
            for (let i = 0; i < dnaLength; i++) {
                let donor = pickRandom(donors);
                //Start over from the first gene when the donor runs out
                dna.push(donor[i % donor.length]);
            }
            done(null, dna);
        } catch (e) {
            done(e);
        }
    }
};

export const Operators = {
    Selectors: selectors,
    Crossovers: crossovers
};
