// ESM view of the CommonJS site.config.js for the Vite/prestruct bundle.
// createRequire keeps the CJS loader in charge; Vite must not inline the file.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const site = require('./site.config.js')

export default site
