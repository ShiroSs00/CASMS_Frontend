import { registerHooks } from 'node:module'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import ts from 'typescript'
const root=path.resolve('src'),baseline=path.resolve('../reports/product-ux-v2/baseline/CASMS_WebAdmin/src')
registerHooks({load(url,context,next){
 if(url.startsWith('file:')&&/\.tsx?$/.test(url)){
  const relative=path.relative(root,fileURLToPath(url)),snapshot=path.join(baseline,relative)
  if(!relative.startsWith('..')&&existsSync(snapshot))return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(snapshot,'utf8').replaceAll('import.meta.env','({})'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText}
 }
 return next(url,context)
}})
