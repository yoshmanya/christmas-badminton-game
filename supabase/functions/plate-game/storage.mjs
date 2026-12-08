export function supabaseStore(url,key){
  const headers={apikey:key,authorization:"Bearer "+key};
  async function rpc(name,params){
    const res=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify(params)});
    if(!res.ok)throw Error("資料庫未完成");return res.json();
  }
  return {
    read:code=>rpc("plate_read",{room_code:code}),
    commit:(code,expected,state)=>rpc("plate_commit",{room_code:code,expected,next_state:state}),
    async put(path,data,mime){
      const res=await fetch(url+"/storage/v1/object/plate-private/"+path,{method:"POST",headers:{...headers,"content-type":mime,"x-upsert":"true"},body:data});if(!res.ok)throw Error("上傳未完成");
    },
    async get(path){
      const res=await fetch(url+"/storage/v1/object/authenticated/plate-private/"+path,{headers});if(!res.ok)throw Error("讀取未完成");return new Uint8Array(await res.arrayBuffer());
    }
  };
}
