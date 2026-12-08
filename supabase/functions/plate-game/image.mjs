import {requireRule,RuleError} from "./engine.mjs";
const limits={gift:{pixels:3000000,dimension:1800,bytes:500000,qualities:[88,83,78,70,60,50]},
              proof:{pixels:5000000,dimension:3200,bytes:2000000,qualities:[96,94,92,89,85,80]}};
export function decoder(jpeg,PNG){
  return async (bytes,kind="proof")=>{
    try{
      let raster,mime;
      const p=limits[kind];
      if(bytes[0]===255 && bytes[1]===216){
        mime="image/jpeg";raster=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:p.pixels/1000000,maxMemoryUsageInMB:88});
      }else{
        const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
        requireRule(bytes.length>24&&dv.getUint32(0)===0x89504e47&&dv.getUint32(4)===0x0d0a1a0a&&dv.getUint32(16)*dv.getUint32(20)<=p.pixels,"圖片解析度過高");
        mime="image/png";raster=PNG.sync.read(bytes);
      }
      requireRule(Math.max(raster.width,raster.height)<=p.dimension,"圖片尺寸過大");
      for(const quality of p.qualities){
        const clean=new Uint8Array(jpeg.encode(raster,quality).data);
        if(clean.length<=p.bytes)return {mime,clean};
      }
      throw new RuleError("照片處理後仍過大");
    }catch{throw new RuleError(kind==="gift"?"禮物照需為有效 JPEG／PNG，且不超過 500 KB":"購買證明需為有效 JPEG／PNG，且不超過 2 MB");}
  };
}
