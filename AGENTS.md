# Baseball Data Simulator — AI Agent 專案指引與協作規範 (AGENTS.md)

本文件專為接手或協作此專案的 AI Coding Agent 編寫。旨在提供系統全貌、核心設計原則、數學模型不變量、目錄職責劃分、驗收標準與開發操作準則，確保即使未參與初期開發的 Agent 亦能精準理解專案脈絡，避免破壞核心收斂性與既有規則。

---

## 1. 專案核心定位與設計原則 (Core Philosophy)

**Baseball Data Simulator（純數學棒球數據模擬器）** 是一個專為棒球數據實驗設計的高速蒙地卡羅（Monte Carlo）模擬實驗室，不渲染任何動畫，將 100% 運算資源集中於逐局、逐打席、逐壘包的真實棒球規則數學模擬。

### 1.1 核心不變量 (System Invariants)
1. **嚴格控制變因實驗室（支援雙賽制模式）**：
   - 全聯盟採 **DH 指定打擊制**（無投手打擊）。
   - 每隊固定 **9 名先發打者**全勤出賽（無傷病、疲勞、代打、守備位置區分）。
   - 全聯盟投手與守備皆固定為 **能力值 50 的聯盟標準常數背景**。
   - **30 隊 MLB 聯盟賽（`mlb30`）**：一次僅調整 **單一目標球隊（主角隊）**，其餘 29 隊恆定全 50 基準對照組，每季 162 場（全聯盟 2,430 場），確保勝率與進階數據的變化 100% 源自受測打線變因。
   - **100 隊排名賽模式（`ranked100`，天梯排位制）**：99 支電腦對手具備隱藏 Elo（截斷常態 $\mathcal{N}(1500, 130)$ 落在 `[1200, 1900]`）對應真實 9 棒打線，**主角隊無隱藏 Elo（`hiddenElo: null`）**；每季全 100 隊開季顯示 Elo 統一初始化為 `1500`，採 **Elo 相近天梯配對（`±40 Elo`）**，固定主角隊每季出賽 **1,000 場 × 100 季**，並支援切換 **1,000 場原始成績 / 換算 162 場（MLB 單季）** 顯示。
2. **自然隨機對決與精準基準收斂**：
   - 每個打席透過「三階段隨機能力檢定」動態生成結果，嚴禁人為硬性鎖死單季成績。
   - 當球員四維能力皆為預設值 `50` 時，長期期望值必須自然收斂至 **`.250 / .320 / .400`（AVG / OBP / SLG，OPS `.720`）** 與場均得分 **`4.40～4.50 分（R/G）`**。
3. **兩大打線實驗模式與雙賽事規則引擎**：
   - **模式一（自由變因實驗）**：不限總點數，自由調整主角隊任一棒次之四維能力（例如測試「第一棒長打 100」對比「第四棒長打 100」）。
   - **模式二（1,800 點固定預算挑戰）**：9 名打者共享 1,800 點預算（可選單人 200 點鎖定），81～100 級距採遞增成本（每級 2 點預算）；內建 `[1800點] 實戰戰術打線 (光環捕手)`、`[1800點]現代棒球打線`、`[1650點] 排名賽奪冠最低點數`、全 100 / 全 0 對照組等經典預設集。
   - **雙賽事規則引擎**：支援切換「標準 MLB 規則（`standard`，傳統無限延長賽無突破僵局）」與「MLB 職業棒球遊戲規則（`mlbProGame`，12 局決勝 + 大比分領先降溫）」。

---

## 2. 規格文件體系 (Single Source of Truth)

在修改任何數學邏輯或賽事規則前，必須先閱讀專案根目錄下 `docs/` 的三份核心文件：
- [`docs/DESIGN.md`](docs/DESIGN.md)：系統架構、打席三階段檢定公式、跑壘推進與出局護送模型、162 場 MLB 賽程主客對稱結構、四階同戰績比序、RE24 矩陣與 WPA 解析式。
- [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md)：Phase 1 至 Phase 5 的架構分層與模組關聯。
- [`docs/TEST_PLAN.md`](docs/TEST_PLAN.md)：自動化測試案例規範（TC-BASE、TC-EXT、TC-RULE、TC-COST）與驗收門檻。

