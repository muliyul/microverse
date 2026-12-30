import {Algorithm, mulberry32, type Random} from '../src';

const operators = {
    '+': (a: number, b: number) => a + b,
    '-': (a: number, b: number) => a - b,
    '*': (a: number, b: number) => a * b
};
type Operator = keyof typeof operators;

/**
 * A program is an expression tree, written in prefix notation: `x * (x + 1)` is `['*', 'x', '+', 'x', 1]`.
 * This way it is a flat array of genes, in which every subtree is a contiguous slice.
 */
export type Gene = Operator | 'x' | number;

const maxLength = 40;

function pick<T>(items: T[], random: Random): T {
    return items[Math.floor(random() * items.length)];
}

function isOperator(gene: Gene): gene is Operator {
    return typeof gene === 'string' && gene in operators;
}

function randomTree(depth: number, random: Random): Gene[] {
    if (depth > 0 && random() < .7) {
        let operator = pick(Object.keys(operators) as Operator[], random);
        return [operator, ...randomTree(depth - 1, random), ...randomTree(depth - 1, random)];
    }
    //A leaf is either the variable or a constant from -5 to 5
    return [random() < .6 ? 'x' : Math.floor(random() * 11) - 5];
}

/** Where the subtree that starts at the given gene ends (exclusive). */
function subtreeEnd(program: Gene[], start: number): number {
    let end = start;
    //Every operator needs two more subtrees, every leaf completes one
    for (let missing = 1; missing > 0; end++)
        missing += isOperator(program[end]) ? 1 : -1;
    return end;
}

/** Replaces a random subtree, unless the program becomes too long. */
function replaceSubtree(program: Gene[], replacement: Gene[], random: Random): Gene[] {
    let start = Math.floor(random() * program.length);
    let result = [...program.slice(0, start), ...replacement, ...program.slice(subtreeEnd(program, start))];
    return result.length <= maxLength ? result : program;
}

/**
 * Each parent is the best of 3 random programs, and the best program is always a parent.
 * Compared to elitism this keeps weaker programs around, so the search is less likely to get stuck.
 */
function tournament(nParents: number) {
    return function <T>(population: T[], random: Random): T[] {
        let parents = new Set([population[population.length - 1]]);
        while (parents.size < nParents) {
            //The population is sorted from the worst to the best, so the highest index wins
            let contestants = [random(), random(), random()];
            parents.add(population[Math.floor(Math.max(...contestants) * population.length)]);
        }
        return [...parents];
    };
}

/** Folds the tree from the leaves up. */
function fold<T>(program: Gene[], leaf: (gene: 'x' | number) => T, node: (operator: Operator, a: T, b: T) => T): T {
    let stack: T[] = [];
    //Going backwards, the operands of an operator are always ready before it
    for (let i = program.length - 1; i >= 0; i--) {
        let gene = program[i];
        stack.push(isOperator(gene) ? node(gene, stack.pop()!, stack.pop()!) : leaf(gene));
    }
    return stack[0];
}

export function evaluate(program: Gene[], x: number): number {
    return fold(program, gene => gene === 'x' ? x : gene, (operator, a, b) => operators[operator](a, b));
}

export function toFormula(program: Gene[]): string {
    return fold(program, String, (operator, a, b) => `(${a} ${operator} ${b})`);
}

/** Evolves a program that computes y from x, given examples of [x, y]. */
export default function (target: [number, number][], random = mulberry32()) {
    let population: Gene[][] = [];
    for (let i = 0; i < 300; i++)
        population.push(randomTree(4, random));

    let rms = (program: Gene[]) => {
        let sum = target.reduce((sum, [x, y]) => sum + Math.pow(evaluate(program, x) - y, 2), 0);
        return Math.sqrt(sum / target.length);
    };

    return new Algorithm<Gene>({
        random,
        population,
        lazyEval: true,
        selector: tournament(60),
        //Swap a random subtree of one parent with a random subtree of another
        crossover: function (parents, random) {
            let donor = pick(parents, random);
            let start = Math.floor(random() * donor.length);
            return replaceSubtree(pick(parents, random), donor.slice(start, subtreeEnd(donor, start)), random);
        },
        //Grow a new subtree in place of a random one
        mutator: function (program, random) {
            if (random() < .2)
                return replaceSubtree(program, randomTree(2, random), random);
        },
        //Among equally accurate programs, prefer the shorter one
        fitnessFn: program => -rms(program) - program.length * .001,
        stopCriteria: leader => rms(leader) < .001
    });
};
