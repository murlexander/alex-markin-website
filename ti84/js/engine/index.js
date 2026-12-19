export { createState, loadState } from './state.js'
export { evaluateLine, compileExpr, evalY } from './evaluate.js'
export { format, toFrac } from './format.js'
export * as numeric from './numeric.js'
export * as stats from './stats.js'
export * as distr from './distr.js'
export * as tvm from './tvm.js'

// Node 22 resolves `node --test js/engine/` to this entry point.
if (import.meta.main && typeof process !== 'undefined' && process.env.NODE_TEST_CONTEXT) {
  import('./test/classic.test.js')
  import('./test/commands.test.js')
  import('./test/numeric.test.js')
  import('./test/stats.test.js')
  import('./test/tvm.test.js')
}
