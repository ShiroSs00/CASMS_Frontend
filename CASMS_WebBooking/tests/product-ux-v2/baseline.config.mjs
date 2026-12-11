import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, mergeConfig } from 'vite'
import base from '../../vite.config.ts'
export default defineConfig(env => mergeConfig(base(env), {
  plugins: [{name:'ux-v2-exact-dirty-baseline',enforce:'pre',load(id){
    const clean=id.split('?')[0].replaceAll('\\','/')
    const marker='/CASMS_WebBooking/'
    if(!clean.includes(marker))return
    const relative='CASMS_WebBooking/'+clean.split(marker).at(-1)
    const snapshot=path.resolve('../reports/product-ux-v2/baseline',relative)
    if(existsSync(snapshot))return readFileSync(snapshot,'utf8')
  }}],server:{port:5183,strictPort:true}
}))
