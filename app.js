// Preview shell only. Live room joining will be enabled after Supabase setup.
const joinButton = document.getElementById("join-btn");
const roomInput = document.getElementById("room-code");
const hint = document.getElementById("entry-hint");

joinButton.addEventListener("click", () => {
  const code = roomInput.value.trim().toUpperCase();
  if (!code) {
    hint.textContent = "請先輸入遊戲代碼。";
    roomInput.focus();
    return;
  }
  hint.textContent = "遊戲代碼已填寫。正式加入功能將在資料庫與安全權限設定完成後啟用。";
});
roomInput.addEventListener("input", () => {
  roomInput.value = roomInput.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
});
