const delay=ms=>new Promise(r=>setTimeout(r,ms));
module.exports=async function poll(check,timeout=10000){
 const until=Date.now()+timeout;
 do{const result=await check();if(result)return result;await delay(100);}while(Date.now()<until);
 throw Error('Timed out waiting for persisted test state');
};
