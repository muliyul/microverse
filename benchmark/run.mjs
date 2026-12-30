//Compares scoring on the CPU and on the GPU, in a browser because node has no WebGPU of its own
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
    const page = await browser.newPage();
    //WebGPU needs a secure context, localhost is one. Nothing is actually served there
    await page.route('**/*', route => route.fulfill({
        contentType: 'text/html',
        body: '<!DOCTYPE html>',
        //Timers are only precise in isolated pages
        headers: {'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp'}
    }));
    await page.goto('http://localhost/');
    await page.addScriptTag({content: script});

    const gpu = await page.evaluate(async () => {
        const {device, name} = await benchmark.getDevice();
        globalThis.device = device;
        return name;
    });
    console.log(`CPU: ${cpus()[0].model}, one thread\nGPU: ${gpu}\nBrowser: ${browser.version()}\n`);
    if (gpu.includes('swiftshader'))
        console.log('WARNING: this is a software GPU, the results say nothing about a real one\n');

    console.log('| Points | Population | Fitness CPU | Fitness GPU | Speedup | Generation CPU | Generation GPU | Speedup |');
    console.log('|-------:|-----------:|------------:|------------:|--------:|---------------:|---------------:|--------:|');
    const ms = n => `${n.toFixed(2)} ms`;
    const speedup = (cpu, gpu) => `${(cpu / gpu).toPrecision(2)}x`;
    let error = 0;
    for (const points of [20, 1000, 10000])
        for (const population of [100, 1000, 10000]) {
            const row = await page.evaluate(([p, n]) => benchmark.measure(device, p, n), [points, population]);
            error = Math.max(error, row.error);
            console.log(`| ${[
                points, population,
                ms(row.cpu), ms(row.gpu), speedup(row.cpu, row.gpu),
                ms(row.cpuGeneration), ms(row.gpuGeneration), speedup(row.cpuGeneration, row.gpuGeneration)
            ].join(' | ')} |`);
        }
    console.log(`\nLargest relative difference between a fitness on the CPU and on the GPU: ${error.toExponential(1)}`);
} finally {
    await browser.close();
}