---

## 3. 目錄結構與模組職責 (Architecture & File Navigation)

專案嚴格遵循「**引擎核心（純邏輯、無 DOM 依賴）** $\to$ **背景 Worker** $\to$ **React UI 介面**」的單向依賴分層架構：

```text
BaseballDataSimulator/
├── docs/                        # 單一真實來源文件 (Design, Plan, Test)
├── src/
│   ├── engine/                  # 純 TypeScript 棒球數學核心 (零 React/DOM 依賴，高可測試性)
│   │   ├── types.ts             # 聯盟、球隊、打者、雙賽制、遊戲規則與進階數據型別定義
│   │   ├── prng.ts              # Mulberry32 確定性 32-bit PRNG (支援固定 Seed 100% 重現)
│   │   ├── constants.ts         # 24 狀態 RE24 矩陣、1800 點預算、遞增成本與經典預設打線工廠
│   │   ├── probability.ts       # lerp3 雙區間插值、三階段打席檢定、跑壘/盜壘/出局推進機率
│   │   ├── winExpectancy.ts     # 24 狀態 RE24 得分貢獻計算器與 WPA 勝率期望模型
│   │   ├── elo.ts               # 團隊 Elo 評分模型 (開季 1500, K=8, MOV 勝分差與自相關阻尼)
│   │   ├── eloEstimator.ts      # 24 狀態馬可夫鏈配點預估 Elo、理論 R/G 與同點數基準計算器
│   │   ├── gameRules.ts         # 雙賽事規則正規化、領先降溫曲線與 12 局 2 出局保底上壘
│   │   ├── gameSimulator.ts     # 單場比賽模擬器 (支援標準無限延長與 mlbProGame 規則)
│   │   ├── scheduleGenerator.ts # 30 隊 162 場 MLB 對稱賽程產生器 (2,430 場) 與同步時序
│   │   ├── seasonSimulator.ts   # 單季 2,430 場結算、四階同戰績比序、OPS+/wRC+/WAR 結算
│   │   ├── monteCarloRunner.ts  # 30 隊多季 (1~100 季) 蒙地卡羅執行器與統計聚合器
│   │   ├── rankedMode.ts        # 100 隊排名賽引擎 (99 隱藏 Elo 對手、±40 天梯配對、1,000 場 × 100 季)
│   │   ├── headToHeadMode.ts    # 兩隊 1v1 直接對戰引擎 (主客交替、零和 Elo 軌跡、BO7 奪冠機率)
│   │   └── markdownExport.ts    # AI 分析專用一鍵 Markdown 成績與多快照彙整匯出引擎
│   ├── utils/
│   │   └── exportHelpers.ts     # 剪貼簿複製與 .md 檔案下載瀏覽器輔助工具
│   ├── worker/
│   │   └── simulation.worker.ts # Web Worker 背景執行緒通訊層 (依 competitionMode 路由模擬)
│   ├── components/              # React 實驗室前端元件
│   │   ├── LineupEditor.tsx     # 1~9 棒四維滑桿、棒次對調、理論三圍即時預覽、預算池儀表
│   │   ├── GameRulesPanel.tsx   # 標準 MLB 規則與 MLB 職業棒球遊戲規則切換與參數微調
│   │   ├── SimulationControls.tsx # 模擬規模/Seed 設定、Worker 進度條、快照儲存與一鍵 MD 匯出
│   │   ├── EloChart.tsx         # 動態場數 (162/1000 場) SVG Elo 軌跡圖 (±1 SD / 極值 / A-B 疊圖)
│   │   ├── RankedDistributionChart.tsx # 99 支對手隱藏 Elo (1200-1900) 分佈直方圖與主角落點
│   │   ├── StandingsView.tsx    # 30 隊模式主角隊英雄卡片、Elo 軌跡與雙聯盟六分區戰績
│   │   ├── RankedStandingsView.tsx # 100 隊排名賽摘要、雙圖表、162 場換算切換與 100 隊總榜
│   │   ├── HeadToHeadView.tsx   # 兩隊 1v1 直接對戰儀表板、零和雙線 Elo 圖與 1~9 棒正面對照表
│   │   ├── LeaderboardView.tsx  # 打者基礎/進階 (OPS+, wRC+, WAR, WPA, RE24) 排序排行榜
│   │   └── SnapshotCompare.tsx  # A/B 實驗快照並排對照表 (ΔWin%, ΔR/G, ΔElo, ΔRank 與疊圖)
│   ├── App.tsx                  # 頂層賽制切換、狀態管理、深淺色主題與工作區切換
│   ├── main.tsx                 # React 入口點
│   └── index.css                # Tailwind CSS v4 樣式
├── test/
│   └── engine.test.ts           # Vitest 單元測試與收斂檢核套件 (54 項完整測試)
├── vite.config.ts               # Vite 設定 (含 base: './' 支援 GitHub Pages 子路徑)
├── tsconfig.json                # TypeScript 嚴格設定 (erasableSyntaxOnly)
└── README.md                    # 專案說明與操作指南
```

