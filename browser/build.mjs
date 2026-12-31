//Bundles the library with a polyfill of node streams, so that it runs in browsers as is
import {build} from 'esbuild';
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const processShim = fileURLToPath(new URL('process.js', import.meta.url));

const root = fileURLToPath(new URL('..', import.meta.url));

const {metafile} = await build({
    absWorkingDir: root,
    metafile: true,
    entryPoints: ['src/browser.ts'],
    outfile: 'dist/browser.mjs',
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    alias: {stream: 'readable-stream'},
    plugins: [{
        name: 'process',
        setup: ({onResolve}) => onResolve({filter: /^process\/?$/}, () => ({path: processShim}))
    }],
    logLevel: 'info'
});

//Doesn't need any polyfills
await build({
    absWorkingDir: root,
    entryPoints: ['src/webgpu.ts'],
    outfile: 'dist/webgpu.mjs',
    minify: true,
    format: 'esm',
    target: 'es2020',
    logLevel: 'info'
});

//Browsers have a different kind of workers
await build({
    absWorkingDir: root,
    entryPoints: ['src/workers.ts'],
    outfile: 'dist/workers.mjs',
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    plugins: [{
        name: 'threads',
        setup: ({onResolve}) => onResolve({filter: /^\.\/threads$/}, () => ({path: `${root}src/threads.browser.ts`}))
    }],
    logLevel: 'info'
});

//The bundle contains the polyfills, so their licenses have to come with it
const packages = new Set(Object.keys(metafile.inputs).flatMap(path => path.match(/^node_modules\/(@[^/]+\/)?[^/]+/)?.[0] ?? []));
const licenses = [...packages].sort().map(path => {
    const file = readdirSync(root + path).find(name => /^licen[cs]e/i.test(name));
    if (!file)
        throw new Error(`No license found in ${path}`);
    return `${path.replace('node_modules/', '')}\n\n${readFileSync(`${root}${path}/${file}`, 'utf8').trim()}\n`;
});
writeFileSync(root + 'dist/browser.LICENSES.txt', licenses.join('\n' + '-'.repeat(80) + '\n\n'));
