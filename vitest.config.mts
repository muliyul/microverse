import {fileURLToPath} from 'node:url';
import {playwright} from '@vitest/browser-playwright';
import {defineConfig} from 'vitest/config';

export default defineConfig({
    test: {
        projects: [
            {test: {name: 'node', include: ['test/**/*.test.ts']}},
            {
                //The same tests, against the bundle that is published for browsers
                resolve: {
                    alias: [
                        {find: /^\.\.\/src$/, replacement: fileURLToPath(new URL('dist/browser.mjs', import.meta.url))},
                        {find: /^\.\.\/src\/webgpu$/, replacement: fileURLToPath(new URL('dist/webgpu.mjs', import.meta.url))},
                        {find: /^\.\.\/src\/workers$/, replacement: fileURLToPath(new URL('dist/workers.mjs', import.meta.url))},
                        {find: /^stream$/, replacement: 'readable-stream'},
                        {find: /^buffer$/, replacement: 'buffer/'}
                    ]
                },
                test: {
                    name: 'browser',
                    include: ['test/**/*.test.ts'],
                    browser: {
                        enabled: true,
                        headless: true,
                        screenshotFailures: false,
                        //WebGPU on the CPU, so that it can be tested on machines without a GPU
                        provider: playwright({
                            launchOptions: {args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader']}
                        }),
                        instances: [{browser: 'chromium'}]
                    }
                }
            }
        ]
    }
});
