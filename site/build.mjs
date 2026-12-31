//Builds the page of the benchmarks to site/dist, and serves it with --serve
import {context} from 'esbuild';
import {copyFileSync, mkdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The page shows the results in the readme until it has its own. */
function readmeResults() {
    const section = readFileSync(`${root}readme.md`, 'utf8').split('#### JavaScript, WebAssembly or the GPU\n')[1] ?? '';
    const machine = section.match(/\(([^()]*), one CPU thread\)/)?.[1];
    const rows = section.split('\n####')[0].split('\n').filter(line => /^\| \d/.test(line)).map(line => {
        const [points, population, , , , js, wasm, gpu] = line.split('|').slice(1).map(parseFloat);
        return {points, population, js, wasm, gpu};
    });
    if (!machine || !rows.length || rows.some(row => Object.values(row).some(Number.isNaN)))
        throw new Error('Could not find the results of the benchmark in the readme');
    return {machine, rows};
}

mkdirSync(`${root}site/dist`, {recursive: true});
for (const file of ['site/index.html', 'site/style.css', 'logo.png'])
    copyFileSync(root + file, `${root}site/dist/${file.split('/').pop()}`);

const ctx = await context({
    absWorkingDir: root,
    entryPoints: ['site/main.ts', 'site/race.worker.ts', 'site/benchmark.worker.ts'],
    outdir: 'site/dist',
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    define: {README_RESULTS: JSON.stringify(readmeResults())},
    plugins: [{
        name: 'published-bundle',
        setup: ({onResolve}) => onResolve({filter: /^\.\.\/src$/}, () => ({path: `${root}dist/browser.mjs`}))
    }],
    logLevel: 'info'
});
await ctx.rebuild();
if (process.argv.includes('--serve'))
    await ctx.serve({servedir: `${root}site/dist`});
else
    await ctx.dispose();