---

## 4. 關鍵數學公式與業務規則摘要

### 4.1 打席三階段檢定 (Three-Stage PA Resolution)
- **通用雙區間插值函式**：$\text{lerp3}(x, v_0, v_{50}, v_{100})$（$0 \le x \le 50$ 與 $50 < x \le 100$ 線性對應），確保能力 50 錨定基準，0 與 100 呈現放大極端值。
- **第一階段（選球檢定，Eye $\to$ BB）**：$P(\text{BB}) = \text{lerp3}(E, 0.025, 7/75, 0.350)$（基準其餘 50 時：`Eye = 0` 為 `2.5%`、`Eye = 50` 為 `9.33%`、`Eye = 100` 為 `35.0%`）。
- **第二階段（接觸檢定，Contact + Speed $\to$ Hit / K / Out）**：
  - 打數安打率 $P(\text{Hit} \mid \text{AB}) = \text{clamp}(\text{lerp3}(C, 0.120, 0.250, 0.400) + \frac{S-50}{50} \times 0.015, 0.080, 0.450)$。
  - 三振條件機率：$\text{eyeKDelta} = \text{lerp3}(E, 8/13 - 0.295, 0, 4/39 - 0.295)$，$P(\text{K} \mid \text{AB Out}) = \text{clamp}(\text{lerp3}(C, 0.550, 0.295, 0.080) + \text{eyeKDelta}, 0.030, 0.920)$（基準 `C=50, S=50` 時：`Eye = 0` 為 `K% 45.0%`、`Eye = 50` 為 `K% 20.06%`、`Eye = 100` 為 `K% 5.0%`）。
- **第三階段（長打檢定，Power + Speed $\to$ 1B / 2B / 3B / HR）**：
  - $P(\text{HR} \mid \text{Hit}) = \text{lerp3}(P, 0.010, 0.128, 0.495)$。

### 4.2 跑壘推進與四大盲點防護
- **盜壘（SB/CS）防自殺機制**：$S_{\text{runner}} < 45$ 時盜壘企圖率為 `0%`；$S=50$ 時成功率 `76%`（損益平衡點）；$S=100$ 時成功率 `90%`。
- **避免雙殺（GIDP）**：出局數 $< 2$ 且一壘有人擊出一般場內出局時，由打者速度判定 $P(\text{GIDP}) = \text{lerp3}(S, 0.20, 0.080, 0.015)$。
- **一般出局護送推進（Productive Outs）**：未雙殺且出局數 $< 3$ 時，三壘跑者有機率得分（計打者 1 打點 RBI），二壘跑者有機率推進三壘。**三振（K）則 0% 護送**。
- **傳統正規延長賽**：9 局平手進入第 10 局，**無免費二壘跑者（開局壘包嚴格為 000）**。
- **純規則主客場**：無任何屬性加成，僅保留 9 局下主隊領先免攻與再見安打/再見全壘打機制。

