// Reuse the already-installed browser test tool; never add it to product dependencies.
import { createRequire, registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
const requireTool = createRequire(new URL('../../../../../CASMS_WebAdmin/package.json', import.meta.url))
const playwright = new URL('./index.mjs', pathToFileURL(requireTool.resolve('@playwright/test'))).href
registerHooks({resolve(specifier,context,next){return specifier==='@playwright/test'?{url:playwright,shortCircuit:true}:next(specifier,context)}})
