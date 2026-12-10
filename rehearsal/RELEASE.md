# 整合驗證與上線條件

## 正式活動：僅收禮物照

玩家登記只需要實付與一張禮物照，正式 API 拒收購買證明與公開收據的舊操作。四幕遊戲回應不再包含收據。舊彩排資料未遷移、未刪除或發布。下方提到收據的測試結果屬舊版紀錄，不能視為本次發版驗收。

## 四幕版切換門檻

四幕用戶端與 Function 必須成對使用。新房會記錄 `revealVersion: 4`。既有房間缺少此標記時，四幕引擎拒絕讀寫。數字階段的意思已改變，請讓進行中的舊房在原入口與原後端結束；若需並行，為四幕版使用獨立入口、Function 與房間資料空間。傳統 Python 預覽僅支援舊流程。

本機驗證可執行 `npm ci --prefix rehearsal`，再以 `node rehearsal/integration.mjs 8173 /tmp/plate-four-acts-new` 指向新的測試資料夾，開啟 `http://127.0.0.1:8173/christmas-badminton-game/`。主持依序關猜、亮猜價、亮實付、公布排名及確認得主、公布平均。關猜後答案鎖定。修正實付前須尚未頒獎或先撤銷結算，修正不會開放玩家重猜。

## 此分支交付

- 現有專案可新增 `plate-game` Function、專用 schema、兩個僅供服務角色使用的 RPC 和一個私有 bucket。為避免覆寫 v7 房間，新的房間由新介面管理。既有九張表和 christmas-game-api v7 不需改動，兩版的房號及憑證不互通。
- Function 核對每次操作的玩家或主持憑證與回合，並依角色、揭曉階段明列回傳欄位。瀏覽器只保存自己的隨機工作階段憑證，資料庫只保存雜湊。房號及 QR 都不含身分憑證。
- 每次修改以版本條件完成單一 PostgreSQL 交易。競爭寫入會重新載入、重新驗證資格再嘗試。第二次頒獎會被拒絕。相同版本的輪詢只回傳未變更狀態。
- 原始購買證明在登記時以原位元組寫入私有 Storage，圖片位置由 Function 產生。圖片路徑分為禮物照、原件、遮蔽版。瀏覽器不能自行列舉或讀寫此 bucket。房間回應僅能讀取當局禮物照，以及第四幕且主人明確確認的遮蔽版。供顯示的影像會重新編碼移除原始檔案附帶的中繼資料。使用者仍需自行遮蔽圖中文字。
- 上傳與資料庫提交分屬兩個服務。若中途失敗，未引用檔案留在私有 bucket。正式活動需先定義保留期限、孤立物件清理及活動後刪除流程。

## 重現命令

需 Node、Python、Pillow、Playwright、Chromium。Deno 和 PostgreSQL 工具目錄為選配；下列完整模式使用兩者。測試會建立、啟動及關閉自己的暫存 PostgreSQL，不接受遠端資料庫網址。完整 16 人測試使用額外的 Chromium 工作階段。

```sh
npm ci --prefix rehearsal
python -m pip install Pillow playwright
PLATE_16=1 DENO_BIN=/tmp/plate-deno/node_modules/deno/deno \
  PG_BIN=/tmp/plate-postgres/pgserver/pginstall/bin \
  CHROMIUM_PATH=/tmp/chromium python rehearsal/browser_test.py
```

移除 DENO_BIN 和 PG_BIN 會改用 Node 載入同一個 handler 與 PGlite。原生模式實際執行分支內 index.ts、PostgreSQL 16.2 及三份 migration。HTTP 路徑、授權標頭及 request/response 走本機替代的 PostgREST 和 Storage HTTP 服務；Storage metadata fixture 僅重建測試所需欄位和角色。

## 實際驗證

| 情境 | 結果 |
| --- | --- |
| 平板 + 5 玩家，各自 Chromium 工作階段 | 已得獎者猜 500 仍計入平均。實付 500，480 與 520 猜拳。有 300 時平均 450（低於實付）判盤子王；未送出 300 時，平均 500，安全。另驗證平均高於實付也安全。兩場均分完五份。 |
| 平板 + 16 玩家，各自獨立 Chromium 工作階段 | 以畫面開房和加入，並從各分頁併發送出 HTTP 操作。16/16 登記，240/240 猜價，272/272 高峰同步讀取，斷線重連 1/1，16 個不同得獎者。16/16 重送頒獎遭拒，重複頒獎 0，非預期失敗 0。 |
| 末局衝突 | 保留最近者名單，呈現可行回合順序，拒絕默選次近者。主持可暫略回合或明確手動指定。 |
| 資料保護 | 不同角色三階段欄位、原件無公開讀取路徑、拒絕同一原件作為遮蔽版、主人同意後顯示、撤銷後移除。13 份合成原始證明核對上傳位元組。 |
| 原生 SQL | 一般角色無法呼叫私有 RPC。Storage 的限制政策在測試用寬鬆政策同時存在時仍阻擋私有讀寫。過期版本寫入遭拒。 |
| QR 與尺寸 | 從真正繪製的 QR 解碼出含正確子路徑、房號的加入網址；主持畫面與玩家登記畫面驗證 360×800、390×844、768×1024、1024×844。 |
| 操作復原 | 暫停、繼續、揭曉前開關猜價、猜價解鎖、修正實付、離線、重載、重送、撤銷與重新頒獎。 |

本輪沒有使用實體手機、平板或相機。GitHub Actions 的隔離環境使用真正的 Supabase PostgREST 與 Storage，遇本機 Edge Gateway 啟動失敗則直接啟動同一個 Deno Function 入口。另一個託管的限時驗證只使用合成對局，未與手機遊戲頁連接。完整託管的跨來源流程與真機掃碼仍待驗收。所有測試資料均為合成，未覆寫既有遊戲房或 API。