### 4.3 1,800 點高能力遞增成本函數
- 能力在 `0–80` 區間為 `1:1` 消耗；`81–100` 區間每點消耗 `2 點` 預算：
  $$\text{Cost}(x) = \begin{cases} x, & 0 \le x \le 80 \\ 80 + 2 \times (x - 80), & 81 \le x \le 100 \end{cases}$$
- 能力 50 = 50 點（9人全50剛好 1,800 點）；能力 100 = 120 點（四維全100單人需 480 點）。

### 4.4 賽制與比序規則
- 30 隊各出賽 162 場（同分區 52 場、同聯盟跨分區 64 場、跨聯盟 46 場；主客各 81 場，全聯盟共 2,430 場）。
- 每聯盟結算 **3 席分區冠軍** 與 **3 席外卡**。
- 四階同戰績比序（Tiebreaker Hierarchy）：
  1. 直接對戰勝率（Head-to-Head Win%）
  2. 同分區對戰勝率（Intradivision Win%）
  3. 整季得失分差（Run Differential, $R - RA$）
  4. 整季總得分（Total Runs Scored, $R$）

### 4.5 勝場貢獻值（WAR, Wins Above Replacement）
- **公式**：$\text{WAR} = (\text{wRAA} + \text{wSB} + \text{wGIDP} + \text{RepRuns}) / \text{RPW}$
  - $\text{RPW} = 10.0$（Runs Per Win）。
  - $\text{RepRuns} = (20.0 / 600) \times \text{PA}$（替補水準得分，全勤 688 PA 約 22.9 分）。
  - $\text{wSB} = (0.20 \times \text{SB} - 0.40 \times \text{CS}) - \text{lgStealRate} \times (\text{1B} + \text{BB})$。
  - $\text{wGIDP} = (\text{lgGIDPRate} \times \text{AB} - \text{GIDP}) \times 0.45$。
- **基準收斂**：全 50 打者長期平均 $\text{WAR} \in [2.1, 2.5]$（中心點 $\approx 2.29$）；第一棒長打 100 時 $\text{WAR} \ge 6.5$（實測約 $8.0$）。

### 4.6 團隊 Elo 實力評分系統（`elo.ts`）
- **核心參數**：`INITIAL_ELO = 1500`、`ELO_SCALE = 400`、`ELO_K_FACTOR = 8`，每場依勝敗與勝分差零和更新（`awayDelta + homeDelta === 0`，無主場加成）。
- **MOV 勝分差倍率與自相關阻尼**：$\text{MOV} = \frac{(\lvert \Delta R \rvert + 3)^{0.8}}{\max(2.0,\ 4.5 + 0.004 \times \Delta\text{Elo}_{\text{winner}})}$。

### 4.7 MLB 職業棒球遊戲規則引擎（`gameRules.ts`）
- **領先降溫（Blowout Cooling）**：僅對領先方生效，落後方維持 `100%` 火力；預設領先 $\ge 8$ 分（`startLead`）開始線性遞減降溫、$\ge 10$ 分（`fullLead`）降至殘留火力 `5%`（`minOffenseMultiplier = 0.05`）並停用盜壘。
- **12 局決勝（12th-Inning Decider）**：預設延長賽上限 `12` 局（`maxInnings = 12`），第 12 局進攻倍率 `1.5x`，12 局下 2 出局平手時觸發保底上壘（`resolveGuaranteedOnBasePA`）確保 100% 無平手結束。
- **前端預設啟動配置**：介面預設進入 `100 隊排名賽模式（ranked100）` + `自由變因實驗（free）` + `MLB 職業棒球遊戲規則（mlbProGame）`（`5%` 殘留火力）；引擎層省略 `gameRules` 參數時仍維持 `standard` 以確保基準收斂測試相容性。

### 4.8 100 隊排名賽模式與天梯配對（`rankedMode.ts`）
- **雙 Elo 設計**：
  - 99 支電腦對手由獨立衍生種子 `seed ^ 0x9e3779b9` 抽樣截斷常態 $\mathcal{N}(1500, 130)$ 於 `[1200, 1900]` 作為 `hiddenElo`，再透過實測校準查表 `ELO_TO_ATTR_ANCHORS`（`1200→23.8`、`1500→50.0`、`1900→75.2`）生成真實 9 棒打線。
  - **主角隊無隱藏 Elo（`hiddenElo: null`）**，戰力完全取決於自訂 1～9 棒。
  - 每季開季 **全部 100 隊顯示 Elo 皆初始化為 `1500`**。
