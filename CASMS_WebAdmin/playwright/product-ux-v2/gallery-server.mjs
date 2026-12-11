// Artifact-only local preview. Exact gallery references only; no directory serving or backend proxy.
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
const gallery=path.resolve('../reports/product-ux-v2/PRODUCT_UX_VISUAL_REVIEW.html'),source=await fs.readFile(gallery,'utf8'),assets=new Map(),urls=new Map()
const types={'.html':'text/html; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.json':'application/json; charset=utf-8','.md':'text/plain; charset=utf-8'}
let index=0
const html=source.replace(/(href|src)="([^":#]+)"/g,(_match,attribute,reference)=>{
 if(!urls.has(reference)){
  const file=path.resolve(path.dirname(gallery),reference),extension=path.extname(file)
  if(!types[extension])throw Error('Unsupported gallery artifact: '+extension)
  const url='/assets/'+index++ +extension;urls.set(reference,url);assets.set(url,file)
 }
 return attribute+'="'+urls.get(reference)+'"'
})
const server=http.createServer(async(request,response)=>{
 if(!['GET','HEAD'].includes(request.method)){response.writeHead(405);response.end();return}
 const url=new URL(request.url,'http://127.0.0.1:5186').pathname
 try{
  if(url==='/'||url==='/gallery.html'){response.writeHead(200,{'Content-Type':types['.html'],'Cache-Control':'no-store'});response.end(request.method==='HEAD'?'':html);return}
  const file=assets.get(url);if(!file){response.writeHead(404);response.end();return}
  response.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store'});response.end(request.method==='HEAD'?'':await fs.readFile(file))
 }catch{response.writeHead(500);response.end('Artifact unavailable')}
})
server.listen(5186,'127.0.0.1',()=>console.log(JSON.stringify({url:'http://127.0.0.1:5186/gallery.html',artifacts:assets.size,scope:'Exact referenced artifacts, loopback only'})))
process.on('SIGINT',()=>server.close(()=>process.exit(0)))
