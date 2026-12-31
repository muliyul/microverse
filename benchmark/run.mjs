//Compares scoring in JavaScript, in WebAssembly and on the GPU, in a browser because node has no WebGPU of its own
import {build} from 'esbuild';
import {cpus} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));

const {outputFiles: [{text: script}]} = await build({
    absWorkingDir: root,
    entryPoints: ['benchmark/formula-fitter.ts'],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'benchmark',
    plugins: [{
        name: 'published-bundle',
        setup: ({onResolve}) => onResolve({filter: /^\.\.\/src$/}, () => ({path: `${root}dist/browser.mjs`}))
    }]
});

//The headless shell that the tests use can't reach the GPU
const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'chrome', args: ['--enable-unsafe-webgpu']});
try {
    //A new page for each measurement, otherwise what the browser optimized for one of them slows down the next
    const inNewPage = async (fn, arg) => {
        const context = await browser.newContext();
        try {
            const page = await context.newPage();
            //WebGPU needs a secure context, localhost is one. Nothing is actually served there
            await page.route('**/*', route => route.fulfill({
                contentType: 'text/html',
                body: '<!DOCTYPE html>',
                //Timers are only precise in isolated pages
                headers: {'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp'}
            }));
            await page.goto('http://localhost/');
            await page.addScriptTag({content: script});
            return await page.evaluate(fn, arg);
        } finally {
            await context.close();
        }
    };

    const gpu = await inNewPage(async () => (await benchmark.getDevice()).name);
    console.log(`CPU: ${cpus()[0].model}, one thread\nGPU: ${gpu}\nBrowser: ${browser.version()}\n`);
    if (gpu.includes('swiftshader'))
        console.log('WARNING: this is a software GPU, the results say nothing about a real one\n');

    console.log('| Points | Population | Fitness JS | Fitness WASM | Fitness GPU | Generation JS | Generation WASM | Generation GPU | WASM speedup | GPU speedup |');
    console.log('|-------:|-----------:|-----------:|-------------:|------------:|--------------:|----------------:|---------------:|-------------:|------------:|');
    const ms = n => `${n.toFixed(2)} ms`;
    const speedup = (before, after) => `${(before / after).toPrecision(2)}x`;
    const errors = {wasm: 0, gpu: 0};
    for (const points of [20, 1000, 10000])
        for (const population of [100, 1000, 10000]) {
            const row = await inNewPage(async ([p, n]) => {
                const {device} = await benchmark.getDevice();
                return benchmark.measure(device, p, n);
            }, [points, population]);
            for (const name in errors)
                errors[name] = Math.max(errors[name], row.errors[name]);
            const {fitness, generation} = row;
            console.log(`| ${[
                points, population,
                ms(fitness.js), ms(fitness.wasm), ms(fitness.gpu),
                ms(generation.js), ms(generation.wasm), ms(generation.gpu),
                speedup(generation.js, generation.wasm), speedup(generation.js, generation.gpu)
            ].join(' | ')} |`);
        }
    console.log('\nThe speedups are of whole generations, compared to JavaScript');
    console.log(`Largest relative difference from a fitness in JavaScript: ${errors.wasm.toExponential(1)} in WebAssembly, ${errors.gpu.toExponential(1)} on the GPU`);
} finally {
    await browser.close();
}