- **天梯配對與賽制**：固定每季 `1,000` 場 × `100` 季；每輪對全部 100 隊加上 `±40 Elo` 隨機擾動（`RANKED_MATCHMAKING_WINDOW = 40`）後降冪排序鄰近配對並隨機分配主客場，使中段隊伍穩態勝率趨近 `.500`。主角隊場次 100% 走 `simulateGame`。
- **排名與換算**：主排名依季末顯示 Elo 降冪（同分依勝率 $\to$ 得失差 $\to$ 總得分），並列顯示勝敗戰績名次；UI 支援以係數 `162 / 1000` 切換換算為 MLB 162 場單季標準成績。

---

## 5. 自動化測試驗證清單 (Test Suites & Pass Criteria)

在提交任何程式碼修改前，必須確保 [`test/engine.test.ts`](test/engine.test.ts) 中的 **54 項測試**全數通過（`npm test -- --run`）：

1. **基準收斂組 (`TC-BASE-01 ~ 06`, 6 項)**：
   - 全 50 模擬 30 季，全聯盟 $\text{AVG} \in [0.248, 0.252]$、$\text{OBP} \in [0.318, 0.322]$、$\text{SLG} \in [0.396, 0.404]$、$\text{OPS} \in [0.715, 0.725]$。
   - 全聯盟 $\text{R/G} \in [4.30, 4.70]$，單隊單季平均全壘打落在 $165 \sim 190$ 支。
   - `OPS+` 與 `wRC+` 中心點為 $100 \pm 1$，平均 `RE24` 接近 0，全聯盟平均 `WAR` 落在 $[2.1, 2.5]$（約 2.29）。
2. **單調性與極值組 (`TC-EXT-01 ~ 04`, 4 項)**：
   - 選球 Eye `0 vs 50 vs 100`（`Eye=0` 理論 `BB% 2.5% / K% 45.0%`，`Eye=100` 理論 `BB% 35.0% / K% 5.0%`，OBP 與 WAR 單調遞增、K% 單調遞減）。
   - 打擊 Contact `0 vs 50 vs 100`（打擊率 $<.140$ vs $[.385, .415]$，WAR 單調遞增）。
   - 長打 Power `0 vs 50 vs 100`（全壘打 $<5$ 支 vs $70\sim85$ 支，WAR 單調遞增）。
   - 速度 Speed `0 vs 50 vs 100`（盜壘數 0 vs $>40$ 且成功率 $>85\%$，避免雙殺，WAR 單調遞增）。
3. **規則防護組 (`TC-RULE-01 ~ 06`, 6 項)**：
   - 162 場賽程完整性與主客 81 場嚴格對稱（全季勝場 2,430、敗場 2,430）。
   - 延長賽無幽靈跑者（第 10 局起壘包狀態 000）。
   - 一般出局護送推進 vs. 三振 0 護送。
   - 純規則主客場無能力值加成。
   - 雙聯盟各選出 3 分區冠軍 + 3 外卡，嚴格執行四階比序。
   - 相同 PRNG Seed 具備 100% 重現性。
4. **預算成本組 (`TC-COST-01 ~ 06`, 6 項)**：
   - 全 50 剛好 1,800 點；遞增成本每級 2 點計算無誤；鎖定單人 200 點阻擋機制生效；`[1800點]現代棒球打線` 與 `[1800點] 實戰戰術打線 (光環捕手)` 嚴格消耗 1,800 點並符合 1～9 棒層次；全 100（4,320 點）與全 0（0 點）對照組邊界正確。
5. **經典實驗驗證 (`QA-EXP-01`, 1 項)**：
   - 第一棒長打 100 連續 30 季顯著提升勝場（$\Delta W \ge +3$ 場）、單季約 80+ 轟、OPS+/wRC+ 達 150+、WAR 躍升至 8.0+。
