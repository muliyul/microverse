/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
import type {BenchmarkMessage} from './benchmark.worker';
import {engines, names, targets, type Engine, type Lane, type RaceMessage, type RaceOptions, type Target} from './engines';

type Result = {points: number, population: number} & Partial<Record<Engine, number>>;

/** From the readme, see `build.mjs`. */
declare const README_RESULTS: {machine: string, rows: Result[]};

const $ = <E extends Element = HTMLElement>(selector: string) => document.querySelector<E>(selector)!;

function create<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]) {
    let element = document.createElement(tag);
    element.className = className;
    element.append(...children);
    return element;
}

function key(engine: Engine) {
    let element = create('span', 'key');
    element.style.setProperty('--color', `var(--${engine})`);
    return element;
}

//The race

const lanes = engines.map(engine => {
    let canvas = create('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `The curve and the best polynomial of ${names[engine]}`);
    let generations = create('dd', '', '0');
    let error = create('dd', '', '–');
    let missing = create('p', 'missing', 'This browser has no WebGPU, or no GPU to use it with.');
    missing.hidden = true;
    let stats = create('dl', '',
        create('div', '', create('dt', '', 'Generations'), generations),
        create('div', '', create('dt', '', 'Error of the best'), error));
    $('#lanes').append(create('article', 'lane', create('h3', '', key(engine), names[engine]), canvas, stats, missing));
    return {engine, canvas, stats, generations, error, missing, state: undefined as Lane | undefined};
});

let target: Target = 'zigzag';

function draw({canvas, engine, state}: typeof lanes[number]) {
    let {clientWidth: width, clientHeight: height} = canvas;
    if (!width)
        return;
    let scale = devicePixelRatio;
    //Setting the size also clears it
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    let ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    let style = getComputedStyle(canvas);
    let color = (name: string) => style.getPropertyValue(`--${name}`);
    let toY = (y: number) => height / 2 - y * height / 3;

    let curve = (f: (x: number) => number) => {
        ctx.beginPath();
        for (let px = 0; px <= width; px += 2)
            //Far outside the canvas, lines may not be drawn right
            ctx.lineTo(px, Math.min(Math.max(toY(f(2 * px / width - 1)), -height), 2 * height));
        ctx.stroke();
    };
    let polynomial = (dna: number[]) => (x: number) => dna.reduceRight((y, gene) => y * x + gene, 0);

    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.lineWidth = 1;
    ctx.strokeStyle = color('grid');
    for (let y of [-1, 0, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, toY(y));
        ctx.lineTo(width, toY(y));
        ctx.stroke();
    }
    ctx.strokeStyle = color(engine);
    if (state) {
        ctx.globalAlpha = .2;
        for (let dna of state.others)
            curve(polynomial(dna));
        ctx.globalAlpha = 1;
        ctx.lineWidth = 2.5;
        curve(polynomial(state.leader));
    }
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = color('text');
    ctx.setLineDash([6, 4]);
    curve(targets[target]);
}

const drawAll = () => lanes.forEach(draw);

let racer: Worker | undefined;
let visible = true;
let waiting = false;

function nextFrame() {
    //Doesn't race where nobody can see it. Animation frames also stop in hidden tabs
    if (!visible) {
        waiting = true;
        return;
    }
    requestAnimationFrame(() => racer?.postMessage('next'));
}

function stopRace(status = '') {
    racer?.terminate();
    racer = undefined;
    waiting = false;
    $('#race-status').textContent = status;
}

const progress = $<HTMLProgressElement>('#race-progress');

/** Back to the start, with the selected curve. */
function resetRace() {
    stopRace();
    target = $<HTMLSelectElement>('[name=target]').value as Target;
    progress.value = 0;
    for (let lane of lanes) {
        lane.state = undefined;
        lane.generations.textContent = '0';
        lane.error.textContent = '–';
        draw(lane);
    }
}

function startRace() {
    resetRace();
    $('#race-status').textContent = 'Warming up…';
    let form = new FormData($<HTMLFormElement>('#race-options'));
    let options: RaceOptions = {
        target,
        points: Number(form.get('points')),
        population: Number(form.get('population')),
        order: form.get('order') as RaceOptions['order']
    };

    let worker = racer = new Worker('race.worker.js', {type: 'module'});
    worker.onerror = e => stopRace(`The race failed: ${e.message || 'could not start it'}`);
    worker.onmessage = ({data}: MessageEvent<RaceMessage>) => {
        if (worker !== racer)
            return;
        if ('error' in data)
            return stopRace(`The race failed: ${data.error}`);
        let {update} = data;
        progress.value = update.progress;
        for (let lane of lanes) {
            lane.state = update.lanes.find(({engine}) => engine === lane.engine);
            lane.missing.hidden = !!lane.state;
            lane.canvas.hidden = lane.stats.hidden = !lane.state;
            if (lane.state) {
                lane.generations.textContent = lane.state.generation.toLocaleString('en');
                lane.error.textContent = Number.isNaN(lane.state.error) ? '–' : lane.state.error.toFixed(4);
            }
            draw(lane);
        }
        if (update.done) {
            let [js, ...others] = update.lanes;
            stopRace(`Compared to JavaScript, ${others.map(({engine, generation}) =>
                `${names[engine]} evolved ${(generation / js.generation).toPrecision(2)}x the generations`).join(' and ')}.`);
        } else {
            let status = update.running ? `Running ${names[update.running]}…` : 'Racing…';
            //Screen readers announce every change
            if ($('#race-status').textContent !== status)
                $('#race-status').textContent = status;
            nextFrame();
        }
    };
    worker.postMessage(options);
}

$('#race-options').addEventListener('submit', e => {
    e.preventDefault();
    startRace();
});
$('#race-options').addEventListener('change', resetRace);

new IntersectionObserver(entries => {
    visible = entries[entries.length - 1].isIntersecting;
    if (visible && waiting) {
        waiting = false;
        nextFrame();
    }
}).observe($('#lanes'));
new ResizeObserver(drawAll).observe($('#lanes'));

//The benchmark

const formatTime = (ms: number | undefined) =>
    ms === undefined ? '–' : `${ms < 10 ? ms.toFixed(2) : ms < 100 ? ms.toFixed(1) : ms.toFixed(0)} ms`;
const formatSpeedup = (js: number | undefined, other: number | undefined) =>
    js === undefined || other === undefined ? '–' : `${(js / other).toPrecision(2)}x`;
const formatCount = (n: number) => n.toLocaleString('en');

const tooltip = $('#tooltip');

function showTooltip(result: Result, x: number, y: number) {
    tooltip.replaceChildren(...engines.map(engine =>
        create('div', '', key(engine), create('strong', '', formatTime(result[engine])), create('span', '', names[engine]))));
    tooltip.hidden = false;
    let {width, height} = tooltip.getBoundingClientRect();
    tooltip.style.left = `${Math.max(8, Math.min(x + 16, innerWidth - width - 8))}px`;
    tooltip.style.top = `${Math.max(8, Math.min(y + 16, innerHeight - height - 8))}px`;
}

function svg(tag: string, attributes: Record<string, string | number> = {}, text = '') {
    let element = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (let [name, value] of Object.entries(attributes))
        element.setAttribute(name, String(value));
    element.textContent = text;
    return element as SVGGraphicsElement;
}

let results = README_RESULTS.rows;

function renderChart() {
    let width = $('#chart').clientWidth - 32;
    if (width <= 0)
        return;
    let left = 64;
    let rowHeight = 28;
    let headingHeight = 36;
    let times = results.flatMap(result => engines.flatMap(engine => result[engine] ?? []));
    //Whole powers of 10
    let min = Math.floor(Math.log10(Math.min(...times)));
    let max = Math.ceil(Math.log10(Math.max(...times)));
    let toX = (ms: number) => left + (Math.log10(ms) - min) / Math.max(1, max - min) * (width - left - 24);

    let groups = [...new Set(results.map(result => result.points))];
    let height = groups.length * headingHeight + results.length * rowHeight;
    let chart = svg('svg', {height: height + 24, viewBox: `0 0 ${width} ${height + 24}`, role: 'group', 'aria-label': 'Time of a generation'});
    for (let power = min; power <= max; power++) {
        let x = toX(10 ** power);
        let label = 10 ** power >= 1000 ? `${10 ** power / 1000} s` : `${+(10 ** power).toPrecision(1)} ms`;
        chart.append(svg('line', {class: 'grid', x1: x, x2: x, y1: headingHeight, y2: height}),
            svg('text', {x, y: height + 18, 'text-anchor': 'middle'}, label));
    }
    let y = 0;
    for (let points of groups) {
        chart.append(svg('text', {class: 'heading', x: 0, y: y + 22}, `${formatCount(points)} points, population of`));
        y += headingHeight;
        for (let result of results.filter(r => r.points === points)) {
            let middle = y + rowHeight / 2;
            let present = engines.filter(engine => result[engine] !== undefined);
            let xs = present.map(engine => toX(result[engine]!));
            let row = svg('g', {
                class: 'row', tabindex: 0, role: 'img',
                'aria-label': `${formatCount(points)} points, population of ${formatCount(result.population)}: ${
                    present.map(engine => `${names[engine]} ${formatTime(result[engine])}`).join(', ')}`
            });
            row.append(svg('rect', {x: 0, y, width, height: rowHeight, rx: 4}),
                svg('text', {x: left - 12, y: middle + 4, 'text-anchor': 'end'}, formatCount(result.population)),
                svg('line', {class: 'range', x1: Math.min(...xs), x2: Math.max(...xs), y1: middle, y2: middle}),
                ...present.map((engine, i) => svg('circle', {cx: xs[i], cy: middle, r: 6, fill: `var(--${engine})`})));
            row.addEventListener('pointermove', e => showTooltip(result, e.clientX, e.clientY));
            row.addEventListener('pointerleave', () => { tooltip.hidden = true; });
            row.addEventListener('focus', () => {
                let box = row.getBoundingClientRect();
                showTooltip(result, box.left + left, box.bottom - 16);
            });
            row.addEventListener('blur', () => { tooltip.hidden = true; });
            chart.append(row);
            y += rowHeight;
        }
    }
    tooltip.hidden = true;
    $('#chart').replaceChildren(chart);
}

function showResults(rows: Result[], source: string) {
    results = rows;
    $('#benchmark-source').textContent = source;
    $('#rows').replaceChildren(...rows.map(({points, population, js, wasm, gpu}) => create('tr', '', ...[
        formatCount(points), formatCount(population), formatTime(js), formatTime(wasm), formatTime(gpu),
        formatSpeedup(js, wasm), formatSpeedup(js, gpu)
    ].map(text => create('td', '', text)))));
    renderChart();
}

function measureInWorker(points: number, population: number) {
    return new Promise<Extract<BenchmarkMessage, {row: unknown}>>((resolve, reject) => {
        let worker = new Worker('benchmark.worker.js', {type: 'module'});
        worker.onerror = e => {
            worker.terminate();
            reject(new Error(e.message || 'could not start it'));
        };
        worker.onmessage = ({data}: MessageEvent<BenchmarkMessage>) => {
            worker.terminate();
            'error' in data ? reject(new Error(data.error)) : resolve(data);
        };
        worker.postMessage({points, population});
    });
}

async function runBenchmark() {
    //They would slow each other down
    if (racer)
        stopRace('Stopped for the benchmark.');
    let controls = document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('button, select');
    let status = $('#benchmark-status');
    controls.forEach(control => { control.disabled = true; });
    try {
        let rows: Result[] = [];
        for (let {points, population} of README_RESULTS.rows) {
            status.textContent = `${rows.length + 1} of ${README_RESULTS.rows.length}: ${formatCount(points)} points, population of ${formatCount(population)}…`;
            let {row: {generation}, gpu} = await measureInWorker(points, population);
            rows.push({points, population, ...generation});
            showResults(rows, `Measured in this browser, ${gpu ? `GPU: ${gpu}` : 'without a GPU'}`);
        }
        status.textContent = 'Done.';
    } catch (err) {
        status.textContent = `The benchmark failed: ${(err as Error).message}`;
    } finally {
        controls.forEach(control => { control.disabled = false; });
    }
}

$('#benchmark-run').addEventListener('click', runBenchmark);
$('#legend').append(...engines.map(engine => create('li', '', key(engine), names[engine])));
new ResizeObserver(renderChart).observe($('#chart'));
showResults(README_RESULTS.rows, `Measured on ${README_RESULTS.machine}`);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawAll);
//Browsers may restore what was selected before
resetRace();
