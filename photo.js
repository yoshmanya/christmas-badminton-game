/* Browser-only photo normalization. No original file is sent to the server. */
(() => {
  const accept="image/heic,image/heif,image/jpeg,image/png,image/webp,.heic,.heif,.jpg,.jpeg,.png,.webp";
  const originalLimit=30_000_000;
  const profiles={gift:{bytes:500_000,dim:1800,pixels:3_000_000,quality:[.92,.86,.8,.74,.68]},proof:{bytes:2_000_000,dim:3200,pixels:5_000_000,quality:[.98,.95,.92,.89,.86,.83]}};
  let heic;
  function converter(){
    if(window.HeicTo)return Promise.resolve(window.HeicTo);
    if(!heic)heic=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src="https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js";
      script.integrity="sha384-f0j56i/85T2+bZ9Y5sSaw7lvxHImEr3LuncAm2tNkfvJdhfcNBPj7ES//QWvXCYC";
      script.crossOrigin="anonymous";script.referrerPolicy="no-referrer";
      const fail=()=>{clearTimeout(timer);script.remove();heic=undefined;reject(Error("HEIC 轉檔元件未載入，請確認網路後重試"));};
      const timer=setTimeout(fail,20000);
      script.onload=()=>{if(typeof window.HeicTo!=="function")return fail();clearTimeout(timer);resolve(window.HeicTo);};
      script.onerror=fail;document.head.append(script);
    });
    return heic;
  }
  async function format(file){
    const b=new Uint8Array(await file.slice(0,64).arrayBuffer());
    const text=new TextDecoder("latin1").decode(b);
    if(b[0]===255&&b[1]===216)return "jpeg";
    if(b[0]===137&&text.slice(1,8)==="PNG\r\n\x1a\n")return "png";
    if(text.startsWith("RIFF")&&text.slice(8,12)==="WEBP")return "webp";
    if(text.slice(4,8)==="ftyp"&&/(heic|heix|hevc|hevx|heim|heis|mif1|msf1|hevm|hevs)/.test(text.slice(8))&&!/^(avif|avis)/.test(text.slice(8,12)))return "heif";
    throw Error("請選擇 HEIC、HEIF、JPEG、PNG 或 WebP 照片");
  }
  async function source(file){
    if(typeof createImageBitmap==="function"){
      try{const bitmap=await createImageBitmap(file,{imageOrientation:"from-image"});return {node:bitmap,w:bitmap.width,h:bitmap.height,close:()=>bitmap.close()};}catch{}
    }
    const url=URL.createObjectURL(file);
    try{
      const img=new Image();
      img.style.imageOrientation="from-image";
      await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=reject;img.src=url;});
      return {node:img,w:img.naturalWidth,h:img.naturalHeight,close:()=>URL.revokeObjectURL(url)};
    }catch{URL.revokeObjectURL(url);throw Error("手機無法讀取這張照片");}
  }
  function jpeg(canvas,quality){
    return new Promise((resolve,reject)=>canvas.toBlob(b=>b?.type==="image/jpeg"?resolve(b):reject(Error("照片轉檔失敗")),"image/jpeg",quality));
  }
  const cache=new WeakMap();
  async function process(file,kind){
    if(!file?.size)throw Error("請先選擇照片");
    if(file.size>originalLimit)throw Error("原始照片不可超過 30 MB");
    const type=await format(file), profile=profiles[kind];
    let image;
    try{image=await source(file);}catch(e){
      if(type!=="heif")throw e;
      const convert=await converter();
      let converted;
      try{converted=await convert({blob:file,type:"image/jpeg",quality:.99});}
      catch{throw Error("無法轉換這張 HEIC／HEIF 照片，請重新選取或直接拍照");}
      image=await source(converted);
    }
    const canvas=document.createElement("canvas");
    try{
      if(!image.w||!image.h)throw Error("無法讀取照片尺寸");
      let scale=Math.min(1,profile.dim/Math.max(image.w,image.h),Math.sqrt(profile.pixels/(image.w*image.h)));
      for(let pass=0;pass<9;pass++,scale*=.83){
        canvas.width=Math.max(1,Math.floor(image.w*scale));canvas.height=Math.max(1,Math.floor(image.h*scale));
        const ctx=canvas.getContext("2d",{alpha:false});if(!ctx)throw Error("手機無法處理這張照片");
        ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.imageSmoothingQuality="high";ctx.drawImage(image.node,0,0,canvas.width,canvas.height);
        for(const quality of profile.quality){
          const result=await jpeg(canvas,quality);
          if(result.size<=profile.bytes)return result;
        }
      }
      throw Error("這張照片無法壓到上傳限制內，請重新拍一張");
    }finally{image.close();canvas.width=canvas.height=1;}
  }
  function prepare(file,kind){
    if(!file)return process(file,kind);
    let jobs=cache.get(file);
    if(!jobs){jobs={};cache.set(file,jobs);}
    return jobs[kind]??=(process(file,kind).catch(e=>{delete jobs[kind];throw e;}));
  }
  async function base64(file,kind){
    const blob=await prepare(file,kind);
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(",")[1]);
      reader.onerror=()=>reject(Error("無法讀取處理後的照片"));
      reader.readAsDataURL(blob);
    });
  }
  async function crop(file,edges){
    const normalized=await prepare(file,"gift");
    if(!edges||!edges.some(x=>x>0))return normalized;
    if(edges.length!==4||edges.some(x=>!Number.isFinite(x)||x<0||x>92)||edges[0]+edges[2]>92||edges[1]+edges[3]>92)throw Error("裁切範圍不完整");
    const image=await source(normalized), canvas=document.createElement("canvas");
    const [left,top,right,bottom]=edges;
    try{
      const x=Math.round(image.w*left/100), y=Math.round(image.h*top/100);
      canvas.width=Math.round(image.w*(100-right)/100)-x;
      canvas.height=Math.round(image.h*(100-bottom)/100)-y;
      if(canvas.width<2||canvas.height<2)throw Error("請保留大一點的照片範圍");
      const ctx=canvas.getContext("2d",{alpha:false});
      ctx.drawImage(image.node,x,y,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
      const blob=await jpeg(canvas,.9);
      return blob.size<=profiles.gift.bytes?blob:await prepare(blob,"gift");
    }finally{image.close();canvas.width=canvas.height=1;}
  }
  window.PlatePhoto=Object.freeze({accept,prepare,base64,crop});
})();
