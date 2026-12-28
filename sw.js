'use strict';
const PREFIX='domingo-shell-'
const CACHE=PREFIX+'7b1c2d3e4f5a'
const ASSETS=["/app.js", "/didi-hero.jpg", "/icons/apple-touch-icon.png", "/icons/favicon.png", "/icons/icon-192.png", "/icons/icon-512.png", "/", "/lector/eng.traineddata", "/lector/tesseract-core-lstm.js", "/lector/tesseract-core-lstm.wasm", "/lector/tesseract.min.js", "/lector/worker.min.js", "/lectura.js", "/manifest.webmanifest", "/meta.png", "/paisaje.jpg", "/styles.css"]
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE)
  await cache.addAll(ASSETS.map(path=>new Request(path,{cache:'reload',credentials:'same-origin'})))
  await self.skipWaiting()
 })())
})
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const key of await caches.keys()){
   if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key)
  }
  await self.clients.claim()
 })())
})
self.addEventListener('fetch',event=>{
 const req=event.request,url=new URL(req.url)
 if(req.method!=='GET'||url.origin!==self.location.origin||req.headers.has('range'))return
 const path=url.pathname==='/index.html'?'/':url.pathname
 if(!ASSETS.includes(path))return
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE)
  const cached=await cache.match(path)
  if(cached)return cached
  const res=await fetch(req)
  if(res.ok&&res.type==='basic'&&!res.redirected)await cache.put(path,res.clone())
  return res
 })())
})
