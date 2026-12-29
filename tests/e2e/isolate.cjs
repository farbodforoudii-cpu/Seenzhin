const pw=require('playwright');
for(const kind of [pw.chromium,pw.webkit,pw.firefox]){
 const launch=kind.launch.bind(kind);
 kind.launch=async(...args)=>{
  const b=await launch(...args),original=b.newContext.bind(b);
  b.newContext=async(...options)=>{
   const ctx=await original(...options);
   await ctx.route('**/*',r=>r.request().url().startsWith('http://localhost:8771/')?r.continue():r.abort());
   return ctx;
  };
  b.newPage=async(...options)=>{const ctx=await b.newContext(...options);return ctx.newPage();};
  return b;
 };
}
