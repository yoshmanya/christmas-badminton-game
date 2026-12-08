import {requireRule,RuleError} from "./engine.mjs";
export function decoder(jpeg,PNG){
  return async bytes=>{
    try{
      let raster,mime;
      if(bytes[0]===255 && bytes[1]===216){
        mime="image/jpeg";raster=jpeg.decode(bytes,{useTArray:true,maxResolutionInMP:4,maxMemoryUsageInMB:48});
      }else{
        const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
        requireRule(bytes.length>24&&dv.getUint32(0)===0x89504e47&&dv.getUint32(4)===0x0d0a1a0a&&dv.getUint32(16)*dv.getUint32(20)<=4000000,"請選 JPEG 或 PNG，最多四百萬像素");
        mime="image/png";raster=PNG.sync.read(bytes);
      }
      const clean=new Uint8Array(jpeg.encode(raster,78).data);
      requireRule(clean.length<=1500000,"圖片過大");return {mime,clean};
    }catch{throw new RuleError("請選有效 JPEG 或 PNG，最多四百萬像素、1.5 MB");}
  };
}
