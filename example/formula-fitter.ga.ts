import {Algorithm, mulberry32, Operators} from '../src';
let {Crossovers, Selectors} = Operators;

function derivative(poly: number[], n = 1) {
    for (let i = 0; i < n; i++)
        poly = poly.map((c, i) => c * i).slice(1);
    return poly;
}

export default function (target: [number, number][], random = mulberry32()) {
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
        selector: Selectors.Elitism(2),
        mutator: function (dna, done, random) {
            if (random() >= .1)
                return done();
            let i = Math.floor(random() * dna.length);
            if (random() < .5)
                dna[i] += random() > .5 ? random() : -random();
            else if (random() < .5) {
                dna.push(random() > .5 ? 1 : -1)
            } else {
                dna.splice(i, 1);
            }
            return done(null, dna);
        },
        fitnessFn: function (dna, done) {
            let diffSum = target.map(p => p[0]).map(x => {
                return dna.reduce((prev, c, i) => {
                    return prev + c * Math.pow(x, i);
                }, 0);
            }).map((fx, i) => {
                return Math.pow(fx - target[i][1], 2);
            }).reduce((s, n) => s + n, 0);

            let rms = Math.sqrt(1 / dna.length * diffSum);

            done(null, -rms);
        },
        stopCriteria: function (leader) {
            return Math.abs(leader._fitness) <= .05;
        }
    });

};
