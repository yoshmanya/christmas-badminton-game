window.PLATE_API="https://ykrfipdvpfvnqyagpgew.supabase.co/functions/v1/plate-device-1211a";
const pair=new URLSearchParams(location.hash.slice(1));
const admission=pair.get("rehearsal");
if(/^[a-f0-9]{48}$/.test(admission??"")){
  sessionStorage.setItem("plateDeviceRehearsal",admission);
  const host=pair.get("host");
  if(/^[a-f0-9]{48}$/.test(host??""))sessionStorage.setItem("plateDeviceHost",host);
  history.replaceState(null,"",location.pathname+location.search);
}
window.PLATE_PUBLISHABLE_KEY=sessionStorage.getItem("plateDeviceRehearsal")||"locked-rehearsal";
