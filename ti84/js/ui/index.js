// Public entry point of the calculator UI.
export { mountCalculator, Calculator, createCalculator, registerApp, registerMenu } from './calculator.js'

// Node 22 resolves `node --test js/ui/` to this file, so it pulls in every test in ./test.
if (import.meta.main && typeof process !== 'undefined' && process.env.NODE_TEST_CONTEXT) {
  const { readdirSync } = await import('node:fs')
  for (const name of readdirSync(new URL('./test/', import.meta.url)).sort()) {
    if (name.endsWith('.test.js')) import('./test/' + name)
  }
}
