import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, mergeConfig } from 'vite'
import base from '../../vite.config.ts'
export default defineConfig(env => mergeConfig(base(env), {
  plugins: [{name:'ux-v2-exact-dirty-baseline',enforce:'pre',load(id){
    const clean=id.split('?')[0].replaceAll('\\','/'),marker='/CASMS_WebAdmin/'
    if(!clean.includes(marker))return
    const snapshot=path.resolve('../reports/product-ux-v2/baseline','CASMS_WebAdmin/'+clean.split(marker).at(-1))
    if(existsSync(snapshot))return readFileSync(snapshot,'utf8')
  }}],server:{port:5184,strictPort:true}
}))
