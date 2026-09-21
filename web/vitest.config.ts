import { defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { playwright } from '@vitest/browser-playwright'

const tests = ['{src,tests}/**/*.{test,spec}.{js,ts}']
const components = [
  'tests/component/**/*.{test,spec}.{js,ts}',
  '{src,tests}/**/*.{browser,svelte}.{test,spec}.{js,ts}',
]

// Test compilation needs Svelte, but not production proxying, Tailwind, or the
// service-worker build stamp. Nothing here is imported by the shipping build.
export default defineConfig({
  // Separate browser transforms so concurrent local Chromium/WebKit commands
  // cannot invalidate each other's prebundled tester modules.
  cacheDir: process.env.SETU_TEST_WEBKIT === '1' ? 'node_modules/.vite/setu-webkit' : 'node_modules/.vite/setu-chromium',
  plugins: [svelte()],
  test: {
    maxWorkers: 2,
    setupFiles: ['./tests/setup.ts'],
    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,js,svelte}', 'public/service-worker.js'],
      exclude: ['src/**/*.d.ts', 'src/**/*.{test,spec}.{ts,js,mjs}'],
      reporter: ['text', 'json', 'json-summary', 'html'],
      reportsDirectory: './coverage',
      // Measured with every production module, including unimported files.
      thresholds: { statements: 52, lines: 52, functions: 50, branches: 40 },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: tests,
          exclude: [...components, 'tests/e2e/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'component',
          include: components,
          exclude: ['tests/e2e/**'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: process.env.SETU_TEST_WEBKIT === '1' ? 'webkit' : 'chromium' }],
          },
        },
      },
    ],
  },
})
