# 擁有者限定的真實遊戲頁

從 bcd618e 的 index.html、app.js、photo.js 與既有引擎執行。私密模式在送出遊戲頁、JS、插畫或接受任何遊戲操作前檢查席位。配對以表單 POST 手動輸入通行證，頁面以 HttpOnly、SameSite=Strict 隨機 cookie 維持配對；轉發的 HTTPS 模式另設 Secure。遊戲 session 只留在伺服器記憶體。房號及 QR 不具授權力。重新啟動服務即失效，硬期限最多兩小時，每席每分鐘 90 次及總計 3,000 次。第一席是主持，其餘是普通玩家。

## 隔離測試

執行 `npm ci --prefix rehearsal`、安裝 Pillow、playwright 與 Chromium/WebKit，再執行 `python rehearsal/private_page_test.py`。測試在新資料夾啟動 PGlite 和私有檔案服務，以三個獨立工作階段操作真正的遊戲畫面。實付 500、唯一猜價 480 判盤子王。此次不重測全部五種照片格式或 16 人高峰。

試驗使用 8×8 的單色合成 PNG：禮物為 RGB(0,128,0)、私人證明為 RGB(255,0,0)、遮蔽替代為 RGB(0,0,255)。既有前端把選取檔轉為 JPEG 上傳；保護層檢查所有像素並重建固定樣本，使中繼資料或私人圖片無法寫入測試儲存。登記姓名使用席位別名。到期後遊戲與靜態資產均拒絕存取。不要把此測試描述為 hosted Supabase Storage 或實機驗收。

## 手機可用路徑與條件

冠芯可以在 iPhone 與平板登入**同一個人 GitHub 帳號**，使用該帳號擁有的 Codespace 及 Private 轉發埠。即使取得網址，其他帳號也沒有開啟遊戲的權限。不適用於邀請十六位不同使用者。使用既有 repo 的開發分支即可；不需新增 Supabase 專案或變更 Pages。[GitHub 私人轉發埠](https://docs.github.com/en/codespaces/developing-in-a-codespace/forwarding-ports-in-your-codespace)

個人 Codespaces 有每月包含的運算及儲存額度；超過額度的實際行為取決於付款方式和預算設定。需要核對建立者本人剩餘配額與零付費限制。未核實、也未建立任何 Codespace。若尚無既有且已獲准的 Codespace，需先取得建立或使用它的同意。[GitHub Codespaces 費用說明](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)

之後獲准時，先在 Ports 面板將 8176 設為 Private，使用工作樹外私有目錄中的全新 manifest（參考測試的 expires 與 seats/digest 格式，憑證只經私密管道交付）。以 PLATE_PRIVATE_SEATS 指向該檔，執行 `node rehearsal/integration.mjs 8176 全新資料目錄`。程式綁定 loopback，並在 Codespace 每次提供前端或 API 前用 GitHub CLI 確認 sourcePort 及 visibility；查詢失敗就拒絕。不要將埠改成 Public 或 Organization。未驗證真實 Codespace 的 CLI 權限。

## 託管媒體的下一個最小驗收

plate-trial-1208 的 fixture 代號不能作為圖片讀取位址。若後續獲准在託管端驗證媒體，需專用私有 bucket 及獨立受限後端，先確認現存政策不會開放新 bucket 的讀寫。用兩台實機各取一張極小合成紙卡，驗證原件僅私存、猜價前只可取得禮物照、第三階段由主人確認後才可取得遮蔽替代圖，再關閉入口並重驗拒絕。此輪不動既有託管資源。

獲准的操作人員可執行 `python rehearsal/prepare_owner_preview.py /tmp/plate-owner-NEW`。它只在全新本機目錄產生 60 分鐘內有效的三份通行證、seats.json 及三張合成 PNG，不會部署、連網或印出通行證。使用 host.pass 開房，owner.pass 和 guesser.pass 在不同瀏覽器工作階段加入。同一位擁有者可在平板主持，手機普通與私密瀏覽分別扮演兩位玩家。首次開啟 QR 會先要求配對，通過後保留房號。