6. **團隊 Elo 評分組 (`TC-ELO-01 ~ 06`, 6 項)**：
   - 單場與全季零和守恆、MOV 單調性與自相關阻尼、主客對稱性、全 50 基準收斂於 1500、一棒長打 100 顯著拉升季末 Elo，以及配點預估 Elo（`eloEstimator.ts`）基準收斂、單調性與 99 對手 `hiddenElo` 對齊驗證。
7. **MLB 職業棒球遊戲規則組 (`TC-GAME-01 ~ 06`, 6 項)**：
   - 12 局上限與零平手守恆、12 局下 2 出局保底上壘、領先降溫單調性與落後方免疫、強隊數據壓縮驗證、Seed 重現性、參數邊界正規化。
8. **100 隊排名賽天梯組 (`TC-RANK-01 ~ 08`, 8 項)**：
   - 99 對手截斷常態分佈邊界、`1500` 開季顯示 Elo 與 `hiddenElo` 收斂（$r \ge 0.97$, $\text{MAE} \le 25$）、主副雙排名完整性、強弱打線單調性、Seed 重現與 99 對手固定性、`mlbProGame` 相容性、`±40 Elo` 天梯配對下中段 80 隊勝率收斂於 `.500`（`[0.44, 0.56]`），以及 `[1650點] 排名賽奪冠最低點數` 配置於預設模式下實測奪得第 1 名。
9. **Markdown 匯出引擎組 (`TC-EXPORT-01 ~ 05`, 5 項)**：
   - 空資料與單組報告結構完整性、跨賽制未儲存結果保留與快照參考去重、多組混合規則比較表與 `Δ vs #1` 差異表、`rankedStatScale`（`raw1000` / `per162`）換算與表格字元跳脫，以及未模擬草稿偵測與全榜單輸出選項。
10. **兩隊 1v1 直接對戰組 (`TC-H2H-01 ~ 06`, 6 項)**：
   - 全 50 鏡像對戰勝率 `.500` 收斂與嚴格零和 Elo（`avgEloA + avgEloB === 3000`）、強弱單調性與 A/B 互換鏡像對稱性、Seed 重現與 7/162/1000 場次正確性、18 名打者唯一識別碼與 BO7 機率精確度、`mlbProGame` 相容性，以及 Markdown 匯出雙隊打者表。

---

## 6. 開發者維護注意事項與指令規範 (Agent Operating Rules)

1. **型別檢查與建置**：
   - 修改程式碼後，必須執行 `npm run check`（`tsc --noEmit`），確認 0 錯誤、0 警告。
   - 生產環境建置執行 `npm run build`，輸出產物存放於 `dist/`。
2. **測試執行指令**：
   - 執行全部測試：`npm test -- --run`。
   - 切勿執行可能啟用 e2e 的全量無參數 vitest 指令。
3. **Git 操作約束（極度重要）**：
   - **修改自動 Commit 機制**：每次使用者交代任何程式碼、文件或設定修改，完成後**一律主動使用 `git-commit` 技能執行 commit**，不需等待使用者再次提醒。
   - **Commit Message 語言與格式**：**必須使用正體中文（zh-TW）撰寫**，嚴格遵循 `git-commit` 規範：主旨行使用首字大寫原形動詞（如 `Add`, `Fix`, `Refactor`, `Update`, `Docs` 等），長度 $\le 50$ 字元且結尾無句點；主旨與內文間留一空行；內文單行折行 $\le 72$ 字元且客觀說明 Why 與 How；嚴禁任何 Emoji。
   - **嚴格禁止執行 `git push`**：任何情況下一律不得主動執行 `git push`。遠端推送權限與時機 100% 由使用者手動控制。
4. **保持引擎純粹度**：
   - `src/engine/` 中的所有模組嚴禁引入 React、DOM API、`window` 或任何前端狀態。
   - 所有資料流必須透過純函式、參數傳遞與 PRNG 實例注入，以確保在 Web Worker 與 Node/Vitest 環境中皆可零依賴執行。