## 上線前逐項檢查

1. 在可執行 Docker 的本機 Supabase 或獲核准的免費隔離環境套用三份 migration。先確認專用 schema、函式和 bucket 名稱無衝突；遇到衝突停下審查。
2. 在同一隔離環境載入 `supabase/functions/plate-game/index.ts`；採此分支的 `verify_jwt=false` 搭配 Function 內的房間憑證。指定 `GAME_SITE_ORIGIN` 為核准的頁面 origin，服務端須能取得 Supabase URL 與 service role 憑證。敏感憑證不得放在 Pages。
3. 在隔離環境用合成資料驗證真實 Storage 上傳、Gateway CORS、RPC 權限與現有 Storage 政策交互作用；核對原件私密性、遮蔽版同意及撤銷。
4. 在測試前端的 game-config.js 填入隔離 Function URL，以真的 iOS、Android 手機和平板重跑掃碼、相簿上傳、睡眠與切網。GitHub Pages 的子路徑需保留；確定 QR 沒有 session。
5. 核對 16 人的正式用量預算、請求限制與資料清理期限。實測配額由實際平台計算，無法從本機耗時推定。留存 API / 前端回復版本，應急時停用新入口，不刪已登記資料。
6. 向使用者提供完整結果及待決事項，取得該環境的部署同意才發布。正式核准後才將前端設為正式端點及 `window.PLATE_RELEASE=true`，由實際活動網址產生正式 QR。


## 相片上傳（開發分支）

手機原檔可選 30 MB 內的 HEIC、HEIF、JPEG、PNG 及 WebP。只在手機瀏覽器解碼，按原始方向繪製，再送出從 Canvas 產生、沒有原圖中繼資料的 JPEG。小圖保留原尺寸，不為達到目標而補大。禮物照最多 500 KB 和 1800px；收據最多 2 MB 和 3200px，維持較高畫質。私人收據的「原件」指的是手機產出的未遮蔽 JPEG，不是手機相簿裡的原檔。遮蔽版本仍須由主人在第三階段後另行上傳並確認。

HEIC 優先使用瀏覽器內建解碼，無法解碼時才載入 heic-to 1.6.7：固定版本和完整性雜湊，不把相片傳給 CDN。首次使用替代解碼時需能載入該程式；不用付費服務。

部署時需套用第三份 migration，僅將遊戲的既定私有 bucket 上限調整到 2 MB。伺服器以 JPEG／PNG 內容、位元組數與像素數作為最後驗證；HEIC、HEIF、WebP 的轉檔發生在手機上。暫時性的連線或服務錯誤共嘗試三次，使用同一請求識別碼；伺服器依照片內容與識別碼避免重複登記，並重用該次上傳的物件路徑。

`rehearsal/photo_test.py` 用 Pixel 7/Chromium 與 iPhone 13/WebKit 的瀏覽器設定驗證不同格式、JPEG EXIF 方向、壓縮及伺服器已收到而客戶端失去回應時的自動重試。這是瀏覽器模擬，不代替實體 iPhone、Android 相簿及相機驗收。

## 免 GitHub 的玩家入口（2026-12-09 本機驗收）

沿用 Pages 專案網站的 `/christmas-badminton-game/` 子路徑。主持畫面在瀏覽器產生 QR，內容只有目前頁面路徑及 `?room=六位房號`。掃碼者填名字後取得該房的玩家工作階段。同一分頁刷新會從 sessionStorage 恢復；關閉分頁、清除網站資料或跨裝置恢復尚未涵蓋。兩項公開設定目前均留空。

核准上線時，在前端設定 HTTPS Function URL（PLATE_API）及 Supabase 的 sb_publishable_ 公用金鑰（PLATE_PUBLISHABLE_KEY），並設定活動標示 PLATE_RELEASE=true。瀏覽器使用 apikey 標頭。公用金鑰只識別應用，各房間的讀寫仍由 Function 驗證 x-game-session。在服務端配置隨機高強度 PLATE_HOST_PASS 、相同的 PLATE_PUBLISHABLE_KEY 及 GAME_SITE_ORIGIN（僅 origin）；主持另行取得開房通行證並在根入口輸入。通行證每次輸入後清空，僅開房請求使用。活動環境不得設定 PLATE_LOOPBACK_TEST 或 PLATE_CLI_FIXTURE。既有 v7 未經此介面驗證，勿直接以其 URL 取代本分支的 Function。

在有 Node、Playwright 和 Chromium 的機器上執行：

```sh
npm ci --prefix rehearsal
CHROMIUM_PATH=/path/to/chromium python rehearsal/pages_entry_test.py
node --test rehearsal/verdict.test.mjs
```

實測採兩個不同 loopback origin、真實 Chromium 頁面、分支的 handler、PGlite 以及合成公用金鑰。兩個主持工作階段建立兩房，一個全新手機工作階段讀取實際 QR 解碼內容並加入。測試檢查同分頁刷新後玩家 ID、房號均相同，跨房讀取、玩家暫停與只持公用金鑰及玩家身分開房均遭拒。瀏覽器沒有連到 GitHub 或任何外站。

此驗收未對正式 Pages、Supabase Gateway 或實體裝置發送遊戲請求。仍需核准發布來源與正式後端設定，實測 HTTPS Pages 對託管 Function 的 CORS、公開金鑰與角色分離，再以實體平板、iPhone 和 Android 驗證相機掃描、系統開啟連結、刷新及切換網路。GitHub Pages 專案網站及 Supabase 公用金鑰行為參見 [GitHub Pages 說明](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) 與 [Supabase API keys](https://supabase.com/docs/guides/api/api-keys)。
