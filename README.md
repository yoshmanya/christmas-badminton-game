# 聖誕猜猜誰是盤子王｜網站起始專案

這是第一階段的網站外觀起始版，尚未連接 Supabase，也尚未啟用多人即時遊戲。請先不要把這個預覽版當成正式遊戲連結分享。

## 專案內容
- `index.html`：入口頁
- `styles.css`：聖誕羽球視覺樣式
- `app.js`：入口表單的預覽互動

## 下一階段
1. 建立 Supabase 資料表與安全政策（RLS）。
2. 以伺服器端 Edge Functions 處理猜價結算、價格揭曉、得獎資格與剪刀石頭布。
3. 將前端連接 Supabase Realtime。
4. 設定 GitHub Pages 部署。
5. 實際測試玩家端與主持人端的權限隔離後，才產生正式 QR Code。

## 重要安全原則
- 不可把 Supabase `service_role` key 放進前端或 GitHub。
- GitHub Pages 是公開靜態網站；所有真正的機密必須由 Supabase RLS / Edge Functions 保護。
- 未揭曉前，實付金額不得傳送到任何玩家瀏覽器，也不得傳送到主持人平板。
- 不可只靠前端隱藏價格欄位來保密。
