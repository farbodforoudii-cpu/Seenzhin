import assert from 'node:assert/strict';
import {mkdtemp,readFile,access,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
const base=await mkdtemp(join(tmpdir(),'sz-pack-'));
try{
 const out=join(base,'shop');
 execFileSync(process.execPath,['site/tools/package-storefront.mjs',out,'https://preview.invalid']);
 for(const path of ['site/index.html','site/data/catalog.json','site/data/site.json','js/sitebuild.js','js/model.js','site/js/live.js'])await access(join(out,path));
 for(const path of ['js/app.js','js/db.js','js/sync.js','supabase','tests','.github','site/tools'])await assert.rejects(access(join(out,path)));
 assert.match(await readFile(join(out,'robots.txt'),'utf8'),/Disallow: \/\n/);
 assert.doesNotMatch(await readFile(join(out,'site/sitemap.xml'),'utf8'),/farbodforoudii-cpu\.github\.io\/Seenzhin\/site\//);
 assert.throws(()=>execFileSync(process.execPath,['site/tools/package-storefront.mjs',out,'https://preview.invalid'],{stdio:'ignore'}));
}finally{await rm(base,{recursive:true,force:true});}
console.log('Public storefront packaging and exclusion checks passed');
