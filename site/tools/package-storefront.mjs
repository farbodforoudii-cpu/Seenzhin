// Build only the storefront for an already-approved static host; never copy ERP data or sync code.
// Example: node site/tools/package-storefront.mjs /tmp/storefront https://store.example.com
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const output=process.argv[2] && resolve(process.argv[2]);
const target=new URL(process.argv[3]||'https://preview.invalid');
if(!output || target.protocol!=='https:' || target.pathname!=='/' || target.search || target.hash || target.username || target.password)throw Error('Provide new output directory and HTTPS origin only');
const fromRoot=relative(root,output);
if(!fromRoot || (fromRoot!=='..' && !fromRoot.startsWith('../') && !isAbsolute(fromRoot)))throw Error('Output must be outside source checkout');
await mkdir(output); // fail rather than overwrite any existing folder
await mkdir(join(output,'site'));
for(const name of ['index.html','site.css','js','fonts','img','p','sitemap.xml']) await cp(join(root,'site',name),join(output,'site',name),{recursive:true,errorOnExist:true,force:false});
await mkdir(join(output,'site','data'));
for(const name of ['catalog.json','site.json']) await cp(join(root,'site','data',name),join(output,'site','data',name),{errorOnExist:true,force:false});
await mkdir(join(output,'js'));
for(const name of ['sitebuild.js','site.js','model.js','shopopts.js'])await cp(join(root,'js',name),join(output,'js',name),{errorOnExist:true,force:false});
const old='https://farbodforoudii-cpu.github.io/Seenzhin/site/';
const now=target.origin+'/site/';
for (const name of ['sitemap.xml',...(await readdir(join(output,'site','p'))).filter(n=>n.endsWith('.html')).map(n=>'p/'+n)]) {
 const path=join(output,'site',name);
 await writeFile(path,(await readFile(path,'utf8')).replaceAll(old,now));
}
await writeFile(join(output,'index.html'),'<!doctype html><html lang="fa"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=site/"><title>Seenzhin</title><a href="site/">سین‌ژین</a></html>');
await writeFile(join(output,'robots.txt'),target.hostname==='preview.invalid'?'User-agent: *\nDisallow: /\n':'User-agent: *\nAllow: /\nSitemap: '+now+'sitemap.xml\n');
console.log('Storefront package created; no deployment performed');
