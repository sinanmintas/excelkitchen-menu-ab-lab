// Private lab instrumentation only. No production tracking code is changed.
export function installSdkCounter(){
  window.__ekLabSdkScripts=()=>{
    const counts={gtm:0,gtag:0,gtm_auxiliary:0,gtag_auxiliary:0};
    for(const script of document.scripts){
      let url;try{url=new URL(script.src);}catch{continue;}
      if(!['www.googletagmanager.com','googletagmanager.com'].includes(url.hostname))continue;
      const key=url.pathname==='/gtm.js'?'gtm':url.pathname==='/gtag/js'?'gtag':null;
      if(key)counts[key+(url.searchParams.get('is_td')==='1'?'_auxiliary':'')]++;
    }
    return counts;
  };
}
