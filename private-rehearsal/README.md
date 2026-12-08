# 私密彩排 API 部署套件

此目錄與自動部署路徑分開。prepare.py 只在新的本機資料夾組裝套件。此版本供合成資料 API 驗證，未提供手機前端。沿用遊戲引擎的猜價、配對、揭曉、撤銷及角色投影。

| 資源 | 名稱與範圍 |
|---|---|
| 臨時 Function | plate-trial-1208，啟用 Gateway JWT 驗證。還需每人獨立的彩排通行證。 |
| 私有 schema | plate_trial_1208，內含 control 與 passes |
| 專用 RPC | public.plate_trial_1208_access，僅 service_role 可執行 |
| 合成媒體 | 使用內建 fixture 代號。無 bucket、外部檔案上傳或真實姓名欄位。此套件測試不代表 Storage 上傳測試。 |

## 本機驗證

在儲存庫根目錄執行 `npm ci --prefix rehearsal` 及 `node private-rehearsal/test.mjs`。測試使用記憶體內的 PGlite、實際 SQL、Fetch Request/Response 與既有引擎。用 `python private-rehearsal/prepare.py /tmp/plate-stage-NEW` 在全新目錄組裝 Edge Function。部署端從 Supabase 執行環境取得服務憑證。

## 之後獲部署許可並確認額度時

1. 分別核對 Function、schema、RPC 名稱均未使用及專案識別。SQL 名稱碰撞會中止安裝。部署新 Function 前再次核對名稱，避免 CLI 覆寫既有 Function。
2. 僅執行本套件 install.sql。控制列初始關閉；到期時間在安裝時固定為兩小時後。關閉與重新讀取都不會延長期限。
3. 從組裝目錄僅部署 plate-trial-1208，保留 Gateway 驗證配置。部署後先用合成請求核對預設拒絕。不得部署整個儲存庫的 migrations。
4. 在工作樹外、私有暫存磁碟執行 `python private-rehearsal/issue.py /tmp/plate-passes-NEW`。它會建立權限 0700 目錄、17 份 0600 個別通行證與 activate.sql。SQL 只含 SHA-256 雜湊；在核准的私密管理通道套用才會開啟。請勿將該目錄上傳、提交或作為測試 artifact。
5. 每個客戶端在 POST header 傳送自己的 x-rehearsal-pass，並依 Gateway 配置提供有效的普通 JWT。禁止使用服務金鑰作為客戶端 JWT。通行證不得放在 URL、QR、公開程式碼或日誌。開房限 host 且整個試驗僅一房；每個玩家固定對應一個匿名席位。所有個人欄位與媒體來自測試程式；允許的價格是 480、500、520、550、700。請求不接受其他欄位。
6. 每份通行證每 60 秒最多 60 次，總數最多 600 次，17 份總上限 10,200 次已授權請求。資料庫每次核對並原子計數。不具有效通行證的流量仍可能產生平台呼叫數；此限額不等於帳務硬上限。
7. 隨時執行 close.sql 立即停止授權及後續提交；執行中已完成的資料回傳無法回收。驗證已核發通行證遭拒。刪除專用 Function 後，僅執行 remove.sql 並清除本機通行證。移除使用 RESTRICT，遇到未預期的依賴會回滾。不得清除正式專案資料或既有服務。

小型彩排使用單一房間，開房與加入請求只需 action。後續操作沿用原 API 的 action、round_id、id、price 等欄位，玩家 ID 為 P001 至 P016。上傳改由 gift 與 receipt 指定伺服器端固定合成樣本；receipt 仍要求第三階段、主人身分及 confirm=true。此處的席位與配額只適用這次私密驗證，不改變正式遊戲規則。
