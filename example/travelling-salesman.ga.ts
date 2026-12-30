import {Algorithm, mulberry32, Operators, type FitnessOptions, type Random} from '../src';

export type City = [x: number, y: number];

function distance([x1, y1]: City, [x2, y2]: City): number {
    return Math.hypot(x1 - x2, y1 - y2);
}

/** The negative length of the round trip. A route is the indices of the cities, in the order of the visits. */
export function score(route: number[], cities: City[]): number {
    return -route.reduce((sum, city, i) => {
        return sum + distance(cities[city], cities[route[(i + 1) % route.length]]);
    }, 0);
}

/** The distances between every two cities, row by row. */
export function distances(cities: City[]): Float32Array {
    return Float32Array.from(cities.flatMap(a => cities.map(b => distance(a, b))));
}

/** Two cuts in the route, in order. */
function cuts(route: number[], random: Random): [number, number] {
    let a = Math.floor(random() * (route.length + 1));
    let b = Math.floor(random() * (route.length + 1));
    return [Math.min(a, b), Math.max(a, b)];
}

/** Finds a short round trip. Scores on the CPU, unless given another way (see `travelling-salesman.gpu.ts`). */
export default function (
    cities: City[],
    random = mulberry32(),
    fitness: FitnessOptions<number> = {fitnessFn: route => score(route, cities)}
) {
    let shuffled = () => {
        let route = cities.map((_, i) => i);
        for (let i = route.length - 1; i > 0; i--) {
            let j = Math.floor(random() * (i + 1));
            [route[i], route[j]] = [route[j], route[i]];
        }
        return route;
    };

    return new Algorithm<number>({
        random,
        population: Array.from({length: 200}, shuffled),
        selector: Operators.Selectors.Truncation(40),
        //Takes a part of one parent, and the other cities in the order of another. The crossovers
        //of the library mix genes by position, which would visit some cities twice and miss others
        crossover: function (parents, random) {
            let [p1, p2] = [random(), random()].map(r => parents[Math.floor(r * parents.length)]);
            let part = p1.slice(...cuts(p1, random));
            let taken = new Set(part);
            return part.concat(p2.filter(city => !taken.has(city)));
        },
        //Travels a part of the route in the opposite direction
        mutator: function (route, random) {
            let [start, end] = cuts(route, random);
            return [...route.slice(0, start), ...route.slice(start, end).reverse(), ...route.slice(end)];
        },
        ...fitness
    });
}
