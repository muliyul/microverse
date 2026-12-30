import {Algorithm, mulberry32, Operators, type FitnessOptions} from '../src';
let {Crossovers, Selectors} = Operators;

function derivative(poly: number[], n = 1) {
    for (let i = 0; i < n; i++)
        poly = poly.map((c, i) => c * i).slice(1);
    return poly;
}

/** The negative RMS of the polynomial with these coefficients. */
export function score(dna: number[], target: [number, number][]): number {
    let diffSum = target.map(p => p[0]).map(x => {
        return dna.reduce((prev, c, i) => {
            return prev + c * Math.pow(x, i);
        }, 0);
    }).map((fx, i) => {
        return Math.pow(fx - target[i][1], 2);
    }).reduce((s, n) => s + n, 0);

    let rms = Math.sqrt(1 / dna.length * diffSum);

    return -rms;
}

/** Scores on the CPU, unless given another way to do it (see `formula-fitter.gpu.ts`). */
export default function (
    target: [number, number][],
    random = mulberry32(),
    fitness: FitnessOptions<number> = {fitnessFn: dna => score(dna, target)}
) {
    let dnaLength = 5;
    let population: number[][] = [];

    for (let i = 0; i < 10; i++) {
        let dna: number[] = [];
        for (let j = 0; j < Math.ceil(random() * dnaLength); j++) {
            let coeff = random() > .5 ? 1 : -1 * Math.ceil(random() * 3);
            dna.push(coeff);
        }
        population.push(dna);
    }

    return new Algorithm({
        random,
        population,
        crossover: Crossovers.Uniform,
        selector: Selectors.Truncation(2),
        mutator: function (dna, random) {
            if (random() >= .1)
                return;
            let i = Math.floor(random() * dna.length);
            if (random() < .5)
                dna[i] += random() > .5 ? random() : -random();
            else if (random() < .5) {
                dna.push(random() > .5 ? 1 : -1)
            } else {
                dna.splice(i, 1);
            }
            return dna;
        },
        ...fitness,
        stopCriteria: function (leader) {
            return Math.abs(leader._fitness) <= .05;
        }
    });

};
