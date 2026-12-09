# 2026-12-09 託管功能驗收

本次使用既有 Supabase 專案的兩個限時房間。獨立的 Function 和私有 bucket 分別叫作 `plate-media-1209` 與 `plate-ui-1209`。兩個 schema 使用底線取代連字號，各有一個限 service role 的同名 `_access` RPC。每個房間預設關閉，啟用後仍依安裝時間在兩小時內失效。入口同時檢查 Gateway JWT 和席位通行證。每席每分鐘 60 次，總計最多 600 次。

| 案例 | 操作方式 | 查核內容 |
| --- | --- | --- |
| 16 人整場 | 16 個獨立玩家席位與 1 個主持席位，經由託管 Edge Function | 240 筆猜價，272 次揭曉前讀取，16 份禮物各有不同得主，16 次重複頒獎被拒。實付 500，平均 450、500、550 分別判為盤子王、安全、安全。 |
| 末回合修復 | 兩個 Chromium 工作階段，以 1024 與 390 像素寬度開啟分支上的遊戲頁 | 私密配對後進入已完成的同一房間，主持撤銷並重開末回合，關猜與三段揭曉，主人選取遮蔽圖，主持端從 Storage 看到圖片，最終仍有 16 份獎。 |
| 全新瀏覽器房間 | 第 2 個獨立房間，1 個主持與 2 個手機工作階段 | 從配對、開房、加入、選檔登記、開局、猜價到三段揭曉與遮蔽圖公開。 |

頁面由 Dot 電腦的 loopback 提供。HTML、JS、圖片和遊戲控制使用開發分支檔案。配對層沿用 `rehearsal/private-entry.mjs`。驗收代理只把符合指定顏色、尺寸的合成 JPEG 轉成固定 8×8 PNG，再將遊戲操作送至真正的託管端點。私密原件與遮蔽圖分開存放；展示回應只讀取該階段可見的物件。瀏覽器尺寸模擬與 API 併發使用不同方法，16 人整場沒有啟動 17 個瀏覽器。

## 重跑命令

以下命令需要已配置的獨立測試房間及工作樹外的私有暫存目錄。`STAGE` 和 `UI_STAGE` 指向各自的目錄。命令不會自動部署或重新啟用任何房間。不要將憑證寫進程式、網址或 QR。

```sh
npm --prefix rehearsal ci --ignore-scripts --no-audit
node --test rehearsal/verdict.test.mjs
node private-rehearsal/test.mjs
python private-rehearsal/media/hosted_test.py "$STAGE" before
python private-rehearsal/media/hosted_test.py "$STAGE" run
CHROMIUM_PATH="$BROWSER" python private-rehearsal/media/browser_test.py "$STAGE"
CHROMIUM_PATH="$BROWSER" PLATE_MEDIA_CASE=ui python private-rehearsal/media/browser_test.py "$UI_STAGE"
python private-rehearsal/media/hosted_test.py "$STAGE" closed
PLATE_MEDIA_CASE=ui python private-rehearsal/media/hosted_test.py "$UI_STAGE" closed
```

`prepare.py` 在工作樹外組裝個別安裝檔及關閉檔。它會在同一交易檢查 Storage RLS 與既有政策，且名稱衝突會中止安裝。`close.sql` 將專用控制列的 enabled 設為 false，保留合成驗收紀錄。`evidence.sql` 僅查這兩個房間的中繼資料、圖片 ETag、存取權與啟用狀態。

本次未驗收實體 Android、平板相機、HEIC、正式玩家登入或活動入口；也未在本次託管測試使用私人原圖。資料庫以 authenticated 角色查驗隔離範圍，HTTP 拒絕測試使用普通 Gateway JWT。真實登入帳號的端到端測試仍待驗收。
