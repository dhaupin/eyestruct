// ESM face of the same surface. The implementation stays CommonJS because
// the pack campaign loads pack entries with require() and the engines floor
// (node >=18) cannot require(esm); this wrapper re-exports the CJS truth
// instead of duplicating it, so `import` and `require` cannot drift.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const api = require('./index.js')

export default api
export const {
  ADAPTER_CONTRACT,
  SCHEMA_CARRIER,
  version,
  FailError,
  reasonCodes,
  manifest,
  ledger,
  bundle,
  engine,
  serveDist,
  verbs,
  dispatch,
  ctxOf,
} = api
