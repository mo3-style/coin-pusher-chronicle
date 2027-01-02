/* COIN PUSHER CHRONICLE メニュー系画面・モーダル・リザルト・設定UI（Step 3分離）
   index.html 本体から移したTOP／ロード、ホーム・下部ナビ・ティッカー・カルーセル・戦績、
   クエスト選択、リザルト＆ボール開封、編成、図鑑、覚醒、ガチャ、
   歯車メニュー・スライダー・音ON/OFF・省電力/テストスイッチ・リセット結線。
   挙動・見た目・物理値・初期配置・バランス・ギミック・演出・音声・
   スリープ保存復元・セーブ互換性は分離前と完全同一。
   本体とは window.CPC.createUi(ctx) で接続する。共通コンテキスト
   ctx（{ data, state, save, audio, phys, battle, ptm, ui }）は起動
   ブートストラップで生成され、createBattle / createPtm / createUi に
   同一の ctx が渡る。複数ファイルから読み書きするプリミティブ状態は
   ctx.state、セーブ・進行・覚醒計算・パーティ管理は ctx.save に集約し、
   本モジュールの関数は ctx.ui.* として登録する（コピーによる
   参照ズレ防止）。初期化（変数初期値・イベント結線）は ctx.ui.init()
   にまとめ、ブートストラップが battle → ptm → ui の順で呼ぶ。 */
window.CPC = window.CPC || {};
window.CPC.createUi = function (ctx) {
"use strict";
var D = ctx.data;

ctx.ui.isMenuModalOpen = function isMenuModalOpen() {
  var el = document.getElementById("menuModal");
  return !!(el && el.classList.contains("open"));
};

/* 全入力欄のフォーカス＆状態クリーンアップ統一（Ver.-85）：
   iOS「取り消す／やり直す」ツールバーの割り込み抑止として、
   ゲーム内の全 <input> は初期状態 disabled とし、モーダル／
   画面を開くときのみ disabled=false へ戻し、閉鎖時は blur()＋
   disabled=true へ統一する（iOS Undoスタック残存対策）。
   値の読み書きは disabled 中も可能でセーブ・設定へ影響しない */
ctx.ui.setInputsEnabled = function setInputsEnabled(root, enabled) {
  if (!root) return;
  root.querySelectorAll("input").forEach(function (input) {
    if (!enabled && document.activeElement === input) input.blur();
    input.disabled = !enabled;
  });
};
ctx.ui.cleanupAllInputs = function cleanupAllInputs() {
  document.querySelectorAll("input").forEach(function (input) {
    if (document.activeElement === input) input.blur();
    input.disabled = true;
  });
  /* Ver.-87：バトル開始時に見えない選択範囲を確実にクリアする
     （iOS 3本指編集バーの誘発・残存対策。冒険者登録等の
     <input> は通常機能を維持し、ここでは非活性化のみ） */
  try {
    var sel = window.getSelection && window.getSelection();
    if (sel) sel.removeAllRanges();
  } catch (e) {}
};
/* PTMチーム名モーダルは ptm.js 側で開閉するため、class変化を
   監視して同じ統一ルールを適用する（ptm.js は変更しない） */
(function watchPtmNameModalInputs() {
  var modal = document.getElementById("ptmNameModal");
  if (!modal || typeof MutationObserver !== "function") return;
  new MutationObserver(function () {
    ctx.ui.setInputsEnabled(modal, modal.classList.contains("open"));
  }).observe(modal, { attributes: true, attributeFilter: ["class"] });
})();

/* ===== 設定メニュー3タブ（Ver.2026-12-25-23） =====
   設定／遊び方／検証。検証タブは ENABLE_DEV_TAB（data.jsの
   単一フラグ）が false のときタブ・パネルごと非表示になる */
ctx.ui.selectMenuTab = function selectMenuTab(name) {
  if (name === "dev" && !D.ENABLE_DEV_TAB) name = "settings";
  ["settings", "help", "dev"].forEach(function (key) {
    var tab = document.querySelector('[data-menu-tab="' + key + '"]');
    var panel = document.getElementById(
      key === "settings" ? "menuPanelSettings"
      : key === "help" ? "menuPanelHelp" : "menuPanelDev");
    if (tab) {
      tab.classList.toggle("active", key === name);
      tab.setAttribute("aria-selected", key === name ? "true" : "false");
    }
    if (panel) {
      panel.classList.toggle("active", key === name);
      panel.hidden = key !== name;
    }
  });
  ctx.state.menuTab = name;
  var scroll = document.getElementById("menuScroll");
  if (scroll) scroll.scrollTop = 0;
};

/* メニュー内の確認パネル（やり直し・中断・珠進捗リセット用。
   ネイティブconfirmは使わずメニュー内で完結させる） */
ctx.ui.askMenuConfirm = function askMenuConfirm(title, body, okLabel, fn) {
  var box = document.getElementById("menuConfirm");
  if (!box) { fn(); return; }
  document.getElementById("menuConfirmTitle").textContent = title;
  document.getElementById("menuConfirmBody").textContent = body;
  document.getElementById("menuConfirmOk").textContent = okLabel || "実行する";
  ctx.state.menuConfirmFn = fn;
  box.hidden = false;
  var scroll = document.getElementById("menuScroll");
  if (scroll) scroll.scrollTop = 0;
};

ctx.ui.hideMenuConfirm = function hideMenuConfirm() {
  var box = document.getElementById("menuConfirm");
  if (box) box.hidden = true;
  ctx.state.menuConfirmFn = null;
};

ctx.ui.isPtmBattle = function isPtmBattle() {
  return typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun &&
    ctx.state.ptmRun.inBattle;
};

/* 開くたびに現在画面へ合わせて表示・有効/無効を同期する */
ctx.ui.syncMenuState = function syncMenuState() {
  var inBattle = ctx.state.screen === "battle";
  var ptmBattle = ctx.ui.isPtmBattle();
  var clearSeq = ctx.state.finishPhase > 0 ||
    (ptmBattle && ctx.state.ptmRun.transitioning);
  var actions = document.getElementById("menuBattleActions");
  if (actions) actions.hidden = !inBattle;
  /* 名前変更・チュートリアル再体験はバトル中メニューに出さない */
  var introActions = document.getElementById("menuIntroActions");
  if (introActions) introActions.hidden = inBattle;
  var menuName = document.getElementById("menuPlayerName");
  if (menuName) menuName.textContent = ctx.ui.playerDisplayName();
  /* PTM遊び方再体験（Ver.-54）：古龍の塔解放後に有効。PTMラン中・
     通常チュートリアル／導線中は進行を壊さないよう無効化する */
  var ptmReplayBtn = document.getElementById("menuPtmTutorialReplayBtn");
  if (ptmReplayBtn) {
    var ptmUnlockedNow = !!(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked());
    var ptmReplayOk = ptmUnlockedNow &&
      !(ctx.state.ptmRun && !ctx.state.ptmRun.finished) &&
      !ctx.state.tutorial && !ctx.state.prologue &&
      !ctx.state.postGachaGuide && !ctx.state.emTutorial &&
      !ctx.state.emergencySpawnFxActive;
    ptmReplayBtn.disabled = !ptmReplayOk;
    ptmReplayBtn.title = ptmUnlockedNow
      ? "" : "エリア4初級クリアで解放";
  }
  var emReplayBtn = document.getElementById("menuEmergencyTutorialReplayBtn");
  if (emReplayBtn) {
    var emReplayOk = !inBattle &&
      !(ctx.state.ptmRun && !ctx.state.ptmRun.finished) &&
      !ctx.state.tutorial && !ctx.state.prologue &&
      !ctx.state.postGachaGuide && !ctx.state.ptmTutorial &&
      !ctx.state.emTutorial && !ctx.state.emergencySpawnFxActive;
    emReplayBtn.disabled = !emReplayOk;
  }
  ["resetBtn", "menuRetreatBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.disabled = !!clearSeq;
  });
  var note = document.getElementById("menuBattleNote");
  if (note) note.hidden = !clearSeq;
  /* 検証：3色即投下・現ステージ進捗リセットは通常クエスト中のみ */
  var normalQuest = inBattle && !ptmBattle && !ctx.state.battleOver &&
    ctx.state.finishPhase === 0;
  ["devDropBlue", "devDropRed", "devDropGold", "devStageResetBtn"]
    .forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = !normalQuest;
    });
  var dropNote = document.getElementById("devDropNote");
  if (dropNote) {
    dropNote.textContent = normalQuest
      ? "盤面へ即テスト投下（メニューを閉じて盤面に出現します）"
      : "盤面へ即テスト投下（通常クエスト中のみ）";
  }
  var forceSel = document.getElementById("ballForceSel");
  if (forceSel) forceSel.value = ctx.state.ballForceColor || "";
  /* 検証：スキル検証3点（Ver.2026-12-26-33）。仮解放／仮覚醒は
     バトル・PTMラン・リザルト中は切替不可でdisabled、ゲージMAXは
     バトル中（通常・PTM）のみ有効。DEV中はセーブ初期化も無効 */
  var devBlocked = !D.ENABLE_DEV_TAB ||
    (typeof ctx.save.devToggleBlocked === "function" &&
      ctx.save.devToggleBlocked());
  [["devUnlockBtn", ctx.state.devUnlockAll],
   ["devAwakenBtn", ctx.state.devAwakenAll],
   ["devAllStagesBtn", ctx.state.devAllStages],
   ["devRank10Btn", ctx.state.devRank10]].forEach(function (pair) {
    var b = document.getElementById(pair[0]);
    if (!b) return;
    b.textContent = pair[1] ? "ON" : "OFF";
    b.classList.toggle("on", !!pair[1]);
    b.setAttribute("aria-pressed", pair[1] ? "true" : "false");
    b.disabled = devBlocked;
  });
  var rank10Btn = document.getElementById("devRank10Btn");
  if (rank10Btn && !ctx.state.devRank10 &&
      (ctx.state.tutorial || ctx.state.prologue ||
       ctx.state.introGachaGuide || ctx.state.postGachaGuide)) {
    rank10Btn.disabled = true; // 導入導線の進行中はON不可（OFFは常に可）
  }
  var devNote = document.getElementById("devTestNote");
  if (devNote) {
    devNote.textContent = devBlocked && D.ENABLE_DEV_TAB
      ? "バトル／古龍の塔ラン／リザルト中は仮解放・仮覚醒・全ステージ仮解放・仮RANK 10を切り替えられません"
      : ctx.state.devRank10
        ? "仮RANK 10（テスト中・セーブ停止中）：本セーブ・古龍の塔到達報酬は書き換わりません。OFFで元のRANK・視聴状態へ復元し、再度ONで何度でも再テストできます"
        : (ctx.state.devUnlockAll || ctx.state.devAwakenAll || ctx.state.devAllStages)
          ? "DEV仮解放中：セーブ・スリープ保存を停止中。すべてOFFで元の所持・覚醒・編成・ステージ進捗へ復元します"
          : "いずれかONの間はセーブ・スリープ保存を停止し、すべてOFFで元の所持・覚醒・編成・RANKへ復元します";
  }
  var skillMaxBtn = document.getElementById("devSkillMaxBtn");
  if (skillMaxBtn) {
    skillMaxBtn.disabled = !D.ENABLE_DEV_TAB || !inBattle ||
      ctx.state.battleOver ||
      (ptmBattle && (ctx.state.ptmRun.transitioning ||
        ctx.state.ptmRun.finished));
  }
  /* 検証：PV撮影スタジオ（Ver.-79）。スタジオON/OFFはバトル外
     切替（devToggleBlocked準拠）、撮影ステージ選択は全24ステージ
     （未解放含む）を1回だけ構築する。開始ボタンはスタジオON時のみ */
  var pvBtn = document.getElementById("devPvBtn");
  if (pvBtn) {
    pvBtn.textContent = ctx.state.pvStudio ? "ON" : "OFF";
    pvBtn.classList.toggle("on", !!ctx.state.pvStudio);
    pvBtn.setAttribute("aria-pressed", ctx.state.pvStudio ? "true" : "false");
    pvBtn.disabled = devBlocked;
  }
  var pvSel = document.getElementById("pvMissionSel");
  if (pvSel && !pvSel.options.length) {
    ctx.save.MISSIONS.forEach(function (m, i) {
      var opt = document.createElement("option");
      opt.value = String(i);
      opt.textContent = "エリア" + (m.area || 1) + " " + m.level + "「" +
        m.name + "」";
      pvSel.appendChild(opt);
    });
    pvSel.value = String(ctx.state.currentMissionIndex || 0);
  }
  ["pvStartBtn", "pvStartRaidBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.disabled = !D.ENABLE_DEV_TAB || !ctx.state.pvStudio;
  });
  /* 特大カットイン（PV用・Ver.-80）：DEVメニュー側ボタンは
     スタジオON時のみ有効（公開版では常時無効） */
  document.querySelectorAll(".pv-cutin-btn").forEach(function (b) {
    b.disabled = !D.ENABLE_DEV_TAB || !ctx.state.pvStudio;
  });
  /* 検証：チュートリアル／紙芝居確認4ボタン（Ver.-97）。
     バトル中・古龍の塔ラン中・他ガイド／紙芝居再生中は一律
     disabled。古龍の塔チュートリアルはRANK 10（仮RANK 10含む）
     のときだけ有効（startPtmTutorialReplay の条件と一致） */
  var replayBlocked = ctx.ui.devReplayBlocked();
  ["devReplayPrologueBtn", "devReplayArea4Btn", "devReplayEndingBtn",
   "devReplayEmergencyFullBtn", "devReplayEmergencyRepeatBtn"]
    .forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.disabled = replayBlocked;
    });
  var devPtmUnlocked = !!(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked());
  var replayPtmBtn = document.getElementById("devReplayPtmBtn");
  if (replayPtmBtn) {
    replayPtmBtn.disabled = replayBlocked || !devPtmUnlocked;
  }
  var replayStatus = document.getElementById("devReplayStatus");
  if (replayStatus) {
    replayStatus.textContent = replayBlocked
      ? "バトル／古龍の塔ラン／他ガイド中は再生できません。ホーム等へ戻ってから確認してください"
      : "再生専用です。既読フラグ・報酬・セーブは一切書き換えず、終了後はホームへ戻ります" +
        (devPtmUnlocked
          ? "" : "（古龍の塔チュートリアルはRANK 10／仮RANK 10時のみ）");
  }
  /* 検証：Ver.1.2 Phase 1 基盤確認（表示専用）。相棒3隊の解決結果と
     実 inventory 集計を textContent で同期する。集計はDEV仮解放
     （未所持×1表示）と混ざらない実所持ベースであることを明示 */
  var phase1Status = document.getElementById("devPhase1Status");
  if (phase1Status && typeof ctx.save.getAllyProfiles === "function" &&
      typeof ctx.save.getDuplicateSummary === "function") {
    var allyLines = ctx.save.getAllyProfiles().map(function (prof) {
      return prof.id + "：" + prof.name + "（" + prof.teamName + "／" +
        (prof.locked ? "固定" : "可変") + "）顔=" +
        (prof.faceImage || "なし") +
        (prof.iconId ? "（iconId=" + prof.iconId + "）" : "");
    });
    var dup = ctx.save.getDuplicateSummary();
    var topText = dup.topSpares.slice(0, 5).map(function (t) {
      return t.name + "×" + t.count + "（貸出可能" + t.spare + "）";
    }).join("、") || "なし";
    phase1Status.textContent =
      "相棒3隊：" + allyLines.join(" ／ ") + "\n" +
      "実所持集計（DEV仮解放を含まない実 inventory）：所持" +
      dup.ownedKinds + "種類・総数" + dup.totalOwned + "体・重複" +
      dup.dupKinds + "種類・貸出可能" + dup.totalSpares +
      "体\n貸出可能上位5件：" + topText;
  }
  /* 検証：Ver.1.2 Phase 2A 緊急ミッション確認（メモリ上のみ） */
  if (typeof ctx.ui.syncDevEmergency === "function") {
    ctx.ui.syncDevEmergency();
  }
  /* 検証：Ver.1.2 Phase 2B 本戦リレー確認（メモリ上のみ） */
  if (typeof ctx.ui.syncDevRaid === "function") {
    ctx.ui.syncDevRaid();
  }
  /* 本戦中は歯車の「最初からやり直す」を無効化し、
     「中断して戻る」を確認付きリタイア（討伐失敗）へ寄せる */
  var raidOn = typeof ctx.battle.emergencyRaidActive === "function" &&
    ctx.battle.emergencyRaidActive();
  var resetBtnEl = document.getElementById("resetBtn");
  var retreatBtnEl = document.getElementById("menuRetreatBtn");
  if (resetBtnEl) resetBtnEl.disabled = !!clearSeq || raidOn;
  if (retreatBtnEl) {
    retreatBtnEl.textContent = raidOn ? "リタイア" : "中断して戻る";
  }
  if (note && raidOn) {
    note.hidden = false;
    note.textContent =
      "緊急ミッション本戦中はリタイアのみ選べます（討伐失敗扱い・Lv据え置き）";
  }
  var pvStatus = document.getElementById("devPvStatus");
  if (pvStatus) {
    pvStatus.textContent = ctx.state.pvStudio
      ? "PV撮影中：主セーブ・スリープ保存・報酬・実績への書き込み停止中。特大カットインはこの画面／バトル中の右端PV操作パネルから再生できます"
      : "バトル中は右端のPV操作パネルでコイン補充・カカシ化・スキル連発・緊急ミッション演出・部位アクション・特大カットインを切り替えられます";
  }
  var dataResetBtn = document.getElementById("dataResetBtn");
  if (dataResetBtn) {
    dataResetBtn.disabled = typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive();
  }
  var devTab = document.getElementById("menuTabDev");
  if (devTab) devTab.hidden = !D.ENABLE_DEV_TAB;
  var devPanel = document.getElementById("menuPanelDev");
  if (devPanel && !D.ENABLE_DEV_TAB) devPanel.hidden = true;
  /* 「最新バージョンを確認」ボタン（Ver.-66）：バトル中・未終了PTM中は
     無効化＋注記。判定・確認処理は index.html のPWAスクリプト側 */
  if (window.CPC_UPDATE && window.CPC_UPDATE.syncMenu) {
    window.CPC_UPDATE.syncMenu();
  }
};

ctx.ui.openMenuModal = function openMenuModal() {
  var el = document.getElementById("menuModal");
  if (!el || el.classList.contains("open")) return;
  ctx.state.menuOpenedAt = performance.now();
  /* メニュー開閉は音声復帰トリガー。あわせてBGMを止めずに約78%へ
     滑らかに下げる（サウンドOFF時は無音のまま。基準音量は不変） */
  if (typeof ctx.audio.ensureAudioReady === "function") ctx.audio.ensureAudioReady(true);
  if (typeof ctx.audio.setBgmDucked === "function") ctx.audio.setBgmDucked(true);
  if (typeof ctx.audio.cancelCoinClicks === "function") {
    ctx.audio.cancelCoinClicks(); // 一時停止中は硬貨SEを鳴らさない
  }
  /* 完全一時停止：WAVE遷移・カットイン終了・開幕演出タイマーも
     止め、閉じた瞬間に残り時間から再開する（battle.pauseForMenu） */
  if (typeof ctx.battle.pauseForMenu === "function") ctx.battle.pauseForMenu();
  ctx.ui.hideMenuConfirm();
  ctx.ui.selectMenuTab("settings"); // 初期表示は設定タブ
  ctx.ui.syncMenuState();
  ctx.ui.setInputsEnabled(el, true); /* 開くときのみ有効化（Ver.-85） */
  el.classList.add("open");
  var scroll = document.getElementById("menuScroll");
  if (scroll) scroll.scrollTop = 0;
};

/* skipResume=true は撤退・やり直し・データ初期化など、閉じた後に
   バトルへ戻らない遷移用（止めたタイマーを復活させない） */
ctx.ui.closeMenuModal = function closeMenuModal(skipResume) {
  var el = document.getElementById("menuModal");
  if (!el || !el.classList.contains("open")) return;
  el.classList.remove("open");
  ctx.ui.setInputsEnabled(el, false); /* 閉鎖時 blur＋disabled（Ver.-85） */
  ctx.ui.hideMenuConfirm();
  /* 閉じたらBGMを基準音量へ戻す（撤退・やり直し・リザルト遷移でも
     音量がズレないよう skipResume でも必ず戻す）＋音声復帰 */
  if (typeof ctx.audio.setBgmDucked === "function") ctx.audio.setBgmDucked(false);
  if (typeof ctx.audio.ensureAudioReady === "function") ctx.audio.ensureAudioReady(true);
  var now = performance.now();
  var dur = ctx.state.menuOpenedAt ? Math.max(0, now - ctx.state.menuOpenedAt) : 0;
  ctx.state.menuOpenedAt = 0;
  if (skipResume) return;
  if (typeof ctx.audio.resumeOpeningCoinSequence === "function") {
    ctx.audio.resumeOpeningCoinSequence(); // 未来の開幕着地分だけ再開
  }
  if (typeof ctx.state.lastT === "number") ctx.state.lastT = now;
  if (typeof ctx.state.ptmLastTickAt === "number") ctx.state.ptmLastTickAt = now;
  /* ウォッチドッグの時間監視（バナー・WAVE遷移・全滅・カットイン）は
     メニュー開放中の経過時間を数えず、閉じた直後にも誤発火させない */
  if (dur > 0) {
    if (typeof ctx.state.bannerShownAt === "number" && ctx.state.bannerShownAt) ctx.state.bannerShownAt += dur;
    if (typeof ctx.state.waveTransitionSince === "number" && ctx.state.waveTransitionSince) {
      ctx.state.waveTransitionSince += dur;
    }
    if (typeof ctx.state.allDownSince === "number" && ctx.state.allDownSince) ctx.state.allDownSince += dur;
  }
  /* WAVE遷移・カットイン・開幕演出を残り時間から再開する */
  if (typeof ctx.battle.resumeFromMenu === "function") {
    ctx.battle.resumeFromMenu(dur);
  }
};

ctx.ui.applyEcoMode = function applyEcoMode() {
  document.body.classList.toggle("eco-mode", ctx.state.ecoMode);
  if (typeof ctx.phys.renderer !== "undefined" && ctx.phys.renderer) {
    ctx.phys.renderer.setPixelRatio(ctx.save.rendererPixelRatio());
    if (typeof ctx.phys.resize === "function") ctx.phys.resize(); // バッファサイズへ即反映
  }
  ctx.save.updateEcoTestBadge();
};

ctx.ui.syncEcoTestUI = function syncEcoTestUI() {
  var ecoBtn = document.getElementById("ecoModeBtn");
  if (ecoBtn) {
    ecoBtn.textContent = ctx.state.ecoMode ? "ON" : "OFF";
    ecoBtn.classList.toggle("on", ctx.state.ecoMode);
    ecoBtn.setAttribute("aria-pressed", ctx.state.ecoMode ? "true" : "false");
  }
  var t60Btn = document.getElementById("ptmTest60Btn");
  if (t60Btn) {
    t60Btn.textContent = ctx.state.ptmTest60 ? "ON" : "OFF";
    t60Btn.classList.toggle("on", ctx.state.ptmTest60);
    t60Btn.setAttribute("aria-pressed", ctx.state.ptmTest60 ? "true" : "false");
  }
  var sel = document.getElementById("ptmForceGimmickSel");
  if (sel) sel.value = ctx.state.ptmForceGimmick;
  if (typeof ctx.ui.syncRankingOptInUI === "function") ctx.ui.syncRankingOptInUI();
  if (typeof ctx.ui.syncQuestPrepUI === "function") ctx.ui.syncQuestPrepUI();
  ctx.save.updateEcoTestBadge();
};

ctx.ui.syncRankingOptInUI = function syncRankingOptInUI() {
  var btn = document.getElementById("rankingOptInBtn");
  if (!btn) return;
  var on = !(ctx.save && ctx.save.saveData && ctx.save.saveData.rankingOptIn === false);
  btn.textContent = on ? "ON" : "OFF";
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-pressed", on ? "true" : "false");
};

/* 出撃準備モーダルのスキップ設定（Ver.-128）：脱inputの
   ボタン式トグルで設定タブとモーダル内を双方向同期する。
   skipQuestPrep===false が ON「確認する」、true が OFF「すぐ出撃」 */
ctx.ui.syncQuestPrepUI = function syncQuestPrepUI() {
  var skip = !!(ctx.save && ctx.save.saveData &&
    ctx.save.saveData.skipQuestPrep === true);
  var btn = document.getElementById("questPrepToggleBtn");
  if (btn) {
    btn.textContent = skip ? "OFF" : "ON";
    btn.classList.toggle("on", !skip);
    btn.setAttribute("aria-pressed", skip ? "false" : "true");
  }
  var skipBtn = document.getElementById("questPrepSkipBtn");
  if (skipBtn) {
    skipBtn.textContent = "次回から確認をスキップ：" +
      (skip ? "ON" : "OFF") + "（設定で戻せます）";
    skipBtn.setAttribute("aria-pressed", skip ? "true" : "false");
  }
};

/* ===== 共通API通信ラッパー（Ver.1.3）：AbortController 7000ms＋
   try/catch＋.catch(() => null) で #err 誤発火・unhandledrejection を
   絶対に発生させない ===== */
ctx.ui.apiFetch = function apiFetch(path, opts) {
  try {
    if (typeof fetch !== "function") return Promise.resolve(null);
    var base = (D && D.CPC_API_BASE) ? D.CPC_API_BASE : "https://cpc-api.mo3-style-com.workers.dev";
    var url = base + path;
    var o = opts || {};
    var fetchOpts = { method: o.method || "GET", mode: "cors", credentials: "omit" };
    if (o.body !== undefined) {
      fetchOpts.headers = { "Content-Type": "application/json" };
      fetchOpts.body = typeof o.body === "string" ? o.body : JSON.stringify(o.body);
    }
    var ac = (typeof AbortController === "function") ? new AbortController() : null;
    var timer = null;
    if (ac) {
      fetchOpts.signal = ac.signal;
      timer = setTimeout(function () {
        try { ac.abort(); } catch (e) {}
      }, o.timeoutMs || 7000);
    }
    return Promise.resolve().then(function () {
      return fetch(url, fetchOpts);
    }).then(function (res) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!res || !res.ok) return null;
      return res.json().catch(function () { return null; });
    }, function () {
      if (timer) { clearTimeout(timer); timer = null; }
      return null;
    }).catch(function () {
      if (timer) { clearTimeout(timer); timer = null; }
      return null;
    });
  } catch (e) {
    return Promise.resolve(null);
  }
};

ctx.ui.detectTelemetryDevice = function detectTelemetryDevice() {
  try {
    var ua = (navigator && navigator.userAgent) ? navigator.userAgent : "";
    if (/iPad|iPhone|iPod/i.test(ua) ||
        (navigator && navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
      return "ios";
    }
    if (/Android/i.test(ua)) return "android";
    if (/Windows|Macintosh|Linux|CrOS/i.test(ua)) return "pc";
  } catch (e) {}
  return "other";
};

ctx.ui.getPlaySource = function getPlaySource() {
  try {
    var raw = new URLSearchParams(location.search).get("src");
    var src = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
    if (src && !localStorage.getItem("cpc_play_src")) localStorage.setItem("cpc_play_src", src);
    return String(localStorage.getItem("cpc_play_src") || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
  } catch (e) { return ""; }
};
ctx.ui.sendTelemetryPing = function sendTelemetryPing(reason) {
  try {
    if (ctx.save.devTestActive()) return Promise.resolve(null);
    var sd = ctx.save.saveData;
    if (!sd || !sd.playerId) return Promise.resolve(null);
    var isPwa = false;
    try {
      isPwa = Boolean(
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        window.navigator.standalone === true
      );
    } catch (e) {}
    var rank = Math.max(1, Math.floor(Number(ctx.save.profile && ctx.save.profile.rank) || 1));
    var maxArea = 0;
    if (Array.isArray(ctx.save.MISSIONS)) {
      ctx.save.MISSIONS.forEach(function (m) {
        if (m && m.cleared === true) {
          var a = Math.floor(Number(m.area) || 0);
          if (a > maxArea) maxArea = a;
        }
      });
    }
    if (maxArea > 8) maxArea = 8;
    var tutorialDone = Boolean(sd.tutorialDone);
    var freeGachaDone = Boolean(sd.hasClaimedFreeTenPull);
    var towerBestFloor = Math.max(0, Math.floor(Number(
      ctx.ptm && typeof ctx.ptm.ptmBestFloor === "function" ? ctx.ptm.ptmBestFloor() : 0
    ) || 0));
    var emergencyReached = Boolean(sd.emergency && (sd.emergency.firstSpawnDone || sd.emergency.active));
    var snap = [
      rank, maxArea, tutorialDone ? 1 : 0, freeGachaDone ? 1 : 0,
      towerBestFloor, emergencyReached ? 1 : 0
    ].join("|");
    var now = Date.now();
    if (ctx.state.lastPingSnap === snap && (now - (ctx.state.lastPingAt || 0)) < 300000) {
      return Promise.resolve(null);
    }
    ctx.state.lastPingSnap = snap;
    ctx.state.lastPingAt = now;
    return ctx.ui.apiFetch("/api/ping", {
      method: "POST",
      body: {
        player_id: sd.playerId,
        is_pwa: isPwa,
        device: ctx.ui.detectTelemetryDevice(),
        rank: rank,
        max_area: maxArea,
        tutorial_done: tutorialDone,
        free_gacha_done: freeGachaDone,
        tower_best_floor: towerBestFloor,
        emergency_reached: emergencyReached,
        source: ctx.ui.getPlaySource(),
        app_version: "2026-12-31-141"
      }
    }).catch(function () { return null; });
  } catch (e) {
    return Promise.resolve(null);
  }
};

/* ===== 古龍の塔 ソロランキングモーダル（Ver.1.3） ===== */
ctx.ui.hasOtherOverlayOpen = function hasOtherOverlayOpen() {
  var showIds = [
    "partyScreen", "gachaScreen", "dexScreen", "awakenScreen",
    "emergencyScreen", "storyScreen", "prologueScreen"
  ];
  for (var i = 0; i < showIds.length; i++) {
    var el = document.getElementById(showIds[i]);
    if (el && el.classList.contains("show")) return true;
  }
  var openIds = ["menuModal", "monDetailModal"];
  for (var j = 0; j < openIds.length; j++) {
    var m = document.getElementById(openIds[j]);
    if (m && m.classList.contains("open")) return true;
  }
  return false;
};

ctx.ui.towerRankPartyHtml = function towerRankPartyHtml(party) {
  if (!Array.isArray(party) || !party.length) return "";
  return '<div class="tr-party">' + party.slice(0, 5).map(function (entry) {
    var id = entry && typeof entry === "object" ? entry.id : entry;
    var aw = !!(entry && typeof entry === "object" && entry.aw);
    var mon = id && ctx.save.MONSTERS ? ctx.save.MONSTERS[id] : null;
    if (!mon) return "";
    var src = ctx.save.monsterArt(mon);
    var style = mon.artPos
      ? "object-position:" + mon.artPos + ";transform:scale(" + mon.artScale +
        ");transform-origin:" + mon.artPos
      : "transform:scale(2.35);transform-origin:50% 40%";
    return '<span class="tr-face' + (aw ? " aw" : "") + '">' +
      '<img draggable="false" src="' + src + '" alt="" decoding="async" style="' + style + '">' +
      (aw ? '<span class="tr-aw-mark" aria-label="覚醒">★</span>' : "") +
      "</span>";
  }).join("") + "</div>";
};

ctx.ui.towerRankRowHtml = function towerRankRowHtml(item, isMeCard) {
  var rank = Math.max(1, Math.floor(Number(item.rank) || 0));
  var medalCls = rank === 1 ? " r1" : (rank === 2 ? " r2" : (rank === 3 ? " r3" : ""));
  var rankLabel = rank === 1 ? "🥇 1位" : (rank === 2 ? "🥈 2位" : (rank === 3 ? "🥉 3位" : rank + "位"));
  var name = ctx.ui.escapeHtmlText((item.player_name || "冒険者").slice(0, 10));
  var floor = Math.max(0, Math.floor(Number(item.best_floor) || 0));
  var coins = Math.max(0, Math.floor(Number(item.coins) || 0));
  var rooms = Math.max(0, Math.floor(Number(item.rooms) || 0));
  var isMe = Boolean(item.is_me || isMeCard);
  return '<div class="tr-row' + (isMe ? " is-me" : "") + (isMeCard ? " tr-me-card" : "") + '">' +
    '<div class="tr-rank' + medalCls + '">' + rankLabel + "</div>" +
    '<div class="tr-main">' +
      '<div class="tr-top">' +
        '<span class="tr-name">' + name + (isMe ? '<span class="tr-me-tag">YOU</span>' : "") + "</span>" +
        '<span class="tr-floor"><b>' + floor + "F</b></span>" +
      "</div>" +
      '<div class="tr-meta">' +
        "<span>🪙 " + ctx.battle.fmtNum(coins) + "</span>" +
        "<span>🚪 " + rooms + "部屋</span>" +
      "</div>" +
      ctx.ui.towerRankPartyHtml(item.party) +
    "</div>" +
  "</div>";
};

ctx.ui.updateTowerRankFooterNote = function updateTowerRankFooterNote() {
  var note = document.getElementById("towerRankFootNote");
  if (!note) return;
  var unlocked = !!(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked());
  if (ctx.state.towerRankLockedView || !unlocked) {
    note.textContent = "エリア4初級クリアで挑戦＆参加できます";
  } else if (ctx.save.saveData && ctx.save.saveData.rankingOptIn === false) {
    note.textContent = "ランキング参加：OFF（設定で変更可）";
  } else {
    note.textContent = "ランキング参加：ON（塔クリアで自動登録）";
  }
};

ctx.ui.renderTowerRankingData = function renderTowerRankingData(data) {
  var body = document.getElementById("towerRankBody");
  var totalEl = document.getElementById("towerRankTotal");
  if (!body) return;
  if (!data || data.ok === false) {
    if (totalEl) totalEl.textContent = "";
    body.innerHTML =
      '<div class="tr-state">' +
        "<p>ランキングを取得できませんでした。<br><small>通信環境をご確認のうえ再読み込みしてください。</small></p>" +
        '<button type="button" class="tr-retry-btn" id="towerRankRetryBtn">再読み込み</button>' +
      "</div>";
    var retryBtn = document.getElementById("towerRankRetryBtn");
    if (retryBtn) retryBtn.addEventListener("click", function () { ctx.ui.fetchTowerRanking(); });
    return;
  }
  var list = Array.isArray(data.top) ? data.top
    : (Array.isArray(data.rankings) ? data.rankings
      : (Array.isArray(data.entries) ? data.entries
        : (Array.isArray(data.items) ? data.items : [])));
  var total = Math.max(list.length, Math.floor(Number(data.total) || 0));
  if (totalEl) totalEl.textContent = "参加者 " + ctx.battle.fmtNum(total) + "人";
  if (!list.length) {
    body.innerHTML = '<div class="tr-state"><p>まだランキング記録がありません。<br><small>最初の挑戦者を目指しましょう！</small></p></div>';
    return;
  }
  var html = "";
  if (data.me && typeof data.me === "object") {
    html += '<div class="tr-section-label">あなたの現在順位</div>' +
      ctx.ui.towerRankRowHtml(data.me, true);
  }
  html += '<div class="tr-section-label">TOP ' + Math.min(50, list.length) + "</div>" +
    '<div class="tr-list">' +
    list.slice(0, 50).map(function (item, idx) {
      var normalized = item && typeof item === "object" ? Object.assign({}, item) : {};
      if (!normalized.rank) normalized.rank = idx + 1;
      return ctx.ui.towerRankRowHtml(normalized, false);
    }).join("") +
    "</div>";
  body.innerHTML = html;
};

ctx.ui.fetchTowerRanking = function fetchTowerRanking() {
  var body = document.getElementById("towerRankBody");
  if (!body) return Promise.resolve(null);
  var seq = (ctx.state.towerRankFetchSeq || 0) + 1;
  ctx.state.towerRankFetchSeq = seq;
  body.innerHTML = '<div class="tr-state"><p>読み込み中...</p></div>';
  var pid = (ctx.save.saveData && ctx.save.saveData.playerId) ? ctx.save.saveData.playerId : "";
  var qs = "?limit=50" + (pid ? "&player_id=" + encodeURIComponent(pid) : "");
  return ctx.ui.apiFetch("/api/tower/ranking" + qs, { method: "GET" }).then(function (data) {
    if (ctx.state.towerRankFetchSeq !== seq) return null;
    ctx.ui.renderTowerRankingData(data);
    return data;
  }).catch(function () {
    if (ctx.state.towerRankFetchSeq === seq) ctx.ui.renderTowerRankingData(null);
    return null;
  });
};

ctx.ui.openTowerRankingModal = function openTowerRankingModal(opts) {
  var modal = document.getElementById("towerRankingModal");
  if (!modal) return;
  ctx.state.towerRankLockedView = !!(opts && opts.lockedView);
  ctx.ui.updateTowerRankFooterNote();
  modal.classList.add("open");
  ctx.state.overlayScreenOpen = true;
  if (ctx.battle && typeof ctx.battle.syncBattleLoop === "function") ctx.battle.syncBattleLoop();
  ctx.ui.fetchTowerRanking();
};

ctx.ui.closeTowerRankingModal = function closeTowerRankingModal() {
  var modal = document.getElementById("towerRankingModal");
  if (modal) modal.classList.remove("open");
  ctx.state.towerRankLockedView = false;
  if (!ctx.ui.hasOtherOverlayOpen()) {
    ctx.state.overlayScreenOpen = false;
    if (ctx.battle && typeof ctx.battle.syncBattleLoop === "function") ctx.battle.syncBattleLoop();
  }
};

/* ================= ミッション選択・リザルトの画面遷移 ================= */
ctx.ui.fmtTime = function fmtTime(ms) {
  var cs = Math.floor(ms / 10), s = Math.floor(cs / 100), m = Math.floor(s / 60);
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  return pad(m) + ":" + pad(s % 60) + "." + pad(cs % 100);
};

ctx.ui.updateAreaBallRate = function updateAreaBallRate() {
  var el = document.getElementById("areaBallRate");
  if (!el) return;
  if (ctx.state.questView !== "stages") { // 第1層は簡潔な1行案内
    el.textContent = "エリアを選んで難易度へ進もう";
    return;
  }
  /* 本番固定（蒼88・紅10・金2）。検証の珠ドロップ強制は
     バトル内の抽選だけに効き、この案内表示は変えない */
  el.innerHTML = "蒼珠<b>88%</b>・紅珠<b>10%</b>・金珠<b>2%</b>／全枠コンプで報酬GET！";
};

/* スキル表示行（箱専用N4体は「スキル：なし」） */
ctx.ui.skillLineHtml = function skillLineHtml(mon) {
  if (mon.noSkill) return "<b>スキル：なし</b>（通常攻撃のみ）";
  return "<b>" + mon.skillName + "</b>：" + ctx.save.skillDescEff(mon);
};

/* 珠スロット1枠（クエストカード／リザルト共通）。
   未入手＝暗色背景＋青／赤／金の？ボール＋蒼珠／紅珠／金珠ラベル、
   開放済み＝モンスター点灯（ラベルなし・枠色のみで色種別表示） */
ctx.ui.boxSlotHtml = function boxSlotHtml(box, opened, extraClass) {
  var mon = ctx.save.MONSTERS[box.id];
  var colorLabel = box.color === "gold" ? "金珠"
    : box.color === "red" ? "紅珠" : "蒼珠";
  if (!opened) {
    return '<span class="m-slot box-slot ' + box.color + (extraClass || "") +
      '" role="img" aria-label="未入手の' + colorLabel + '枠">' +
      '<span class="m-orb ' + box.color + '" aria-hidden="true"></span>' +
      '<span class="m-box-label">' + colorLabel + "</span></span>";
  }
  /* 透過立ち絵（battleSprite）＋属性グラデーション背景で全身表示
     （珠専用N4体もVer.2026-12-26-28で同じ表示に統一） */
  return '<span class="m-slot box-slot opened sprite-slot elem-' + mon.element +
    " " + box.color + (extraClass || "") +
    '" data-mon-detail="' + mon.id + '" role="button" tabindex="0" aria-label="開放済みの' +
    colorLabel + "枠：" + mon.name + '。タップで詳細">' +
    '<img class="sprite-img" draggable="false" src="' + mon.battleSprite + '" alt="' + mon.name +
    '"></span>';
};

/* コンプ報酬枠（旧BONUS位置）：アイコン＋レアバッジ＋ラベル、
   初回コンプ達成後はGET!スタンプ */
ctx.ui.compSlotHtml = function compSlotHtml(def, claimed, extraClass) {
  /* エリア8上級W報酬：SRエクリプティ＋龍玉500個を1枠に
     複合表示（キャラ詳細タップ・GET!スタンプ付き） */
  if (def.comp && def.compRainbow) {
    var wmon = ctx.save.MONSTERS[def.comp];
    return '<span class="m-slot comp-slot w-comp sprite-slot elem-' +
      wmon.element + (claimed ? " claimed" : "") + (extraClass || "") +
      '" data-mon-detail="' + wmon.id + '" data-mon-detail-reveal="1"' +
      ' role="button" tabindex="0" aria-label="コンプW報酬 ' + wmon.name +
      "（" + wmon.rarity + "）＋龍玉×" + def.compRainbow +
      (claimed ? "（取得済み）" : "（未取得）") + '。タップで詳細">' +
      '<span class="comp-label">コンプW報酬</span>' +
      '<img class="sprite-img" draggable="false" src="' + wmon.battleSprite +
      '" alt="' + wmon.name + '">' +
      '<span class="comp-rarity">' + wmon.rarity + "</span>" +
      '<span class="w-comp-rainbow">' + '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false">' +
      '×' + def.compRainbow + "</span>" +
      (claimed ? '<span class="comp-stamp">GET!</span>' : "") + "</span>";
  }
  /* エリア5〜8のコンプ報酬は龍玉（キャラ枠ではなく通貨枠。
     タップ詳細は付けない） */
  if (def.compRainbow) {
    return '<span class="m-slot comp-slot rainbow-comp' +
      (claimed ? " claimed" : "") + (extraClass || "") +
      '" role="img" aria-label="コンプ報酬 龍玉×' + def.compRainbow +
      (claimed ? "（取得済み）" : "（未取得）") + '">' +
      '<span class="comp-label">コンプ報酬</span>' +
      '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false">' +
      '<span class="comp-rainbow-num">×' + def.compRainbow + "</span>" +
      (claimed ? '<span class="comp-stamp">GET!</span>' : "") + "</span>";
  }
  var mon = ctx.save.MONSTERS[def.comp];
  /* コンプ報酬も透過立ち絵＋属性グラデーションで全身表示 */
  var compImg = '<img class="sprite-img" draggable="false" src="' + mon.battleSprite +
    '" alt="' + mon.name + '">';
  return '<span class="m-slot comp-slot' + (claimed ? " claimed" : "") +
    " sprite-slot elem-" + mon.element +
    (extraClass || "") + '" data-mon-detail="' + mon.id +
    '" data-mon-detail-reveal="1" role="button" tabindex="0" aria-label="コンプ報酬 ' + mon.name +
    "（" + mon.rarity + "）" + (claimed ? "取得済み" : "未取得") +
    '。タップで詳細">' +
    '<span class="comp-label">コンプ報酬</span>' + compImg +
    '<span class="comp-rarity">' + mon.rarity + "</span>" +
    (claimed ? '<span class="comp-stamp">GET!</span>' : "") + "</span>";
};

/* 難易度帯クラス（将来「極・上級」をデータ追加するだけで
   .diff-extreme が付く。現行データは初級／中級／上級のみ） */
ctx.ui.diffClass = function diffClass(m) {
  var d = String(m.difficulty || ""), lv = String(m.level || "");
  if (d.indexOf("extreme") >= 0 || lv.indexOf("極") >= 0) return "diff-extreme";
  if (/beginner$/.test(d) || lv === "初級") return "diff-beginner";
  if (/middle$/.test(d) || lv === "中級") return "diff-intermediate";
  return "diff-advanced"; // upper／上級
};

ctx.ui.isExtremeMission = function isExtremeMission(m) {
  return !!(m && /_extreme$/.test(String(m.difficulty || "")));
};
ctx.ui.isExtremeUnlocked = function isExtremeUnlocked() {
  return ctx.save.MISSIONS.some(function (m) {
    return m && m.difficulty === "castle_upper" && m.cleared === true;
  });
};
ctx.ui.visibleMissionCount = function visibleMissionCount() {
  var extremeOk = ctx.ui.isExtremeUnlocked();
  return ctx.save.MISSIONS.filter(function (m) {
    return extremeOk || !ctx.ui.isExtremeMission(m);
  }).length;
};

/* エリア単位の箱・コンプ進捗（第1層バナー表示用。集計のみで
   Phase2-Aの確率・割り当て・コンプ判定には触れない） */
ctx.ui.areaProgress = function areaProgress(areaId) {
  var boxOpened = 0, boxTotal = 0, compDone = 0, compTotal = 0;
  var extremeOk = ctx.ui.isExtremeUnlocked();
  ctx.save.MISSIONS.forEach(function (m) {
    if (m.area !== areaId) return;
    if (!extremeOk && ctx.ui.isExtremeMission(m)) return;
    var def = ctx.save.STAGE_BOXES[m.difficulty];
    if (!def) return;
    boxTotal += def.boxes.length;
    def.boxes.forEach(function (_, bi) {
      if (m.boxes && m.boxes[bi]) boxOpened++;
    });
    compTotal++;
    if (m.compClaimed) compDone++;
  });
  return { boxOpened: boxOpened, boxTotal: boxTotal,
    compDone: compDone, compTotal: compTotal };
};

/* 左下scroll誘導＋下端フェード＋右端細インジケーターの表示判定。
   スクロール余地があり最下部（残り20px）未到達の間だけ表示し、
   最下部到達・スクロール不要時はフェードアウト／非表示にする */
ctx.ui.updateQuestScrollGuide = function updateQuestScrollGuide() {
  var list = document.getElementById("missionList");
  var guide = document.getElementById("questScrollGuide");
  if (!list || !guide) return;
  var max = list.scrollHeight - list.clientHeight;
  var remaining = max - list.scrollTop;
  var show = max > 4 && remaining > 20;
  guide.classList.toggle("show", show);
  var fade = document.getElementById("questScrollFade");
  if (fade) fade.classList.toggle("show", show);
  var rail = document.getElementById("questScrollRail");
  var thumb = document.getElementById("questScrollThumb");
  if (rail && thumb) {
    rail.classList.toggle("show", max > 4);
    if (max > 4) {
      var railH = rail.clientHeight;
      var thumbH = Math.max(28, Math.round(railH * list.clientHeight / list.scrollHeight));
      thumb.style.height = thumbH + "px";
      thumb.style.transform = "translateY(" +
        Math.round((railH - thumbH) * list.scrollTop / max) + "px)";
    }
  }
};

/* クエスト段階解放（案1・Ver.-36）：初期はエリア1初級のみ。
   各エリア内は初級→中級→上級、前エリア上級→次エリア初級。
   ミッションはエリア順に並ぶため「直前ステージのクリア」で
   一括判定でき、クリア済み自体も解放扱い（既存セーブの
   既得権保護：クリア済み・その先が閉じることはない）。
   極上級3ステージは分岐解放（エリア8上級クリアで一斉解放） */
ctx.ui.missionUnlocked = function missionUnlocked(idx) {
  var m = ctx.save.MISSIONS[idx];
  if (!m) return false;
  if (ctx.ui.isExtremeMission(m)) return ctx.ui.isExtremeUnlocked();
  if (idx === 0 || m.cleared) return true;
  var prev = ctx.save.MISSIONS[idx - 1];
  return !!(prev && prev.cleared);
};
ctx.ui.areaUnlocked = function areaUnlocked(areaId) {
  var idx = ctx.save.MISSIONS.findIndex(function (m) {
    return m.area === areaId;
  });
  return idx >= 0 && ctx.ui.missionUnlocked(idx);
};
ctx.ui.missionLockText = function missionLockText(idx) {
  var m = ctx.save.MISSIONS[idx];
  if (ctx.ui.isExtremeMission(m)) return "エリア8上級（終焉の祭壇）クリアで解放";
  var prev = ctx.save.MISSIONS[idx - 1];
  if (!prev) return "";
  /* 第1層カード右端の大きな鍵と重複するため、文頭の鍵は付けない
     （Ver.-72。第2層の解放条件行でも同じ文言で1行に収める） */
  return prev.name + "・" + prev.level + "をクリアで解放";
};

/* クエスト2階層描画（単一ステート questView: areas／stages＋
   selectedArea）。resetScroll=true の遷移ではリスト先頭へ戻して
   scroll誘導を再評価する */
ctx.ui.renderMission = function renderMission(resetScroll) {
  if (ctx.state.questView !== "stages") ctx.state.questView = "areas";
  var inStages = ctx.state.questView === "stages";
  document.getElementById("profileName").textContent = ctx.save.profile.name;
  document.getElementById("profileRank").textContent = ctx.save.profile.rank;
  document.getElementById("profileExpText").textContent =
    "あと " + ctx.battle.fmtNum(Math.max(0, ctx.save.profile.expNext - ctx.save.profile.exp));
  document.getElementById("profileExpFill").style.width =
    Math.min(100, ctx.save.profile.exp / ctx.save.profile.expNext * 100) + "%";
  document.getElementById("profileCoins").textContent = ctx.battle.fmtNum(ctx.save.profile.coins);
  ctx.ui.updateAreaBallRate();
  ctx.ui.updateMenuActionButtons();
  document.getElementById("areaName").textContent = inStages
    ? ctx.save.AREAS[ctx.state.selectedArea].name // 第2層はエリア名のみ中央（見切れ防止）
    : "クエストエリア選択";
  document.getElementById("areaBackBtn").setAttribute("aria-label",
    inStages ? "エリア一覧へ戻る" : "ホームへ戻る");
  var screen = document.getElementById("missionScreen");
  screen.classList.toggle("quest-stages", inStages);
  screen.classList.toggle("area2", inStages && ctx.state.selectedArea === 2);
  screen.classList.toggle("area3", inStages && ctx.state.selectedArea === 3);
  screen.classList.toggle("area4", inStages && ctx.state.selectedArea === 4);
  screen.classList.toggle("area5", inStages && ctx.state.selectedArea === 5);
  screen.classList.toggle("area6", inStages && ctx.state.selectedArea === 6);
  screen.classList.toggle("area7", inStages && ctx.state.selectedArea === 7);
  screen.classList.toggle("area8", inStages && ctx.state.selectedArea === 8);
  var html = "";
  if (!inStages) {
    /* 第1層：エリア一覧（AREASを縦に増やすだけで将来エリア・
       イベント枠もそのまま並ぶリスト構造） */
    Object.keys(ctx.save.AREAS).map(Number).sort(function (a, b) { return a - b; })
      .forEach(function (a) {
        var prog = ctx.ui.areaProgress(a);
        var complete = prog.compTotal > 0 && prog.compDone >= prog.compTotal;
        var pct = prog.boxTotal ? Math.round(prog.boxOpened / prog.boxTotal * 100) : 0;
        var unlocked = ctx.ui.areaUnlocked(a);
        var firstIdx = ctx.save.MISSIONS.findIndex(function (m) {
          return m.area === a;
        });
        html += '<button class="area-card area-theme-' + a +
          (unlocked ? "" : " locked") + '" type="button" data-area="' + a +
          '" aria-label="エリア' + a + " " + ctx.save.AREAS[a].name +
          (unlocked ? 'の難易度選択へ' : '（ロック中）') + '">' +
          '<span class="ac-no" aria-hidden="true">' + a + "</span>" +
          '<span class="ac-main">' +
          '<span class="ac-title">エリア' + a + "｜" + ctx.save.AREAS[a].name + "</span>" +
          (unlocked
            ? '<span class="ac-progress"><span>珠 ' + prog.boxOpened + "/" + prog.boxTotal +
              '</span><span>コンプ ' + prog.compDone + "/" + prog.compTotal + "</span>" +
              (complete ? '<span class="ac-complete">COMPLETE!!</span>' : "") + "</span>" +
              '<span class="ac-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>'
            : '<span class="ac-progress"><span class="ac-lock">' +
              ctx.ui.missionLockText(firstIdx) + "</span></span>") +
          '</span><span class="ac-arrow" aria-hidden="true">' +
          (unlocked ? "›" : "🔒") + "</span></button>";
      });
  } else {
    /* 第2層：選択エリアの難易度カード（極上級はエリア8上級
       クリア前は完全隠蔽、クリア後は4枚目 .diff-extreme として表示） */
    if (ctx.state.selectedArea === 2) {
      html += '<div class="quest-area-tip">💡 左壁（エリア1初級コンプ報酬のリーフホーン）や対策編成を揃えて挑もう！時限ボムは手前に落として解除！</div>';
    }
    if (ctx.state.selectedArea === 5) {
      html += '<div class="quest-area-tip">💡 敵リーダーがカウント0で「大樹の根の突上げ」を発動！モスリンで大幅軽減・トレントロードで即解除・リーダー先手撃破で封じよう！</div>';
    }
    if (ctx.state.selectedArea === 6) {
      html += '<div class="quest-area-tip">💡 敵リーダーが「流砂の渦」＋「黄金の宝玉」を発動！黄金の宝玉を手前に落として全体ダメージ＆銀4枚＆全ゲージ+1！</div>';
    }
    if (ctx.state.selectedArea === 7) {
      html += '<div class="quest-area-tip">💡 「天空の突風」中は落ちているコインが左右へ流されるよ！突風終了後の帯電タイムはスキルゲージ2倍！</div>';
    }
    if (ctx.state.selectedArea === 8) {
      html += '<div class="quest-area-tip">💡 左右交互の「暗黒の引力」は物理壁で完全ブロック、幻影壁で中央へワープ還元！上級コンプはW報酬だよ！</div>';
    }
    var extremeOk = ctx.ui.isExtremeUnlocked();
    ctx.save.MISSIONS.forEach(function (m, idx) {
      if (m.area !== ctx.state.selectedArea) return;
      if (!extremeOk && ctx.ui.isExtremeMission(m)) return;
      var unlocked = ctx.ui.missionUnlocked(idx);
      var boxDef = ctx.save.STAGE_BOXES[m.difficulty];
      var slots = boxDef.boxes.map(function (box, bi) {
        return ctx.ui.boxSlotHtml(box, !!(m.boxes && m.boxes[bi]));
      }).join("") + ctx.ui.compSlotHtml(boxDef, !!m.compClaimed);
      var record = !unlocked
        ? '<span class="rec-label">解放条件</span><span>' +
          ctx.ui.missionLockText(idx) + "</span>"
        : m.cleared
        ? '<span class="rec-label">レコード</span><span>◎ ' + ctx.battle.fmtNum(m.recordCoins) +
          ' 枚</span><span class="rec-time">TIME ' + ctx.ui.fmtTime(m.recordTimeMs) + "</span>"
        : '<span class="rec-label">レコード</span><span>まだクリアしていない</span>';
      html += '<article class="mission-card ' + ctx.ui.diffClass(m) +
        (m.cleared ? " cleared" : "") + (unlocked ? "" : " locked") +
        (m.area >= 2 && m.area <= 8 ? " area" + m.area : "") + '">' +
        (m.cleared ? '<div class="clear-badge"><span>CLEAR!</span></div>' : "") +
        '<div class="m-ribbon">' + m.name + "・" + m.level + "</div>" +
        '<div class="m-record">' + record + "</div>" +
        '<div class="m-mid">' + slots + "</div>" +
        (m.gimmick ? '<div class="m-gimmick">' + m.gimmick + '</div>' : "") +
        '<div class="m-foot"><span class="m-meta"><span class="meta-label">ラウンド</span>' +
        ctx.save.STAGE_DIFFICULTY[m.difficulty].waves.length +
        ' ／ EXP ' + m.exp + '</span>' +
        '<button class="start-btn" type="button" data-mission="' + idx + '"' +
        (unlocked ? "" : " disabled") +
        ' aria-label="' + m.name + "・" + m.level +
        (unlocked ? 'をスタート">スタート' : '（ロック中）">🔒 ロック中') +
        "</button></div>" +
        "</article>";
    });
  }
  var list = document.getElementById("missionList");
  list.innerHTML = html;
  list.querySelectorAll(".area-card").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.audio.enterMenuBgm();
      var areaId = parseInt(btn.getAttribute("data-area"), 10);
      if (!ctx.ui.areaUnlocked(areaId)) return; // ロック中エリアへ遷移しない
      ctx.state.selectedArea = areaId;
      ctx.state.questView = "stages";
      ctx.ui.renderMission(true);
      ctx.ui.preloadAreaAssets(ctx.state.selectedArea);
    });
  });
  list.querySelectorAll(".start-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var idx = parseInt(btn.getAttribute("data-mission"), 10);
      /* 出撃準備モーダル（Ver.-128）の差し込みはこの経路だけ。
         ガイド進行中／pending（案内ズレ防止）とスキップ設定ONは
         モーダルを出さず直接出撃する。再戦系は従来通り即時 */
      if (ctx.state.postGachaGuide ||
          (typeof ctx.ui.postGachaGuidePending === "function" &&
           ctx.ui.postGachaGuidePending()) ||
          (ctx.save.saveData && ctx.save.saveData.skipQuestPrep === true)) {
        ctx.ui.startMission(idx);
      } else {
        ctx.ui.openQuestPrepModal(idx);
      }
    });
  });
  if (resetScroll) list.scrollTop = 0;
  ctx.ui.updateQuestScrollGuide();
  requestAnimationFrame(ctx.ui.updateQuestScrollGuide);
};

ctx.ui.resetCounters = function resetCounters() {
  ctx.state.fallenCount = 0; ctx.state.combo = 0;
  ctx.battle.resetBattleSystems();
  ctx.state.laneCounts = [0,0,0,0,0]; ctx.state.laneBoxCounts = [0,0,0,0,0];
  ctx.state.laneStock = [0,0,0,0,0]; ctx.state.laneCharge = [0,0,0,0,0];
  ctx.state.activePointers = {};
  ctx.battle.cancelCoinRain();
  ctx.state.comboEl.classList.remove("show");
  document.body.classList.remove("fever");
};

/* スタート／もう一度遊ぶ：このタップで音が有効化され、開幕セットアップ
   演出からバトルが始まる（追加タップは不要）。BGMはメニュー曲／
   クリア曲を止めて通常バトル曲へ切り替える（resetBattle内の
   initWaveでも同じ指定になる） */
/* バトル開始前にロード画面（案内役TIPS）を挟む。
   スリープ再開・再開画面からの再スタートは skipLoading で即開始 */
ctx.ui.startMission = function startMission(idx, skipLoading) {
  if (!ctx.ui.missionUnlocked(idx)) return; // ロック中ステージ開始ガード
  if (typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial(); // 通常クエスト開始時は案内を畳む（Ver.-54）
  }
  /* 導線中にそのまま出撃したら案内は終了して通常プレイへ（Ver.-52） */
  if (ctx.state.postGachaGuide ||
      (typeof ctx.ui.postGachaGuidePending === "function" &&
       ctx.ui.postGachaGuidePending())) ctx.ui.completePostGachaGuide();
  if (skipLoading) { ctx.ui.startMissionNow(idx); return; }
  ctx.audio.ensureAudio(true);
  ctx.ui.showLoadingScreen(function () { ctx.ui.startMissionNow(idx); });
};

ctx.ui.startMissionNow = function startMissionNow(idx) {
  ctx.ui.cleanupAllInputs(); /* バトル中は入力欄を残さない（Ver.-85） */
  ctx.audio.ensureAudio(true);
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun) { // 通常クエスト開始時はPTMを破棄
    ctx.state.ptmRun = null;
    document.body.classList.remove("ptm-battle", "ptm-hurry");
    if (typeof ctx.ptm.ptmHideScreens === "function") ctx.ptm.ptmHideScreens();
  }
  ctx.battle.clearSleepSave(); // 新規バトル開始で古いスリープ保存は消去
  ctx.ui.cancelResultOpening(); // リザルト自動開封の途中なら止める
  ctx.state.currentMissionIndex = idx;
  ctx.state.selectedArea = ctx.save.MISSIONS[idx].area || 1;
  ctx.state.questView = "stages"; // バトル後は直前エリアの難易度選択へ戻る
  ctx.state.screen = "battle";
  ctx.state.resultCounted = false;
  ctx.state.battleStartAt = 0; ctx.state.clearTimeMs = 0; ctx.state.clearTimeFrozen = false;
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  ctx.ui.closePartyGachaScreens();
  ctx.ui.setBottomNav(false); // バトル中は下部ナビ非表示
  ctx.battle.hideBattleBanner();
  var isExtremeStart = ctx.ui.isExtremeMission(ctx.save.MISSIONS[idx]);
  ctx.battle.resetBattle(isExtremeStart); // WAVE 1・敵HP・ターン・プレイヤーHP・保持ボールを初期状態へ
  ctx.ui.prefetchPartyCutinImages(); // スキル発動時にカットインが遅れないよう先読み
  if (isExtremeStart) {
    ctx.audio.fadeOutBgm(200); // 極上級1WAVE決戦はBOSS WARNING静寂→FINAL ROUNDでボス曲開始
  } else {
    ctx.audio.setBgm(ctx.battle.battleBgmId()); // メニュー曲／クリア曲を止めて通常バトル曲（エリア別）を開始
  }
  ctx.ui.resetCounters();
  ctx.battle.startOpeningSetup(); // 初期配置完了状態で即スタート
  ctx.battle.updateHud();
  ctx.battle.syncBattleLoop(); // バトル開始：描画ループ開始
};

/* ミッション選択へ戻る（リザルト／ゲームオーバーから）。
   裏の盤面は初期配置に戻し、次のスタートに備える。BGMは遷移した
   瞬間にクリア曲を止めてメニュー曲を開始する（ゲームオーバー時は
   既にメニュー曲なので止め直さずそのまま継続する） */
ctx.ui.goMissionSelect = function goMissionSelect() {
  if (typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial();
  }
  ctx.audio.ensureAudio(true);
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun) {
    ctx.state.ptmRun = null;
    document.body.classList.remove("ptm-battle", "ptm-hurry");
    if (typeof ctx.ptm.ptmHideScreens === "function") ctx.ptm.ptmHideScreens();
  }
  ctx.battle.clearSleepSave(); // ミッション選択へ戻ったらスリープ保存は消去
  ctx.audio.enterMenuBgm(); // バトル／クリア曲を即完全停止してメニュー曲へ
  ctx.ui.cancelResultOpening(); // リザルト自動開封の途中なら止める
  ctx.state.screen = "mission";
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  ctx.ui.closePartyGachaScreens();
  ctx.battle.hideBattleBanner();
  ctx.battle.cancelOpeningSetup();
  ctx.state.selectedArea = ctx.save.MISSIONS[ctx.state.currentMissionIndex].area || 1;
  ctx.state.questView = "stages"; // 周回テンポ維持：直前エリア第2層へ直接
  document.body.classList.remove("area2", "area3", "area4", "area5",
    "area6", "area7", "area8", "swell-active", "tremor-warn",
    "freeze-active", "fullmoon",
    "avalanche-warn", "snow-gimmick", "vine-active", "vine-relief",
    "sand-active", "sand-dir-left", "sand-dir-right",
    "lightning-warn", "charge-active", "gravity-active");
  if (ctx.phys && ctx.phys.state) {
    ctx.phys.state.vineMuScale = 1;
    ctx.phys.state.gravityScale = 1;
  }
  ctx.battle.resetBattle(true); // 盤面リセットではBGMを切り替えない
  ctx.ui.resetCounters();
  ctx.phys.buildPile();
  ctx.state.openingActive = true; // 選択画面の間は投入・スキルをロックする
  ctx.battle.updateHud();
  ctx.ui.renderMission(true);
  document.getElementById("missionScreen").classList.add("show");
  ctx.ui.setBottomNav(true, "quest");
  ctx.ui.updateQuestScrollGuide();
  ctx.audio.enterMenuBgm(); // 表示完了時点でもメニュー曲であることを保証（継続中は止め直さない）
  ctx.battle.syncBattleLoop(); // 非バトル画面：描画ループ完全停止
  /* エリア4上級クリア報酬（龍玉3,000個）を1回だけ付与し、
     エリア4初クリア紙芝居（リザルトからクエスト復帰時）を出す。
     出なければ第一章エンディングを続けて判定し、どちらも
     出なければトーストで受け取りを通知する */
  var giftGranted = ctx.ui.grantArea4RainbowGift();
  var storyShown = typeof ctx.ui.maybeStartArea4Story === "function" &&
    ctx.ui.maybeStartArea4Story();
  if (!storyShown && typeof ctx.ui.maybeStartCh1Ending === "function") {
    storyShown = ctx.ui.maybeStartCh1Ending();
  }
  if (giftGranted && !storyShown) ctx.ui.notifyArea4RainbowGift();
};

ctx.ui.setBottomNav = function setBottomNav(visible, active) {
  document.body.classList.toggle("bottom-nav-on", !!visible);
  if (active) ctx.state.bottomNavActive = active;
  document.querySelectorAll("#bottomNav button").forEach(function (btn) {
    var on = btn.getAttribute("data-nav") === ctx.state.bottomNavActive;
    btn.classList.toggle("active", on);
    if (on) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
};

ctx.ui.preloadAreaAssets = function preloadAreaAssets(a) {
  if (a === 2) { // エリア2の敵画像と専用背景を先読みして開始時の遅れを防ぐ
    ctx.battle.preloadPirateBg();
    ["kamomeppo", "yadobarrel", "penguid", "cocogani", "krakes", "leviard"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
  if (a === 3) { // エリア3の敵画像と専用背景を先読み
    ctx.battle.preloadVolcanoBg();
    ["hinotokage", "sumibozu", "magmadon", "obsiknight", "helberos", "volgadra"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
  if (a === 4) { // エリア4の敵画像と専用背景を先読み
    ctx.battle.preloadSnowBg();
    ["yukidama", "tsurarako", "snowhammer", "lunaowl", "frostia", "lunafenrir"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
  if (a === 5) { // エリア5の敵画像と専用背景を先読み
    ctx.battle.preloadForestBg();
    ["mosslin", "tsutamaru", "kinoking", "dryad", "treantlord", "yggdrasiln"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
  if (a === 6) { // エリア6の敵画像と専用背景を先読み
    ctx.battle.preloadDesertBg();
    ["snatch", "sabotenda", "scarabeus", "anubion", "sphinxa", "pharaohdra"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
  if (a === 7) { // エリア7の敵画像と専用背景を先読み
    ctx.battle.preloadSkyBg();
    ["pikabot", "kumoppi", "valkyria", "thunderdrake", "raijinger", "zeusdrag"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
  if (a === 8) { // エリア8の敵画像と専用背景を先読み
    ctx.battle.preloadCastleBg();
    ["shadbit", "gargoim", "deathknight", "chaoswitch", "eclipti", "eclipsedrag"].forEach(function (id) {
      var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
    });
  }
};

ctx.ui.clearedMissionCount = function clearedMissionCount() {
  var extremeOk = ctx.ui.isExtremeUnlocked();
  return ctx.save.MISSIONS.filter(function (m) {
    return (extremeOk || !ctx.ui.isExtremeMission(m)) && m.cleared;
  }).length;
};

ctx.ui.renderHome = function renderHome() {
  var dex = ctx.save.ownedTypeCount(), dexTotal = Object.keys(ctx.save.MONSTERS).length;
  var cleared = ctx.ui.clearedMissionCount();
  var totalMissions = ctx.ui.visibleMissionCount();
  document.getElementById("homePlayerName").textContent = ctx.save.profile.name;
  document.getElementById("homeDexCount").textContent = dex + "/" + dexTotal;
  document.getElementById("homeRank").textContent = ctx.save.profile.rank;
  document.getElementById("homeClearCount").textContent = cleared + "/" + totalMissions;
  document.getElementById("homeClearFill").style.width =
    (totalMissions ? cleared / totalMissions * 100 : 0) + "%";
  var ptmBest = typeof ctx.ptm.ptmBestFloor === "function" ? ctx.ptm.ptmBestFloor()
    : (ctx.save.saveData.ptmDeepest || 0);
  document.getElementById("homePtmDeep").textContent =
    ptmBest ? ptmBest + "F" : "--F";
  document.getElementById("homePtmFill").style.width =
    (ptmBest ? Math.min(100, ptmBest * 10) : 0) + "%";
  document.getElementById("homeAwakenCount").textContent =
    ctx.battle.fmtNum(typeof ctx.ptm.ptmCrystals === "function" ? ctx.ptm.ptmCrystals()
      : (ctx.save.saveData.awakeningMaterials || 0));
  var ptmLocked = !(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked());
  var ptmSub = document.getElementById("homePtmSub");
  if (ptmSub) ptmSub.textContent = ptmLocked
    ? "🔒 エリア4初級クリアで解放"
    : "制限時間3:00で12マス探索" +
      (ptmBest ? "／最高到達 " + ptmBest + "F" : "");
  var homePtmBtn = document.getElementById("homePtmBtn");
  if (homePtmBtn) {
    homePtmBtn.classList.toggle("locked", ptmLocked);
    homePtmBtn.setAttribute("aria-label", ptmLocked
      ? "古龍の塔。エリア4初級クリアで解放"
      : "古龍の塔");
  }
  document.querySelectorAll('#bottomNav button[data-nav="ptm"]')
    .forEach(function (b) { b.classList.toggle("locked", ptmLocked); });
  document.getElementById("homeCoins").textContent = ctx.battle.fmtNum(ctx.save.profile.coins);
  var totals = ctx.save.partyTotals(ctx.save.PARTY_IDS);
  document.getElementById("homePartySub").textContent =
    "パーティHP " + ctx.battle.fmtNum(totals.hp) + "／攻撃 " + ctx.battle.fmtNum(totals.atk);
  /* リーダーは party[leaderIndex]（Ver.-51）。編成・リーダー変更
     直後でも名前・ステータス・立ち絵が即座に切り替わる */
  var leader = ctx.save.leaderMonster();
  document.getElementById("homeLeaderName").textContent = leader.name;
  document.getElementById("homeLeaderSub").textContent =
    ctx.save.rarityLabel(leader) + "・" + ctx.save.ELEMENT_INFO[leader.element].label + "属性／HP " +
    ctx.battle.fmtNum(ctx.save.effHp(leader)) + "・ATK " + ctx.battle.fmtNum(ctx.save.effAtk(leader)) +
    "／" + (leader.noSkill ? "スキル：なし" : leader.skillName);
  var leaderImg = document.getElementById("homeLeaderImg");
  /* 全モンスター個別の透過立ち絵（battleSprite）を使う。
     珠専用N4体だけ専用アートのため顔トリミング表示（art-card） */
  var hasOwnSprite = leader.battleSprite.indexOf("assets/monsters/") === 0;
  var leaderSrc = leader.battleSprite;
  if (leaderImg.getAttribute("src") !== leaderSrc) {
    leaderImg.src = leaderSrc;
  }
  leaderImg.classList.toggle("art-card", !hasOwnSprite);
  leaderImg.alt = leader.name;
  /* 解放状況が変わったらカルーセル表示対象も追随させる */
  if (typeof ctx.ui.setHomeCarousel === "function" &&
      typeof ctx.state.homeCarouselIndex === "number" &&
      document.getElementById("homeCarouselTrack")) {
    ctx.ui.setHomeCarousel(ctx.state.homeCarouselIndex);
  }
  /* 緊急ミッション常駐バナー（Phase 2A）：renderHome 同期 */
  if (typeof ctx.ui.renderEmergencyBanner === "function") {
    ctx.ui.renderEmergencyBanner();
  }
};

ctx.ui.loadingBgmStarted = function loadingBgmStarted() {
  if (!ctx.state.loadingWaitBgm) return true;
  if (!ctx.audio.isSoundOn()) return true; // 音OFF設定ではBGMを鳴らさないので待たない
  /* 要素が再生中でもバッファ待ちでは currentTime が進まないため、
     実際に音が出て少し進んだことを「鳴り始めた」判定にする */
  return ctx.audio.isBgmPlayingId(ctx.state.loadingWaitBgm);
};

ctx.ui.finishLoadingScreen = function finishLoadingScreen() {
  if (!ctx.state.loadingDone) return;
  var done = ctx.state.loadingDone;
  ctx.state.loadingDone = null;
  ctx.state.loadingWaitBgm = null;
  if (ctx.state.loadingTimer) { clearInterval(ctx.state.loadingTimer); ctx.state.loadingTimer = null; }
  var lt = document.querySelector("#loadingScreen .ld-text");
  if (lt) lt.textContent = "LOADING...";
  document.getElementById("loadingScreen").classList.remove("show");
  done();
};

/* タップ／キーでのスキップ。BGM待ち中は鳴り始めるまで進めず、
   代わりに再生を後押しする（新しいタップは自動再生制限の解除にも効く）。
   鳴り始めた後は最低表示時間を待たず即進める */
ctx.ui.skipLoadingScreen = function skipLoadingScreen() {
  if (!ctx.state.loadingDone) return;
  if (!ctx.ui.loadingBgmStarted()) {
    ctx.audio.ensureAudio(true);
    ctx.audio.startDesiredBgm();
    return;
  }
  ctx.ui.finishLoadingScreen();
};

ctx.ui.showLoadingScreen = function showLoadingScreen(done, opts) {
  if (ctx.state.loadingDone) { ctx.state.loadingDone = done; return; } // 二重表示防止
  var tip = document.getElementById("guideTip");
  if (tip) tip.innerHTML =
    ctx.ui.GUIDE_TIPS[Math.floor(Math.random() * ctx.ui.GUIDE_TIPS.length)];
  ctx.state.loadingDone = done;
  ctx.state.loadingWaitBgm = (opts && opts.waitBgm) || null;
  var now = Date.now();
  ctx.state.loadingMinUntil = now + 1450;
  ctx.state.loadingDeadline = now + 10000; // BGM待ちの上限（無限待ち防止）
  document.getElementById("loadingScreen").classList.add("show");
  ctx.ui.setBottomNav(false); // ロード中は下部ナビを隠す（遷移先で戻す）
  if (ctx.state.loadingTimer) clearInterval(ctx.state.loadingTimer);
  ctx.state.loadingTimer = setInterval(function () {
    if (!ctx.state.loadingDone) {
      clearInterval(ctx.state.loadingTimer); ctx.state.loadingTimer = null; return;
    }
    var t = Date.now();
    if (t >= ctx.state.loadingDeadline) { ctx.ui.finishLoadingScreen(); return; }
    if (!ctx.ui.loadingBgmStarted()) {
      /* 止まっていたら再開を試みる（鳴っている曲は止め直さない。
         読み込み中の要素はそのまま届くのを待つ） */
      if (ctx.audio.isSoundOn() && ctx.audio.needsBgmStart(ctx.state.loadingWaitBgm)) {
        ctx.audio.startDesiredBgm();
      }
      if (t >= ctx.state.loadingMinUntil) { // 最低表示時間を過ぎても待つ間は理由を表示
        var lt = document.querySelector("#loadingScreen .ld-text");
        if (lt && lt.textContent !== "音楽を読み込み中...") {
          lt.textContent = "音楽を読み込み中...";
        }
      }
      return;
    }
    if (t >= ctx.state.loadingMinUntil) ctx.ui.finishLoadingScreen();
  }, 100);
};

ctx.ui.startFromTitle = function startFromTitle() {
  if (ctx.state.titleStarted) return;
  /* Ver.-83：合言葉照合中は結果確定まで開始を保留し、確定後に
     同じ経路で再入する（成功＝チュートリアル自動スキップ、
     失敗＝通常フロー）。照合は一瞬で終わるため体感差はない */
  var devAuth = window.CPC_DEV_AUTH;
  if (devAuth && devAuth.devAuthPending && devAuth.promise) {
    devAuth.promise.then(function () { ctx.ui.startFromTitle(); },
                         function () { ctx.ui.startFromTitle(); });
    return;
  }
  ctx.state.titleStarted = true;
  ctx.audio.ensureAudio(true);
  if (typeof ctx.audio.playTitleStartSound === "function") {
    ctx.audio.playTitleStartSound(); // 華やかな開幕SE（余韻は遷移後も継続）
  }
  if (!ctx.save.saveData.tutorialDone &&
      !(devAuth && devAuth.devSession)) { /* Ver.-83：検証セッションは即TOP→ホーム */
    /* 新規（tutorialDone=false）：START音→短い暗転（約0.55秒）→
       暗転中にメニューBGMを読み込んで再生開始→プロローグ紙芝居。
       既存セーブのロード画面（TIPS＋BGM待ち）は従来通り */
    var fade = document.getElementById("introFade");
    if (fade) { void fade.offsetWidth; fade.classList.add("show"); }
    setTimeout(function () {
      document.getElementById("titleScreen").classList.remove("show");
      ctx.ui.showHomeScreen(); // ホームを下地にし、ここでメニューBGM開始
      ctx.ui.setBottomNav(false); // 紙芝居〜登録証の間は下部ナビを出さない
      ctx.ui.startIntroFlow(); // プロローグ紙芝居①から
      if (fade) fade.classList.remove("show");
    }, 280);
    return;
  }
  ctx.audio.enterMenuBgm(); // メニュー曲をここから再生開始（全7曲の排他制御は従来通り）
  document.getElementById("titleScreen").classList.remove("show");
  ctx.ui.showLoadingScreen(function () {
    ctx.ui.showHomeScreen();
  }, { waitBgm: "menu" });
};

/* opts.skipStoryHooks=true は検証タブの紙芝居replay終了時専用：
   報酬付与・紙芝居／チュートリアルの自動発火を一切呼ばずに
   ホームへ戻る（Ver.-97、DEV_RULES 5.30） */
ctx.ui.showHomeScreen = function showHomeScreen(keepClearBgm, opts) {
  var skipStoryHooks = !!(opts && opts.skipStoryHooks);
  /* PTM案内中にホームへ戻ったら畳む（本番未完了なら下で step1
     から再発火し、再体験ならそのまま終了する。Ver.-54） */
  if (ctx.state.ptmTutorial && ctx.state.ptmTutorial.step !== 1 &&
      typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial();
  }
  if (ctx.state.postGachaGuide && !skipStoryHooks) {
    ctx.ui.completePostGachaGuide();
  }
  ctx.ui.cancelResultOpening();
  ctx.audio.ensureAudio(true);
  /* Ver.-88：大ボス討伐後はリザルトBGM（clear）をホームでも
     継続し、enterMenuBgm() をスキップする。次の画面遷移で
     メニュー曲へ戻る（通常のホーム復帰は従来通り） */
  if (!keepClearBgm) ctx.audio.enterMenuBgm(); // ホームでもメニュー曲を途切れさせない
  ctx.ui.closePartyGachaScreens();
  if (typeof ctx.ptm.ptmHideScreens === "function") ctx.ptm.ptmHideScreens();
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  document.getElementById("homeScreen").classList.add("show");
  ctx.state.screen = "home";
  ctx.state.openingActive = true; // メニュー系画面の間は投入・スキルをロックする
  ctx.ui.renderHome();
  ctx.ui.setBottomNav(true, "home");
  ctx.battle.syncBattleLoop();
  ctx.ui.sendTelemetryPing("home");
  if (!skipStoryHooks) {
    /* エリア4上級クリア報酬（龍玉3,000個）を1回だけ付与し、
       エリア4初クリア紙芝居→第一章エンディングの順で優先する。
       紙芝居が出た場合は紙芝居内で案内し、出なければトースト通知 */
    var area4GiftGranted = ctx.ui.grantArea4RainbowGift();
    var area4Story = typeof ctx.ui.maybeStartArea4Story === "function" &&
      ctx.ui.maybeStartArea4Story();
    if (!area4Story && typeof ctx.ui.maybeStartCh1Ending === "function") {
      area4Story = ctx.ui.maybeStartCh1Ending();
    }
    if (area4GiftGranted && !area4Story) ctx.ui.notifyArea4RainbowGift();
    if (area4GiftGranted) ctx.ui.renderHome(); // 龍玉表示へ即反映
    /* RANK 10到達PTMチュートリアル自動発火（Ver.-54） */
    if (!area4Story &&
        typeof ctx.ui.maybeStartPtmTutorialOnHome === "function") {
      ctx.ui.maybeStartPtmTutorialOnHome();
    }
    /* 緊急ミッション既クリア救済・発生通知（Phase 2A）：紙芝居と
       古龍の塔チュートリアルより後順位で発火する */
    if (!area4Story && !ctx.state.ptmTutorial &&
        !(typeof ctx.ui.ptmTutorialPending === "function" &&
          ctx.ui.ptmTutorialPending()) &&
        typeof ctx.ui.emergencyHomeCheck === "function") {
      ctx.ui.emergencyHomeCheck();
    }
  }
};


/* ===== 新規導入フロー（Ver.2026-12-26-48） =====
   ①コレット先生の認定証モーダルで名前登録 → ②スキップ可能な
   実践チュートリアル（レンタルSRドラゴン5体・2WAVE・非破壊） →
   ③初回無料10連ガチャ誘導。既存セーブ（tutorialDone未定義）は
   sanitize側で完了済み扱いとなり、ここへ強制遷移しない。
   チュートリアル中は persistSave／スリープ保存・削除を遮断し
   （index.html・battle.js側ガード）、コイン・EXP・ドロップ・
   クリア記録は本編へ持ち越さない。DEV仮解放中も同じ遮断で
   本セーブへ書かない（persistSaveの既存ルール） */
ctx.ui.TUTORIAL_RENTAL_PARTY = ["wood_sr", "water_sr", "light_sr", "fire_sr", "dark_sr"];

ctx.ui.playerDisplayName = function playerDisplayName() {
  var n = (ctx.save.saveData.playerName || "").trim().slice(0, 10);
  return n || "冒険者";
};

/* 名前呼び（Ver.2026-12-27-50）：「〇〇ちゃん」。末尾が既に
   「ちゃん」なら重ねない。表示はすべてtextContent経由のため
   HTMLとして解釈されず、名前中の記号もそのまま安全に出る */
ctx.ui.playerChanName = function playerChanName() {
  var n = ctx.ui.playerDisplayName();
  return /ちゃん$/.test(n) ? n : n + "ちゃん";
};

ctx.ui.openNameModal = function openNameModal(mode) {
  var modal = document.getElementById("introNameModal");
  if (!modal) return;
  ctx.state.introNameMode = mode === "rename" ? "rename" : "intro";
  var rename = ctx.state.introNameMode === "rename";
  /* 登録証は短文1行＋入力＋決定のみ（Ver.-51）。ストーリーは
     直前のプロローグ紙芝居へ分離し、キーボードで隠れない形にする */
  document.getElementById("introLine1").textContent = rename
    ? "新しい名前を『冒険者登録証』に書いてねん☆"
    : "『冒険者登録証』に名前を書いてねん☆（あとから変えられるで！）";
  ["introLine2", "introLine3"].forEach(function (id) {
    var line = document.getElementById(id);
    if (line) { line.hidden = true; line.textContent = ""; }
  });
  var input = document.getElementById("introNameInput");
  input.value = ctx.save.saveData.playerName || "";
  document.getElementById("introNameNote").textContent = "";
  document.getElementById("introNameDecideBtn").textContent =
    rename ? "この名前にする！" : "この名前で冒険へ！";
  document.getElementById("introNameCloseBtn").hidden = !rename;
  ctx.ui.setInputsEnabled(modal, true); /* 開くときのみ有効化（Ver.-85） */
  modal.hidden = false;
  modal.classList.add("show");
  var img = modal.querySelector(".intro-colette");
  if (img) { img.classList.remove("bounce"); void img.offsetWidth; img.classList.add("bounce"); }
};

ctx.ui.closeNameModal = function closeNameModal() {
  var modal = document.getElementById("introNameModal");
  if (!modal) return;
  modal.classList.remove("show");
  modal.hidden = true;
  ctx.ui.setInputsEnabled(modal, false); /* 閉鎖時 blur＋disabled（Ver.-85） */
};

ctx.ui.submitPlayerName = function submitPlayerName() {
  ctx.audio.ensureAudio(true);
  var input = document.getElementById("introNameInput");
  var name = (input.value || "").trim().slice(0, 10);
  if (!name) name = "冒険者"; // 空欄送信はデフォルト名を補完
  ctx.save.saveData.playerName = name;
  ctx.save.profile.name = name;
  ctx.save.persistSave(); // DEV仮解放中は既存ルールで書かない
  ctx.ui.renderHome();
  var menuName = document.getElementById("menuPlayerName");
  if (menuName) menuName.textContent = name;
  var mode = ctx.state.introNameMode;
  ctx.ui.closeNameModal();
  /* 名前決定直後は出発前タップ待ち（Ver.-51）。タップでWAVE1へ */
  if (mode !== "rename") ctx.ui.showDepartureWait(false);
};

/* プロローグ紙芝居（Ver.2026-12-27-51）：背景＋大きなコレット先生＋
   下部吹き出しをタップ送り。①〜③の後は新規＝冒険者登録証、
   再体験＝名前登録を省略して出発前タップ待ちへ。右上スキップは
   紙芝居だけを飛ばして次の段階へ進む（導線を破綻させない）。
   セリフはtextContentで入れ、名前のHTMLエスケープを保つ */
ctx.ui.PROLOGUE_LINES = [
  "はい、みんな注目～☆ いまこの世界に、凶悪なモンスター達が新たに舞い降りて大ピンチなんよ……！",
  "そいつらを倒せるのは、伝説の古龍の力を宿す『古龍の銀貨』を操る、いにしえのコインマスターだけやねん！",
  "アンタにはその素質がありそうね♪ 特別にこのコレット先生が鍛えてあげるわ！ まずは『冒険者登録証』に名前を書いてねん☆"
];
ctx.ui.renderPrologue = function renderPrologue() {
  var pr = ctx.state.prologue;
  var screen = document.getElementById("prologueScreen");
  if (!pr || !screen) return;
  screen.hidden = false;
  var depart = pr.step === "depart";
  /* エリア4初クリア／第一章ED／緊急ミッション導入紙芝居は同じUIで送り。
     {name} は playerChanName、textContentで安全に表示する */
  var story = (pr.kind === "area4Clear" || pr.kind === "ch1Ending" ||
    pr.kind === "emergencyIntro") && Array.isArray(pr.lines);
  document.getElementById("prologueText").textContent = depart
    ? "よし、" + ctx.ui.playerChanName() + "ね！ それじゃあ行くわよ☆"
    : story ? String(pr.lines[pr.step] || "").split("{name}")
        .join(ctx.ui.playerChanName())
    : ctx.ui.PROLOGUE_LINES[pr.step];
  document.getElementById("prologueNextLabel").textContent =
    depart ? "タップで出発！ ›"
    : story && pr.step >= pr.lines.length - 1 ? "ぼうけんへ ›" : "つぎへ ›";
  document.getElementById("prologueSkipBtn").hidden = depart;
  var img = document.getElementById("prologueColetteImg");
  if (img) { img.classList.remove("bounce"); void img.offsetWidth; img.classList.add("bounce"); }
};
ctx.ui.hidePrologue = function hidePrologue() {
  ctx.state.prologue = null;
  var screen = document.getElementById("prologueScreen");
  if (screen) screen.hidden = true;
};
ctx.ui.startPrologue = function startPrologue(replay) {
  if (ctx.state.tutorial || ctx.state.prologue) return;
  if (typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial();
  }
  ctx.ui.suspendPostGachaGuide(); // 再体験中は導線表示を畳む（フラグ不変）
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal();
  ctx.state.prologue = { replay: !!replay, step: 0 };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true; // 紙芝居中は盤面を止める
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
};
ctx.ui.showDepartureWait = function showDepartureWait(replay) {
  ctx.state.prologue = { replay: !!replay, step: "depart" };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true;
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
};
ctx.ui.prologueNext = function prologueNext() {
  var pr = ctx.state.prologue;
  if (!pr) return;
  ctx.audio.ensureAudio(true);
  if (pr.kind === "area4Clear" || pr.kind === "ch1Ending" || pr.kind === "emergencyIntro") {
    if (pr.step < pr.lines.length - 1) { pr.step++; ctx.ui.renderPrologue(); }
    else if (pr.kind === "ch1Ending") ctx.ui.finishCh1Ending();
    else if (pr.kind === "emergencyIntro") ctx.ui.finishEmergencyIntro();
    else ctx.ui.finishArea4Story();
    return;
  }
  if (pr.step === "depart") {
    var replay = pr.replay;
    ctx.ui.hidePrologue();
    ctx.state.overlayScreenOpen = false;
    ctx.ui.startTutorial(replay); // タップした瞬間にWAVE1へ突入
    return;
  }
  if (pr.step < 2) { pr.step++; ctx.ui.renderPrologue(); return; }
  if (pr.replay) { ctx.ui.showDepartureWait(true); return; }
  ctx.ui.hidePrologue();
  ctx.state.overlayScreenOpen = false;
  ctx.ui.openNameModal("intro");
};
ctx.ui.prologueSkip = function prologueSkip() {
  var pr = ctx.state.prologue;
  if (!pr || pr.step === "depart") return;
  ctx.audio.ensureAudio(true);
  if (pr.kind === "area4Clear") { ctx.ui.finishArea4Story(); return; }
  if (pr.kind === "ch1Ending") { ctx.ui.finishCh1Ending(); return; }
  if (pr.kind === "emergencyIntro") { ctx.ui.finishEmergencyIntro(); return; }
  if (pr.replay) { ctx.ui.showDepartureWait(true); return; }
  ctx.ui.hidePrologue();
  ctx.state.overlayScreenOpen = false;
  ctx.ui.openNameModal("intro");
};
ctx.ui.startIntroFlow = function startIntroFlow() {
  ctx.ui.startPrologue(false);
};

/* ===== エリア4初クリア紙芝居（Ver.1.1 Phase 2） =====
   snow_upperクリア済み＆未視聴のとき、ホーム／クエスト到達時に
   1回だけ自動再生する。他チュートリアル・導線・ロード・DEV仮
   モード中は割り込まない。完了／スキップで area4ClearStoryDone
   を保存する（DEV中は再生自体をしないため保存も発生しない） */
ctx.ui.AREA4_STORY_LINES = [
  "お見事やで☆ {name}、月狼ルナフェンリルまで倒すなんて、ほんまに本物のコインマスターになってきたわね♪ ……でも、異変はまだ終わってないんよ。調査したら、古龍の銀貨の力を狙う黒幕が『終焉の暗黒城』に潜んでることが分かったねん……！",
  "ここから先、エリア5〜8のコンプ報酬や古龍の塔の到達報酬で『龍玉』が手に入るようになるわよ☆ 待望の『龍玉ガチャ』も今すぐ解放やで！ 解放祝いに龍玉3,000個（ちょうど10連1回分）をプレゼントしといたから、さっそく引いてみてな♪ 新たな仲間と一緒に、第一章の最終決戦へ突き進むんよ☆"
];
/* エリア4上級クリア報酬の付与（Ver.-73）：初回クリア・既存
   クリア済み救済ともホーム／クエスト復帰時に1回だけ付与する。
   紙芝居が出る場合は紙芝居内で案内し、出ない場合（視聴済み
   既存セーブ等）はトーストで受け取りを通知する */
ctx.ui.grantArea4RainbowGift = function grantArea4RainbowGift() {
  return typeof ctx.save.grantArea4RainbowGiftIfNeeded === "function" &&
    ctx.save.grantArea4RainbowGiftIfNeeded();
};
ctx.ui.notifyArea4RainbowGift = function notifyArea4RainbowGift() {
  if (typeof ctx.ui.showPartyToast === "function") {
    ctx.ui.showPartyToast(
      "エリア4上級クリア報酬：龍玉3,000個を受け取りました！（10連1回分）",
      5200);
  }
};
ctx.ui.maybeStartArea4Story = function maybeStartArea4Story() {
  if (ctx.state.prologue || ctx.state.tutorial || ctx.state.ptmTutorial ||
      ctx.state.postGachaGuide || ctx.state.loadingDone ||
      ctx.state.resultSeqActive) return false;
  if (ctx.state.screen !== "home" && ctx.state.screen !== "mission") return false;
  if (!ctx.save.saveData || !ctx.save.saveData.tutorialDone) return false;
  if (ctx.save.saveData.area4ClearStoryDone) return false;
  if (typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()) return false;
  if (typeof ctx.ui.isMenuModalOpen === "function" &&
      ctx.ui.isMenuModalOpen()) return false;
  if (typeof ctx.ui.postGachaGuidePending === "function" &&
      ctx.ui.postGachaGuidePending()) return false;
  if (!ctx.save.isArea4Cleared()) return false;
  ctx.audio.ensureAudio(true);
  ctx.state.prologue = { kind: "area4Clear", step: 0,
    lines: ctx.ui.AREA4_STORY_LINES };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true; // 紙芝居中は盤面を止める
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
  return true;
};
ctx.ui.finishArea4Story = function finishArea4Story() {
  var replay = !!(ctx.state.prologue && ctx.state.prologue.replay);
  ctx.ui.hidePrologue();
  ctx.state.overlayScreenOpen = false;
  /* 検証replay（Ver.-97）：既読フラグはメモリ上も書き換えず、
     報酬付与・次紙芝居／チュートリアルの自動発火も呼ばずに
     ホームへ戻る（DEV_RULES 5.30） */
  if (replay) {
    ctx.ui.showHomeScreen(false, { skipStoryHooks: true });
    return;
  }
  if (!(typeof ctx.save.devTestActive === "function" &&
        ctx.save.devTestActive())) {
    ctx.save.saveData.area4ClearStoryDone = true;
    ctx.save.persistSave();
  }
  ctx.ui.setBottomNav(true, ctx.state.screen === "home" ? "home" : "quest");
  ctx.battle.syncBattleLoop();
  /* 両方未視聴の既存セーブではエンディングへ繋ぐ */
  if (typeof ctx.ui.maybeStartCh1Ending === "function" &&
      ctx.ui.maybeStartCh1Ending()) return;
  /* ホームで見終わったらPTM案内の自動発火へ繋ぐ */
  if (ctx.state.screen === "home" &&
      typeof ctx.ui.maybeStartPtmTutorialOnHome === "function") {
    ctx.ui.maybeStartPtmTutorialOnHome();
  }
  /* 紙芝居の後に緊急ミッション救済・通知へ繋ぐ（Phase 2A） */
  if (ctx.state.screen === "home" && !ctx.state.ptmTutorial &&
      !(typeof ctx.ui.ptmTutorialPending === "function" &&
        ctx.ui.ptmTutorialPending()) &&
      typeof ctx.ui.emergencyHomeCheck === "function") {
    ctx.ui.emergencyHomeCheck();
  }
};

/* ===== 第一章エンディング紙芝居（Ver.1.1 Phase 3） =====
   castle_upperクリア済み＆未視聴のとき、ホーム／クエスト到達時に
   1回だけ自動再生する。完了／スキップで ch1EndingDone を保存
   （DEV中は再生自体をしないため保存も発生しない） */
ctx.ui.CH1_ENDING_LINES = [
  "やったぁぁぁ！！ {name}、ほんまにやり遂げたねん☆ 暗黒古龍エクリプスドラグを打ち倒して、世界に平和な空が戻ってきたわよ……！",
  "あれ？ 見てみて{name}！ 浄化された古龍の銀貨の欠片から、ちっちゃな暗黒子竜がひょっこり顔を出したんよ！？ ……ふふっ、どうやらアンタになついちゃったみたいやね♪",
  "これにて『第一章』は見事完結やで☆ さすがコレット先生が鍛えた自慢の弟子やわ！ でも、古龍の塔の上層やまだ見ぬ秘境はこれからやねん。新しい相棒『エクリプティ』と一緒に、まだまだ冒険を楽しんでねん☆"
];
ctx.ui.maybeStartCh1Ending = function maybeStartCh1Ending() {
  if (ctx.state.prologue || ctx.state.tutorial || ctx.state.ptmTutorial ||
      ctx.state.postGachaGuide || ctx.state.loadingDone ||
      ctx.state.resultSeqActive) return false;
  if (ctx.state.screen !== "home" && ctx.state.screen !== "mission") return false;
  if (!ctx.save.saveData || !ctx.save.saveData.tutorialDone) return false;
  if (ctx.save.saveData.ch1EndingDone) return false;
  if (!ctx.save.saveData.area4ClearStoryDone &&
      ctx.save.isArea4Cleared()) return false; // エリア4紙芝居を先に出す
  if (typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()) return false;
  if (typeof ctx.ui.isMenuModalOpen === "function" &&
      ctx.ui.isMenuModalOpen()) return false;
  if (typeof ctx.ui.postGachaGuidePending === "function" &&
      ctx.ui.postGachaGuidePending()) return false;
  if (!ctx.save.isCastleUpperCleared()) return false;
  ctx.audio.ensureAudio(true);
  ctx.state.prologue = { kind: "ch1Ending", step: 0,
    lines: ctx.ui.CH1_ENDING_LINES };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true;
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
  return true;
};
ctx.ui.finishCh1Ending = function finishCh1Ending() {
  var replay = !!(ctx.state.prologue && ctx.state.prologue.replay);
  ctx.ui.hidePrologue();
  ctx.state.overlayScreenOpen = false;
  /* 検証replay（Ver.-97）：既読フラグはメモリ上も書き換えず、
     報酬付与・チュートリアルの自動発火も呼ばずにホームへ戻る */
  if (replay) {
    ctx.ui.showHomeScreen(false, { skipStoryHooks: true });
    return;
  }
  if (!(typeof ctx.save.devTestActive === "function" &&
        ctx.save.devTestActive())) {
    ctx.save.saveData.ch1EndingDone = true;
    ctx.save.persistSave();
  }
  ctx.ui.setBottomNav(true, ctx.state.screen === "home" ? "home" : "quest");
  ctx.battle.syncBattleLoop();
  if (ctx.state.screen === "home" &&
      typeof ctx.ui.maybeStartPtmTutorialOnHome === "function") {
    ctx.ui.maybeStartPtmTutorialOnHome();
  }
  /* 紙芝居の後に緊急ミッション救済・通知へ繋ぐ（Phase 2A） */
  if (ctx.state.screen === "home" && !ctx.state.ptmTutorial &&
      !(typeof ctx.ui.ptmTutorialPending === "function" &&
        ctx.ui.ptmTutorialPending()) &&
      typeof ctx.ui.emergencyHomeCheck === "function") {
    ctx.ui.emergencyHomeCheck();
  }
};

/* ===== 緊急ミッション導入紙芝居（Ver.1.2 Phase 2D・案A） =====
   緊急ミッション初回発生（または既存セーブで発生済み・未視聴）
   のホーム到達時に、紙芝居（エリア4／第一章ED）や古龍の塔
   チュートリアルより後順位・発生通知モーダルより前順位で1回だけ
   自動再生する。完了／スキップで emergencyIntroDone を保存
   （DEV仮モード中は不保存）。検証タブの replay 経路ではフラグや
   通知へ一切触れずにホームへ戻る（DEV_RULES 5.30 / 5.32） */
ctx.ui.EMERGENCY_INTRO_LINES = [
  "たいへんや{name}！ 古龍の塔の“特別試験”とは別もん……本物の古龍が暴走し始めたんよ！",
  "ここからは試験やない、本気の実戦やで☆ ウチら先生3隊（コレット隊・アレス隊・ミラ隊）が先陣を切って削るから、最後のトドメは{name}に任せたわよ♪",
  "控えにおる子や、重複して持ってる子は作戦画面から3隊へ預けて強化できるねん☆ もちろん{name}のパーティが最優先やから安心してな！",
  "3隊＋{name}の計4回リレーで決着や！ 腕を壊して一気に攻めてな♪ 討伐したら『翠龍貨』や初回『龍玉』がもらえて、専用交換所で強力な仲間と交換できるで☆"
];
ctx.ui.maybeStartEmergencyIntro = function maybeStartEmergencyIntro() {
  if (ctx.state.screen !== "home") return false;
  if (ctx.ui.emergencyDevActive()) return false;
  if (typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()) return false;
  if (ctx.state.prologue || ctx.state.tutorial || ctx.state.ptmTutorial ||
      ctx.state.emTutorial || ctx.state.emergencySpawnFxActive ||
      ctx.state.postGachaGuide || ctx.state.introGachaGuide ||
      ctx.state.loadingDone || ctx.state.resultSeqActive) return false;
  if (typeof ctx.ui.isMenuModalOpen === "function" &&
      ctx.ui.isMenuModalOpen()) return false;
  if (typeof ctx.ui.postGachaGuidePending === "function" &&
      ctx.ui.postGachaGuidePending()) return false;
  if (!ctx.save.saveData || !ctx.save.saveData.tutorialDone) return false;
  if (ctx.save.saveData.emergencyIntroDone) return false;
  var em = ctx.save.saveData.emergency;
  if (!em || (!em.active && !em.firstSpawnDone)) return false;
  var emScreen = document.getElementById("emergencyScreen");
  if (emScreen && !emScreen.hidden) return false;
  ctx.audio.ensureAudio(true);
  ctx.state.prologue = { kind: "emergencyIntro", step: 0, chainSpotlight: true,
    lines: ctx.ui.EMERGENCY_INTRO_LINES };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true;
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
  return true;
};
ctx.ui.finishEmergencyIntro = function finishEmergencyIntro() {
  var pr = ctx.state.prologue;
  var replay = !!(pr && pr.replay);
  var chainSpotlight = !(pr && pr.chainSpotlight === false);
  ctx.ui.hidePrologue();
  ctx.state.overlayScreenOpen = false;
  var em = typeof ctx.ui.effectiveEmergency === "function"
    ? ctx.ui.effectiveEmergency() : null;
  if (replay) {
    ctx.ui.showHomeScreen(false, { skipStoryHooks: true });
    if (chainSpotlight && em && em.active &&
        typeof ctx.ui.startEmTutorial === "function") {
      ctx.ui.startEmTutorial(true, 1);
    }
    return;
  }
  ctx.ui.setBottomNav(true, ctx.state.screen === "home" ? "home" : "quest");
  ctx.battle.syncBattleLoop();
  if (ctx.state.screen === "home") ctx.ui.renderHome();
  /* 案1（Ver.-116）：紙芝居完了／スキップ後は重複するテキスト通知
     モーダルを挟まず、そのまま塔式スポットライト5ステップへ直結する。
     emergencyIntroDone はスポットライト完了／スキップ時に保存 */
  if (chainSpotlight && em && em.active && ctx.state.screen === "home" &&
      typeof ctx.ui.startEmTutorial === "function") {
    ctx.ui.startEmTutorial(false, 1);
    return;
  }
  if (!(typeof ctx.save.devTestActive === "function" &&
        ctx.save.devTestActive()) && !ctx.ui.emergencyDevActive()) {
    ctx.save.saveData.emergencyIntroDone = true;
    ctx.save.persistSave();
  }
};

/* ===== 検証タブ：チュートリアル／紙芝居確認（Ver.-97） =====
   再生専用（replay）経路。報酬付与（grant系）・自動発火判定
   （maybeStart系）を一切呼ばず、既読フラグ（area4ClearStoryDone／
   ch1EndingDone／emergencyIntroDone等）はメモリ上も書き換えず、
   名前登録の入力欄も有効化しない。終了後はホームへ戻る（DEV_RULES 5.30）。
   プロローグ通しと古龍の塔チュートリアルは既存の再体験経路
   （startPrologue(true)／startPtmTutorialReplay）をそのまま使う */
ctx.ui.devReplayBlocked = function devReplayBlocked() {
  if (!D.ENABLE_DEV_TAB) return true;
  if (typeof ctx.save.devToggleBlocked === "function" &&
      ctx.save.devToggleBlocked()) return true; // バトル／リザルト／塔ラン中
  if (ctx.state.screen === "battle" || ctx.state.battleOver ||
      ctx.state.finishPhase > 0) return true;
  if (ctx.state.ptmRun && !ctx.state.ptmRun.finished) return true;
  if (ctx.state.tutorial || ctx.state.prologue ||
      ctx.state.ptmTutorial || ctx.state.emTutorial ||
      ctx.state.emergencySpawnFxActive ||
      ctx.state.postGachaGuide ||
      ctx.state.introGachaGuide || ctx.state.loadingDone ||
      ctx.state.resultSeqActive) return true; // 他ガイド／紙芝居／警告再生中
  return false;
};
ctx.ui.startStoryReplay = function startStoryReplay(kind) {
  if (kind !== "area4Clear" && kind !== "ch1Ending" &&
      kind !== "emergencyIntro") return;
  if (ctx.ui.devReplayBlocked()) return;
  if (typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial();
  }
  ctx.ui.suspendPostGachaGuide(); // 導線表示を畳むだけ（フラグ不変）
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal();
  ctx.state.prologue = { kind: kind, step: 0, replay: true,
    lines: kind === "area4Clear" ? ctx.ui.AREA4_STORY_LINES
         : kind === "ch1Ending"  ? ctx.ui.CH1_ENDING_LINES
         : ctx.ui.EMERGENCY_INTRO_LINES };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true; // 紙芝居中は盤面を止める
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
};

/* ガイド吹き出しの表示更新（Ver.2026-12-27-49で2フェーズ化）。
   説明フェーズ（opts.miniなし）＝下部コレット先生＋大吹き出し。
   操作フェーズ（opts.miniあり）＝大吹き出しを退避して手前エッジを
   完全開放し、上部に1行ミニガイドだけ出す。
   text／miniはtextContentで入れ、名前等のユーザー入力が混ざっても
   HTMLとして解釈されない */
ctx.ui.setTutorialGuide = function setTutorialGuide(text, opts) {
  opts = opts || {};
  var guide = document.getElementById("tutorialGuide");
  if (!guide) return;
  guide.hidden = false;
  guide.classList.remove("tut-wait");
  guide.classList.toggle("tut-play", !!opts.mini);
  document.getElementById("tutorialText").textContent = text;
  document.getElementById("tutorialMini").textContent = opts.mini || "";
  var nextBtn = document.getElementById("tutorialNextBtn");
  nextBtn.hidden = !opts.next;
  nextBtn.textContent = opts.nextLabel || "つぎへ ›";
  document.getElementById("tutorialSkipBtn").hidden = !!opts.hideSkip;
  if (!opts.mini) {
    var img = document.getElementById("tutorialColetteImg");
    if (img) { img.classList.remove("bounce"); void img.offsetWidth; img.classList.add("bounce"); }
  }
  ctx.ui.positionTutorialHighlight(opts.target || null, !!opts.gold);
  ctx.ui.syncTutorialBanner();
  /* レイアウト確定後にもう一度位置を合わせ、黄色枠等を確実に出す */
  if (opts.target) requestAnimationFrame(function () {
    if (ctx.state.tutorial || ctx.state.introGachaGuide ||
        ctx.state.ptmTutorial) {
      ctx.ui.positionTutorialHighlight(opts.target, !!opts.gold);
    }
  });
};

/* 大文字バナー（ROUND／WAVE CLEAR／TUTORIAL CLEAR等）表示中は
   大吹き出し・ミニガイド・ハイライトを非表示にし、バナーが
   消えてから現在のフェーズ表示へ戻す（重なりゼロ）。
   battle.jsのshow／hideBattleBannerから通知される */
ctx.ui.syncTutorialBanner = function syncTutorialBanner() {
  var guide = document.getElementById("tutorialGuide");
  var banner = document.getElementById("battleBanner");
  if (!guide || !banner) return;
  var up = !!ctx.state.tutorial && banner.classList.contains("show");
  var was = guide.classList.contains("tut-banner");
  guide.classList.toggle("tut-banner", up);
  if (was && !up && ctx.state.tutorial && ctx.state.tutorial.hlSelector) {
    ctx.ui.positionTutorialHighlight(ctx.state.tutorial.hlSelector,
      ctx.state.tutorial.hlGold);
  }
  if (was && !up && !guide.classList.contains("tut-play") &&
      !guide.classList.contains("tut-wait")) {
    var img = document.getElementById("tutorialColetteImg");
    if (img) { img.classList.remove("bounce"); void img.offsetWidth; img.classList.add("bounce"); }
  }
};

ctx.ui.positionTutorialHighlight = function positionTutorialHighlight(selector, gold) {
  var hl = document.getElementById("tutorialHighlight");
  if (!hl) return;
  if (!selector) { hl.hidden = true; return; }
  var el = document.querySelector(selector);
  if (!el) { hl.hidden = true; return; }
  var r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) { hl.hidden = true; return; }
  hl.hidden = false;
  hl.classList.toggle("gold", !!gold);
  var pad = gold ? 2 : 5;
  hl.style.left = (r.left - pad) + "px";
  hl.style.top = (r.top - pad) + "px";
  hl.style.width = (r.width + pad * 2) + "px";
  hl.style.height = (r.height + pad * 2) + "px";
  if (ctx.state.tutorial) {
    ctx.state.tutorial.hlSelector = selector;
    ctx.state.tutorial.hlGold = !!gold;
  }
};

ctx.ui.hideTutorialGuide = function hideTutorialGuide() {
  var guide = document.getElementById("tutorialGuide");
  if (guide) {
    guide.hidden = true;
    guide.classList.remove("tut-play", "tut-wait", "tut-banner", "post-guide",
      "ptm-guide", "ptm-map-guide", "ptm-guide-top", "ptm-guide-center");
  }
  ["postGuideCloseBtn", "postGuideQuestBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.hidden = true;
  });
  var hl = document.getElementById("tutorialHighlight");
  if (hl) hl.hidden = true;
  var hl2 = document.getElementById("tutorialHighlight2");
  if (hl2) hl2.hidden = true;
  var confirm = document.getElementById("tutorialSkipConfirm");
  if (confirm) confirm.hidden = true;
};

/* 説明ステップの停止／再開。停止中は物理・敵カウント・タイマーを
   overlayScreenOpen で止め、投入・スキルは inputLock で止める */
ctx.ui.setTutorialPause = function setTutorialPause(paused, inputOnly) {
  var t = ctx.state.tutorial;
  if (!t) return;
  t.inputLock = !!paused;
  ctx.state.overlayScreenOpen = !!(paused && !inputOnly);
  if (!paused) ctx.battle.syncBattleLoop();
};

/* ステップ進行（Ver.2026-12-27-49）。
   説明ステップ（w1-intro／w1-insert-talk／w1-hit／w2-count／w2-skill／
   w2-treasure／clear）は一時停止＋大吹き出し＋「つぎへ」。
   操作ステップ（w1-insert／
   w1-play／w1-finish／w2-lockon／w2-skill-play／w2-treasure-wait／w2-treasure-play）は
   大吹き出しを退避し、上部ミニガイド＋ハイライトだけ残す。
   バナー表示中は syncTutorialBanner が両方を隠し、終了後に戻す */
ctx.ui.tutorialStep = function tutorialStep(step) {
  var t = ctx.state.tutorial;
  if (!t) return;
  t.step = step;
  if (step === "w1-intro") {
    ctx.ui.setTutorialPause(true, true); // 開幕演出は見せ、投入だけ止める
    /* 出発前タップ待ちで名前を呼んでいるため、ここでは重複させない（Ver.-52） */
    ctx.ui.setTutorialGuide(
      "まずは伝説の古龍たちの力を借りて、実戦スタートやで☆ 先生の言う通りについてきなさいよ！",
      { next: true, target: ".stage", gold: true }); // 冒頭から黄色枠を確実に表示
  } else if (step === "w1-insert-talk") {
    /* Ver.-53：黄色枠をハイライトしたまま一時停止し、大吹き出しで
       「枠をタップ」をしっかり読ませる（ミニガイドのみで案内が
       消えたように見えた問題の解消） */
    ctx.ui.setTutorialPause(true);
    ctx.ui.setTutorialGuide(
      "この黄色の枠をタップして、盤面にコインを落としてみてねん♪",
      { next: true, target: ".stage", gold: true });
  } else if (step === "w1-insert") {
    /* 「つぎへ」で操作フェーズへ：大吹き出しを退避（手前エッジ
       完全開放）し、上部ミニガイドだけ残して投入へ進む */
    ctx.ui.setTutorialPause(false);
    ctx.ui.setTutorialGuide(
      "この黄色の枠をタップして、盤面にコインを落としてみてねん♪",
      { target: ".stage", gold: true,
        mini: "黄色の枠をタップしてコインを落とそう！" });
  } else if (step === "w1-play") {
    ctx.ui.setTutorialGuide(
      "おおっ、筋がええやん☆ 手前に落ちたコインで味方が攻撃するわよ！ しかもコインを落とすだけでスキルゲージも少しずつチャージされるねん♪",
      { target: ".stage", gold: true,
        mini: "コインを落として敵を倒そう！" });
  } else if (step === "w1-hit") {
    /* 初攻撃ヒットの解説トリガー：一時停止して大吹き出し再表示。
       コインチャージ（投入でゲージが少しずつ溜まる）もここで説明 */
    ctx.ui.setTutorialPause(true);
    ctx.ui.setTutorialGuide(
      "おおっ、筋がええやん☆ 手前に落ちたコインで味方が攻撃するわよ！ しかもコインを落とすだけでスキルゲージも少しずつチャージされるねん♪",
      { next: true });
  } else if (step === "w1-finish") {
    ctx.ui.setTutorialPause(false);
    ctx.ui.setTutorialGuide(
      "おおっ、筋がええやん☆ 手前に落ちたコインで味方が攻撃するわよ！ しかもコインを落とすだけでスキルゲージも少しずつチャージされるねん♪",
      { mini: "コインを落として敵を倒そう！" });
  } else if (step === "w2-wait") {
    /* WAVE CLEAR→ROUND 2バナー中：吹き出し・ミニとも出さず
       （スキップのみ）、バナー終了後のカウント説明を待つ */
    ctx.ui.setTutorialPause(true, true);
    var guide = document.getElementById("tutorialGuide");
    if (guide) {
      guide.hidden = false;
      guide.classList.remove("tut-play");
      guide.classList.add("tut-wait");
    }
    ctx.ui.positionTutorialHighlight(null, false);
    ctx.ui.syncTutorialBanner();
  } else if (step === "w2-count") {
    ctx.ui.setTutorialPause(true);
    ctx.ui.setTutorialGuide(
      "こっからが本番よ、" + ctx.ui.playerChanName() +
      "！ 敵のカウントが0になると攻撃してくるわよ。敵をタップすると狙い撃ちできるから覚えときや～☆",
      { next: true, target: ".enemy-ui-row" });
  } else if (step === "w2-lockon") {
    ctx.ui.setTutorialPause(true, true); // 敵タップだけ受け付ける
    ctx.ui.setTutorialGuide(
      "こっからが本番よ、" + ctx.ui.playerChanName() +
      "！ 敵のカウントが0になると攻撃してくるわよ。敵をタップすると狙い撃ちできるから覚えときや～☆",
      { target: "#enemy1", mini: "敵をタップして狙い撃ち＆コインで攻撃！" });
  } else if (step === "w2-skill") {
    /* ゲージ満タンの解説トリガー：ゴッドドラゴンのストックを
       満タンにして一時停止し、大吹き出しで読ませる（スキルBOXは
       操作へ戻る瞬間に落とし、停止中に宙吊りにしない） */
    ctx.battle.addStock(2);
    ctx.battle.updateHud();
    ctx.ui.setTutorialPause(true);
    ctx.ui.setTutorialGuide(
      "ほら見て！ コインチャージや金色のスキルBOXでゲージが満タンやん！ 光ってる味方アイコンをタップして、古龍の必殺スキルをドーンと決めちゃって☆",
      { next: true, target: "#lane2" });
  } else if (step === "w2-skill-play") {
    ctx.ui.setTutorialPause(false);
    ctx.battle.dropSkillBox(0.85, -0.35, 0); // お宝回収の教材BOX
    ctx.battle.updateHud();
    ctx.ui.setTutorialGuide(
      "ほら見て！ コインチャージや金色のスキルBOXでゲージが満タンやん！ 光ってる味方アイコンをタップして、古龍の必殺スキルをドーンと決めちゃって☆",
      { target: "#lane2", mini: "光る味方アイコンをタップしてスキル発動！" });
  } else if (step === "w2-treasure-wait") {
    /* スキル発動直後：カットイン〜雪崩の手前エッジを塞がないよう
       まずミニガイドのみで見せ、落ち着いたらお宝解説へ移る */
    ctx.ui.setTutorialGuide(
      "お見事～☆ 敵が落とした珠やBOXは、バトルが終わる前に手前へ落とすとGETできるんよ！ 覚えておきなさいね♪",
      { target: ".stage", mini: "珠・BOXを手前に落としてお宝GET！" });
  } else if (step === "w2-treasure") {
    /* お宝ドロップの解説トリガー：一時停止して大吹き出し再表示 */
    ctx.ui.setTutorialPause(true);
    ctx.ui.setTutorialGuide(
      "お見事～☆ 敵が落とした珠やBOXは、バトルが終わる前に手前へ落とすとGETできるんよ！ 覚えておきなさいね♪",
      { next: true, target: ".stage" });
  } else if (step === "w2-treasure-play") {
    ctx.ui.setTutorialPause(false);
    ctx.ui.setTutorialGuide(
      "お見事～☆ 敵が落とした珠やBOXは、バトルが終わる前に手前へ落とすとGETできるんよ！ 覚えておきなさいね♪",
      { target: ".stage", mini: "珠・BOXを手前に落としてお宝GET！" });
  } else if (step === "clear") {
    ctx.ui.setTutorialPause(true);
    ctx.ui.setTutorialGuide(
      "はい、これにて基礎授業は卒業～☆ なかなかやるやん、" +
      ctx.ui.playerChanName() + "！ さすが先生の生徒やね♪",
      { next: true, nextLabel: "つぎへ ›", hideSkip: true });
  }
};

ctx.ui.startTutorial = function startTutorial(replay) {
  if (ctx.state.tutorial) return;
  ctx.ui.suspendPostGachaGuide();
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal(true);
  ctx.ui.closeNameModal();
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun) {
    ctx.state.ptmRun = null;
    document.body.classList.remove("ptm-battle", "ptm-hurry");
    if (typeof ctx.ptm.ptmHideScreens === "function") ctx.ptm.ptmHideScreens();
  }
  ctx.state.tutorial = {
    replay: !!replay, step: "boot", inputLock: true,
    prevMissionIndex: ctx.state.currentMissionIndex,
    prevPartyIds: ctx.save.saveData.party.slice(),
    firstHit: false, skillDone: false, hlSelector: null, hlGold: false
  };
  document.body.classList.add("tutorial-on");
  ctx.ui.cancelResultOpening();
  ctx.state.currentMissionIndex = 0; // エリア1初級の盤面・敵絵を流用
  ctx.state.selectedArea = 1;
  ctx.state.screen = "battle";
  ctx.state.resultCounted = false;
  ctx.state.battleStartAt = 0; ctx.state.clearTimeMs = 0; ctx.state.clearTimeFrozen = false;
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  ctx.ui.closePartyGachaScreens();
  ctx.ui.setBottomNav(false);
  ctx.battle.hideBattleBanner();
  ctx.save.applyParty(ctx.ui.TUTORIAL_RENTAL_PARTY); // レンタル編成（本編編成は保存しない）
  ctx.battle.resetBattle();
  ctx.ui.prefetchPartyCutinImages();
  ctx.audio.setBgm(ctx.battle.battleBgmId());
  ctx.ui.resetCounters();
  ctx.battle.startOpeningSetup();
  ctx.battle.updateHud();
  ctx.battle.syncBattleLoop();
  ctx.ui.tutorialStep("w1-intro");
};

/* battle.js側フックからの進行通知 */
ctx.ui.tutorialOnInsert = function tutorialOnInsert() {
  var t = ctx.state.tutorial;
  if (t && t.step === "w1-insert") ctx.ui.tutorialStep("w1-play");
};
ctx.ui.tutorialOnHit = function tutorialOnHit() {
  var t = ctx.state.tutorial;
  if (!t || t.firstHit) return;
  t.firstHit = true;
  if (t.step === "w1-play" || t.step === "w1-insert") ctx.ui.tutorialStep("w1-hit");
};
ctx.ui.tutorialOnWave = function tutorialOnWave(w) {
  var t = ctx.state.tutorial;
  if (!t || w !== 2) return;
  /* WAVE CLEAR→ROUND 2バナー中は吹き出し・ミニを出さず待機し、
     バナーが消えてから（initWaveの約0.8秒後）カウント説明へ。
     万一バナーが残っていても syncTutorialBanner が重なりを防ぐ */
  ctx.ui.tutorialStep("w2-wait");
  var toCount = function () {
    if (ctx.state.tutorial !== t || t.step !== "w2-wait") return;
    var confirm = document.getElementById("tutorialSkipConfirm");
    if (confirm && !confirm.hidden) { setTimeout(toCount, 400); return; }
    ctx.ui.tutorialStep("w2-count");
  };
  setTimeout(toCount, 950);
};
ctx.ui.tutorialOnTarget = function tutorialOnTarget() {
  var t = ctx.state.tutorial;
  if (t && t.step === "w2-lockon") ctx.ui.tutorialStep("w2-skill");
};
ctx.ui.tutorialOnSkill = function tutorialOnSkill() {
  var t = ctx.state.tutorial;
  if (!t) return;
  t.skillDone = true;
  if (t.step !== "w2-skill-play" && t.step !== "w2-skill") return;
  /* カットイン（約1秒）と雪崩の見せ場をミニガイドで開放してから、
     お宝解説トリガーとして一時停止＋大吹き出しへ戻す。先に全滅
     した場合はクリア演出が優先され、ここでは何もしない */
  ctx.ui.tutorialStep("w2-treasure-wait");
  var toTreasure = function () {
    if (ctx.state.tutorial !== t || t.step !== "w2-treasure-wait") return;
    var confirm = document.getElementById("tutorialSkipConfirm");
    var banner = document.getElementById("battleBanner");
    if ((confirm && !confirm.hidden) ||
        (banner && banner.classList.contains("show"))) {
      setTimeout(toTreasure, 400); return;
    }
    ctx.ui.tutorialStep("w2-treasure");
  };
  setTimeout(toTreasure, 2600);
};
ctx.ui.tutorialOnClear = function tutorialOnClear() {
  var t = ctx.state.tutorial;
  if (!t) return;
  /* TUTORIAL CLEARバナーを先に見せ、消えてから卒業の吹き出しへ
     （バナー中は syncTutorialBanner が吹き出しを隠す） */
  ctx.battle.showBattleBanner("TUTORIAL CLEAR!!", "卒業おめでとう☆", false, "bb-round");
  ctx.audio.waveClearSound(true);
  ctx.ui.tutorialStep("clear");
  setTimeout(function () {
    if (ctx.state.tutorial === t && t.step === "clear") {
      ctx.battle.hideBattleBanner();
    }
  }, 1500);
};

ctx.ui.tutorialNext = function tutorialNext() {
  if (ctx.state.ptmTutorial) { ctx.ui.ptmTutorialNext(); return; }
  if (ctx.state.emTutorial) { ctx.ui.emTutorialNext(); return; }
  ctx.audio.ensureAudio(true);
  if (ctx.state.postGachaGuide) {
    var pg = ctx.state.postGachaGuide;
    if (pg.step === "party-talk" && pg.line === 0) {
      pg.line = 1;
      ctx.ui.showPostGuideBubble(
        "入れ替えたい枠と控えをタップして編成してみてねん♪ 上の<b>『★リーダー』</b>を押せばリーダーも好きな子にできるわよ☆",
        "編成してみる！");
    } else if (pg.step === "party-talk") {
      ctx.ui.showPostGachaPartyPlay(); // 吹き出しを閉じて自由編成へ
    } else if (pg.step === "quest-talk") {
      ctx.ui.completePostGachaGuide(); // 冒険スタート☆で通常プレイへ合流
    }
    return;
  }
  if (ctx.state.introGachaGuide) {
    ctx.state.introGachaGuide = false;
    ctx.ui.hideTutorialGuide();
    ctx.ui.openGachaScreen("home");
    return;
  }
  var t = ctx.state.tutorial;
  if (!t) return;
  if (t.step === "w1-intro") ctx.ui.tutorialStep("w1-insert-talk");
  else if (t.step === "w1-insert-talk") ctx.ui.tutorialStep("w1-insert");
  else if (t.step === "w1-hit") ctx.ui.tutorialStep("w1-finish");
  else if (t.step === "w2-count") ctx.ui.tutorialStep("w2-lockon");
  else if (t.step === "w2-skill") ctx.ui.tutorialStep("w2-skill-play");
  else if (t.step === "w2-treasure") ctx.ui.tutorialStep("w2-treasure-play");
  else if (t.step === "clear") ctx.ui.finishTutorial(false);
};

ctx.ui.askTutorialSkip = function askTutorialSkip() {
  /* PTM案内・緊急スポットライト案内は確認なしで即スキップ */
  if (ctx.state.ptmTutorial) { ctx.ui.skipPtmTutorial(); return; }
  if (ctx.state.emTutorial) { ctx.ui.skipEmTutorial(); return; }
  var t = ctx.state.tutorial;
  if (!t || t.step === "clear") return;
  ctx.audio.ensureAudio(true);
  t.skipPrevInputLock = t.inputLock;
  t.skipPrevOverlay = ctx.state.overlayScreenOpen;
  ctx.ui.setTutorialPause(true);
  document.getElementById("tutorialSkipText").textContent = t.replay
    ? "ちょっと、先生の授業を飛ばしてホームへ戻っちゃうん？ ……ま、あとから設定でやり直せるから許したげるわよ☆"
    : "ちょっと、先生の授業を飛ばして『初回無料10連ガチャ』へ進んじゃうん？ ……ま、あとから設定でやり直せるから許したげるわよ☆";
  document.getElementById("tutorialSkipConfirm").hidden = false;
};

ctx.ui.cancelTutorialSkip = function cancelTutorialSkip() {
  var t = ctx.state.tutorial;
  document.getElementById("tutorialSkipConfirm").hidden = true;
  if (!t) return;
  t.inputLock = !!t.skipPrevInputLock;
  ctx.state.overlayScreenOpen = !!t.skipPrevOverlay;
  ctx.battle.syncBattleLoop();
};

/* 終了・スキップ共通。レンタル編成と盤面を本編状態へ戻し、
   コイン・EXP・ドロップ・記録・スリープ保存には一切触れない */
ctx.ui.finishTutorial = function finishTutorial(skipped) {
  var t = ctx.state.tutorial;
  if (!t) return;
  var replay = t.replay;
  ctx.state.tutorial = null;
  document.body.classList.remove("tutorial-on");
  ctx.ui.hideTutorialGuide();
  ctx.state.overlayScreenOpen = false;
  ctx.battle.cancelOpeningSetup();
  ctx.battle.cancelAllEnemyAttacks();
  ctx.battle.clearBattleTimers();
  ctx.battle.hideBattleBanner();
  ctx.state.currentMissionIndex = t.prevMissionIndex;
  ctx.save.applyParty(t.prevPartyIds);
  ctx.battle.resetBattle(true); // 盤面を初期配置へ（BGMは遷移先で切替）
  ctx.ui.resetCounters();
  ctx.phys.buildPile();
  ctx.state.openingActive = true;
  ctx.battle.updateHud();
  if (!replay) {
    ctx.save.saveData.tutorialDone = true;
    ctx.save.persistSave(); // DEV仮解放中は既存ルールで書かない
  }
  ctx.ui.showHomeScreen();
  if (!replay && !ctx.save.saveData.hasClaimedFreeTenPull) {
    /* ③初回無料10連ガチャへの誘導（案内→タップで自動遷移） */
    ctx.state.introGachaGuide = true;
    ctx.ui.setTutorialGuide(
      "頑張ったご褒美に『初回無料10連ガチャ』を用意してあげたわよ！ 伝説の古龍が必ず1体ついてくる特別仕様やねん♪ さあ、" +
      ctx.ui.playerChanName() + "だけの仲間を呼びなさい☆",
      { next: true, nextLabel: "ガチャへ ›", hideSkip: true });
  }
};

/* ===== 初回無料10連後の編成→クエスト導線（Ver.2026-12-27-52） =====
   無料10連リザルトを閉じる／編成画面へ進むと編成画面で先生が案内し、
   「編成してみる！」で自由編成（ミニガイド＋右上クエストへ進む）、
   クエスト画面で最後の背中押し→「冒険スタート☆」で
   postGachaGuideDone=true を保存して通常プレイへ合流する。
   入れ替え有無を問わず進め、他タブ移動・右上×・バトル開始でも
   詰まらず終了する。既存セーブ（tutorialDone=true・フラグ未定義）は
   sanitize側で完了済み扱いとなり出ない。再体験は従来通りホームへ
   戻り、この導線へは飛ばさない（セーブ非破壊） */
ctx.state.postGachaGuide = null; // { step: "party-talk"|"party-play"|"quest-talk", line }
ctx.ui.postGachaGuidePending = function postGachaGuidePending() {
  return !ctx.save.saveData.postGachaGuideDone &&
    !!ctx.save.saveData.tutorialDone &&
    !!ctx.save.saveData.hasClaimedFreeTenPull &&
    !ctx.state.tutorial &&
    !(typeof ctx.save.devTestActive === "function" && ctx.save.devTestActive());
};
ctx.ui.completePostGachaGuide = function completePostGachaGuide() {
  ctx.state.postGachaGuide = null;
  ctx.ui.hideTutorialGuide();
  if (!ctx.save.saveData.postGachaGuideDone) {
    ctx.save.saveData.postGachaGuideDone = true;
    ctx.save.persistSave(); // DEV仮解放中は既存ルールで書かない
  }
};
/* 再体験・プロローグ等へ入る時はフラグを立てずに表示だけ畳む
   （戻って編成／クエストへ入れば導線が再開する） */
ctx.ui.suspendPostGachaGuide = function suspendPostGachaGuide() {
  if (!ctx.state.postGachaGuide) return;
  ctx.state.postGachaGuide = null;
  ctx.ui.hideTutorialGuide();
};
ctx.ui.showPostGuideBubble = function showPostGuideBubble(html, nextLabel) {
  ctx.ui.setTutorialGuide("", { next: true, nextLabel: nextLabel, hideSkip: true });
  /* 名前はescape済みHTMLで受け取り、強調だけ<b>で付ける */
  document.getElementById("tutorialText").innerHTML = html;
  var guide = document.getElementById("tutorialGuide");
  guide.classList.add("post-guide");
  document.getElementById("postGuideCloseBtn").hidden = false;
  document.getElementById("postGuideQuestBtn").hidden = true;
};
ctx.ui.startPostGachaPartyGuide = function startPostGachaPartyGuide() {
  if (!ctx.ui.postGachaGuidePending()) return;
  if (ctx.state.postGachaGuide &&
      ctx.state.postGachaGuide.step !== "quest-talk") return; // 表示中は維持
  ctx.state.postGachaGuide = { step: "party-talk", line: 0 };
  ctx.ui.showPostGuideBubble(
    "すごい仲間が来たやん、" + ctx.ui.escapeHtmlText(ctx.ui.playerChanName()) +
    "☆ さあ、ガチャでゲットしたモンスターをパーティに<b>編成</b>するわよ！",
    "つぎへ ›");
};
ctx.ui.showPostGachaPartyPlay = function showPostGachaPartyPlay() {
  ctx.state.postGachaGuide = { step: "party-play", line: 1 };
  ctx.ui.setTutorialGuide("", {
    mini: "仲間を編成したら『クエストへ進む』を押そう！", hideSkip: true });
  var guide = document.getElementById("tutorialGuide");
  guide.classList.add("post-guide");
  document.getElementById("postGuideCloseBtn").hidden = false;
  document.getElementById("postGuideQuestBtn").hidden = false;
};
ctx.ui.startPostGachaQuestGuide = function startPostGachaQuestGuide() {
  if (!ctx.ui.postGachaGuidePending()) return;
  if (ctx.state.postGachaGuide &&
      ctx.state.postGachaGuide.step === "quest-talk") return;
  /* 編成画面から来た場合は下書き編成を確定してから案内する
     （入れ替え・リーダー変更がクエスト出撃へそのまま反映される） */
  if (ctx.state.postGachaGuide &&
      document.getElementById("partyScreen").classList.contains("show")) {
    ctx.ui.saveDraftParty();
  }
  ctx.state.postGachaGuide = { step: "quest-talk", line: 0 };
  ctx.ui.showPostGuideBubble(
    "準備バッチリやん、" + ctx.ui.escapeHtmlText(ctx.ui.playerChanName()) +
    "！ さあ<b>『エリア1』</b>から出撃して、凶悪なモンスター達を蹴散らしてきなさい☆ " +
    "詳しいルールは右上の歯車『遊び方』も見てねん♪",
    "冒険スタート☆");
};
/* 編成画面トースト（Ver.-57）：盤面用 ballToast は編成画面の下に
   隠れるため、固定表示の専用トーストを使う。保存後にホーム等へ
   遷移してもPTM自動補充の通知が読める。タップは透過する */
ctx.state.partyToastTimer = null;
ctx.ui.showPartyToast = function showPartyToast(text, ms) {
  var el = document.getElementById("partyToast");
  if (!el) return;
  el.textContent = text;
  el.setAttribute("aria-hidden", "false");
  el.classList.add("show");
  clearTimeout(ctx.state.partyToastTimer);
  ctx.state.partyToastTimer = setTimeout(function () {
    el.classList.remove("show");
    el.setAttribute("aria-hidden", "true");
  }, ms || 3200);
};
/* 編成トーストの即消去（Ver.-58）：保存・リセット・おすすめ
   モーダル展開・編成画面からの遷移時に、ドラフト案内がホームの
   ランク／名前欄やモーダル見出しへ被って残らないよう、タイマー
   ごと止めてフェードなしでその場で消す。保存時のPTM自動補充
   通知など、消去後に新しく出す完了文言は通常通り表示される */
ctx.ui.hidePartyToast = function hidePartyToast() {
  var el = document.getElementById("partyToast");
  clearTimeout(ctx.state.partyToastTimer);
  ctx.state.partyToastTimer = null;
  if (!el) return;
  el.classList.add("instant");
  el.classList.remove("show");
  el.textContent = "";
  el.setAttribute("aria-hidden", "true");
  void el.offsetWidth; // 即消去を確定してから通常の遷移へ戻す
  el.classList.remove("instant");
};
ctx.ui.partyRefillToast = function partyRefillToast(result) {
  if (!result || (!result.refilled && !result.emptied)) return;
  if (result.refilled && !result.emptied) {
    ctx.ui.showPartyToast(
      "古龍の塔の控えの重複枠を未使用の高ATKキャラで自動補充しました", 3800);
  } else if (result.refilled && result.emptied) {
    ctx.ui.showPartyToast(
      "古龍の塔の控えの重複枠を未使用の高ATKキャラで自動補充しました" +
      "（不足分は空枠です）", 4200);
  } else {
    ctx.ui.showPartyToast(
      "古龍の塔の控えの重複枠は未使用キャラ不足のため空枠になりました", 3800);
  }
};
/* postGachaGuide 進行中は枠切替・おすすめを無効化する（Ver.-57）。
   ガイド開始前でも pending なら導線が始まるため先に止める */
ctx.ui.partyPresetLocked = function partyPresetLocked() {
  return !!(ctx.state.postGachaGuide ||
    (typeof ctx.ui.postGachaGuidePending === "function" &&
     ctx.ui.postGachaGuidePending()));
};
ctx.ui.draftPartyDirty = function draftPartyDirty() {
  var preset = ctx.save.activePartyPreset();
  if (ctx.state.draftLeaderIndex !== preset.leaderIndex) return true;
  if (!Array.isArray(ctx.state.draftParty) ||
      ctx.state.draftParty.length !== preset.party.length) return true;
  return ctx.state.draftParty.some(function (id, i) {
    return id !== preset.party[i];
  });
};
ctx.ui.closePartyPresetModals = function closePartyPresetModals() {
  ["partyRecommendModal", "partyPresetConfirmModal"].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove("open");
  });
  ctx.state.pendingPartyPresetSlot = null;
};
/* 枠切替（Ver.-57）：未保存ドラフトがあれば確認を挟み、切替えた
   瞬間に有効枠・ミラー・ドラフトを更新してホーム／クエスト／PTM
   1Pへ即同期する。1P変更でPTM控えと重複した枠は自動補充する。
   バトル中（編成をバトルから開いた場合）は進行中バトルの編成を
   勝手に変えないよう切替を止める（保存で再スタートは従来通り） */
ctx.state.pendingPartyPresetSlot = null;
ctx.ui.switchPartyPreset = function switchPartyPreset(slot, confirmed) {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  slot = Math.floor(slot);
  if (!(slot >= 0 && slot <= 2)) return;
  if (ctx.ui.partyPresetLocked()) return;
  if (ctx.state.partyReturnTo === "battle") {
    ctx.ui.showPartyToast("バトル中はパーティ枠を切り替えられません");
    return;
  }
  if (slot === ctx.save.saveData.activePartySlot) return;
  if (!confirmed && ctx.ui.draftPartyDirty()) {
    ctx.ui.hidePartyToast(); // 確認モーダル見出しへ案内を被らせない
    ctx.state.pendingPartyPresetSlot = slot;
    document.getElementById("partyPresetConfirmText").textContent =
      "未保存の変更を破棄して枠" + (slot + 1) + "に切り替えますか？";
    document.getElementById("partyPresetConfirmModal").classList.add("open");
    return;
  }
  ctx.ui.closePartyPresetModals();
  ctx.save.normalizePartyPresets();
  ctx.save.saveData.activePartySlot = slot;
  var preset = ctx.save.syncPartyMirror();
  ctx.save.applyParty(preset.party);
  ctx.state.draftParty = preset.party.slice();
  ctx.state.draftLeaderIndex = preset.leaderIndex;
  ctx.state.selectedSlot = 0;
  ctx.state.statusMonsterId = ctx.state.draftParty[0];
  var refill = (typeof ctx.ptm.ptmNormalizeSubParties === "function")
    ? ctx.ptm.ptmNormalizeSubParties({ autoRefill: true })
    : { refilled: 0, emptied: 0 };
  /* 枠切替確定後：緊急配属を新確定編成基準で再正規化する
     （Ver.-103）。persistSave 内の正規化より先に呼び、空枠化
     件数を通知用に捕捉する。ドラフト段階では呼ばない */
  if (typeof ctx.ui.reconcileEmergencyAssignments === "function") {
    ctx.ui.reconcileEmergencyAssignments();
  }
  ctx.save.persistSave(); // DEV中は既存遮断でメモリのみ
  ctx.ui.renderPartyScreen();
  ctx.ui.updateMenuActionButtons();
  if (refill.refilled || refill.emptied) ctx.ui.partyRefillToast(refill);
  else ctx.ui.showPartyToast("枠" + (slot + 1) + "に切り替えました", 2200);
};
/* リセット：現在枠の保存済み状態へドラフトを戻す（Ver.-57）。
   ドラフト案内は即消去し、完了文言へ上書きする（Ver.-58） */
ctx.ui.resetDraftParty = function resetDraftParty() {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  ctx.ui.hidePartyToast();
  var preset = ctx.save.activePartyPreset();
  ctx.state.draftParty = preset.party.slice();
  ctx.state.draftLeaderIndex = preset.leaderIndex;
  ctx.state.selectedSlot = 0;
  ctx.state.statusMonsterId = ctx.state.draftParty[0];
  ctx.ui.renderPartyScreen();
  ctx.ui.showPartyToast(
    "枠" + (ctx.save.saveData.activePartySlot + 1) +
    "の保存済み編成に戻しました", 2400);
};
/* 編成の下書きを本編へ確定（partySaveと導線のクエスト進行で共通）。
   有効枠へ保存しミラー同期、1P変更によるPTM控え重複は自動補充 */
ctx.ui.saveDraftParty = function saveDraftParty() {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  /* 保存決定の瞬間にドラフト案内を即消去（Ver.-58）。PTM自動
     補充が発生した時だけ完了通知を新しく出す */
  ctx.ui.hidePartyToast();
  var preset = ctx.save.commitActiveParty(
    ctx.state.draftParty, ctx.state.draftLeaderIndex);
  ctx.state.draftParty = preset.party.slice();
  ctx.state.draftLeaderIndex = preset.leaderIndex;
  ctx.save.applyParty(preset.party);
  var refill = (typeof ctx.ptm.ptmNormalizeSubParties === "function")
    ? ctx.ptm.ptmNormalizeSubParties({ autoRefill: true })
    : { refilled: 0, emptied: 0 };
  /* 編成確定後：緊急配属を新確定編成基準で再正規化する
     （Ver.-103）。persistSave 内の正規化より先に呼び、空枠化
     件数を通知用に捕捉する。ドラフト編集途中では消さない */
  if (typeof ctx.ui.reconcileEmergencyAssignments === "function") {
    ctx.ui.reconcileEmergencyAssignments();
  }
  ctx.save.persistSave();
  ctx.ui.updateMenuActionButtons();
  ctx.ui.partyRefillToast(refill);
};

/* ===== おすすめ編成4モード（Ver.-57） =====
   ドラフト仮反映のみ（保存で確定・リセットで復元）。実効HP／ATK
   （覚醒倍率込み）＋スキル評価で選出し、実戦TOP5（神威衝・大海震・
   終焉衝・獄炎引力・幻影壁）を最高Tier、将来枠（台パン・両壁・
   アビス・インフェルノ・ハウル）も上位Tierとして評価する。
   スキルなし4体は大幅減点し、所持5体未満の穴埋め時のみ採用。
   配置は重要キャラほど中央レーン優先（L3→L2→L4→L1→L5）で、
   実行前リーダーが新編成に残ればリーダーを追従させる */
ctx.ui.RECOMMEND_SKILL_SCORE = {
  godPusher: 1000, seaQuake: 980, endPusher: 960, magnet: 940,
  phantomWall: 920, taipan: 900, wall: 880, moonlightHowl: 870,
  abyssDouble: 860, infernoAll: 850, stop: 700, treasurePon: 650,
  healCoins: 640, leftWall: 620, rightWall: 620, takenDebuff: 620,
  atkBuff: 600, comboBoost: 580, moonVeil: 560, frostBreak: 560,
  critBuff: 520, heal: 500, magmaCool: 500, barrier: 480,
  slowTurn: 460, slip: 450, sumiHide: 440, barrelPush: 430,
  miniShake: 430, bombPeck: 420, snowRoll: 420, none: -10000,
  /* エリア5〜8新規（おすすめのギミック対策追加はPhase 3） */
  leafHeal: 520, podPeck: 430, sporeGuard: 500, forestBreath: 660,
  rootWall: 880, worldTree: 900, sandDig: 440, thornGuard: 490,
  goldenRoll: 650, hourglassCurse: 640, kingSandstorm: 620,
  sunRegalia: 700, spark: 480, tailwind: 520, lightningCheer: 640,
  thunderShock: 560, thunderHeart: 700, heavenThunder: 980,
  shadowStitch: 470, stoneGuard: 500, darkOrder: 620,
  chaosShower: 600, miniEclipse: 880, eclipseEnd: 1000
};
ctx.ui.RECOMMEND_GIMMICK = {
  2: ["seaQuake", "bombPeck", "barrelPush", "treasurePon"],
  3: ["magnet", "magmaCool", "miniShake", "sumiHide"],
  4: ["phantomWall", "frostBreak", "moonVeil", "slip", "snowRoll"],
  5: ["leafHeal", "rootWall", "podPeck", "worldTree", "sporeGuard"],
  6: ["goldenRoll", "chaosShower", "thornGuard", "sandDig", "kingSandstorm", "wall"],
  7: ["tailwind", "spark", "thunderHeart", "heavenThunder", "wall"],
  8: ["miniEclipse", "chaosShower", "wall", "phantomWall", "leftWall", "rightWall", "stoneGuard", "shadowStitch"]
};
ctx.ui.recommendScore = function recommendScore(mon, mode, area, selected) {
  var hp = ctx.save.effHp(mon), atk = ctx.save.effAtk(mon);
  var skill = ctx.ui.RECOMMEND_SKILL_SCORE[mon.effect];
  if (skill == null) skill = 300;
  if (mon.effect === "coinRain") skill = 500 + (mon.coins || 0) * 20;
  var score;
  if (mode === "firepower") {
    var fire = { godPusher: 1050, endPusher: 1030, seaQuake: 1130,
      magnet: 1110, taipan: 950, moonlightHowl: 920, abyssDouble: 900,
      infernoAll: 890, phantomWall: 820, takenDebuff: 800, stop: 780,
      comboBoost: 740, atkBuff: 720, wall: 700, critBuff: 620,
      treasurePon: 600, frostBreak: 580, healCoins: 520, slip: 500 };
    skill = fire[mon.effect] != null ? fire[mon.effect]
      : (mon.effect === "coinRain" ? 550 + (mon.coins || 0) * 25
         : skill * 0.5);
    score = skill + atk * 1.0 + hp * 0.15;
    var pushers = ["godPusher", "endPusher", "seaQuake", "magnet",
      "taipan", "moonlightHowl"];
    if (selected && pushers.indexOf(mon.effect) >= 0 &&
        !selected.some(function (id) {
          return pushers.indexOf(ctx.save.MONSTERS[id].effect) >= 0;
        })) score += 120;
    return score;
  }
  score = skill + hp * 0.2 + atk * 0.5;
  if (mode === "treasure") {
    var treasure = { phantomWall: 1450, wall: 1400, magnet: 1350,
      treasurePon: 1300, seaQuake: 900, godPusher: 880,
      endPusher: 860, taipan: 920, leftWall: 850, rightWall: 850,
      stop: 550, healCoins: 500 };
    skill = treasure[mon.effect] != null ? treasure[mon.effect]
      : (mon.effect === "coinRain" ? 650 + (mon.coins || 0) * 25
         : skill * 0.55);
    score = skill + hp * 0.15 + atk * 0.35;
    if (selected && (mon.effect === "leftWall" || mon.effect === "rightWall")) {
      var effects = selected.map(function (id) {
        return ctx.save.MONSTERS[id].effect;
      });
      var hasCenter = effects.indexOf("phantomWall") >= 0 ||
        effects.indexOf("wall") >= 0;
      var other = mon.effect === "leftWall" ? "rightWall" : "leftWall";
      /* 幻影壁／両壁が無い時は左壁＋右壁の両採用にシナジー加点 */
      if (!hasCenter && effects.indexOf(other) >= 0) score += 550;
      if (hasCenter) score -= 350;
    }
    return score;
  }
  if (mode === "gimmick") {
    var priority = ctx.ui.RECOMMEND_GIMMICK[area] || [];
    var idx = priority.indexOf(mon.effect);
    if (idx >= 0) score += [1700, 1400, 1150, 900, 700][idx] || 600;
    return score;
  }
  /* おまかせバランス：壁・遅延・コイン系の欠けを補うシナジー */
  if (selected && selected.length) {
    var selEffects = selected.map(function (id) {
      return ctx.save.MONSTERS[id].effect;
    });
    var walls = ["leftWall", "rightWall", "wall", "phantomWall"];
    var delays = ["stop", "slowTurn", "sumiHide"];
    var coins = ["coinRain", "healCoins", "critBuff", "comboBoost",
      "infernoAll"];
    function hasAny(list) {
      return selEffects.some(function (e) { return list.indexOf(e) >= 0; });
    }
    if (walls.indexOf(mon.effect) >= 0 && !hasAny(walls)) score += 170;
    if (delays.indexOf(mon.effect) >= 0 && !hasAny(delays)) score += 60;
    if (coins.indexOf(mon.effect) >= 0 && !hasAny(coins)) score += 90;
  }
  return score;
};
ctx.ui.applyRecommendParty = function applyRecommendParty(mode, area) {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  if (ctx.ui.partyPresetLocked()) return;
  if (mode === "gimmick" && !ctx.ui.areaUnlocked(area)) return;
  var owned = Object.keys(ctx.save.MONSTERS).filter(function (id) {
    return ctx.save.isOwned(id);
  });
  if (!owned.length) return;
  var candidates = owned.slice();
  if (mode === "firepower") {
    var skillful = candidates.filter(function (id) {
      return !ctx.save.MONSTERS[id].noSkill;
    });
    if (skillful.length >= 5) candidates = skillful; // スキルなし徹底除外
  }
  var target = Math.min(5, candidates.length);
  var selected = [];
  function bestOf(ids) {
    return ids.slice().sort(function (a, b) {
      return (ctx.ui.recommendScore(ctx.save.MONSTERS[b], mode, area, selected) -
              ctx.ui.recommendScore(ctx.save.MONSTERS[a], mode, area, selected)) ||
        (ctx.save.effAtk(ctx.save.MONSTERS[b]) -
         ctx.save.effAtk(ctx.save.MONSTERS[a])) ||
        (ctx.save.effHp(ctx.save.MONSTERS[b]) -
         ctx.save.effHp(ctx.save.MONSTERS[a])) ||
        (a < b ? -1 : 1);
    })[0];
  }
  /* 確保枠：バランスは回復・耐久を最低1体、火力はタイダルヒール1枠 */
  var forcedEffects = mode === "balance"
    ? ["healCoins", "heal", "moonVeil", "barrier", "stop", "slowTurn"]
    : mode === "firepower" ? ["healCoins"] : [];
  for (var fi = 0; fi < forcedEffects.length && !selected.length; fi++) {
    var forced = candidates.filter(function (id) {
      return ctx.save.MONSTERS[id].effect === forcedEffects[fi];
    });
    if (forced.length) selected.push(bestOf(forced));
  }
  while (selected.length < target) {
    var rest = candidates.filter(function (id) {
      return selected.indexOf(id) < 0;
    });
    if (!rest.length) break;
    selected.push(bestOf(rest));
  }
  /* 重要キャラほど中央レーンへ（L3→L2→L4→L1→L5） */
  var ranked = selected.slice().sort(function (a, b) {
    return (ctx.ui.recommendScore(ctx.save.MONSTERS[b], mode, area, null) -
            ctx.ui.recommendScore(ctx.save.MONSTERS[a], mode, area, null)) ||
      (ctx.save.effAtk(ctx.save.MONSTERS[b]) -
       ctx.save.effAtk(ctx.save.MONSTERS[a]));
  });
  var laneOrder = [2, 1, 3, 0, 4];
  var nextParty = [null, null, null, null, null];
  ranked.forEach(function (id, i) { nextParty[laneOrder[i]] = id; });
  var prevLeaderId = ctx.state.draftParty[ctx.state.draftLeaderIndex];
  var leaderLane = nextParty.indexOf(prevLeaderId);
  if (leaderLane < 0) leaderLane = nextParty.indexOf(ranked[0]);
  ctx.state.draftParty = nextParty;
  ctx.state.draftLeaderIndex = leaderLane >= 0 ? leaderLane : 2;
  ctx.state.selectedSlot = ctx.state.draftLeaderIndex;
  ctx.state.statusMonsterId = nextParty[ctx.state.selectedSlot];
  ctx.ui.closePartyPresetModals();
  ctx.ui.renderPartyScreen();
  var labels = { balance: "おまかせバランス", treasure: "お宝・珠ねらい",
    firepower: "火力・古龍の塔速攻" };
  var label = mode === "gimmick"
    ? "ギミック対策・エリア" + area : labels[mode];
  var note = "";
  if (mode === "gimmick") {
    var priority = ctx.ui.RECOMMEND_GIMMICK[area] || [];
    var hasCounter = owned.some(function (id) {
      return priority.indexOf(ctx.save.MONSTERS[id].effect) >= 0;
    });
    if (!hasCounter) note = "対策キャラ未所持のため有力キャラで補完しました。";
  }
  ctx.ui.showPartyToast(
    "おすすめ（" + label + "）を反映しました。" + note +
    "『保存』で確定します", 4200);
};
ctx.ui.openRecommendModal = function openRecommendModal() {
  if (ctx.ui.partyPresetLocked()) return;
  ctx.ui.hidePartyToast(); // モーダル見出しへ案内を被らせない（Ver.-58）
  var labels = { 2: "ボム・波対策", 3: "マグマ・噴火対策",
    4: "雪崩・雪山対策", 5: "根の突上げ対策",
    6: "流砂・宝玉対策", 7: "突風・帯電対策",
    8: "引力・壁対策" };
  document.querySelectorAll("[data-recommend-area]").forEach(function (btn) {
    var area = parseInt(btn.getAttribute("data-recommend-area"), 10);
    var unlocked = ctx.ui.areaUnlocked(area);
    btn.disabled = !unlocked;
    btn.classList.toggle("locked", !unlocked);
    var small = btn.querySelector("small");
    if (small) small.textContent = unlocked
      ? labels[area] : "🔒 エリア" + area + "解放で使用可";
  });
  document.getElementById("partyRecommendModal").classList.add("open");
};
/* 無料10連リザルトを閉じる操作（ガチャトップへ／戻る／戻るボタン）は
   編成ガイドへ案内する。処理したらtrue */
ctx.ui.postGachaResultExitToParty = function postGachaResultExitToParty() {
  if (!ctx.ui.postGachaGuidePending() || !ctx.state.gachaResultEntries) {
    return false;
  }
  ctx.audio.ensureAudio(true);
  ctx.ui.openPartyScreen("home"); // 編成画面到達で先生の吹き出しが出る
  return true;
};


/* ===== PTMチュートリアル（Ver.2026-12-27-54） =====
   RANK 10到達時にホーム→ロビー→初回マップの3フェーズ9ステップで
   コレット先生が案内する。既存セーブで ptmTutorialDone 未定義は
   sanitize側で false 扱いとなり、ホーム表示時に1回だけ自動発火。
   新規導入（tutorialDone）・無料10連後導線（postGachaGuideDone）の
   進行中とDEV仮解放中は発火させない。フェーズ3は専用停止ゲート
   ptmTutorialPause で ptmTick（AI・制限時間）と物理・敵カウントを
   完全停止し、最終タップ／スキップ／遷移で必ず解除する。
   再体験（設定から）はセーブ非破壊でフェーズ2から開始する */
ctx.state.ptmTutorial = null; // {step, replay, prepared, suspended, awaitingMap, mapPending}
ctx.ui.PTM_TUTORIAL_STEPS = {
  1: { targets: ["#homePtmBtn"], nextLabel: "ロビーへ ›",
       text: "ちょっと{name}、すごいやん！ エリア4初級クリアおめでとう☆ これで4チーム協力の特別試練**『古龍の塔』**が解放されたわよ！ 光ってるバナーをタップして中を覗きなさい♪" },
  2: { targets: ["#ptmRules"], nextLabel: "つぎへ ›",
       text: "ここは制限時間**3分**で古龍の塔を登る特別モードやねん！ スタミナは使わへんし、仲間をさらに強くする**『覚醒の結晶』**がザクザク手に入るわよ☆" },
  3: { targets: ["#ptmLobbyRewards"], nextLabel: "つぎへ ›",
       text: "しかも**3F・6F・9Fに着くだけ**で限定モンスターが仲間になるねん♪ さらに**1F〜20Fの各階に初めて着くたび龍玉300個**（計6,000個）ももらえるわよ☆ 門番を倒せなくても階に着けばOKやから、まずは3Fを目指してみなさい☆" },
  4: { targets: ["#ptmLobbyTeams"], nextLabel: "つぎへ ›",
       text: "ここが一番の攻略ポイントよ、{name}！ 2P〜4Pの**AI仲間3チーム**が自動で探索してくれるねん♪ チームごとに**『作戦』**を決められるから上手く組み合わせなさい！ 控えに組み替える時は**攻撃力が高い子ほど探索が速くなる**わよ☆" },
  5: { targets: ["#ptmStartBtn"], nextLabel: "準備する（作戦を選ぶ）",
       text: "作戦が決まったら**『1Fから出撃！』**をタップして突入よ☆ 最初の1回だけ、塔の中も先生が案内したげるわね♪" },
  6: { targets: ["#ptmGrid"], nextLabel: "つぎへ ›",
       text: "この12マスのどこかに**『門番』**が隠れてるわよ！ 門番を倒せば**上り階段**が出て上の階へ登れるねん☆ AIが探索中の部屋をタップして交代することもできるわよ♪" },
  7: { targets: ["#ptmTeamsBar", "#ptmMapTimer"], nextLabel: "つぎへ ›",
       text: "AI仲間は門番を削ったり、バトル中に**援護コイン**を降らせてくれるわよ！ 味方のHPは部屋をまたいで引き継ぐから気をつけてねん♪ 万一力尽きても即終了にはならへんけど、**残り時間が30秒減る**から油断は禁物やで☆" },
  8: { targets: [], nextLabel: "つぎへ ›",
       text: "最後にバトルのコツを2つだけ！ 敵を全滅させると**プッシャーが自動で盤面の結晶まで押し出してくれる**わよ！ ただし横落ちはロストするし、急ぐ時は**『残りを諦めて次へ』**で時短もできるねん♪ あと**スキルBOXは落ちたレーンの仲間が溜まって次の階へも持ち越せる**から、上手に温存しなさい☆" },
  9: { targets: [], nextLabel: "出発！ ›",
       text: "よし、これでバッチリね{name}！ それじゃあ制限時間3分、どこまで登れるか勝負よ☆" }
};
ctx.ui.ptmTutorialPending = function ptmTutorialPending() {
  /* 仮RANK 10（Ver.-55）ON中はDEV仮モードでも発火させる（通し検証用）。
     導入フラグ未完了でも、導線そのものが進行中でなければ発火可。
     通常時は従来通りDEV中・導線進行中は発火しない */
  var devRank = !!(D.ENABLE_DEV_TAB && ctx.state.devRank10);
  return !!(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked()) &&
    !ctx.save.saveData.ptmTutorialDone &&
    (devRank || (!!ctx.save.saveData.tutorialDone &&
      !!ctx.save.saveData.postGachaGuideDone)) &&
    !ctx.state.tutorial && !ctx.state.prologue &&
    !ctx.state.introGachaGuide && !ctx.state.postGachaGuide &&
    !ctx.state.ptmTutorial &&
    (devRank || !(typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()));
};
/* セリフHTML：**強調**だけ<b>化し、名前はescape済みで差し込む */
ctx.ui.ptmTutorialTextHtml = function ptmTutorialTextHtml(template) {
  var name = ctx.ui.escapeHtmlText(ctx.ui.playerChanName());
  return template.split("**").map(function (part, i) {
    var html = ctx.ui.escapeHtmlText(part).split("{name}").join(name);
    return i % 2 ? "<b>" + html + "</b>" : html;
  }).join("");
};
ctx.ui.hidePtmTutorialBubble = function hidePtmTutorialBubble() {
  ctx.ui.hideTutorialGuide();
};
ctx.ui.cancelPtmTutorial = function cancelPtmTutorial() {
  /* スキップ以外の遷移・中断・リセット用：完了扱いにせず表示と
     停止ゲートだけ確実に畳む（次回ホーム／ロビーで再発火する） */
  if (!ctx.state.ptmTutorial && !ctx.state.ptmTutorialPause) return;
  ctx.state.ptmTutorial = null;
  ctx.ui.hidePtmTutorialBubble();
  if (typeof ctx.battle.setPtmTutorialPause === "function") {
    ctx.battle.setPtmTutorialPause(false);
  } else ctx.state.ptmTutorialPause = false;
};
ctx.ui.completePtmTutorial = function completePtmTutorial() {
  var g = ctx.state.ptmTutorial;
  var replay = !!(g && g.replay);
  ctx.ui.cancelPtmTutorial(); // 停止ゲート解除を含む
  if (!replay && !ctx.save.saveData.ptmTutorialDone) {
    ctx.save.saveData.ptmTutorialDone = true;
    ctx.save.persistSave(); // DEV仮解放中は既存ルールで書かない
  }
};
ctx.ui.skipPtmTutorial = function skipPtmTutorial() {
  if (!ctx.state.ptmTutorial) return;
  ctx.audio.ensureAudio(true);
  /* 全フェーズ共通スキップ：本番は完了保存、再体験は非破壊。
     フェーズ3ならその場でタイマー＆AIが開始する */
  ctx.ui.completePtmTutorial();
};
ctx.ui.showPtmTutorialStep = function showPtmTutorialStep(step) {
  var g = ctx.state.ptmTutorial;
  var def = ctx.ui.PTM_TUTORIAL_STEPS[step];
  if (!g || !def) return;
  g.step = step;
  g.suspended = false;
  g.prepared = false;
  ctx.ui.setTutorialGuide("", {
    next: true, nextLabel: def.nextLabel, hideSkip: false });
  document.getElementById("tutorialText").innerHTML =
    ctx.ui.ptmTutorialTextHtml(def.text);
  var guide = document.getElementById("tutorialGuide");
  guide.classList.remove("post-guide");
  guide.classList.add("ptm-guide");
  guide.classList.toggle("ptm-map-guide", step >= 6);
  guide.classList.toggle("ptm-guide-center", step >= 8);
  guide.classList.remove("ptm-guide-top");
  ["postGuideCloseBtn", "postGuideQuestBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.hidden = true;
  });
  ctx.ui.layoutPtmTutorial(true);
};
/* 黄色枠ハイライト配置＋吹き出し上下調整。対象が画面外なら
   scrollIntoView（smooth・center）してから追従配置する */
ctx.ui.layoutPtmTutorial = function layoutPtmTutorial(allowScroll) {
  var g = ctx.state.ptmTutorial;
  var guide = document.getElementById("tutorialGuide");
  if (!g || !guide || guide.hidden || g.suspended || g.prepared ||
      g.awaitingMap) return;
  var def = ctx.ui.PTM_TUTORIAL_STEPS[g.step];
  if (!def) return;
  var vh = window.innerHeight || 0;
  var firstRect = null;
  def.targets.forEach(function (selector, i) {
    var hl = document.getElementById(
      i === 0 ? "tutorialHighlight" : "tutorialHighlight2");
    if (!hl) return;
    var el = document.querySelector(selector);
    if (!el) { hl.hidden = true; return; }
    var r = el.getBoundingClientRect();
    if (i === 0) firstRect = r;
    if (r.width < 4 || r.height < 4) { hl.hidden = true; return; }
    hl.hidden = false;
    hl.classList.add("gold");
    var pad = 2;
    hl.style.left = (r.left - pad) + "px";
    hl.style.top = (r.top - pad) + "px";
    hl.style.width = (r.width + pad * 2) + "px";
    hl.style.height = (r.height + pad * 2) + "px";
  });
  if (!def.targets.length) {
    ["tutorialHighlight", "tutorialHighlight2"].forEach(function (id) {
      var hl = document.getElementById(id);
      if (hl) hl.hidden = true;
    });
  } else if (def.targets.length < 2) {
    var hl2 = document.getElementById("tutorialHighlight2");
    if (hl2) hl2.hidden = true;
  }
  if (allowScroll && def.targets.length && firstRect) {
    var el0 = document.querySelector(def.targets[0]);
    var mostlyOut = firstRect.bottom < 80 ||
      firstRect.top > vh - 80 || firstRect.top > vh * 0.55 ||
      (firstRect.height < vh * 0.6 &&
        (firstRect.top < 56 || firstRect.bottom > vh - 56));
    if (el0 && mostlyOut && el0.scrollIntoView) {
      el0.scrollIntoView({ behavior: "smooth", block: "center" });
      var token = (g.layoutToken = (g.layoutToken || 0) + 1);
      [140, 340, 600].forEach(function (ms) {
        setTimeout(function () {
          if (ctx.state.ptmTutorial === g && g.layoutToken === token) {
            ctx.ui.layoutPtmTutorial(false);
          }
        }, ms);
      });
    }
  }
  /* 吹き出しと対象が重なる場合は上下を入れ替える（対象が画面の
     大半を占める step4／6 は下部固定で主要部を見せる） */
  if (g.step < 8 && firstRect && firstRect.height < vh * 0.6) {
    var row = guide.querySelector(".tut-bubble-row");
    if (row) {
      var br = row.getBoundingClientRect();
      var overlap = br.top < firstRect.bottom && br.bottom > firstRect.top;
      if (overlap) {
        guide.classList.toggle("ptm-guide-top",
          firstRect.top + firstRect.height / 2 > vh / 2);
      } else if (!guide.classList.contains("ptm-guide-top")) {
        /* 重なっていない間は下部配置を維持する */
      }
    }
  }
};
ctx.ui.ptmTutorialRefresh = function ptmTutorialRefresh() {
  ctx.ui.layoutPtmTutorial(false);
};
ctx.ui.startPtmTutorial = function startPtmTutorial(replay, step) {
  ctx.state.ptmTutorial = {
    step: step, replay: !!replay, prepared: false, suspended: false,
    awaitingMap: false, mapPending: false, layoutToken: 0
  };
  ctx.ui.showPtmTutorialStep(step);
};
/* ホーム表示時：条件を満たせば1回だけ自動発火（レイアウト確定後） */
ctx.ui.maybeStartPtmTutorialOnHome = function maybeStartPtmTutorialOnHome() {
  if (ctx.state.ptmTutorial) {
    if (ctx.state.ptmTutorial.step === 1 &&
        ctx.state.screen === "home") {
      ctx.ui.showPtmTutorialStep(1);
    }
    return;
  }
  if (!ctx.ui.ptmTutorialPending() || ctx.state.screen !== "home") return;
  setTimeout(function () {
    if (ctx.state.screen === "home" && !ctx.ui.isMenuModalOpen() &&
        ctx.ui.ptmTutorialPending()) {
      ctx.ui.startPtmTutorial(false, 1);
    }
  }, 350);
};
/* ロビー入場時：ホームから来たらフェーズ2開始、未視聴で直接
   入ってもフェーズ2から、編成等から戻ったら現在ステップ再開 */
ctx.ui.ptmTutorialOnLobby = function ptmTutorialOnLobby() {
  var g = ctx.state.ptmTutorial;
  if (g) {
    if (g.step === 1) { ctx.ui.showPtmTutorialStep(2); return; }
    if (g.step >= 2 && g.step <= 5) {
      if (g.prepared) { g.suspended = false; return; } // 自由準備を継続
      ctx.ui.showPtmTutorialStep(g.step);
      return;
    }
    ctx.ui.cancelPtmTutorial(); // マップ案内中にロビーへ来たら畳む
  }
  if (ctx.ui.ptmTutorialPending()) ctx.ui.startPtmTutorial(false, 2);
};
/* 編成・ガチャ・図鑑・覚醒への遷移：ロビー起点の往復は表示だけ
   畳んで戻ったら再開し、それ以外の画面遷移はガイドを終了する */
ctx.ui.ptmTutorialOnOverlay = function ptmTutorialOnOverlay(fromLobbyChain) {
  var g = ctx.state.ptmTutorial;
  if (!g) return;
  if (g.step >= 2 && g.step <= 5 && (fromLobbyChain || g.suspended)) {
    g.suspended = true;
    ctx.ui.hidePtmTutorialBubble();
  } else {
    ctx.ui.cancelPtmTutorial();
  }
};
/* 出撃確定時（空編成で失敗した場合は呼ばれない） */
ctx.ui.ptmTutorialOnSortieStart = function ptmTutorialOnSortieStart() {
  var g = ctx.state.ptmTutorial;
  if (!g || g.step > 5) return;
  g.awaitingMap = true;
  g.mapPending = false;
  g.prepared = false;
  g.suspended = false;
  ctx.ui.hidePtmTutorialBubble();
};
/* GO!!の瞬間：演出片付けを待たず専用停止ゲートを立てる */
ctx.ui.ptmTutorialOnSortieGo = function ptmTutorialOnSortieGo() {
  var g = ctx.state.ptmTutorial;
  if (!g || !g.awaitingMap) return;
  g.mapPending = true;
  if (typeof ctx.battle.setPtmTutorialPause === "function") {
    ctx.battle.setPtmTutorialPause(true);
  } else ctx.state.ptmTutorialPause = true;
};
/* 出撃演出終了直後：完全フリーズ状態でフェーズ3を開始する */
ctx.ui.ptmTutorialOnSortieDone = function ptmTutorialOnSortieDone() {
  var g = ctx.state.ptmTutorial;
  if (!g || (!g.awaitingMap && !g.mapPending) || g.step >= 6) return;
  g.awaitingMap = false;
  g.mapPending = false;
  if (typeof ctx.battle.setPtmTutorialPause === "function") {
    ctx.battle.setPtmTutorialPause(true);
  } else ctx.state.ptmTutorialPause = true;
  ctx.state.ptmLastTickAt = performance.now();
  ctx.ui.showPtmTutorialStep(6);
};
ctx.ui.ptmTutorialNext = function ptmTutorialNext() {
  var g = ctx.state.ptmTutorial;
  if (!g) return;
  ctx.audio.ensureAudio(true);
  if (g.step === 1) { ctx.ptm.openPtmLobby(); return; } // フェーズ2へ
  if (g.step >= 2 && g.step <= 4) {
    ctx.ui.showPtmTutorialStep(g.step + 1);
    return;
  }
  if (g.step === 5) {
    /* 「準備する」：吹き出しを閉じて自由に作戦・控えを触れる。
       そのまま出撃してもフェーズ3へ繋がる */
    g.prepared = true;
    ctx.ui.hidePtmTutorialBubble();
    return;
  }
  if (g.step >= 6 && g.step <= 8) {
    ctx.ui.showPtmTutorialStep(g.step + 1);
    return;
  }
  if (g.step === 9) {
    /* タップした瞬間に吹き出しを閉じ、停止解除してタイマー＆AIを
       一斉スタート。本番時はここで完了を保存する */
    ctx.ui.completePtmTutorial();
    ctx.state.ptmLastTickAt = performance.now();
  }
};
/* 設定からの再体験：セーブ非破壊でロビー（フェーズ2）から開始 */
ctx.ui.startPtmTutorialReplay = function startPtmTutorialReplay() {
  if (!(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked())) return;
  if (ctx.state.tutorial || ctx.state.prologue ||
      ctx.state.postGachaGuide) return;
  if (ctx.state.ptmRun && !ctx.state.ptmRun.finished) return;
  ctx.audio.ensureAudio(true);
  ctx.ui.cancelPtmTutorial();
  ctx.ui.closeMenuModal();
  ctx.state.ptmTutorial = {
    step: 2, replay: true, prepared: false, suspended: false,
    awaitingMap: false, mapPending: false, layoutToken: 0
  };
  ctx.ptm.openPtmLobby(); // 入場フックがフェーズ2を表示する
};

ctx.ui.showMissionScreen = function showMissionScreen(area, view) {
  if (typeof ctx.ui.cancelPtmTutorial === "function") {
    ctx.ui.cancelPtmTutorial(); // クエスト画面遷移で案内を畳む
  }
  /* 編成ガイド中にクエストへ進んだら下書き編成を確定しておく（Ver.-52） */
  if (ctx.state.postGachaGuide &&
      ctx.state.postGachaGuide.step !== "quest-talk" &&
      document.getElementById("partyScreen").classList.contains("show")) {
    ctx.ui.saveDraftParty();
  }
  ctx.ui.cancelResultOpening();
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm();
  if (area && ctx.ui.areaUnlocked(area)) {
    ctx.state.selectedArea = area; ctx.state.questView = "stages";
  } else if (area) {
    ctx.state.questView = "areas"; // ロック中エリア指定は一覧で条件表示
  }
  else if (view === "areas" || view === "stages") ctx.state.questView = view;
  /* area/view省略時（編成・ガチャ・図鑑からの復帰）は階層を維持 */
  ctx.ui.closePartyGachaScreens();
  if (typeof ctx.ptm.ptmHideScreens === "function") ctx.ptm.ptmHideScreens();
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  document.getElementById("missionScreen").classList.add("show");
  ctx.state.screen = "mission";
  ctx.state.openingActive = true;
  ctx.ui.renderMission(true); // 遷移時は先頭リセット＋scroll誘導再評価
  ctx.ui.preloadAreaAssets(ctx.state.selectedArea);
  ctx.ui.setBottomNav(true, "quest");
  ctx.battle.syncBattleLoop();
  /* クエスト画面到達で最後の背中押し（Ver.-52）。既存セーブでは
     pendingがfalseのため出ない */
  if (typeof ctx.ui.startPostGachaQuestGuide === "function") {
    ctx.ui.startPostGachaQuestGuide();
  }
  /* エリア4初クリア紙芝居→第一章エンディング（既存クリア済み
     セーブでクエストを開いた時） */
  var questStory = typeof ctx.ui.maybeStartArea4Story === "function" &&
    ctx.ui.maybeStartArea4Story();
  if (!questStory && typeof ctx.ui.maybeStartCh1Ending === "function") {
    ctx.ui.maybeStartCh1Ending();
  }
};

/* 編成／ガチャを開く時の戻り先（ホーム／クエスト）を決める */
ctx.ui.baseMenuScreen = function baseMenuScreen() {
  if (document.getElementById("ptmLobbyScreen").classList.contains("show") &&
      !document.getElementById("partyScreen").classList.contains("show") &&
      !document.getElementById("gachaScreen").classList.contains("show") &&
      !document.getElementById("dexScreen").classList.contains("show")) {
    return "ptmLobby";
  }
  if (document.getElementById("awakenScreen").classList.contains("show")) {
    return (typeof ctx.state.awakenReturnTo !== "undefined" &&
      (ctx.state.awakenReturnTo === "home" || ctx.state.awakenReturnTo === "ptmLobby"))
      ? ctx.state.awakenReturnTo : "mission";
  }
  if (document.getElementById("dexScreen").classList.contains("show")) {
    return ctx.state.dexReturnTo === "home" ? "home" : "mission";
  }
  if (document.getElementById("partyScreen").classList.contains("show")) {
    return (ctx.state.partyReturnTo === "home" || ctx.state.partyReturnTo === "mission" ||
      ctx.state.partyReturnTo === "ptmLobby") ? ctx.state.partyReturnTo : "mission";
  }
  if (document.getElementById("gachaScreen").classList.contains("show")) {
    if (ctx.state.gachaReturnTo === "home" || ctx.state.gachaReturnTo === "mission" ||
        ctx.state.gachaReturnTo === "ptmLobby") return ctx.state.gachaReturnTo;
    if (ctx.state.gachaReturnTo === "party" &&
        (ctx.state.partyReturnTo === "home" || ctx.state.partyReturnTo === "mission" ||
         ctx.state.partyReturnTo === "ptmLobby")) return ctx.state.partyReturnTo;
    return "mission";
  }
  return ctx.state.screen === "home" ? "home" : "mission";
};

/* ホームカルーセルは解放済みエリアのみ（Ver.2026-12-27-50）。
   初期状態はエリア1だけ。未解放スライドはDOMから隠し（hidden）、
   矢印・ドットも解放数に合わせて出し分ける（1件時は非表示） */
ctx.ui.homeCarouselAreas = function homeCarouselAreas() {
  var areas = [1, 2, 3, 4, 5, 6, 7, 8].filter(function (a) {
    return ctx.ui.areaUnlocked(a);
  });
  return areas.length ? areas : [1];
};
ctx.ui.setHomeCarousel = function setHomeCarousel(idx) {
  var areas = ctx.ui.homeCarouselAreas();
  var n = areas.length;
  ctx.state.homeCarouselIndex = ((idx % n) + n) % n;
  var curArea = areas[ctx.state.homeCarouselIndex];
  document.querySelectorAll(".hm-slide").forEach(function (slide) {
    var area = parseInt(slide.getAttribute("data-area"), 10);
    var visible = areas.indexOf(area) >= 0;
    var on = visible && area === curArea;
    slide.hidden = !visible;
    slide.classList.toggle("on", on);
    slide.tabIndex = on ? 0 : -1;
    if (on) slide.removeAttribute("aria-hidden");
    else slide.setAttribute("aria-hidden", "true");
    /* 解放済みスライド画像は表示する時に初めて取得する
       （LTE軽快化Ver.2026-12-26-29。未解放分は取得しない） */
    if (on) slide.querySelectorAll("img[data-src]").forEach(function (img) {
      img.src = img.getAttribute("data-src");
      img.removeAttribute("data-src");
    });
  });
  document.getElementById("homeCarouselTrack").style.transform =
    "translateX(" + (-ctx.state.homeCarouselIndex * 100) + "%)";
  document.querySelectorAll("#homeCarDots button").forEach(function (btn, i) {
    btn.hidden = i >= n;
    btn.classList.toggle("on", i === ctx.state.homeCarouselIndex);
    if (i < n) btn.setAttribute("aria-label",
      "エリア" + areas[i] + "のバナー");
  });
  ["homeCarPrev", "homeCarNext"].forEach(function (id) {
    var arrow = document.getElementById(id);
    if (arrow) { arrow.hidden = n <= 1; arrow.disabled = n <= 1; }
  });
  var dots = document.getElementById("homeCarDots");
  if (dots) dots.hidden = n <= 1;
};

/* PTMロビーは後段のPTMセクションで実装（openPtmLobby） */
/* プレイ戦績＆設定モーダル（銀コインエンブレム） */
ctx.ui.escapeHtmlText = function escapeHtmlText(t) {
  return String(t).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;",
      '"': "&quot;", "'": "&#39;" }[c];
  });
};

ctx.ui.renderHomeStats = function renderHomeStats() {
  var leader = ctx.save.leaderMonster();
  var rows = [
    ["プレイヤー", ctx.ui.escapeHtmlText(ctx.save.profile.name)],
    ["総合ランク", "RANK " + ctx.save.profile.rank + "（EXPあと " +
      ctx.battle.fmtNum(Math.max(0, ctx.save.profile.expNext - ctx.save.profile.exp)) + "）"],
    ["図鑑収集率", ctx.save.ownedTypeCount() + "/" + Object.keys(ctx.save.MONSTERS).length],
    ["エリア踏破", ctx.ui.clearedMissionCount() + "/" + ctx.ui.visibleMissionCount()],
    ["所持銀コイン", ctx.battle.fmtNum(ctx.save.profile.coins)],
    ["覚醒の結晶", ctx.battle.fmtNum(typeof ctx.ptm.ptmCrystals === "function" ? ctx.ptm.ptmCrystals()
      : (ctx.save.saveData.awakeningMaterials || 0))],
    ["古龍の塔 最高到達", (typeof ctx.ptm.ptmBestFloor === "function" && ctx.ptm.ptmBestFloor())
      ? ctx.ptm.ptmBestFloor() + "F" : "--F（未挑戦）"],
    ["現在のリーダー", leader.name + "（" + ctx.save.rarityLabel(leader) + "）"]
  ];
  document.getElementById("homeStatRows").innerHTML = rows.map(function (r) {
    return '<div class="hm-stat-row"><span>' + r[0] + "</span><b>" + r[1] + "</b></div>";
  }).join("");
  document.getElementById("homeNameInput").value = ctx.save.profile.name;
};

ctx.ui.openHomeStats = function openHomeStats() {
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm();
  ctx.ui.renderHomeStats();
  var modal = document.getElementById("homeStatsModal");
  ctx.ui.setInputsEnabled(modal, true); /* 開くときのみ有効化（Ver.-85） */
  modal.classList.add("open");
};

ctx.ui.closeHomeStats = function closeHomeStats() {
  var modal = document.getElementById("homeStatsModal");
  modal.classList.remove("open");
  ctx.ui.setInputsEnabled(modal, false); /* 閉鎖時 blur＋disabled（Ver.-85） */
};

/* 横5列コンパクトアイコン（Ver.2026-12-26-28）：PTMの1P〜4P枠・
   編成スロット・所持/覚醒グリッド用。キャラ名と属性テキストを出さず
   立ち絵を大きく見せ、左下に属性アイコン・右下にコイン×N・
   右上に濃ピルのレア度バッジだけを置く。他画面（ガチャ結果・
   覚醒演出等の名前を見せるカード）は従来表示のまま */
ctx.ui.monCompactFootHtml = function monCompactFootHtml(mon) {
  return '<span class="attr-ico">' + ctx.save.elementIconSvg(mon.element) +
    '</span><span class="mc-coin" aria-label="必要コイン' + mon.need +
    '枚"><i aria-hidden="true"></i>×' + mon.need + "</span>";
};

ctx.ui.monCardHtml = function monCardHtml(mon, footHtml, compact) {
  var info = ctx.save.ELEMENT_INFO[mon.element];
  /* 名前はカード幅基準（cqw）で文字数に応じて自動縮小し、
     「シャドウドラゴン」「フォレストウルフ」等の8文字でも
     途中で切れずにカード幅いっぱいに収まるようにする */
  var len = mon.name.length;
  var nameSize = len >= 8 ? 11.8 : len === 7 ? 13.4 : len === 6 ? 15.4
    : len === 5 ? 17.8 : 18.5;
  var nameSpacing = len >= 7 ? -0.05 : len === 6 ? -0.04 : len === 5 ? -0.02 : 0;
  return '<span class="mon-card' + (compact ? " compact" : "") +
    (ctx.save.isAwakened(mon.id) ? " awakened" : "") +
    '" style="--c:' + info.color + '">' +
    '<img draggable="false" src="' + ctx.save.monsterArt(mon) + '" alt="' + mon.name + '"' +
    ctx.save.monsterArtStyle(mon) + '>' +
    '<span class="mc-rarity">' + ctx.save.rarityLabel(mon) + '</span>' +
    (compact ? "" :
      '<span class="mc-name" style="font-size:' + nameSize + 'cqw;letter-spacing:' +
        nameSpacing + 'em">' + mon.name + '</span>') +
    '<span class="mc-foot">' + footHtml + '</span></span>';
};

ctx.ui.monFootHtml = function monFootHtml(mon) {
  /* レベル制なし方針：Lv表記は出さない（PTMロビーのAIカード含む） */
  return '<span class="attr-ico">' + ctx.save.elementIconSvg(mon.element) + '</span>' +
    '<span>' + ctx.save.ELEMENT_INFO[mon.element].label + '属性</span>' +
    '<span>コイン×' + mon.need + '</span>';
};

ctx.ui.updateMenuActionButtons = function updateMenuActionButtons() {
  var claimed = ctx.save.saveData.hasClaimedFreeTenPull;
  var banner = document.getElementById("partyGachaBanner");
  if (banner) banner.hidden = claimed;
  /* クエスト画面の無料10連バナー廃止に伴う代替導線：
     未受取の間だけフッター「ガチャ」に無料!バッジ */
  var navBadge = document.getElementById("navFreeBadge");
  if (navBadge) navBadge.hidden = claimed;
  ["partyAwakenBtn", "dexAwakenBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.textContent = "💎 ＋覚醒（育成）　結晶×" + ctx.battle.fmtNum(ctx.save.ownedCrystals());
  });
  var ownedEl = document.getElementById("gachaOwnedCount");
  if (ownedEl) ownedEl.textContent = "所持 " + ctx.save.ownedTypeCount() + "/" + Object.keys(ctx.save.MONSTERS).length;
  ctx.ui.renderHome(); // ホームの図鑑数・リーダー・所持コインも追随させる
};

/* ガチャ表示ステートの完全初期化（Ver.2026-12-27-50）。
   タブ遷移・戻る・再オープン時に10連リザルト／演出オーバーレイ／
   SR詳細／確認・一覧モーダル／キャラ詳細を残留させない */
ctx.ui.resetGachaState = function resetGachaState() {
  if (typeof ctx.ui.cancelGachaFx === "function") ctx.ui.cancelGachaFx();
  if (typeof ctx.ui.stopGachaShowcase === "function") ctx.ui.stopGachaShowcase();
  if (typeof ctx.ui.closeMonDetail === "function") ctx.ui.closeMonDetail();
  ctx.state.gachaResultEntries = null;
  ctx.state.gachaResultIsSingle = false;
  ctx.state.gachaResultLabel = null;
  ctx.state.gachaResultTickets = 0;
  ctx.state.gachaExchangePendingId = null;
  var screen = document.getElementById("gachaScreen");
  if (screen) screen.classList.remove("showing-result");
  var intro = document.getElementById("gachaIntro");
  if (intro) intro.style.display = "";
  ["gachaResultPanel", "gachaBtns", "gachaConfirm", "gachaLineup",
   "gachaExchange"]
    .forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.remove("show");
    });
  var grid = document.getElementById("gachaGrid");
  if (grid) grid.innerHTML = "";
  var summary = document.getElementById("gachaResultSummary");
  if (summary) summary.innerHTML = "";
  var srBox = document.getElementById("gachaSrStatus");
  if (srBox) srBox.innerHTML = "";
  var cap = document.getElementById("gachaFxCaption");
  if (cap) cap.style.display = "none";
};

ctx.ui.closePartyGachaScreens = function closePartyGachaScreens() {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  if (typeof ctx.ui.closePartyPresetModals === "function") {
    ctx.ui.closePartyPresetModals();
  }
  ctx.ui.resetGachaState();
  if (typeof ctx.ui.cancelAwakenFx === "function") ctx.ui.cancelAwakenFx();
  document.getElementById("partyScreen").classList.remove("show");
  document.getElementById("gachaScreen").classList.remove("show");
  document.getElementById("dexScreen").classList.remove("show");
  document.getElementById("awakenScreen").classList.remove("show");
  ctx.state.overlayScreenOpen = false;
};

ctx.ui.renderPartyScreen = function renderPartyScreen() {
  /* 枠1〜3＋おすすめバー（Ver.-57）：有効枠を金色強調。
     postGachaGuide中は両方無効、バトルから開いた時は枠切替のみ無効 */
  var presetLocked = typeof ctx.ui.partyPresetLocked === "function" &&
    ctx.ui.partyPresetLocked();
  document.querySelectorAll("[data-party-preset]").forEach(function (btn) {
    var slot = parseInt(btn.getAttribute("data-party-preset"), 10);
    var active = slot === ctx.save.saveData.activePartySlot;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
    btn.disabled = presetLocked || ctx.state.partyReturnTo === "battle";
  });
  var recommendBtn = document.getElementById("partyRecommendBtn");
  if (recommendBtn) recommendBtn.disabled = presetLocked;
  var awkBtn = document.getElementById("partyAwakenBtn");
  if (awkBtn) awkBtn.style.display =
    (ctx.state.partyReturnTo === "battle" || ctx.state.partyReturnTo === "result") ? "none" : "";
  var totals = ctx.save.partyTotals(ctx.state.draftParty);
  document.getElementById("partyTotalHp").textContent = ctx.battle.fmtNum(totals.hp);
  document.getElementById("partyTotalAtk").textContent = ctx.battle.fmtNum(totals.atk);
  var draftLeader = (ctx.state.draftLeaderIndex >= 0 &&
    ctx.state.draftLeaderIndex < 5) ? ctx.state.draftLeaderIndex : 0;
  document.getElementById("partySlots").innerHTML = ctx.state.draftParty.map(function (id, i) {
    var mon = ctx.save.MONSTERS[id];
    var isLeader = i === draftLeader;
    if (!mon) { // 空き枠：リーダー指定不可だが枠選択は可（控えから補充）
      return '<button type="button" class="pslot empty' +
        (i === ctx.state.selectedSlot ? " selected" : "") +
        '" data-slot="' + i + '" aria-label="レーン' + (i + 1) + ' 空き枠">' +
        '<span class="lane-label leader-label disabled" aria-disabled="true">☆L' +
        (i + 1) + '</span><span class="mon-card empty-card"></span></button>';
    }
    /* リーダー切替は上部L1〜L5バーへ統合（Ver.-52）。アイコン内
       バッジは撤去して顔を見せ、リーダー枠は金枠で強調する。
       上部ラベルタップで即切替＋保存し、枠本体の入れ替え・長押し
       詳細とはstopPropagation／長押し除外で分離する */
    return '<button type="button" class="pslot' + (i === ctx.state.selectedSlot ? " selected" : "") +
      (isLeader ? " is-leader" : "") +
      '" data-slot="' + i + '" aria-label="レーン' + (i + 1) + " " + mon.name +
      (isLeader ? "（リーダー）" : "") +
      (i === ctx.state.selectedSlot ? "（選択中）" : "") + '">' +
      '<span class="lane-label leader-label' + (isLeader ? " on" : "") +
      '" data-leader-slot="' + i + '" role="button" tabindex="0" aria-label="' +
      mon.name + (isLeader ? "はリーダーです" : "をリーダーにする") + '">' +
      (isLeader ? "★リーダー" : "☆L" + (i + 1)) + '</span>' +
      ctx.ui.monCardHtml(mon, ctx.ui.monCompactFootHtml(mon), true) +
      '</button>';
  }).join("");
  var sm = ctx.save.MONSTERS[ctx.state.statusMonsterId] || ctx.save.MONSTERS[ctx.state.draftParty[ctx.state.selectedSlot]] ||
    ctx.save.MONSTERS[ctx.state.draftParty.filter(Boolean)[0]];
  if (sm) {
    var sinfo = ctx.save.ELEMENT_INFO[sm.element];
    document.getElementById("partyStatus").innerHTML =
      '<div class="ps-head"><span class="ps-name">' + sm.name + '</span>' +
      '<span>' + sinfo.label + '属性・' + ctx.save.rarityLabel(sm) + '</span>' +
      '<span class="ps-stats">HP ' + ctx.battle.fmtNum(ctx.save.effHp(sm)) + ' ／ 攻撃 ' + ctx.battle.fmtNum(ctx.save.effAtk(sm)) +
      ' ／ 必要コイン ' + sm.need + '</span></div>' +
      '<div class="ps-skill">' + ctx.ui.skillLineHtml(sm) + '</div>';
  } else {
    document.getElementById("partyStatus").innerHTML = "";
  }
  document.querySelectorAll("#invTabs button").forEach(function (btn) {
    btn.classList.toggle("active", btn.getAttribute("data-filter") === ctx.state.invFilter);
  });
  document.getElementById("invCount").textContent =
    "所持 " + ctx.save.ownedTypeCount() + "/" + Object.keys(ctx.save.MONSTERS).length;
  var rarityOrder = { SSR: -1, SR: 0, R: 1, N: 2 };
  var elementOrder = { fire: 0, water: 1, wood: 2, light: 3, dark: 4 };
  var ids = Object.keys(ctx.save.MONSTERS).filter(function (id) {
    return ctx.state.invFilter === "all" || ctx.save.MONSTERS[id].rarity === ctx.state.invFilter;
  }).sort(function (a, b) {
    var ma = ctx.save.MONSTERS[a], mb = ctx.save.MONSTERS[b];
    return ((ctx.save.isOwned(a) ? 0 : 1) - (ctx.save.isOwned(b) ? 0 : 1)) ||
      (rarityOrder[ma.rarity] - rarityOrder[mb.rarity]) ||
      (elementOrder[ma.element] - elementOrder[mb.element]);
  });
  document.getElementById("invGrid").innerHTML = ids.map(function (id) {
    var mon = ctx.save.MONSTERS[id];
    if (!ctx.save.isOwned(id)) {
      return '<div class="inv-card unowned" aria-label="未所持の' + mon.rarity + 'モンスター">' +
        '<span class="mon-card"><span class="q-mark">？</span>' +
        '<span class="mc-rarity">' + mon.rarity + '</span></span></div>';
    }
    var inTeam = ctx.state.draftParty.indexOf(id) >= 0;
    var count = ctx.save.ownedCount(id);
    return '<button type="button" class="inv-card" data-monster="' + id +
      '" aria-label="' + mon.name + "（" + ctx.save.rarityLabel(mon) + "）" +
      (inTeam ? "編成中" : "") + '">' +
      (inTeam ? '<span class="team-badge">編成中</span>' : "") +
      ctx.ui.monCardHtml(mon, ctx.ui.monCompactFootHtml(mon), true) +
      (count >= 2 ? '<span class="count-badge">×' + count + '</span>' : "") +
      '</button>';
  }).join("");
  ctx.ui.updateMenuActionButtons();
};

ctx.ui.openPartyScreen = function openPartyScreen(from) {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  if (typeof ctx.ui.ptmTutorialOnOverlay === "function") {
    ctx.ui.ptmTutorialOnOverlay(from === "ptmLobby");
  }
  if (from === "battle" && typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return; // PTM中は編成不可
  if (from === "battle" && (ctx.state.openingActive || ctx.state.cutinActive || ctx.state.waveTransition || ctx.state.finishPhase > 0)) return;
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm(); // メニュー系画面ではメニュー曲（バトル曲は止める）
  ctx.state.partyReturnTo = from;
  if (from === "result") ctx.ui.stopResultBallAutoSlide();
  document.getElementById("partyTitle").textContent = "編成";
  ctx.ui.setBottomNav(from === "home" || from === "mission" || from === "ptmLobby", "party");
  if (typeof ctx.ui.closePartyPresetModals === "function") {
    ctx.ui.closePartyPresetModals();
  }
  /* ドラフトは有効枠の保存済み編成から開始する（Ver.-57） */
  var activePreset = ctx.save.activePartyPreset();
  ctx.state.draftParty = activePreset.party.slice();
  ctx.state.draftLeaderIndex = activePreset.leaderIndex;
  ctx.state.selectedSlot = 0;
  ctx.state.statusMonsterId = ctx.state.draftParty[0];
  ctx.ui.resetGachaState(); // タブ遷移でガチャリザルトを残さない（Ver.-50）
  document.getElementById("gachaScreen").classList.remove("show");
  document.getElementById("dexScreen").classList.remove("show");
  document.getElementById("awakenScreen").classList.remove("show");
  document.getElementById("partyScreen").classList.add("show");
  ctx.state.overlayScreenOpen = true;
  ctx.ui.renderPartyScreen();
  ctx.battle.syncBattleLoop(); // 編成表示中は描画ループ停止
  /* 無料10連後の編成ガイド（Ver.-52）。バトル／リザルト経由では出さず、
     クエスト案内中に編成へ戻ったら自由編成フェーズへ戻す */
  if (from !== "battle" && from !== "result" &&
      typeof ctx.ui.startPostGachaPartyGuide === "function") {
    if (ctx.state.postGachaGuide &&
        ctx.state.postGachaGuide.step === "quest-talk") {
      ctx.ui.showPostGachaPartyPlay();
    } else {
      ctx.ui.startPostGachaPartyGuide();
    }
  }
};

ctx.ui.partyBack = function partyBack() {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  ctx.ui.hidePartyToast(); // 別画面へ案内を持ち越さない（Ver.-58）
  if (typeof ctx.ui.closePartyPresetModals === "function") {
    ctx.ui.closePartyPresetModals();
  }
  ctx.audio.ensureAudio(true);
  document.getElementById("partyScreen").classList.remove("show");
  if (ctx.state.partyReturnTo === "battle") {
    ctx.state.overlayScreenOpen = false;
    ctx.ui.setBottomNav(false);
    if (!ctx.state.battleOver && ctx.state.finishPhase === 0) ctx.audio.setBgm(ctx.battle.currentBattleBgmId());
    ctx.battle.syncBattleLoop(); // バトルへ復帰：描画ループ再開
  } else if (ctx.state.partyReturnTo === "gacha") {
    if (ctx.state.postGachaGuide) ctx.ui.completePostGachaGuide();
    document.getElementById("gachaScreen").classList.add("show");
    ctx.ui.setBottomNav(ctx.state.gachaReturnTo === "home" || ctx.state.gachaReturnTo === "mission", "gacha");
    ctx.ui.renderGachaScreen();
  } else if (ctx.state.partyReturnTo === "result") {
    ctx.state.overlayScreenOpen = false;
    ctx.ui.setBottomNav(false);
    ctx.audio.setBgm("clear"); // リザルトへ戻ったらクリア曲を再開
    if (!ctx.state.resultSeqActive) ctx.ui.scheduleResultBallAutoSlide();
  } else if (ctx.state.partyReturnTo === "home") {
    ctx.ui.showHomeScreen();
  } else if (ctx.state.partyReturnTo === "ptmLobby") {
    if (ctx.state.postGachaGuide) ctx.ui.completePostGachaGuide();
    ctx.ptm.openPtmLobby();
  } else {
    ctx.ui.showMissionScreen();
  }
};

ctx.ui.partySave = function partySave() {
  ctx.audio.ensureAudio(true);
  ctx.ui.saveDraftParty();
  /* 編成ガイド中の保存決定はクエスト案内へ繋ぐ（Ver.-52） */
  if (ctx.state.postGachaGuide &&
      ctx.state.partyReturnTo !== "battle" &&
      ctx.state.partyReturnTo !== "result") {
    ctx.ui.showMissionScreen(null, "areas");
    return;
  }
  if (ctx.state.partyReturnTo === "battle") {
    ctx.ui.startMission(ctx.state.currentMissionIndex); // 新パーティでバトルをリスタート
  } else if (ctx.state.partyReturnTo === "home") {
    ctx.ui.showHomeScreen(); // リーダー表示へ新編成を反映してホームへ
  } else if (ctx.state.partyReturnTo === "ptmLobby") {
    ctx.ptm.openPtmLobby(); // 新編成を1Pへ反映してロビーへ
  } else {
    ctx.ui.goMissionSelect();
  }
};

ctx.ui.dexAreaOf = function dexAreaOf(mon) {
  if (mon.boxOnly) return 0; // 紅珠・金珠枠専用（全エリア共通）
  if (mon.dexArea) return mon.dexArea; // エリア5〜8の新規24体
  return mon.snowMonster ? 4 : mon.volcanoMonster ? 3 : mon.seaMonster ? 2 : 1;
};

/* 入手先ラベル：STAGE_BOXES の実割り当てから判定する
   （箱／コンプに無いR・SR・SSRは対象外のまま） */
ctx.ui.obtainLabel = function obtainLabel(mon) {
  if (mon.id === "cocogani") return "古龍の塔 3F到達報酬";
  if (mon.id === "obsiknight") return "古龍の塔 6F到達報酬";
  if (mon.id === "lunaowl") return "古龍の塔 9F到達報酬";
  if (mon.id === "fire_sr" || mon.id === "wood_sr") return "龍玉ガチャ／引換券交換";
  var inBlue = false, inRed = false, inGold = false, inComp = false, inExtremeComp = false;
  Object.keys(ctx.save.STAGE_BOXES).forEach(function (key) {
    var def = ctx.save.STAGE_BOXES[key];
    var isExtreme = /_extreme$/.test(key);
    if (!isExtreme) {
      def.boxes.forEach(function (b) {
        if (b.id !== mon.id) return;
        if (b.color === "gold") inGold = true;
        else if (b.color === "red") inRed = true;
        else inBlue = true;
      });
    }
    if (def.comp === mon.id) {
      if (isExtreme) inExtremeComp = true;
      else inComp = true;
    }
  });
  if (inRed || inGold) return "紅珠／金珠専用";
  if (inBlue && inComp) return "蒼珠／コンプ報酬";
  if (inBlue) return "蒼珠";
  if (inComp) return "コンプ報酬";
  if (inExtremeComp) return "極上級コンプ報酬";
  return null;
};

ctx.ui.dexObtainHint = function dexObtainHint(mon) {
  /* 温存（敵専用）15体は最優先で今後の登場予定として秘匿する */
  if (mon.reserved) return "今後のアップデートで登場予定";
  if (mon.id === "eclipti") return "エリア8上級コンプW報酬（SR＋龍玉500個）で入手";
  if (mon.futureReward) return "今後のアップデートで登場予定";
  if (mon.boxOnly) return "ステージの紅珠・金珠で入手";
  if (mon.id === "wood_r") return "エリア1初級コンプ報酬／初回無料10連ガチャで入手";
  if (mon.id === "light_n") return "初期所持／エリア1の蒼珠等で入手";
  if (mon.id === "cocogani") return "古龍の塔 3F初回到達報酬で入手";
  if (mon.id === "obsiknight") return "古龍の塔 6F初回到達報酬で入手";
  if (mon.id === "lunaowl") return "古龍の塔 9F初回到達報酬で入手";
  if (mon.id === "fire_sr" || mon.id === "wood_sr") {
    return "龍玉ガチャ（エリア4クリアで解放）／引換券交換で入手";
  }
  var label = ctx.ui.obtainLabel(mon);
  if (label) return "ステージの" + label + "で入手" +
    (mon.seaMonster ? "" : "（初回無料10連／龍玉ガチャでも入手可）");
  /* エリア5〜8の蒼珠Nはガチャ扱いにしない */
  if (mon.ballDrop && mon.dexArea >= 5) {
    return "エリア" + mon.dexArea + "の蒼珠で入手";
  }
  if (mon.seaMonster) return "エリア" + ctx.ui.dexAreaOf(mon) + "の強敵（仲間にする方法は今後追加予定）";
  return "初回無料10連／龍玉ガチャ／引換券交換で入手";
};


/* ===== 共通キャラ詳細カード（Ver.-37） =====
   図鑑No.は図鑑一覧の並び（珠専用N4体→エリア1〜4、各エリア内は
   属性→レア度順）で No.001〜037 を固定割当する。どの画面から
   開いても同じモーダルで、未所持・未覚醒でも覚醒＋プレビュー可。
   覚醒済み所持キャラは初期表示が覚醒＋側。セーブ・物理・
   3点セットには一切触れない表示専用モーダル */
ctx.ui.DEX_ORDER = [
  "n_kinpikaryu", "n_jewelurn", "n_coinie", "n_pakabock",
  "fire_n", "fire_r", "fire_sr", "water_n", "water_r", "water_sr",
  "wood_n", "wood_r", "wood_sr", "light_n", "light_r", "light_sr",
  "dark_n", "dark_r", "dark_sr",
  "yadobarrel", "kamomeppo", "penguid", "leviard", "cocogani", "krakes",
  "hinotokage", "magmadon", "volgadra", "sumibozu", "obsiknight",
  "helberos",
  "yukidama", "tsurarako", "snowhammer", "lunaowl", "lunafenrir",
  "frostia",
  /* No.038〜061：エリア5→6→7→8（各エリア内はN・N・R・R・SR・SSR） */
  "mosslin", "tsutamaru", "kinoking", "dryad", "treantlord", "yggdrasiln",
  "snatch", "sabotenda", "scarabeus", "anubion", "sphinxa", "pharaohdra",
  "pikabot", "kumoppi", "valkyria", "thunderdrake", "raijinger", "zeusdrag",
  "shadbit", "gargoim", "deathknight", "chaoswitch", "eclipti", "eclipsedrag"
];
ctx.ui.dexNo = function dexNo(id) {
  var i = ctx.ui.DEX_ORDER.indexOf(id);
  return "No." + ("00" + (i + 1)).slice(-3);
};

ctx.state.monDetailId = null;
ctx.state.monDetailAwakened = false;
ctx.state.monDetailReveal = false; // 例外開示枠（コンプ／PTM報酬／ガチャラインナップ）

/* 未所持シルエットのCanvas焼き込み（Ver.2026-12-26-39）：
   <img>＋CSS filter方式だとiOS Safariの長押し／ドラッグで
   フィルタが外れたフルカラー元画像がポップアップ・保存され
   正体がバレるため、DOMには元画像の<img>を一切出さず、黒
   シルエットを焼き込んだ<canvas>だけを置く。あわせて
   callout／select／drag抑止をCSSとイベントの両方で掛ける。
   例外開示枠と所持済みは従来通り<img>表示 */
ctx.state.silhouetteImgCache = {};
ctx.ui.silhouetteCanvasHtml = function silhouetteCanvasHtml(mon, mode, alpha) {
  return '<canvas class="silhouette-canvas" width="384" height="384"' +
    ' data-silhouette-id="' + mon.id + '" data-silhouette-mode="' + mode +
    '" data-silhouette-alpha="' + alpha + '" draggable="false"' +
    ' aria-hidden="true"></canvas>';
};
ctx.ui.paintSilhouettes = function paintSilhouettes(root) {
  if (!root) return;
  root.querySelectorAll("canvas.silhouette-canvas").forEach(function (cv) {
    if (cv.dataset.silhouettePainted) return;
    cv.dataset.silhouettePainted = "1";
    ["contextmenu", "dragstart"].forEach(function (type) {
      cv.addEventListener(type, function (e) { e.preventDefault(); });
    });
    var mon = ctx.save.MONSTERS[cv.getAttribute("data-silhouette-id")];
    if (!mon) return;
    var mode = cv.getAttribute("data-silhouette-mode");
    var alpha = parseFloat(cv.getAttribute("data-silhouette-alpha")) || 0.8;
    function draw(img) {
      if (!cv.isConnected && !document.contains(cv)) return;
      var g = cv.getContext("2d");
      if (!g || !img.naturalWidth) return;
      var W = cv.width, H = cv.height;
      g.clearRect(0, 0, W, H);
      if (mode === "detail") {
        /* 詳細カード：object-fit:contain 相当で全身を収める */
        var sc = Math.min(W / img.naturalWidth, H / img.naturalHeight);
        var dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
        g.drawImage(img, (W - dw) / 2, H - dh, dw, dh);
      } else {
        /* 図鑑一覧：artPos／artScale の顔トリミング相当を再現する */
        var pos = (mon.artPos || "50% 43%").split(/\s+/);
        var px = parseFloat(pos[0]) / 100, py = parseFloat(pos[1]) / 100;
        var zoom = mon.artScale || 2.1;
        var sw = img.naturalWidth / zoom, sh = img.naturalHeight / zoom;
        var sx = Math.max(0, Math.min(img.naturalWidth - sw,
          px * img.naturalWidth - sw / 2));
        var sy = Math.max(0, Math.min(img.naturalHeight - sh,
          py * img.naturalHeight - sh / 2));
        g.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      }
      /* 黒シルエットを焼き込む（この時点で色情報はcanvasから消える） */
      g.globalCompositeOperation = "source-in";
      g.fillStyle = "rgba(0,0,0," + alpha + ")";
      g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "source-over";
      cv.classList.add("ready"); // 正方形確定・焼き込み完了後にだけ表示
    }
    var cached = ctx.state.silhouetteImgCache[mon.id];
    if (cached && cached.complete && cached.naturalWidth) { draw(cached); return; }
    var img = cached || new Image();
    ctx.state.silhouetteImgCache[mon.id] = img;
    img.addEventListener("load", function () { draw(img); });
    if (!img.src) img.src = ctx.save.monsterArt(mon);
    else if (img.complete && img.naturalWidth) draw(img);
  });
};

ctx.ui.renderMonDetail = function renderMonDetail() {
  var mon = ctx.save.MONSTERS[ctx.state.monDetailId];
  var card = document.getElementById("monDetailCard");
  if (!mon || !card) return;
  var info = ctx.save.ELEMENT_INFO[mon.element];
  var owned = ctx.save.isOwned(mon.id);
  /* 開示制御：未所持＋通常枠はシルエット＋？？？（入手方法のみ表示）。
     例外枠（reveal）と所持済みは全表示＋覚醒切替可 */
  var hidden = !owned && !ctx.state.monDetailReveal;
  var awk = !hidden && !!ctx.state.monDetailAwakened;
  var awakenedOwned = owned && ctx.save.isAwakened(mon.id);
  var count = ctx.save.ownedCount(mon.id);
  var stateText = awakenedOwned ? "＋覚醒済"
    : owned ? "所持×" + count : "未所持";
  var gauge = hidden ? "？？？" : mon.noSkill ? "なし"
    : ctx.save.effChargeNeed(mon, awk) + "枚";
  var skillName = hidden ? "？？？" : mon.noSkill ? "スキル：なし"
    : mon.skillName + (awk ? "（覚醒＋）" : "");
  var skillDesc = hidden ? "？？？" : mon.noSkill ? "通常攻撃のみで戦うモンスター。"
    : ctx.save.skillDescEff(mon, awk);
  var dispName = hidden ? "？？？" : mon.name;
  card.innerHTML =
    '<div class="md-head">' +
    '<span class="md-no">' + ctx.ui.dexNo(mon.id) + '</span>' +
    '<span class="md-name">' + dispName + '</span>' +
    '<span class="md-rarity rarity-' + mon.rarity + '">' +
    mon.rarity + (awk ? "+" : "") + '</span>' +
    '<button type="button" class="md-close" id="monDetailClose"' +
    ' aria-label="詳細を閉じる">×</button></div>' +
    '<div class="md-tags">' +
    '<span class="md-tag md-elem" style="--c:' + info.color +
    ';--c2:' + info.color2 + '"><span class="attr-ico">' +
    ctx.save.elementIconSvg(mon.element) + '</span>' + info.label +
    '属性</span>' +
    '<span class="md-tag">攻撃コイン ' + (hidden ? "？？？" : "×" + mon.need) + '</span>' +
    '<span class="md-tag">必要ゲージ ' + gauge + '</span></div>' +
    '<div class="md-art elem-' + mon.element +
    (awk ? " awakened" : "") + (hidden ? " silhouette" : "") + '">' +
    (hidden ? ctx.ui.silhouetteCanvasHtml(mon, "detail", 0.82)
      /* iOS画像ドラッグ飛び出し防止（Ver.-41）：立ち絵は<img>でなく
         background-image描画にし、iOSがドラッグ可能な画像として
         認識できない構造にする。正方形スロット・containは維持 */
      : '<span class="md-art-img" role="img" aria-label="' + dispName +
        '" data-md-art-src="' + ctx.save.monsterArt(mon) +
        '" style="background-image:url(\'' + ctx.save.monsterArt(mon) +
        '\')"></span>') +
    '<span class="md-art-guard" aria-hidden="true"></span>' +
    (awk ? '<span class="md-awk-badge">覚醒＋</span>' : "") +
    (hidden ? "" :
    '<span class="md-toggle" role="group" aria-label="通常と覚醒プラスの切替">' +
    '<button type="button" data-md-awk="0" aria-pressed="' + (!awk) +
    '" class="' + (!awk ? "on" : "") + '">通常</button>' +
    '<button type="button" data-md-awk="1" aria-pressed="' + awk +
    '" class="' + (awk ? "on" : "") + '">覚醒＋</button></span>') + '</div>' +
    '<div class="md-stats">' +
    '<span><small>HP</small><b>' +
    (hidden ? "？？？" : ctx.battle.fmtNum(ctx.save.effHp(mon, awk))) + '</b></span>' +
    '<span><small>攻撃力</small><b>' +
    (hidden ? "？？？" : ctx.battle.fmtNum(ctx.save.effAtk(mon, awk))) + '</b></span>' +
    '<span><small>攻撃コイン</small><b>' +
    (hidden ? "？？？" : "×" + mon.need) + '</b></span>' +
    '<span><small>状態</small><b class="md-state">' + stateText +
    '</b></span></div>' +
    '<div class="md-scroll">' +
    '<div class="md-skill-name">' + skillName + '</div>' +
    '<div class="md-skill-desc">' + skillDesc + '</div>' +
    '<div class="md-hint">入手：' + ctx.ui.dexObtainHint(mon) +
    '</div></div>';
  ctx.ui.paintSilhouettes(card); // 未所持はCanvas焼き込みシルエットのみ
  /* 立ち絵は読込完了までopacity:0（正方形スロット確定後に表示し、
     開いた瞬間・通常⇔覚醒＋切替時の横伸びを1フレームも出さない） */
  var artImg = card.querySelector(".md-art-img");
  if (artImg) {
    var pre = new Image();
    var markReady = function () { artImg.classList.add("ready"); };
    pre.addEventListener("load", markReady, { once: true });
    pre.src = artImg.getAttribute("data-md-art-src");
    if (pre.complete && pre.naturalWidth) markReady();
  }
  document.getElementById("monDetailClose")
    .addEventListener("click", ctx.ui.closeMonDetail);
  card.querySelectorAll("[data-md-awk]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.state.monDetailAwakened =
        btn.getAttribute("data-md-awk") === "1";
      ctx.ui.renderMonDetail();
    });
  });
};

ctx.ui.openMonDetail = function openMonDetail(id, opts) {
  if (!ctx.save.MONSTERS[id]) return;
  /* ガチャFX演出中は詳細を開かない（早送りタップと競合させない） */
  var fx = document.getElementById("gachaFx");
  if (fx && fx.classList.contains("show")) return;
  ctx.audio.ensureAudio(true);
  ctx.state.monDetailId = id;
  ctx.state.monDetailReveal = !!(opts &&
    (opts === true || opts.revealUnowned));
  ctx.state.monDetailAwakened =
    ctx.save.isOwned(id) && ctx.save.isAwakened(id);
  ctx.ui.renderMonDetail();
  document.getElementById("monDetailModal").classList.add("open");
};

ctx.ui.closeMonDetail = function closeMonDetail() {
  var modal = document.getElementById("monDetailModal");
  if (modal) modal.classList.remove("open");
  ctx.state.monDetailId = null;
  ctx.state.monDetailReveal = false;
};

ctx.ui.renderDexScreen = function renderDexScreen() {
  var total = Object.keys(ctx.save.MONSTERS).length;
  document.getElementById("dexCount").textContent =
    ctx.save.ownedTypeCount() + "/" + total;
  document.querySelectorAll("#dexElementTabs button").forEach(function (btn) {
    btn.classList.toggle("active",
      btn.getAttribute("data-dex-element") === ctx.state.dexElementFilter);
  });
  document.querySelectorAll("#dexRarityTabs button").forEach(function (btn) {
    btn.classList.toggle("active",
      btn.getAttribute("data-dex-rarity") === ctx.state.dexRarityFilter);
  });
  var elementOrder = { fire: 0, water: 1, wood: 2, light: 3, dark: 4 };
  var rarityOrder = { N: 0, R: 1, SR: 2, SSR: 3 };
  var ids = Object.keys(ctx.save.MONSTERS).filter(function (id) {
    var mon = ctx.save.MONSTERS[id];
    return (ctx.state.dexElementFilter === "all" || mon.element === ctx.state.dexElementFilter) &&
      (ctx.state.dexRarityFilter === "all" || mon.rarity === ctx.state.dexRarityFilter);
  }).sort(function (a, b) {
    var ma = ctx.save.MONSTERS[a], mb = ctx.save.MONSTERS[b];
    return (ctx.ui.dexAreaOf(ma) - ctx.ui.dexAreaOf(mb)) ||
      (elementOrder[ma.element] - elementOrder[mb.element]) ||
      (rarityOrder[ma.rarity] - rarityOrder[mb.rarity]);
  });
  if (!ctx.state.dexSelectedId || !ctx.save.MONSTERS[ctx.state.dexSelectedId]) ctx.state.dexSelectedId = ctx.save.PARTY_IDS[0];
  document.getElementById("dexShownCount").textContent =
    ids.length + "体を表示中";
  document.getElementById("dexGrid").innerHTML = ids.map(function (id) {
    var mon = ctx.save.MONSTERS[id];
    var owned = ctx.save.isOwned(id), count = ctx.save.ownedCount(id);
    var info = ctx.save.ELEMENT_INFO[mon.element];
    var name = owned ? mon.name : "？？？";
    var len = name.length;
    var nameSize = len >= 8 ? 12.2 : len === 7 ? 13.8 : len === 6 ? 15.8
      : len === 5 ? 18 : 19;
    /* カード内は顔／左上（属性＋レア度）／右上（所持数）／
       下部黒帯（名前のみ）の4要素だけ（Lv・必要コインは出さない） */
    var card = '<span class="mon-card dex-mon-card' +
      (owned && ctx.save.isAwakened(id) ? " awakened" : "") +
      '" style="--c:' + info.color + '">' +
      (owned ? '<img draggable="false" src="' + ctx.save.monsterArt(mon) + '" alt="' + name +
          '"' + ctx.save.monsterArtStyle(mon) + '>'
        : ctx.ui.silhouetteCanvasHtml(mon, "dex", 0.5)) +
      '<span class="mc-attr"><span class="attr-ico">' +
      ctx.save.elementIconSvg(mon.element) + '</span>' +
      '<span class="mc-rarity2">' + (owned ? ctx.save.rarityLabel(mon) : mon.rarity) +
      '</span></span>' +
      (owned && count >= 2
        ? '<span class="mc-count">×' + count + '</span>' : "") +
      '<span class="mc-nameband" style="font-size:' + nameSize + 'cqw">' +
      name + '</span></span>';
    return '<button type="button" class="inv-card dex-card' +
      (owned ? "" : " unowned") +
      (id === ctx.state.dexSelectedId ? " selected" : "") +
      '" data-dex-monster="' + id + '" data-mon-detail="' + id +
      '" aria-label="' +
      (owned ? mon.name : "未所持の" + mon.rarity + "モンスター") + '">' +
      card + '</button>';
  }).join("");
  ctx.ui.paintSilhouettes(document.getElementById("dexGrid"));
  var sm = ctx.save.MONSTERS[ctx.state.dexSelectedId];
  var sinfo = ctx.save.ELEMENT_INFO[sm.element];
  if (ctx.save.isOwned(sm.id)) {
    var entry = ctx.save.saveData.inventory[sm.id] ||
      { count: ctx.save.ownedCount(sm.id) }; // 仮解放中の未所持でも落ちない
    document.getElementById("dexDetail").innerHTML =
      '<div class="ps-head"><span class="ps-name">' + sm.name + '</span>' +
      '<span>' + sinfo.label + '属性・' + ctx.save.rarityLabel(sm) +
      '・所持×' + entry.count + '</span>' +
      '<span class="ps-stats">HP ' + ctx.battle.fmtNum(ctx.save.effHp(sm)) + ' ／ ATK ' +
      ctx.battle.fmtNum(ctx.save.effAtk(sm)) + ' ／ 必要コイン ' + sm.need + '</span></div>' +
      '<div class="ps-skill">' + ctx.ui.skillLineHtml(sm) + '</div>';
  } else {
    document.getElementById("dexDetail").innerHTML =
      '<div class="ps-head"><span class="ps-name">？？？</span>' +
      '<span>' + sinfo.label + '属性・' + sm.rarity + '・未所持</span></div>' +
      '<div class="ps-skill">' + ctx.ui.dexObtainHint(sm) + '</div>';
  }
};

ctx.ui.openDexScreen = function openDexScreen(from) {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  if (typeof ctx.ui.ptmTutorialOnOverlay === "function") {
    ctx.ui.ptmTutorialOnOverlay(from === "ptmLobby");
  }
  if (ctx.state.postGachaGuide) ctx.ui.completePostGachaGuide();
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm(); // メニュー系画面ではメニュー曲を継続
  ctx.state.dexReturnTo = (from === "home" || from === "ptmLobby") ? from : "mission";
  ctx.ui.resetGachaState(); // タブ遷移でガチャリザルトを残さない（Ver.-50）
  document.getElementById("partyScreen").classList.remove("show");
  document.getElementById("gachaScreen").classList.remove("show");
  document.getElementById("awakenScreen").classList.remove("show");
  document.getElementById("dexScreen").classList.add("show");
  ctx.state.overlayScreenOpen = true;
  ctx.ui.setBottomNav(true, "book");
  ctx.ui.renderDexScreen();
  ctx.battle.syncBattleLoop();
};

ctx.ui.dexBack = function dexBack() {
  ctx.audio.ensureAudio(true);
  document.getElementById("dexScreen").classList.remove("show");
  if (ctx.state.dexReturnTo === "home") ctx.ui.showHomeScreen();
  else if (ctx.state.dexReturnTo === "ptmLobby") ctx.ptm.openPtmLobby();
  else ctx.ui.showMissionScreen();
};

ctx.ui.awakenSortedOwnedIds = function awakenSortedOwnedIds() {
  var rarityOrder = { SSR: 0, SR: 1, R: 2, N: 3 };
  var elementOrder = { fire: 0, water: 1, wood: 2, light: 3, dark: 4 };
  function group(id) {
    return ctx.save.isAwakened(id) ? 2
      : (ctx.save.canAwaken(ctx.save.MONSTERS[id]) || ctx.save.canAwakenByDupe(id)) ? 0 : 1;
  }
  return Object.keys(ctx.save.MONSTERS).filter(ctx.save.isOwned).sort(function (a, b) {
    var ma = ctx.save.MONSTERS[a], mb = ctx.save.MONSTERS[b];
    return (group(a) - group(b)) ||
      (rarityOrder[ma.rarity] - rarityOrder[mb.rarity]) ||
      (elementOrder[ma.element] - elementOrder[mb.element]);
  });
};

ctx.ui.renderAwakenScreen = function renderAwakenScreen() {
  var ids = ctx.ui.awakenSortedOwnedIds();
  if (!ctx.state.awakenSelectedId || !ctx.save.isOwned(ctx.state.awakenSelectedId)) {
    ctx.state.awakenSelectedId = ids[0] || ctx.save.PARTY_IDS[0];
  }
  var doneCount = ids.filter(ctx.save.isAwakened).length;
  document.getElementById("awakenDoneCount").textContent =
    doneCount + "/" + ids.length;
  document.getElementById("awakenCrystalCount").textContent =
    ctx.battle.fmtNum(ctx.save.ownedCrystals());
  document.getElementById("awakenCoinCount").textContent =
    ctx.battle.fmtNum(ctx.save.profile.coins);
  var mon = ctx.save.MONSTERS[ctx.state.awakenSelectedId];
  var info = ctx.save.ELEMENT_INFO[mon.element];
  var done = ctx.save.isAwakened(mon.id);
  var cost = ctx.save.awakenCostOf(mon);
  var ready = ctx.save.canAwaken(mon);
  var devActive = typeof ctx.save.devTestActive === "function" &&
    ctx.save.devTestActive();
  var realCount = ctx.save.realOwnedCount(mon.id);
  var hasDupe = !done && realCount >= 2;
  var dupeReady = ctx.save.canAwakenByDupe(mon.id);
  var lackCrystal = ctx.save.ownedCrystals() < cost.crystals;
  var lackCoin = ctx.save.profile.coins < cost.coins;
  function flow(before, after) {
    return done ? "<b>" + after + "</b>"
      : before + " → <b class=\"awk-up\">" + after + "</b>";
  }
  var skillHtml = mon.noSkill
    ? '<div class="awk-skill">' + ctx.ui.skillLineHtml(mon) + '</div>'
    : done
    ? '<div class="awk-skill"><b>' + mon.skillName + '</b>：' +
      ctx.save.skillDescEff(mon, true) + '</div>'
    : '<div class="awk-skill"><b>' + mon.skillName + '</b>：' +
      ctx.save.skillDescEff(mon, false) + '<br><span class="awk-skill-after">＋覚醒後：' +
      ctx.save.skillDescEff(mon, true) + '</span></div>';
  var dupeBtnHtml = "";
  if (hasDupe) {
    var dupeLabel = devActive
      ? '検証中は実行不可（被り消費・結晶0）<span class="awk-dupe-sub">所持' + realCount + '体 → ' + (realCount - 1) + '体</span>'
      : dupeReady
        ? '被り1体で覚醒<span class="awk-dupe-sub">結晶0・🪙' + ctx.battle.fmtNum(cost.coins) + '（' + realCount + '→' + (realCount - 1) + '体）</span>'
        : '銀コイン不足（被り消費・結晶0）<span class="awk-dupe-sub">所持' + realCount +
          '体 → ' + (realCount - 1) + '体／必要🪙' + ctx.battle.fmtNum(cost.coins) + '</span>';
    dupeBtnHtml = '<button id="awakenDupeBtn" type="button"' +
      (dupeReady ? "" : " disabled") + '>' + dupeLabel + '</button>';
  }
  document.getElementById("awakenDetail").innerHTML =
    '<div class="awk-card-wrap">' + ctx.ui.monCardHtml(mon, ctx.ui.monFootHtml(mon)) + '</div>' +
    '<div class="awk-main">' +
    '<div class="awk-name-row"><span class="awk-name">' + mon.name + '</span>' +
    '<span>' + info.label + '属性</span>' +
    '<span class="awk-rarity-flow">' +
    flow(mon.rarity, mon.rarity + "+") + '</span></div>' +
    '<div class="awk-rows">' +
    '<span>HP ' + flow(ctx.battle.fmtNum(ctx.save.effHp(mon, false)), ctx.battle.fmtNum(ctx.save.effHp(mon, true))) + '</span>' +
    '<span>ATK ' + flow(ctx.battle.fmtNum(ctx.save.effAtk(mon, false)), ctx.battle.fmtNum(ctx.save.effAtk(mon, true))) + '</span>' +
    '<span>ゲージ ' + (mon.noSkill ? "<b>なし</b>"
      : flow(ctx.save.effChargeNeed(mon, false) + "枚",
        ctx.save.effChargeNeed(mon, true) + "枚")) + '</span>' +
    '<span>必要コイン <b>' + mon.need + '</b></span>' +
    '</div>' + skillHtml +
    (done
      ? '<div class="awk-cost">✨ ＋覚醒済み（ホログラム枠）</div>' +
        '<div class="awk-actions"><button id="awakenDoBtn" class="done" type="button" disabled>覚醒済み</button></div>'
      : '<div class="awk-cost">コスト：💎 <span' +
        (lackCrystal ? ' class="lack"' : "") + '>所持' + ctx.battle.fmtNum(ctx.save.ownedCrystals()) +
        "／必要" + cost.crystals + '</span>　🪙 <span' +
        (lackCoin ? ' class="lack"' : "") + '>所持' + ctx.battle.fmtNum(ctx.save.profile.coins) +
        "／必要" + ctx.battle.fmtNum(cost.coins) + '</span></div>' +
        '<div class="awk-actions' + (hasDupe ? ' has-dupe' : '') + '">' +
        '<button id="awakenDoBtn" type="button"' + (ready ? "" : " disabled") +
        '>' + (ready ? (hasDupe ? "結晶で覚醒！" : "覚醒する！") : "素材が足りない") + '</button>' +
        dupeBtnHtml + '</div>') +
    '</div>';
  var doBtn = document.getElementById("awakenDoBtn");
  if (doBtn && ready) {
    doBtn.addEventListener("click", function () {
      ctx.ui.openAwakenConfirm(mon.id, "crystal");
    });
  }
  var dupeBtn = document.getElementById("awakenDupeBtn");
  if (dupeBtn && dupeReady) {
    dupeBtn.addEventListener("click", function () {
      ctx.ui.openAwakenConfirm(mon.id, "dupe");
    });
  }
  document.getElementById("awakenGrid").innerHTML = ids.map(function (id) {
    var m = ctx.save.MONSTERS[id];
    var isDone = ctx.save.isAwakened(id);
    var isCrystalReady = !isDone && ctx.save.canAwaken(m);
    var isDupeReady = !isDone && !isCrystalReady && ctx.save.canAwakenByDupe(id);
    var badge = isDone
      ? '<span class="awk-badge done">覚醒済み</span>'
      : isCrystalReady
        ? '<span class="awk-badge ready">覚醒可能！</span>'
        : isDupeReady
          ? '<span class="awk-badge dupe-ready">被り覚醒可！</span>'
          : '<span class="awk-badge">💎' + ctx.save.awakenCostOf(m).crystals + '</span>';
    return '<button type="button" class="awk-cell' +
      (id === ctx.state.awakenSelectedId ? " selected" : "") +
      '" data-awaken-monster="' + id + '" aria-label="' + m.name + "（" +
      ctx.save.rarityLabel(m) + "）" + (isDone ? "覚醒済み"
        : isCrystalReady ? "覚醒可能"
        : isDupeReady ? "被り覚醒可能" : "未覚醒") + '">' +
      ctx.ui.monCardHtml(m, ctx.ui.monCompactFootHtml(m), true) + badge + '</button>';
  }).join("");
};

ctx.ui.openAwakenScreen = function openAwakenScreen(from) {
  if (typeof ctx.ui.cancelPartyDrag === "function") ctx.ui.cancelPartyDrag();
  if (typeof ctx.ui.ptmTutorialOnOverlay === "function") {
    ctx.ui.ptmTutorialOnOverlay(from === "ptmLobby");
  }
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm(); // メニュー系画面ではメニュー曲を継続
  ctx.state.awakenReturnTo = from || "home";
  ctx.ui.stopGachaShowcase();
  document.getElementById("partyScreen").classList.remove("show");
  document.getElementById("gachaScreen").classList.remove("show");
  document.getElementById("dexScreen").classList.remove("show");
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  if (typeof ctx.ptm.ptmHideScreens === "function") ctx.ptm.ptmHideScreens();
  document.getElementById("awakenScreen").classList.add("show");
  ctx.state.overlayScreenOpen = true;
  ctx.ui.setBottomNav(true, ctx.state.awakenReturnTo === "ptmLobby" ? "ptm"
    : ctx.state.awakenReturnTo === "dex" ? "book"
    : ctx.state.awakenReturnTo === "party" ? "party" : "home");
  ctx.ui.renderAwakenScreen();
  ctx.battle.syncBattleLoop();
};

ctx.ui.awakenBack = function awakenBack() {
  ctx.audio.ensureAudio(true);
  ctx.ui.cancelAwakenFx();
  document.getElementById("awakenScreen").classList.remove("show");
  if (ctx.state.awakenReturnTo === "party") {
    document.getElementById("partyScreen").classList.add("show");
    ctx.state.overlayScreenOpen = true;
    ctx.ui.setBottomNav(ctx.state.partyReturnTo === "home" || ctx.state.partyReturnTo === "mission" ||
      ctx.state.partyReturnTo === "ptmLobby", "party");
    ctx.ui.renderPartyScreen();
    ctx.battle.syncBattleLoop();
  } else if (ctx.state.awakenReturnTo === "dex") {
    document.getElementById("dexScreen").classList.add("show");
    ctx.state.overlayScreenOpen = true;
    ctx.ui.setBottomNav(true, "book");
    ctx.ui.renderDexScreen();
    ctx.battle.syncBattleLoop();
  } else if (ctx.state.awakenReturnTo === "ptmLobby") {
    ctx.ptm.openPtmLobby();
  } else {
    ctx.ui.showHomeScreen();
  }
};

ctx.ui.openAwakenConfirm = function openAwakenConfirm(id, mode) {
  var targetId = (typeof id === "string" && id) ? id : ctx.state.awakenSelectedId;
  var awakenMode = mode === "dupe" ? "dupe" : "crystal";
  var mon = ctx.save.MONSTERS[targetId];
  if (!mon) return;
  if (awakenMode === "dupe") {
    if (!ctx.save.canAwakenByDupe(targetId)) return;
  } else {
    if (!ctx.save.canAwaken(mon)) return;
  }
  ctx.state.awakenSelectedId = targetId;
  ctx.state.awakenConfirmMode = awakenMode;
  ctx.audio.ensureAudio(true);
  var cost = ctx.save.awakenCostOf(mon);
  var statFlow = mon.rarity + " → <b>" + mon.rarity + "+</b>／HP " +
    ctx.battle.fmtNum(ctx.save.effHp(mon, false)) + " → " + ctx.battle.fmtNum(ctx.save.effHp(mon, true)) +
    "／ATK " + ctx.battle.fmtNum(ctx.save.effAtk(mon, false)) + " → " +
    ctx.battle.fmtNum(ctx.save.effAtk(mon, true));
  document.getElementById("awakenConfirmTitle").textContent =
    mon.name + (awakenMode === "dupe" ? "を被り1体で＋覚醒しますか？" : "を＋覚醒しますか？");
  if (awakenMode === "dupe") {
    var curCnt = ctx.save.realOwnedCount(targetId);
    document.getElementById("awakenConfirmText").innerHTML =
      statFlow + "<br>消費：<b>同キャラ被り 1 体（所持 " + curCnt + " → " + (curCnt - 1) +
      " 体）＋ 銀コイン " + ctx.battle.fmtNum(cost.coins) + " 枚（覚醒結晶 0）</b>" +
      "<br><small>※所持数が1減るため、緊急ミッション仲間3隊へ貸出中の場合は枠が自動調整されます</small>";
  } else {
    document.getElementById("awakenConfirmText").innerHTML =
      statFlow + "<br>コスト：💎覚醒の結晶 " +
      cost.crystals + "個＋🪙銀コイン " + ctx.battle.fmtNum(cost.coins) +
      "（所持 💎" + ctx.battle.fmtNum(ctx.save.ownedCrystals()) + "／🪙" +
      ctx.battle.fmtNum(ctx.save.profile.coins) + "）";
  }
  document.getElementById("awakenConfirmModal").classList.add("open");
};

ctx.ui.closeAwakenConfirm = function closeAwakenConfirm() {
  document.getElementById("awakenConfirmModal").classList.remove("open");
};

ctx.ui.executeAwaken = function executeAwaken(id, mode) {
  var targetId = (typeof id === "string" && id) ? id : ctx.state.awakenSelectedId;
  var awakenMode = (mode === "dupe" || (!mode && ctx.state.awakenConfirmMode === "dupe"))
    ? "dupe" : "crystal";
  var mon = ctx.save.MONSTERS[targetId];
  ctx.ui.closeAwakenConfirm();
  ctx.state.awakenConfirmMode = "crystal";
  if (!mon || (typeof ctx.save.devTestActive === "function" && ctx.save.devTestActive())) {
    ctx.ui.renderAwakenScreen();
    return false;
  }
  var cost = ctx.save.awakenCostOf(mon);
  if (awakenMode === "dupe") {
    if (!ctx.save.canAwakenByDupe(targetId)) {
      ctx.ui.renderAwakenScreen();
      return false;
    }
    var invEntry = ctx.save.saveData.inventory && ctx.save.saveData.inventory[targetId];
    if (!invEntry || !invEntry.owned) {
      ctx.ui.renderAwakenScreen();
      return false;
    }
    invEntry.count = Math.max(1, ctx.save.realOwnedCount(targetId) - 1);
    ctx.save.profile.coins -= cost.coins;
    if (!ctx.save.saveData.awakened) ctx.save.saveData.awakened = {};
    ctx.save.saveData.awakened[mon.id] = true;
    if (typeof ctx.ui.reconcileEmergencyAssignments === "function") {
      ctx.ui.reconcileEmergencyAssignments();
    }
  } else {
    if (!ctx.save.canAwaken(mon)) {
      ctx.ui.renderAwakenScreen();
      return false;
    }
    ctx.save.saveData.awakeningCrystals = ctx.save.ownedCrystals() - cost.crystals;
    ctx.save.saveData.awakeningMaterials = ctx.save.saveData.awakeningCrystals;
    ctx.save.profile.coins -= cost.coins;
    if (!ctx.save.saveData.awakened) ctx.save.saveData.awakened = {};
    ctx.save.saveData.awakened[mon.id] = true;
  }
  ctx.save.persistSave();
  ctx.save.applyParty(ctx.save.PARTY_IDS); // 総HP・バトル下部カード（+表記・ホログラム）へ即反映
  ctx.ui.updateMenuActionButtons(); // ホームの結晶・コイン・編成合計へ反映
  if (document.getElementById("partyScreen") &&
      document.getElementById("partyScreen").classList.contains("show") &&
      typeof ctx.ui.renderPartyScreen === "function") {
    ctx.ui.renderPartyScreen();
  }
  if (document.getElementById("homeScreen") &&
      document.getElementById("homeScreen").classList.contains("show") &&
      typeof ctx.ui.renderHome === "function") {
    ctx.ui.renderHome();
  }
  ctx.ui.renderAwakenScreen();
  ctx.ui.playAwakenFx(mon);
  return true;
};

ctx.ui.playAwakenFx = function playAwakenFx(mon) {
  var fx = document.getElementById("awakenFx");
  document.getElementById("awakenFxCard").innerHTML =
    ctx.ui.monCardHtml(mon, ctx.ui.monFootHtml(mon));
  document.getElementById("awakenFxTitle").textContent =
    mon.rarity + "+ 覚醒!!";
  document.getElementById("awakenFxSub").textContent =
    mon.name + "が＋覚醒した！（タップで進む）";
  fx.classList.remove("show", "play");
  void fx.offsetWidth;
  fx.classList.add("show", "play");
  ctx.audio.boxFanfare(); // 光を溜める音（既存SE）
  clearTimeout(ctx.state.awakenFxSoundTimer);
  ctx.state.awakenFxSoundTimer = setTimeout(function () {
    if (typeof ctx.audio.taipanSound === "function") ctx.audio.taipanSound(); // ドンッ
    ctx.audio.waveClearSound(true);
  }, 680);
  clearTimeout(ctx.state.awakenFxTimer);
  ctx.state.awakenFxTimer = setTimeout(ctx.ui.cancelAwakenFx, 1400);
};

ctx.ui.cancelAwakenFx = function cancelAwakenFx() {
  clearTimeout(ctx.state.awakenFxTimer);
  clearTimeout(ctx.state.awakenFxSoundTimer);
  var fx = document.getElementById("awakenFx");
  if (fx) fx.classList.remove("show", "play");
};


/* ガチャ排出対象（Ver.1.1 Phase 1）：
   初回無料10連は従来通り13体のみ（SR三大ドラゴン3体＋R5体＋N5体）。
   龍玉ガチャは既存13体＋フレアインプ（fire_sr）＋
   フォレストウルフ（wood_sr）の全15体（SR5体）。エリア2〜4・
   珠専用N4体・SSRはどちらも対象外。rainbow=true で虹側プール */
ctx.ui.GACHA_SR_IDS = ["light_sr", "water_sr", "dark_sr"];
ctx.ui.RAINBOW_GACHA_SR_IDS = ["fire_sr", "water_sr", "wood_sr",
  "light_sr", "dark_sr"];
ctx.ui.RAINBOW_GACHA_COST_SINGLE = 300;
ctx.ui.RAINBOW_GACHA_COST_TEN = 3000;
ctx.ui.gachaPoolIds = function gachaPoolIds(rarity, rainbow) {
  return Object.keys(ctx.save.MONSTERS).filter(function (id) {
    if (rarity === "SR") {
      var srIds = rainbow ? ctx.ui.RAINBOW_GACHA_SR_IDS
        : ctx.ui.GACHA_SR_IDS;
      return srIds.indexOf(id) >= 0;
    }
    return ctx.save.MONSTERS[id].rarity === rarity &&
      !ctx.save.MONSTERS[id].seaMonster && !ctx.save.MONSTERS[id].boxOnly;
  });
};
ctx.ui.rollGachaRarity = function rollGachaRarity(rarity, rainbow) {
  var pool = ctx.ui.gachaPoolIds(rarity, rainbow);
  return pool[Math.floor(Math.random() * pool.length)];
};
/* 龍玉ガチャ確率（SR確定なし）：通常枠 SR4%／R31%／N65%、
   10連10枠目（R以上確定）SR5%／R95%／N0%。同一レア内は均等 */
ctx.ui.rollGachaMonsterId = function rollGachaMonsterId(isLastSlot, rainbow) {
  var r = Math.random(), rarity;
  if (isLastSlot) rarity = r < 0.05 ? "SR" : "R";
  else rarity = r < 0.04 ? "SR" : (r < 0.35 ? "R" : "N");
  return ctx.ui.rollGachaRarity(rarity, rainbow);
};
/* 初回無料10連（Ver.-50）：SR三大ドラゴンを必ず1体・上限1体。
   SR枠はランダム配置し、残り9枠はR/Nのみ（10枠目がSRでなければ
   R確定）で、結果は必ず「SR1体＋R/N9体（R最低1体保証）」 */
ctx.ui.rollFreeTenGachaIds = function rollFreeTenGachaIds() {
  var srSlot = Math.floor(Math.random() * 10);
  var ids = [], hasR = false;
  for (var i = 0; i < 10; i++) {
    var rarity;
    if (i === srSlot) rarity = "SR";
    else if (i === 9) rarity = "R"; // R以上確定枠（SRは確定枠で消費済み）
    else rarity = Math.random() < 31 / 96 ? "R" : "N"; // 通常比31:65
    if (rarity === "R") hasR = true;
    ids.push(ctx.ui.rollGachaRarity(rarity));
  }
  if (!hasR) { // SRが10枠目＋残り全Nの時だけ1枠をRへ振り替える
    var candidates = [];
    for (var j = 0; j < 10; j++) if (j !== srSlot) candidates.push(j);
    var at = candidates[Math.floor(Math.random() * candidates.length)];
    ids[at] = ctx.ui.rollGachaRarity("R");
  }
  return ids;
};

/* --- SRスライドショー --- */
/* 初回無料10連の未消化時は三大ドラゴン、消化後は龍玉ガチャの
   SR5体（フレアインプ・フォレストウルフ含む）を回す */
ctx.ui.gachaShowcaseIds = function gachaShowcaseIds() {
  return ctx.save.saveData.hasClaimedFreeTenPull
    ? ctx.ui.RAINBOW_GACHA_SR_IDS : ctx.ui.GACHA_SR_SHOWCASE;
};
ctx.ui.renderGachaShowcase = function renderGachaShowcase() {
  var ids = ctx.ui.gachaShowcaseIds();
  ctx.state.gachaShowcaseIdx =
    ((ctx.state.gachaShowcaseIdx % ids.length) + ids.length) % ids.length;
  var mon = ctx.save.MONSTERS[ids[ctx.state.gachaShowcaseIdx]];
  var img = document.getElementById("gachaShowcaseImg");
  img.src = mon.battleSprite;
  img.alt = mon.name;
  document.getElementById("gachaShowcasePlate").innerHTML =
    '<div class="gp-name">' + mon.name + '</div>' +
    '<div class="gp-stats">HP ' + ctx.battle.fmtNum(ctx.save.effHp(mon)) + ' ／ ATK ' + ctx.battle.fmtNum(ctx.save.effAtk(mon)) +
    ' ／ 必要コイン ' + mon.need + '</div>' +
    '<div class="gp-skill">スキル：' + mon.skillName + '</div>';
  document.getElementById("gachaShowcaseDots").innerHTML =
    ids.map(function (id, i) {
      return '<i class="' + (i === ctx.state.gachaShowcaseIdx ? "on" : "") + '"></i>';
    }).join("");
};

ctx.ui.stopGachaShowcase = function stopGachaShowcase() {
  if (ctx.state.gachaShowcaseTimer) { clearInterval(ctx.state.gachaShowcaseTimer); ctx.state.gachaShowcaseTimer = null; }
  if (ctx.state.gachaShowcaseSwapTimer) { clearTimeout(ctx.state.gachaShowcaseSwapTimer); ctx.state.gachaShowcaseSwapTimer = null; }
};

ctx.ui.startGachaShowcase = function startGachaShowcase() {
  ctx.ui.stopGachaShowcase();
  ctx.ui.gachaShowcaseIds().forEach(function (id) { // 切替時のちらつき防止に先読み
    var pre = new Image(); pre.src = ctx.save.MONSTERS[id].battleSprite;
  });
  ctx.ui.renderGachaShowcase();
  if (ctx.state.prefersReduced) return; // 動きを減らす設定では静止表示
  ctx.state.gachaShowcaseTimer = setInterval(function () {
    var box = document.getElementById("gachaShowcase");
    box.classList.remove("flash");
    void box.offsetWidth; // フラッシュアニメを再始動させる
    box.classList.add("flash");
    ctx.state.gachaShowcaseSwapTimer = setTimeout(function () {
      ctx.state.gachaShowcaseIdx = (ctx.state.gachaShowcaseIdx + 1) % ctx.ui.gachaShowcaseIds().length;
      ctx.ui.renderGachaShowcase();
    }, 170); // フラッシュのピークで差し替える
  }, 2500);
};

/* --- 獲得可能モンスター一覧 --- */
/* 未消化時は初回無料10連の13体、消化後は龍玉ガチャの全15体と
   確率を表示する（エリア4未クリアでも中身を確認できる） */
ctx.ui.renderGachaLineup = function renderGachaLineup() {
  var claimed = ctx.save.saveData.hasClaimedFreeTenPull;
  var unlocked = ctx.save.isArea4Cleared();
  var ratesEl = document.getElementById("gachaLineupRates");
  if (ratesEl) {
    ratesEl.innerHTML = claimed
      ? "龍玉ガチャ（単発 龍玉300個／10連 3,000個）<br>" +
        "通常枠 SR 4%／R 31%／N 65%・10連10枠目 SR 5%／R 95%（SR確定なし）<br>" +
        (unlocked ? "排出対象は下の15体（SR5体・R5体・N5体）"
                  : "🔒 エリア4上級クリアで解放（排出対象は下の15体）")
      : "初回無料10連：SR三大ドラゴンが必ず1体（上限1体）＋R/N 9体（R最低1体保証）<br>" +
        "排出対象は下の13体のみ";
  }
  var groups = claimed ? [
    { rarity: "SR", rate: "通常枠4%／10枠目5%（5体から均等）" },
    { rarity: "R", rate: "通常枠31%／10枠目95%（5体から均等）" },
    { rarity: "N", rate: "通常枠65%／10枠目0%（5体から均等）" }
  ] : [
    { rarity: "SR", rate: "初回無料10連で三大ドラゴンから必ず1体" },
    { rarity: "R", rate: "初回無料10連の排出対象（R最低1体保証）" },
    { rarity: "N", rate: "初回無料10連の排出対象" }
  ];
  var elementOrder = { fire: 0, water: 1, wood: 2, light: 3, dark: 4 };
  document.getElementById("gachaLineupList").innerHTML = groups.map(function (g) {
    var ids = ctx.ui.gachaPoolIds(g.rarity, claimed).sort(function (a, b) {
      return elementOrder[ctx.save.MONSTERS[a].element] - elementOrder[ctx.save.MONSTERS[b].element];
    });
    return '<div class="lu-group-head"><span class="lu-rarity">' + g.rarity + '</span>' +
      '<span class="lu-rate">' + g.rate + '</span></div>' +
      ids.map(function (id) {
        var mon = ctx.save.MONSTERS[id], info = ctx.save.ELEMENT_INFO[mon.element];
        var owned = ctx.save.isOwned(id), count = ctx.save.ownedCount(id);
        return '<div class="lu-row" data-mon-detail="' + id +
          '" data-mon-detail-reveal="1"' +
          '" role="button" tabindex="0" aria-label="' + mon.name + 'の詳細">' +
          '<span class="lu-thumb" style="--c:' + info.color + '">' +
          '<img draggable="false" src="' + ctx.save.monsterArt(mon) + '" alt="' + mon.name + '"' +
          ctx.save.monsterArtStyle(mon) + '></span>' +
          '<span class="lu-main"><span class="lu-name">' + mon.name +
          '（' + info.label + '属性）</span>' +
          '<span class="lu-sub" style="display:block">HP ' + ctx.battle.fmtNum(ctx.save.effHp(mon)) +
          ' ／ ATK ' + ctx.battle.fmtNum(ctx.save.effAtk(mon)) + ' ／ 必要コイン ' + mon.need +
          ' ／ ' + (mon.noSkill ? "スキル：なし" : mon.skillName) + '</span></span>' +
          (owned ? '<span class="lu-owned">所持 ×' + count + '</span>'
                 : '<span class="lu-owned none">未所持</span>') +
          '</div>';
      }).join("");
  }).join("");
};

/* --- ガチャ引換券交換所（Ver.1.1 Phase 1） ---
   対象は龍玉ガチャ排出のSR5体（各30枚）とR5体（各10枚）。
   エリア4未クリア時も中身を確認でき、交換自体は解放後に可能。
   DEV仮解放中は交換実行を無効化する（本セーブ保護） */
ctx.ui.gachaExchangeCost = function gachaExchangeCost(mon) {
  return mon.rarity === "SR" ? 30 : 10;
};
ctx.ui.renderGachaExchange = function renderGachaExchange() {
  var tickets = ctx.save.gachaTickets();
  var unlocked = ctx.save.isArea4Cleared();
  var dev = typeof ctx.save.devTestActive === "function" &&
    ctx.save.devTestActive();
  var ratesEl = document.getElementById("gachaExchangeRates");
  if (ratesEl) {
    ratesEl.innerHTML = "所持引換券 <b>" + ctx.battle.fmtNum(tickets) +
      "枚</b>（SR各30枚／R各10枚）<br>" +
      (dev ? "DEV仮解放中は交換できません"
        : unlocked ? "アイコンをタップで詳細・交換ボタンで入手"
        : "🔒 エリア4上級クリアで龍玉ガチャ解放後に交換できます");
  }
  var elementOrder = { fire: 0, water: 1, wood: 2, light: 3, dark: 4 };
  var groups = [
    { rarity: "SR", rate: "引換券30枚" },
    { rarity: "R", rate: "引換券10枚" }
  ];
  document.getElementById("gachaExchangeList").innerHTML =
    groups.map(function (g) {
      var ids = ctx.ui.gachaPoolIds(g.rarity, true).sort(function (a, b) {
        return elementOrder[ctx.save.MONSTERS[a].element] -
          elementOrder[ctx.save.MONSTERS[b].element];
      });
      return '<div class="lu-group-head"><span class="lu-rarity">' +
        g.rarity + '</span><span class="lu-rate">' + g.rate +
        '</span></div>' + ids.map(function (id) {
          var mon = ctx.save.MONSTERS[id];
          var info = ctx.save.ELEMENT_INFO[mon.element];
          var owned = ctx.save.isOwned(id), count = ctx.save.ownedCount(id);
          var cost = ctx.ui.gachaExchangeCost(mon);
          var canExchange = unlocked && !dev && tickets >= cost;
          var btnLabel = dev ? "DEV中は不可"
            : !unlocked ? "解放後に交換"
            : tickets >= cost ? "交換（" + cost + "枚）"
            : "引換券不足";
          return '<div class="lu-row">' +
            '<span class="lu-thumb" style="--c:' + info.color +
            '" data-mon-detail="' + id + '" data-mon-detail-reveal="1"' +
            ' role="button" tabindex="0" aria-label="' + mon.name +
            'の詳細">' +
            '<img draggable="false" src="' + ctx.save.monsterArt(mon) +
            '" alt="' + mon.name + '"' + ctx.save.monsterArtStyle(mon) +
            '></span>' +
            '<span class="lu-main" data-mon-detail="' + id +
            '" data-mon-detail-reveal="1" role="button" tabindex="0"' +
            ' aria-label="' + mon.name + 'の詳細">' +
            '<span class="lu-name">' + mon.name + '（' + info.label +
            '属性）</span>' +
            '<span class="lu-sub" style="display:block">HP' +
            ctx.battle.fmtNum(ctx.save.effHp(mon)) + '／ATK' +
            ctx.battle.fmtNum(ctx.save.effAtk(mon)) + '／必要' + mon.need +
            '枚／' + mon.skillName + '</span>' +
            (owned ? '<span class="lu-owned">所持 ×' + count + '</span>'
                   : '<span class="lu-owned none">未所持</span>') +
            '</span>' +
            '<button type="button" class="lu-exchange-btn" ' +
            'data-gacha-exchange="' + id + '"' +
            (canExchange ? "" : " disabled") + '>' + btnLabel +
            '</button></div>';
        }).join("");
    }).join("");
};
/* 交換実行：確認モーダル経由でのみ呼ぶ。条件を再判定してから
   引換券を差し引き grantMonster() で付与・保存する */
ctx.ui.exchangeGachaTicket = function exchangeGachaTicket(id) {
  var mon = ctx.save.MONSTERS[id];
  if (!mon || (mon.rarity !== "SR" && mon.rarity !== "R")) return false;
  if (ctx.ui.gachaPoolIds(mon.rarity, true).indexOf(id) < 0) return false;
  if (!ctx.save.isArea4Cleared()) return false;
  if (typeof ctx.save.devTestActive === "function" &&
      ctx.save.devTestActive()) return false;
  var cost = ctx.ui.gachaExchangeCost(mon);
  if (ctx.save.gachaTickets() < cost) return false;
  ctx.save.saveData.gachaTickets -= cost;
  ctx.save.grantMonster(id); // 付与＋保存（引換券差引も同時に保存）
  ctx.save.persistSave();
  ctx.ui.updateMenuActionButtons();
  ctx.ui.renderGachaScreen();
  ctx.ui.renderGachaExchange();
  return true;
};

/* --- トップ／結果の描画 --- */
ctx.ui.renderGachaScreen = function renderGachaScreen() {
  ctx.ui.updateMenuActionButtons();
  var claimed = ctx.save.saveData.hasClaimedFreeTenPull;
  var showResult = !!ctx.state.gachaResultEntries;
  document.getElementById("gachaScreen").classList.toggle("showing-result", showResult);
  document.getElementById("gachaIntro").style.display = showResult ? "none" : "";
  document.getElementById("gachaResultPanel").classList.toggle("show", showResult);
  document.getElementById("gachaBtns").classList.toggle("show", showResult);
  /* 龍玉ガチャ（Ver.1.1 Phase 1）：初回無料10連の未消化時は
     従来表示のまま。消化後は龍玉ガチャへ切り替え、エリア4
     上級クリアで解放する。未クリア・所持不足時はボタンと内部
     抽選関数の両方をロックする */
  var unlocked = ctx.save.isArea4Cleared();
  var rainbowCoins = ctx.save.rainbowCoins();
  var tickets = ctx.save.gachaTickets();
  var wallet = document.getElementById("gachaWallet");
  if (wallet) {
    wallet.hidden = !claimed;
    document.getElementById("gachaRainbowCoins").textContent =
      ctx.battle.fmtNum(rainbowCoins);
    document.getElementById("gachaTicketCount").textContent =
      ctx.battle.fmtNum(tickets);
  }
  var canTen = claimed && unlocked &&
    rainbowCoins >= ctx.ui.RAINBOW_GACHA_COST_TEN;
  var canSingle = claimed && unlocked &&
    rainbowCoins >= ctx.ui.RAINBOW_GACHA_COST_SINGLE;
  var pullBtn = document.getElementById("gachaPullBtn");
  pullBtn.classList.toggle("claimed", claimed && !canTen);
  pullBtn.innerHTML = !claimed ? "初回無料 10連ガチャる！"
    : !unlocked ? "10連を引く（エリア4クリアで解放）"
    : canTen ? '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 龍玉10連（3,000個）'
    : "10連を引く（龍玉3,000個・不足）";
  pullBtn.disabled = claimed && !canTen;
  pullBtn.setAttribute("aria-disabled",
    (claimed && !canTen) ? "true" : "false");
  var singleBtn = document.getElementById("gachaTestSingleBtn");
  if (singleBtn) {
    singleBtn.classList.toggle("rainbow-single", claimed);
    singleBtn.innerHTML = !claimed ? "テスト単発ガチャ"
      : !unlocked ? "1回引く（解放待ち）"
      : canSingle ? '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 1回引く（300個）'
      : "1回引く（龍玉不足）";
    singleBtn.disabled = claimed && !canSingle;
    singleBtn.setAttribute("aria-disabled",
      (claimed && !canSingle) ? "true" : "false");
    /* 公開時（ENABLE_DEV_TAB=false）は初回10連受取前のテスト単発を
       非表示にする（Ver.-58）。消化後は単発ボタンとして表示し、
       DEV有効時の未消化テスト単発だけ従来通り使える */
    singleBtn.hidden = !claimed && !D.ENABLE_DEV_TAB;
  }
  var exchangeBtn = document.getElementById("gachaExchangeBtn");
  if (exchangeBtn) {
    exchangeBtn.hidden = !claimed;
    exchangeBtn.textContent = "🎟 引換券で交換（" +
      ctx.battle.fmtNum(tickets) + "枚）";
  }
  var lockedNotice = document.getElementById("gachaLockedNotice");
  if (lockedNotice) {
    if (claimed && !unlocked) {
      lockedNotice.hidden = false;
      lockedNotice.innerHTML =
        "🔒 エリア4上級「満月の狼王座」クリアで解放！<br>" +
        "クリア報酬で<span class=\"nb\">龍玉3,000個</span>（10連1回分）プレゼント！<br>" +
        "ほか<span class=\"nb\">エリア5〜8コンプ報酬（各500個）</span>と<br>" +
        "<span class=\"nb\">古龍の塔初回到達実績（1F〜20F・各300個）</span>で集めよう";
    } else if (claimed && unlocked &&
        rainbowCoins < ctx.ui.RAINBOW_GACHA_COST_SINGLE) {
      lockedNotice.hidden = false;
      lockedNotice.innerHTML =
        "龍玉が不足しています（所持 " +
        ctx.battle.fmtNum(rainbowCoins) + "個）。<br>" +
        "<span class=\"nb\">エリア5〜8コンプ報酬（各500個）</span>と<br>" +
        "<span class=\"nb\">古龍の塔初回到達実績（1F〜20F・各300個）</span>で集めよう！";
    } else {
      lockedNotice.hidden = true;
      lockedNotice.innerHTML = "";
    }
  }
  var bannerTitle = document.getElementById("gachaBannerTitle");
  if (bannerTitle) bannerTitle.textContent =
    claimed ? "龍玉ガチャ" : "初回無料10連ガチャ";
  /* 英語見出しは龍玉側だけ DRAGON ORB へ（Ver.-94）。
     初回無料10連側は従来の DELUXE COIN GACHA を維持する。
     DRAGON ORB GACHA は DELUXE COIN GACHA より1文字短く、
     右上リボン・左右ひし形装飾とも被らない */
  var bannerEn = document.getElementById("gachaBannerEn");
  if (bannerEn) bannerEn.textContent =
    claimed ? "DRAGON ORB GACHA" : "DELUXE COIN GACHA";
  var ratesLine = document.getElementById("gachaRatesLine");
  if (ratesLine) ratesLine.innerHTML = !claimed
    ? "初回無料10連は <b>SR三大ドラゴン必ず1体</b>（上限1体）＋R最低1体保証"
    : unlocked
    ? "全15体・通常枠 <b>SR4%／R31%／N65%</b>・10枠目 SR5%／R95%"
    : "SR5体を含む全15体排出・<b>エリア4クリアで解放</b>";
  var ribbon = document.getElementById("gachaRibbon");
  ribbon.innerHTML = !claimed ? "初回無料！"
    : unlocked ? '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 龍玉' : "エリア4クリアで解放";
  ribbon.classList.toggle("claimed", claimed && !unlocked);
  ribbon.classList.toggle("rainbow", claimed && unlocked);
  var fxOpen = document.getElementById("gachaFx").classList.contains("show");
  if (!showResult && !fxOpen &&
      document.getElementById("gachaScreen").classList.contains("show")) {
    ctx.ui.startGachaShowcase();
  } else {
    ctx.ui.stopGachaShowcase();
  }
  if (!showResult) return;
  document.getElementById("gachaResultHead").textContent =
    ctx.state.gachaResultLabel ||
    (ctx.state.gachaResultIsSingle ? "単発ガチャ 結果" : "10連ガチャ 結果");
  document.getElementById("gachaGrid").classList.toggle("single", ctx.state.gachaResultIsSingle);
  var counts = { SR: 0, R: 0, N: 0 }, newCount = 0;
  ctx.state.gachaResultEntries.forEach(function (e) {
    counts[ctx.save.MONSTERS[e.id].rarity]++;
    if (e.isNew) newCount++;
  });
  document.getElementById("gachaResultSummary").innerHTML =
    "SR " + counts.SR + "体 ／ R " + counts.R + "体 ／ N " + counts.N + "体" +
    (newCount ? "　・　<b>NEW! " + newCount + "体</b>" : "") +
    (ctx.state.gachaResultTickets
      ? "<br>🎟 ガチャ引換券 +" + ctx.state.gachaResultTickets +
        "枚（所持 " + ctx.battle.fmtNum(ctx.save.gachaTickets()) + "枚）"
      : "");
  document.getElementById("gachaGrid").innerHTML =
    ctx.state.gachaResultEntries.map(function (entry, i) {
      var mon = ctx.save.MONSTERS[entry.id];
      var isGuarantee = !ctx.state.gachaResultIsSingle && i === 9;
      return '<div class="gacha-card' + (entry.isNew ? " is-new" : "") +
        (isGuarantee ? " is-guarantee" : "") +
        '" data-mon-detail="' + entry.id + '" role="button" tabindex="0"' +
        ' aria-label="' + mon.name + 'の詳細"' +
        ' style="animation-delay:' + (i * 70) + 'ms">' +
        (entry.isNew ? '<span class="new-badge">NEW!</span>'
                     : '<span class="plus-badge">所持数 +1</span>') +
        ctx.ui.monCardHtml(mon, "<span>" + ctx.save.ELEMENT_INFO[mon.element].label + "属性・" +
          mon.rarity + "</span>") +
        (isGuarantee
          ? '<span class="guarantee-badge">R以上確定</span>' : "") +
        '</div>';
    }).join("");
};

ctx.ui.prefetchPartyCutinImages = function prefetchPartyCutinImages() {
  ctx.save.PARTY.forEach(function (mon) {
    if (ctx.state.cutinPrefetched[mon.battleSprite]) return;
    ctx.state.cutinPrefetched[mon.battleSprite] = true;
    var pre = new Image();
    pre.decoding = "async";
    pre.src = mon.battleSprite;
  });
};

ctx.ui.preloadGachaChestImages = function preloadGachaChestImages() {
  if (ctx.state.gachaChestPreloaded.length) return;
  Object.keys(ctx.ui.GACHA_CHEST_IMAGES).forEach(function (key) {
    var pre = new Image();
    pre.src = ctx.ui.GACHA_CHEST_IMAGES[key];
    ctx.state.gachaChestPreloaded.push(pre); // 参照を保持してデコード済み状態を保つ
  });
};

ctx.ui.openGachaScreen = function openGachaScreen(from) {
  if (typeof ctx.ui.ptmTutorialOnOverlay === "function") {
    ctx.ui.ptmTutorialOnOverlay(from === "ptmLobby" ||
      (from === "party" && ctx.state.partyReturnTo === "ptmLobby"));
  }
  if (from === "battle" && (ctx.state.openingActive || ctx.state.cutinActive || ctx.state.waveTransition || ctx.state.finishPhase > 0)) return;
  if (ctx.state.postGachaGuide) ctx.ui.completePostGachaGuide();
  ctx.audio.ensureAudio(true);
  ctx.ui.preloadGachaChestImages(); // 演出開始前に宝箱イラスト3枚を先読み
  ctx.audio.enterMenuBgm(); // メニュー系画面ではメニュー曲を継続
  ctx.ui.resetGachaState(); // 開くたびトップから（前回リザルト残留なし）
  ctx.state.gachaReturnTo = from;
  ctx.ui.setBottomNav(from === "home" || from === "mission" || from === "ptmLobby" ||
    (from === "party" && (ctx.state.partyReturnTo === "home" || ctx.state.partyReturnTo === "mission" ||
      ctx.state.partyReturnTo === "ptmLobby")),
    "gacha");
  document.getElementById("partyScreen").classList.remove("show");
  document.getElementById("dexScreen").classList.remove("show");
  document.getElementById("awakenScreen").classList.remove("show");
  document.getElementById("gachaScreen").classList.add("show");
  ctx.state.overlayScreenOpen = true;
  ctx.ui.renderGachaScreen();
  ctx.battle.syncBattleLoop(); // ガチャ表示中は描画ループ停止
};

ctx.ui.gachaBack = function gachaBack() {
  /* 無料10連リザルトを閉じたら編成ガイドへ（Ver.-52） */
  if (typeof ctx.ui.postGachaResultExitToParty === "function" &&
      ctx.ui.postGachaResultExitToParty()) return;
  ctx.audio.ensureAudio(true);
  ctx.ui.resetGachaState(); // クローズ時にリザルト・演出・詳細を初期化
  document.getElementById("gachaScreen").classList.remove("show");
  if (ctx.state.gachaReturnTo === "battle") {
    ctx.state.overlayScreenOpen = false;
    ctx.ui.setBottomNav(false);
    if (!ctx.state.battleOver && ctx.state.finishPhase === 0) ctx.audio.setBgm(ctx.battle.currentBattleBgmId());
    ctx.battle.syncBattleLoop();
  } else if (ctx.state.gachaReturnTo === "party") {
    document.getElementById("partyScreen").classList.add("show");
    ctx.ui.setBottomNav(ctx.state.partyReturnTo === "home" || ctx.state.partyReturnTo === "mission" ||
      ctx.state.partyReturnTo === "ptmLobby", "party");
    ctx.ui.renderPartyScreen(); // ガチャで増えた所持を編成一覧へ反映
  } else if (ctx.state.gachaReturnTo === "home") {
    ctx.ui.showHomeScreen();
  } else if (ctx.state.gachaReturnTo === "ptmLobby") {
    ctx.ptm.openPtmLobby();
  } else {
    ctx.ui.showMissionScreen();
  }
};

/* --- 召喚演出（宝箱→玉を一つずつ開封→SRステータス） --- */
ctx.ui.gachaLater = function gachaLater(fn, ms) { ctx.state.gachaFxTimers.push(setTimeout(fn, ms)); };

ctx.ui.orbHtml = function orbHtml(rarity) {
  var mark = rarity === "SR"
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2L4.5 13.5H11L9.5 22 19 10h-6.5z"/></svg>'
    : (rarity === "R"
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>'
      : "");
  return '<span class="orb rarity-' + rarity + '">' + mark + '</span>';
};

ctx.ui.setGachaCaption = function setGachaCaption(text) {
  var cap = document.getElementById("gachaFxCaption");
  document.getElementById("gachaFxCaptionTxt").textContent = text;
  cap.style.display = text ? "" : "none";
};

ctx.ui.cancelGachaFx = function cancelGachaFx() {
  ctx.state.gachaFxTimers.forEach(function (t) { clearTimeout(t); });
  ctx.state.gachaFxTimers = [];
  ctx.state.gachaFxState = null;
  var fx = document.getElementById("gachaFx");
  if (fx) fx.className = "";
};

ctx.ui.finishGachaFx = function finishGachaFx() {
  ctx.ui.cancelGachaFx();
  /* 演出中は下部ナビを隠していたため、結果一覧で戻す。
     ナビ（z39）がSR詳細の閉じる／スキップ（ガチャ画面z38内）の
     下部に被ってタップを奪い進行停止していた根治（Ver.-50） */
  var from = ctx.state.gachaReturnTo;
  ctx.ui.setBottomNav(from === "home" || from === "mission" ||
    from === "ptmLobby" || (from === "party" &&
      (ctx.state.partyReturnTo === "home" ||
       ctx.state.partyReturnTo === "mission" ||
       ctx.state.partyReturnTo === "ptmLobby")), "gacha");
  ctx.ui.renderGachaScreen(); // 結果一覧へ
};

ctx.ui.playGachaFx = function playGachaFx(entries) {
  ctx.ui.stopGachaShowcase();
  ctx.ui.setBottomNav(false); // 演出中は下部ナビを隠し閉じる／スキップを開放
  ctx.ui.preloadGachaChestImages();
  var fx = document.getElementById("gachaFx");
  var hasSr = entries.some(function (e) { return ctx.save.MONSTERS[e.id].rarity === "SR"; });
  ctx.state.gachaFxState = {
    entries: entries, phase: "chest", hasSr: hasSr,
    isSingle: entries.length === 1,
    ballIndex: 0, openedCount: 0, fast: false, pending: null,
    srQueue: [], srShown: {}
  };
  /* Step2 開封絵は結果で分岐（SRなし=通常／SR1体以上=激アツ）。
     非表示のうちに差し替えておき、白フラッシュの瞬間に見せる */
  document.getElementById("gachaChestOpen").src =
    hasSr ? ctx.ui.GACHA_CHEST_IMAGES.openSr : ctx.ui.GACHA_CHEST_IMAGES.openNormal;
  /* 開封時の光の粒（通常は金・白・水色を軽く、SRは金・虹色を多めに。
     SR絵自体の!!・金玉・魔法陣と二重にならない控えめな粒のみ） */
  var sparkleColors = hasSr
    ? ["#ffd75e", "#fff3b0", "#ff8a80", "#ffb74d", "#a5d6a7", "#81d4fa", "#ce93d8"]
    : ["#ffd75e", "#fff8dc", "#bfe3ff"];
  var sparkleCount = hasSr ? 30 : 16;
  document.getElementById("gachaChestParticles").innerHTML =
    Array.from({ length: sparkleCount }, function (_, i) {
      var angle = (i / sparkleCount) * Math.PI * 2 + Math.random() * 0.5;
      var dist = 90 + Math.random() * (hasSr ? 170 : 120);
      var dx = Math.round(Math.cos(angle) * dist);
      var dy = Math.round(Math.sin(angle) * dist * 0.82 - 34);
      return '<i style="--dx:' + dx + 'px;--dy:' + dy + 'px;--s:' +
        (5 + Math.round(Math.random() * 6)) + 'px;--delay:' +
        Math.round(Math.random() * 260) + 'ms;--c:' +
        sparkleColors[i % sparkleColors.length] + '"></i>';
    }).join("");
  /* Step3 の玉グリッドを先に組み立て、カード絵（サムネイル）と
     SRのMONSTER STATUS用フル画像を宝箱演出の間に先読みしておく */
  ctx.ui.buildGachaBalls(entries);
  entries.forEach(function (e) {
    var mon = ctx.save.MONSTERS[e.id];
    var pre = new Image(); pre.src = ctx.save.monsterArt(mon);
    if (mon.rarity === "SR") { var preSr = new Image(); preSr.src = mon.battleSprite; }
  });
  fx.className = "show phase-chest";
  ctx.ui.setGachaCaption("召喚の宝箱が現れた！");
  if (ctx.state.prefersReduced) { // 動きを減らす設定では宝箱を短く見せて玉開封へ
    ctx.ui.gachaLater(ctx.ui.enterGachaBallsPhase, 380);
    return;
  }
  /* Step1：コイン投入（着地で硬貨クリック音）→ ガタガタ震えて発光する溜め */
  ctx.ui.gachaLater(function () { ctx.audio.playInsertSound(); }, 1080);
  ctx.ui.gachaLater(function () {
    if (!ctx.state.gachaFxState) return;
    fx.classList.add("charging");
    ctx.ui.setGachaCaption("宝箱が震えている…！");
    ctx.audio.resultBallChargeSound(hasSr);
  }, 1150);
  /* SR確定時は開封直前に強い振動＋虹の光柱＋強めの予兆SEを挟む */
  if (hasSr) {
    ctx.ui.gachaLater(function () {
      if (!ctx.state.gachaFxState) return;
      fx.classList.remove("charging");
      fx.classList.add("hot-pre");
      ctx.ui.setGachaCaption("宝箱が激しく光る…！！");
      ctx.audio.ballAppearSound(true);
      ctx.audio.resultBallChargeSound(true);
    }, 2300);
  }
  /* Step2：真っ白フラッシュの瞬間に開封イラストへ切替 */
  var openAt = hasSr ? 2800 : 2350;
  ctx.ui.gachaLater(function () {
    if (!ctx.state.gachaFxState) return;
    fx.classList.add("opening"); // 白フラッシュを立ち上げる
  }, openAt - 95);
  ctx.ui.gachaLater(function () {
    if (!ctx.state.gachaFxState) return;
    ctx.state.gachaFxState.phase = "open";
    fx.className = "show phase-open " + (hasSr ? "open-sr" : "open-normal");
    if (hasSr) {
      ctx.ui.setGachaCaption("激アツ！ SR確定！！");
      ctx.audio.resultBallOpenSound(true, true);
      ctx.ui.gachaLater(function () { ctx.audio.waveClearSound(true); }, 200);
    } else {
      ctx.ui.setGachaCaption("宝箱が開いた！");
      ctx.audio.skillSound();
      ctx.audio.ballAppearSound(false);
    }
  }, openAt);
  /* Step3：市松模様の玉グリッドへ切り替え、左から自動開封を始める
     （通常オープン約1.5秒／SRオープンは約1.9秒しっかり見せる） */
  ctx.ui.gachaLater(ctx.ui.enterGachaBallsPhase, openAt + (hasSr ? 1900 : 1500));
};

/* --- Step3：玉を左から一つずつ自動開封 ---
   テンポはクリア後リザルトのボール自動開封に合わせる
   （表示から約0.5秒後に左端から、Nは溜め約0.42秒・間隔約0.65秒、
   Rは溜め約0.58秒・間隔約0.8秒。SR黄金は溜め約0.85秒＋閃光・
   金オーラのあとMONSTER STATUSを挟む）。
   進行は常に「次の1手」だけをタイマー予約する単線チェーンで、
   タップ早送り時は予約を短い待ちに差し替える */
ctx.ui.buildGachaBalls = function buildGachaBalls(entries) {
  var stage = document.getElementById("gachaBallsStage");
  stage.classList.remove("fast", "shake");
  var grid = document.getElementById("gachaBallsGrid");
  grid.classList.toggle("single", entries.length === 1);
  grid.innerHTML = entries.map(function (entry, i) {
    var mon = ctx.save.MONSTERS[entry.id];
    var isGuarantee = entries.length > 1 && i === 9;
    return '<div class="fx-ball gacha-card rarity-' + mon.rarity +
      (entry.isNew ? " is-new" : "") + (isGuarantee ? " is-guarantee" : "") +
      '" data-idx="' + i + '" role="img" aria-label="' + (i + 1) +
      '番目の玉（' + mon.rarity + '）" style="animation-delay:' + (i * 55) + 'ms">' +
      ctx.ui.orbHtml(mon.rarity) +
      '<span class="fx-ball-label">' + mon.rarity + '</span>' +
      '<span class="fx-ball-card">' +
      (entry.isNew ? '<span class="new-badge">NEW!</span>'
                   : '<span class="plus-badge">所持数 +1</span>') +
      ctx.ui.monCardHtml(mon, "<span>" + ctx.save.ELEMENT_INFO[mon.element].label + "属性・" +
        mon.rarity + "</span>") +
      (isGuarantee ? '<span class="guarantee-badge">R以上確定</span>' : "") +
      '</span></div>';
  }).join("");
  document.getElementById("gachaBallsTitle").textContent =
    entries.length === 1 ? "玉が開くよ！" : "玉が開いていくよ！";
  ctx.ui.updateGachaBallsHud();
};

ctx.ui.gachaBallCell = function gachaBallCell(idx) {
  return document.querySelector('#gachaBallsGrid .fx-ball[data-idx="' + idx + '"]');
};

ctx.ui.updateGachaBallsHud = function updateGachaBallsHud() {
  if (!ctx.state.gachaFxState) return;
  var st = ctx.state.gachaFxState, total = st.entries.length;
  document.getElementById("gachaBallsCount").textContent =
    st.openedCount + " / " + total + " 開封";
  var hint = document.getElementById("gachaBallsHint");
  if (st.openedCount >= total) hint.textContent = "ぜんぶ開けた！";
  else if (st.fast) hint.textContent = "早送り中…（もう一度タップで一斉オープン）";
  else if (st.isSingle) hint.textContent = "玉が開くよ…（タップで早送り）";
  else hint.textContent = "左から一つずつ開くよ（タップで早送り）";
  document.getElementById("gachaAllOpenBtn").disabled = st.openedCount >= total;
};

ctx.ui.clearGachaFxTimers = function clearGachaFxTimers() {
  ctx.state.gachaFxTimers.forEach(function (t) { clearTimeout(t); });
  ctx.state.gachaFxTimers = [];
};

/* 次の1手（kind: next=次の玉の溜め開始／reveal=割れる／
   sr=MONSTER STATUS／finish=結果一覧）を予約する */
ctx.ui.scheduleGachaPending = function scheduleGachaPending(kind, idx, ms) {
  if (!ctx.state.gachaFxState) return;
  ctx.state.gachaFxState.pending = { kind: kind, idx: idx };
  ctx.ui.gachaLater(function () {
    if (!ctx.state.gachaFxState) return;
    ctx.state.gachaFxState.pending = null;
    if (kind === "next") ctx.ui.openNextGachaBall(idx);
    else if (kind === "reveal") ctx.ui.revealAndContinueGachaBall(idx);
    else if (kind === "sr") ctx.ui.showGachaSrStatus(idx);
    else ctx.ui.finishGachaFx();
  }, ms);
};

ctx.ui.gachaBallTimings = function gachaBallTimings(rarity) {
  var fast = ctx.state.gachaFxState && ctx.state.gachaFxState.fast;
  if (ctx.state.prefersReduced) return { shake: 60, gap: 90, srHold: 240 };
  if (fast) return rarity === "SR" ? { shake: 340, gap: 80, srHold: 400 }
    : rarity === "R" ? { shake: 200, gap: 80, srHold: 0 }
    : { shake: 170, gap: 70, srHold: 0 };
  return rarity === "SR" ? { shake: 850, gap: 220, srHold: 730 }
    : rarity === "R" ? { shake: 580, gap: 220, srHold: 0 }
    : { shake: 420, gap: 230, srHold: 0 };
};

ctx.ui.enterGachaBallsPhase = function enterGachaBallsPhase() {
  if (!ctx.state.gachaFxState) return;
  ctx.state.gachaFxState.phase = "balls";
  document.getElementById("gachaFx").className = "show phase-balls";
  ctx.ui.setGachaCaption("");
  ctx.ui.updateGachaBallsHud();
  ctx.ui.scheduleGachaPending("next", ctx.state.gachaFxState.ballIndex,
    ctx.state.prefersReduced ? 160 : 520);
};

/* SRステータスを閉じたあと玉グリッドへ戻り、次の玉（または
   全部開けていれば少し見せてから結果一覧）へ進む */
ctx.ui.returnToGachaBalls = function returnToGachaBalls() {
  if (!ctx.state.gachaFxState) return;
  ctx.state.gachaFxState.phase = "balls";
  document.getElementById("gachaFx").className = "show phase-balls";
  document.getElementById("gachaBallsStage").classList.remove("shake");
  ctx.ui.setGachaCaption("");
  ctx.ui.updateGachaBallsHud();
  var st = ctx.state.gachaFxState;
  if (st.openedCount >= st.entries.length) {
    ctx.ui.scheduleGachaPending("finish", -1,
      ctx.state.prefersReduced ? 220 : (st.fast ? 380 : 780));
  } else {
    ctx.ui.scheduleGachaPending("next", st.ballIndex,
      ctx.state.prefersReduced ? 120 : (st.fast ? 260 : 480));
  }
};

ctx.ui.openNextGachaBall = function openNextGachaBall(idx) {
  if (!ctx.state.gachaFxState || ctx.state.gachaFxState.phase !== "balls") return;
  if (idx >= ctx.state.gachaFxState.entries.length) return;
  var cell = ctx.ui.gachaBallCell(idx);
  if (!cell || cell.classList.contains("opened")) {
    ctx.ui.openNextGachaBall(idx + 1);
    return;
  }
  ctx.state.gachaFxState.ballIndex = idx;
  cell.classList.add("opening");
  var rarity = ctx.save.MONSTERS[ctx.state.gachaFxState.entries[idx].id].rarity;
  ctx.audio.resultBallChargeSound(rarity !== "N"); // R／SRは高めの溜め音
  ctx.ui.scheduleGachaPending("reveal", idx, ctx.ui.gachaBallTimings(rarity).shake);
};

/* 玉が割れてカード出現（閃光＋星の飛散。SRは多め＋金色）。
   戻り値は新しく開けたかどうか */
ctx.ui.revealGachaBall = function revealGachaBall(idx, withSound, popDelayMs) {
  var st = ctx.state.gachaFxState;
  var cell = ctx.ui.gachaBallCell(idx);
  if (!st || !cell || cell.classList.contains("opened")) return false;
  var entry = st.entries[idx], mon = ctx.save.MONSTERS[entry.id];
  cell.classList.remove("opening");
  cell.classList.add("opened");
  var card = cell.querySelector(".fx-ball-card");
  if (card) card.style.setProperty("--pop-delay", (popDelayMs || 0) + "ms");
  st.openedCount++;
  if (st.ballIndex < idx + 1) st.ballIndex = idx + 1;
  cell.setAttribute("aria-label", mon.name + "（" + mon.rarity + "）をゲット" +
    (entry.isNew ? "。初めての獲得" : ""));
  if (!ctx.state.prefersReduced) {
    var flash = document.createElement("span");
    flash.className = "fx-flash-dot";
    cell.appendChild(flash);
    setTimeout(function () { flash.remove(); }, 900);
    if (cell.animate) {
      var sparkCount = mon.rarity === "SR" ? 16 : mon.rarity === "R" ? 12 : 8;
      for (var i = 0; i < sparkCount; i++) {
        var sp = document.createElement("span");
        sp.className = "fx-spark";
        sp.textContent = "★";
        sp.style.color = mon.rarity === "SR" ? (i % 2 ? "#ffb300" : "#fff3b0")
          : mon.rarity === "R" ? (i % 2 ? "#ff8a50" : "#ffca28")
          : (i % 2 ? "#81d4fa" : "#ffca28");
        cell.appendChild(sp);
        var ang = i / sparkCount * Math.PI * 2;
        var dist = 42 + Math.random() * 26;
        (function (el, dx, dy) {
          el.animate([
            { transform: "translate(-50%,-50%) scale(.5)", opacity: 1 },
            { transform: "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy +
              "px)) scale(1.25) rotate(120deg)", opacity: 0 }
          ], { duration: 640, easing: "ease-out" }).onfinish =
            function () { el.remove(); };
        })(sp, Math.cos(ang) * dist, Math.sin(ang) * dist - 12);
      }
    }
  }
  if (withSound) ctx.audio.resultBallOpenSound(mon.rarity !== "N", entry.isNew);
  ctx.ui.updateGachaBallsHud();
  return true;
};

/* 一つずつ開封の続き：SRなら閃光＋シェイクのあとステータスへ、
   それ以外は次の玉へ。最後の玉なら少し見せて結果一覧へ */
ctx.ui.revealAndContinueGachaBall = function revealAndContinueGachaBall(idx) {
  if (!ctx.state.gachaFxState || ctx.state.gachaFxState.phase !== "balls") return;
  var st = ctx.state.gachaFxState;
  var mon = ctx.save.MONSTERS[st.entries[idx].id];
  ctx.ui.revealGachaBall(idx, true, 0);
  if (mon.rarity === "SR") {
    var fx = document.getElementById("gachaFx");
    fx.classList.add("sr-bursting"); // 全画面の強い閃光
    var stage = document.getElementById("gachaBallsStage");
    stage.classList.remove("shake");
    void stage.offsetWidth;
    if (!ctx.state.prefersReduced) stage.classList.add("shake");
    ctx.ui.gachaLater(function () { ctx.audio.waveClearSound(true); }, 240);
    ctx.ui.scheduleGachaPending("sr", idx, ctx.ui.gachaBallTimings("SR").srHold);
  } else if (idx + 1 < st.entries.length) {
    ctx.ui.scheduleGachaPending("next", idx + 1, ctx.ui.gachaBallTimings(mon.rarity).gap);
  } else {
    ctx.ui.scheduleGachaPending("finish", -1,
      ctx.state.prefersReduced ? 220 : (st.fast ? 380 : 780));
  }
};

/* タップ早送り：1回目で残りの開封テンポを速め（予約中の1手も
   短い待ちに差し替える）、早送り中の2回目で一斉オープン。
   SRステータス待ちのタップはステータス表示を早めるだけにし、
   全部開けたあとのタップは結果一覧へすぐ進む */
ctx.ui.fastForwardGachaBalls = function fastForwardGachaBalls() {
  var st = ctx.state.gachaFxState;
  if (!st || st.phase !== "balls") return;
  if (st.pending && st.pending.kind === "sr") {
    var srIdx = st.pending.idx;
    ctx.ui.clearGachaFxTimers();
    st.pending = null;
    ctx.ui.scheduleGachaPending("sr", srIdx, 60);
    return;
  }
  if (st.openedCount >= st.entries.length) { ctx.ui.finishGachaFx(); return; }
  if (st.fast) { ctx.ui.allOpenGachaBalls(); return; }
  st.fast = true;
  document.getElementById("gachaBallsStage").classList.add("fast");
  ctx.ui.updateGachaBallsHud();
  if (st.pending) {
    var p = st.pending;
    ctx.ui.clearGachaFxTimers();
    st.pending = null;
    ctx.ui.scheduleGachaPending(p.kind, p.idx,
      p.kind === "reveal" ? 90 : p.kind === "next" ? 50 : 220);
  }
};

/* 一斉オープン：残りの玉を左から少しずつずらして全部割る。
   その中にSRがあれば（開封済みでステータス待ちのSRも含め）
   カードを見せたあとMONSTER STATUSを1体ずつ挟んでから結果へ */
ctx.ui.allOpenGachaBalls = function allOpenGachaBalls() {
  var st = ctx.state.gachaFxState;
  if (!st || st.phase !== "balls" || st.openedCount >= st.entries.length) return;
  var queue = [];
  if (st.pending && st.pending.kind === "sr") queue.push(st.pending.idx);
  ctx.ui.clearGachaFxTimers();
  st.pending = null;
  st.fast = true;
  document.getElementById("gachaBallsStage").classList.add("fast");
  var newly = 0, anySr = false, anyRed = false, anyNew = false;
  st.entries.forEach(function (entry, idx) {
    if (!ctx.ui.revealGachaBall(idx, false, newly * 45)) return;
    newly++;
    var rarity = ctx.save.MONSTERS[entry.id].rarity;
    if (rarity === "SR") { anySr = true; queue.push(idx); }
    if (rarity === "R") anyRed = true;
    if (entry.isNew) anyNew = true;
  });
  if (newly) {
    ctx.audio.resultBallOpenSound(anySr || anyRed, anyNew);
    if (anySr) {
      document.getElementById("gachaFx").classList.add("sr-bursting");
      var stage = document.getElementById("gachaBallsStage");
      stage.classList.remove("shake");
      void stage.offsetWidth;
      if (!ctx.state.prefersReduced) stage.classList.add("shake");
      ctx.ui.gachaLater(function () { ctx.audio.waveClearSound(true); }, 240);
    }
  }
  st.srQueue = queue.filter(function (idx) { return !st.srShown[idx]; });
  ctx.ui.updateGachaBallsHud();
  if (st.srQueue.length) {
    ctx.ui.scheduleGachaPending("sr", st.srQueue.shift(), ctx.state.prefersReduced ? 240 : 840);
  } else {
    ctx.ui.scheduleGachaPending("finish", -1, ctx.state.prefersReduced ? 260 : 920);
  }
};

/* SR MONSTER STATUS：その玉が開いた瞬間に挟む。閉じたら
   次の玉の開封へ戻る（一斉オープン時は残りのSRを続けて表示） */
ctx.ui.showGachaSrStatus = function showGachaSrStatus(idx) {
  if (!ctx.state.gachaFxState) return;
  var st = ctx.state.gachaFxState;
  var entry = st.entries[idx];
  var mon = ctx.save.MONSTERS[entry.id], info = ctx.save.ELEMENT_INFO[mon.element];
  st.phase = "sr";
  st.srShown[idx] = true;
  var fx = document.getElementById("gachaFx");
  fx.className = "show phase-sr";
  ctx.ui.setGachaCaption("");
  var box = document.getElementById("gachaSrStatus");
  box.style.setProperty("--elem-glow", info.color + "8c");
  var closeLabel = st.srQueue.length ? "閉じる（次へ）"
    : st.openedCount < st.entries.length ? "閉じる（次の玉へ）" : "閉じる";
  box.innerHTML =
    '<div class="sr-head">' +
    (entry.isNew ? '<span class="sr-new">NEW!</span>' : "") +
    '<span><span class="sr-label">MONSTER STATUS</span><br>' +
    '<span class="sr-name">' + mon.name + '</span></span>' +
    '<span class="sr-rarity">' + ctx.save.rarityLabel(mon) + '</span></div>' +
    '<div class="sr-art"><img draggable="false" src="' + mon.battleSprite + '" alt="' + mon.name + '"></div>' +
    '<div class="sr-panel"><div class="sr-stats">' +
    '<span>HP<b>' + ctx.battle.fmtNum(ctx.save.effHp(mon)) + '</b></span>' +
    '<span>攻撃力<b>' + ctx.battle.fmtNum(ctx.save.effAtk(mon)) + '</b></span>' +
    '<span>必要コイン<b>' + mon.need + '</b></span></div>' +
    '<div class="sr-skill">' + ctx.ui.skillLineHtml(mon) + '</div></div>' +
    '<button class="sr-close-btn" id="gachaSrCloseBtn" type="button">' +
    closeLabel + '</button>';
  box.classList.remove("pop");
  void box.offsetWidth;
  box.classList.add("pop");
  document.getElementById("gachaSrCloseBtn").addEventListener("click", function (e) {
    e.stopPropagation();
    ctx.ui.advanceGachaSrStatus();
  });
};

/* SR詳細を閉じて次枠へ（Ver.-50）。閉じるボタンでも詳細画面
   どこをタップしても進み、SRが複数枚でも1体ずつ完走する。
   phase遷移を先に確定させるため二重タップでも飛ばない */
ctx.ui.advanceGachaSrStatus = function advanceGachaSrStatus() {
  ctx.audio.ensureAudio(true);
  var st = ctx.state.gachaFxState;
  if (!st || st.phase !== "sr") return;
  ctx.ui.clearGachaFxTimers();
  st.pending = null;
  if (st.srQueue.length) {
    ctx.ui.showGachaSrStatus(st.srQueue.shift());
  } else {
    ctx.ui.returnToGachaBalls(); // 次の玉の開封（または結果一覧）へ戻る
  }
};

/* 抽選済みID列を所持へ登録して演出へ。NEW!判定は引く前の所持
   状態を基準にし、同じキャラの2枠目以降は所持数+1になる */
ctx.ui.grantGachaIds = function grantGachaIds(rolledIds, isSingle, label, ticketsGained) {
  var ownedBefore = {};
  Object.keys(ctx.save.MONSTERS).forEach(function (id) {
    if (ctx.save.isOwned(id)) ownedBefore[id] = true;
  });
  var seenInPull = {};
  var entries = rolledIds.map(function (id) {
    var isNew = !ownedBefore[id] && !seenInPull[id];
    seenInPull[id] = true;
    var granted = ctx.save.grantMonster(id); // 新規owned／被りcount+1
    return { id: id, isNew: isNew, count: granted.count };
  });
  ctx.save.persistSave();
  ctx.state.gachaResultEntries = entries;
  ctx.state.gachaResultIsSingle = !!isSingle;
  ctx.state.gachaResultLabel = label;
  ctx.state.gachaResultTickets = Math.max(0, Math.floor(ticketsGained) || 0);
  ctx.ui.updateMenuActionButtons();
  ctx.ui.playGachaFx(entries); // 宝箱→玉を一つずつ開封→結果一覧（スキップ可）
};
ctx.ui.pullFreeTenGacha = function pullFreeTenGacha() {
  if (ctx.save.saveData.hasClaimedFreeTenPull) return;
  var rolledIds = ctx.ui.rollFreeTenGachaIds(); // SR必ず1体・上限1体＋R最低1体
  ctx.save.saveData.hasClaimedFreeTenPull = true;
  ctx.ui.grantGachaIds(rolledIds, false, "初回無料10連ガチャ 結果");
};
/* 龍玉ガチャ解放判定（Ver.1.1 Phase 1）：初回無料10連の
   消化後かつエリア4上級クリア済みの時だけ抽選できる。UIの
   disabled表示と内部抽選関数の両方でロックする。初回無料10連と
   DEV用テスト単発（未消化時のみ）はこのガードの対象外 */
ctx.ui.normalGachaLocked = function normalGachaLocked() {
  return !ctx.save.saveData.hasClaimedFreeTenPull ||
    !ctx.save.isArea4Cleared();
};
ctx.ui.pullNormalTenGacha = function pullNormalTenGacha() {
  if (ctx.ui.normalGachaLocked()) return false;
  if (ctx.save.rainbowCoins() < ctx.ui.RAINBOW_GACHA_COST_TEN) return false;
  ctx.save.saveData.rainbowCoins -= ctx.ui.RAINBOW_GACHA_COST_TEN;
  ctx.save.saveData.gachaTickets = ctx.save.gachaTickets() + 10;
  var rolledIds = [];
  for (var i = 0; i < 10; i++) {
    rolledIds.push(ctx.ui.rollGachaMonsterId(i === 9, true));
  }
  ctx.ui.grantGachaIds(rolledIds, false, "龍玉10連ガチャ 結果", 10);
  return true;
};
ctx.ui.pullNormalSingleGacha = function pullNormalSingleGacha() {
  if (ctx.ui.normalGachaLocked()) return false;
  if (ctx.save.rainbowCoins() < ctx.ui.RAINBOW_GACHA_COST_SINGLE) return false;
  ctx.save.saveData.rainbowCoins -= ctx.ui.RAINBOW_GACHA_COST_SINGLE;
  ctx.save.saveData.gachaTickets = ctx.save.gachaTickets() + 1;
  ctx.ui.grantGachaIds([ctx.ui.rollGachaMonsterId(false, true)], true,
    "龍玉単発ガチャ 結果", 1);
  return true;
};
ctx.ui.pullTestSingleGacha = function pullTestSingleGacha() {
  ctx.ui.grantGachaIds([ctx.ui.rollGachaMonsterId(false)], true,
    "テスト単発ガチャ 結果");
};

ctx.ui.resultLater = function resultLater(fn, ms, gen) {
  var t = setTimeout(function () {
    if (gen === ctx.state.resultSeqGen && ctx.state.screen === "result") fn();
  }, ms);
  ctx.state.resultSeqTimers.push(t);
  return t;
};

ctx.ui.cancelResultOpening = function cancelResultOpening() {
  ctx.state.resultSeqGen++;
  ctx.state.resultSeqTimers.forEach(function (t) { clearTimeout(t); });
  ctx.state.resultSeqTimers = [];
  ctx.state.resultSeqActive = false;
  ctx.ui.stopResultBallAutoSlide(); // 画面を離れる／早送りで自動スライドも止める
};

/* 獲得5個以上の横スクロール（Ver.2026-12-25-25）。
   Ver.-24は表示1.2秒後から自動往復を始めていたため、開封中の
   「タップで全部開ける」pointerdownで停止フラグが立ち、全開封後も
   二度と再開しなかった。-25では開封中は今開くカードへ追従し、
   全開封完了から1秒後にだけ往復を開始する。往復開始後の
   pointerdown／touchstart／wheelで手動操作へ切り替える */
ctx.ui.stopResultBallAutoSlide = function stopResultBallAutoSlide() {
  ctx.state.resultBallSlideStopped = true;
  ctx.state.resultBallSlideArmed = false;
  if (ctx.state.resultBallSlideTimer) {
    clearTimeout(ctx.state.resultBallSlideTimer);
    ctx.state.resultBallSlideTimer = null;
  }
  if (ctx.state.resultBallSlideRaf) {
    cancelAnimationFrame(ctx.state.resultBallSlideRaf);
    ctx.state.resultBallSlideRaf = null;
  }
  if (ctx.state.resultBallFollowRaf) {
    cancelAnimationFrame(ctx.state.resultBallFollowRaf);
    ctx.state.resultBallFollowRaf = null;
  }
};

ctx.ui.updateResultBallScrollHints = function updateResultBallScrollHints(list) {
  var wrap = list && list.parentElement;
  if (!wrap || !wrap.classList.contains("result-ball-scroll-wrap")) return;
  var max = Math.max(0, list.scrollWidth - list.clientWidth);
  var scrollable = list.classList.contains("scrollable") && max > 2;
  wrap.classList.toggle("can-left", scrollable && list.scrollLeft > 2);
  wrap.classList.toggle("can-right",
    scrollable && list.scrollLeft < max - 2);
};

ctx.ui.setupResultBallScroll = function setupResultBallScroll(list, count) {
  ctx.ui.stopResultBallAutoSlide();
  ctx.state.resultBallSlideStopped = false;
  ctx.state.resultBallSlideCount = count;
  list.classList.toggle("scrollable", count >= 5);
  list.scrollLeft = 0;
  if (count >= 5) {
    list.setAttribute("aria-label",
      "獲得モンスター" + count + "個。横にスライドできます");
  } else {
    list.removeAttribute("aria-label");
  }
  if (!list.dataset.slideBound) {
    list.dataset.slideBound = "1";
    ["pointerdown", "touchstart", "wheel"].forEach(function (type) {
      list.addEventListener(type, function () {
        ctx.ui.stopResultBallAutoSlide(); // 触れた瞬間に自動を止める
      }, { passive: true });
    });
    list.addEventListener("scroll", function () {
      ctx.ui.updateResultBallScrollHints(list);
    }, { passive: true });
  }
  requestAnimationFrame(function () {
    ctx.ui.updateResultBallScrollHints(list);
  });
};

/* 開封中の追従：今開くカードが中央付近へ来るよう滑らかに寄せる */
ctx.ui.followResultBall = function followResultBall(btn) {
  var list = document.getElementById("resultBallList");
  if (!list || !btn || !list.classList.contains("scrollable") ||
      ctx.state.resultBallSlideStopped || ctx.state.screen !== "result") return;
  var max = Math.max(0, list.scrollWidth - list.clientWidth);
  if (max <= 2) return;
  var target = Math.max(0, Math.min(max,
    btn.offsetLeft - (list.clientWidth - btn.offsetWidth) / 2));
  if (ctx.state.resultBallFollowRaf) {
    cancelAnimationFrame(ctx.state.resultBallFollowRaf);
    ctx.state.resultBallFollowRaf = null;
  }
  if (ctx.state.prefersReduced) {
    list.scrollLeft = target;
    ctx.ui.updateResultBallScrollHints(list);
    return;
  }
  var from = list.scrollLeft, start = performance.now(), dur = 450;
  var step = function (now) {
    ctx.state.resultBallFollowRaf = null;
    if (ctx.state.resultBallSlideStopped || ctx.state.screen !== "result") return;
    var p = Math.max(0, Math.min(1, (now - start) / dur));
    var eased = 1 - Math.pow(1 - p, 3);
    list.scrollLeft = from + (target - from) * eased;
    ctx.ui.updateResultBallScrollHints(list);
    if (p < 1) ctx.state.resultBallFollowRaf = requestAnimationFrame(step);
  };
  ctx.state.resultBallFollowRaf = requestAnimationFrame(step);
};

/* 全開封完了後に呼ぶ。開封中の早送りタップで立った停止フラグは
   ここで解除し、1秒待って左端⇄右端を片道約3.5秒・端で1秒休止で
   往復する。開始後に触れたら stopResultBallAutoSlide で即停止 */
ctx.ui.scheduleResultBallAutoSlide = function scheduleResultBallAutoSlide() {
  var list = document.getElementById("resultBallList");
  if (!list || ctx.state.resultBallSlideCount < 5 ||
      ctx.state.prefersReduced || ctx.state.screen !== "result") return;
  ctx.ui.stopResultBallAutoSlide();
  ctx.state.resultBallSlideStopped = false;
  ctx.state.resultBallSlideArmed = true;
  ctx.state.resultBallSlideTimer = setTimeout(function () {
    ctx.state.resultBallSlideTimer = null;
    if (ctx.state.resultBallSlideStopped || !ctx.state.resultBallSlideArmed ||
        ctx.state.screen !== "result") return;
    var max = Math.max(0, list.scrollWidth - list.clientWidth);
    if (max <= 2) return;
    var dir = list.scrollLeft >= max - 2 ? -1 : 1;
    var last = performance.now(), pauseUntil = 0;
    var step = function (now) {
      ctx.state.resultBallSlideRaf = null;
      if (ctx.state.resultBallSlideStopped ||
          !ctx.state.resultBallSlideArmed ||
          ctx.state.screen !== "result") return;
      var dt = Math.min(50, Math.max(0, now - last));
      last = now;
      max = Math.max(0, list.scrollWidth - list.clientWidth);
      if (max <= 2) return;
      if (!document.hidden && !ctx.ui.isMenuModalOpen() && now >= pauseUntil) {
        list.scrollLeft += dir * dt * max / 3500; // 片道約3.5秒
        if (list.scrollLeft >= max) {
          list.scrollLeft = max; dir = -1; pauseUntil = now + 1000;
        } else if (list.scrollLeft <= 0) {
          list.scrollLeft = 0; dir = 1; pauseUntil = now + 1000;
        }
        ctx.ui.updateResultBallScrollHints(list);
      }
      ctx.state.resultBallSlideRaf = requestAnimationFrame(step);
    };
    ctx.state.resultBallSlideRaf = requestAnimationFrame(step);
  }, 1000);
};
ctx.ui.setResultButtonsEnabled = function setResultButtonsEnabled(enabled, pop) {
  ["resultPartyBtn", "resultMissionBtn", "resultRetryBtn"].forEach(function (id) {
    document.getElementById(id).disabled = !enabled;
  });
  var btns = document.querySelector(".result-btns");
  if (btns) {
    btns.classList.remove("ready");
    if (enabled && pop && !ctx.state.prefersReduced) {
      void btns.offsetWidth;
      btns.classList.add("ready");
    }
  }
};

ctx.ui.animateCount = function animateCount(el, to, dur, fmt) {
  if (!el) return;
  var target = Math.max(0, to); // 獲得量は0未満にしない
  el.textContent = fmt(0); // 初期表示も0から（前回の値やマイナスを出さない）
  if (ctx.state.prefersReduced || dur <= 0) { el.textContent = fmt(target); return; }
  var start = performance.now();
  function tick(now) {
    /* rAFのタイムスタンプはフレーム時刻のため start より前になることが
       あり、そのまま補間すると一瞬マイナス表示になる。進捗と結果の
       両方に0以上の下限クランプを掛ける */
    var p = Math.max(0, Math.min(1, (now - start) / dur));
    var eased = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(Math.max(0, Math.round(target * eased)));
    if (p < 1 && ctx.state.screen === "result") requestAnimationFrame(tick);
    else el.textContent = fmt(target);
  }
  requestAnimationFrame(tick);
};

/* リザルトの珠枠開放状況（蒼／紅／金フレーム＋コンプ報酬枠）。
   開封のたびに再描画し、開いた枠が点灯していく */
ctx.ui.renderResultBoxRow = function renderResultBoxRow(justOpenedIdx) {
  var row = document.getElementById("resultBoxRow");
  if (!row) return;
  var mission = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  if (!mission) { row.innerHTML = ""; return; }
  var def = ctx.save.STAGE_BOXES[mission.difficulty];
  var openedCount = 0;
  var html = def.boxes.map(function (box, bi) {
    var opened = !!(mission.boxes && mission.boxes[bi]);
    if (opened) openedCount++;
    return ctx.ui.boxSlotHtml(box, opened,
      bi === justOpenedIdx ? " just-opened" : "");
  }).join("") + ctx.ui.compSlotHtml(def, !!mission.compClaimed);
  row.innerHTML = '<div class="result-box-progress">コンプ進捗 ' + openedCount +
    "／" + def.boxes.length + '</div>' +
    '<div class="result-box-slots">' + html + "</div>";
};

ctx.ui.showResult = function showResult() {
  ctx.battle.clearSleepSave(); // クリア後のリザルトではスリープ保存を残さない
  // 全回収中から流れているクリア曲は止めず・再生し直さずそのまま継続
  // （同一曲の再要求はマネージャーがスキップする。開封SEはこの上で鳴る）
  ctx.audio.setBgm("clear");
  ctx.ui.cancelResultOpening(); // 前回の自動開封タイマーを残さない
  var mission = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  if (!ctx.state.resultCounted) {
    ctx.state.resultCounted = true;
    /* 緊急ミッション初回発生判定用：クリア済み化の前に捕捉する */
    var emergencyWasCleared = !!mission.cleared;
    var expGain = mission.exp + Math.min(200, ctx.state.maxCombo); // 基本EXP＋コンボボーナス
    var expBefore = ctx.save.profile.exp, rankBefore = ctx.save.profile.rank;
    ctx.save.profile.exp += expGain;
    ctx.save.profile.expNext =
      ctx.save.nextExpForRank(ctx.save.profile.rank);
    var rankGuard = 0; // 安全上限ガード付き繰り上がり（案C）
    while (ctx.save.profile.exp >= ctx.save.profile.expNext &&
           rankGuard < 100) {
      ctx.save.profile.exp -= ctx.save.profile.expNext;
      ctx.save.profile.rank++;
      ctx.save.profile.expNext =
        ctx.save.nextExpForRank(ctx.save.profile.rank);
      rankGuard++;
    }
    ctx.save.profile.coins += ctx.state.fallenCount;
    mission.cleared = true;
    if (ctx.state.fallenCount >= mission.recordCoins) {
      mission.recordCoins = ctx.state.fallenCount;
      mission.recordTimeMs = ctx.state.clearTimeMs;
    }
    /* 所持コイン・RANK/EXP・ミッション進捗レコードを同期保存 */
    ctx.save.syncProgressToSave();
    ctx.save.persistSave();
    ctx.ui.sendTelemetryPing("quest_clear");
    /* 緊急ミッション発生判定（Phase 2A）：resultCounted 一度きり。
       通知は finishResultOpening 後（珠0個時は下の遅延表示） */
    if (typeof ctx.ui.rollEmergencyOnQuestClear === "function") {
      ctx.ui.rollEmergencyOnQuestClear(mission, emergencyWasCleared);
    }
    ctx.state.resultSnapshot = {
      missionName: mission.name + "・" + mission.level,
      expGain: expGain, expBefore: expBefore, rankBefore: rankBefore,
      coins: ctx.state.fallenCount, combo: ctx.state.maxCombo, timeMs: ctx.state.clearTimeMs,
      balls: ctx.state.heldBallColors.slice()
    };
  }
  var snap = ctx.state.resultSnapshot;
  ctx.state.screen = "result";
  ctx.battle.syncBattleLoop(); // リザルト表示中は描画ループ完全停止
  document.getElementById("homeScreen").classList.remove("show");
  ctx.ui.setBottomNav(false); // リザルト中は下部ナビ非表示
  ctx.state.resultOpened = 0; ctx.state.resultNewCount = 0; ctx.state.lastMonsterImg = "";
  /* NEW!判定は「このリザルトを開く直前に持っていたか」で行う。
     開封と同時に図鑑へ登録しても判定が既所持に化けず、リザルトの
     再表示でも初獲得のバッジが消えない */
  ctx.state.resultOwnedBefore = {};
  var ownedNow = ctx.save.loadOwnedMonsters();
  Object.keys(ownedNow).forEach(function (id) { ctx.state.resultOwnedBefore[id] = true; });
  ctx.state.resultNewIds = {};
  document.getElementById("resultMissionName").textContent = snap.missionName;
  var counts = { blue: 0, red: 0, gold: 0 };
  snap.balls.forEach(function (c) { if (counts[c] != null) counts[c]++; });
  document.getElementById("resultBlueCount").textContent = counts.blue;
  document.getElementById("resultRedCount").textContent = counts.red;
  document.getElementById("resultGoldCount").textContent = counts.gold;
  document.getElementById("resultBallTotal").textContent =
    counts.blue + counts.red + counts.gold; // 盤面一掃で回収した分も含む獲得珠数
  var list = document.getElementById("resultBallList");
  list.innerHTML = "";
  ctx.state.resultBallEntries = snap.balls.map(function (color) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "result-ball " + color;
    btn.setAttribute("aria-label",
      (color === "gold" ? "金珠" : color === "red" ? "紅珠" : "蒼珠") +
      "。自動で開きます");
    btn.innerHTML = '<span class="rb-ball"><span class="q-mark">?</span></span>' +
      '<span class="rb-hint">？？？</span>' +
      '<span class="rb-card"></span>';
    // 開封中タップ＝早送り／開封完了後のタップ＝キャラ詳細（Ver.-37）
    btn.addEventListener("click", function () {
      var entry = ctx.state.resultBallEntries.filter(function (e) {
        return e.btn === btn;
      })[0];
      if (entry && entry.opened && entry.monId && !ctx.state.resultSeqActive) {
        ctx.ui.openMonDetail(entry.monId);
      } else {
        ctx.ui.fastForwardResultOpening();
      }
    });
    list.appendChild(btn);
    return { btn: btn, color: color, opened: false };
  });
  document.getElementById("resultBallHint").textContent = snap.balls.length
    ? "珠が開いていくよ…（タップで全部開ける）"
    : "珠は手に入らなかった…次こそゲットしよう！";
  ctx.state.resultCompGranted = null; // このリザルトで付与したコンプ報酬
  var compBanner = document.getElementById("resultCompBanner");
  if (compBanner) { compBanner.className = ""; compBanner.innerHTML = ""; }
  var resultContent = document.querySelector(".result-content");
  if (resultContent) resultContent.classList.remove("comp-complete");
  ctx.ui.setupResultBallScroll(list, snap.balls.length);
  ctx.ui.renderResultBoxRow();
  // 全部開き終わるまで下部ボタンは押せない（ボール0個なら即押せる）
  ctx.ui.setResultButtonsEnabled(snap.balls.length === 0, false);
  if (snap.balls.length === 0) {
    /* 珠0個では finishResultOpening が呼ばれないため、発生通知は
       リザルト表示が落ち着いた頃に遅延表示する（Phase 2A） */
    setTimeout(function () {
      if (ctx.state.screen === "result" &&
          typeof ctx.ui.maybeShowEmergencyNotice === "function") {
        ctx.ui.maybeShowEmergencyNotice();
      }
    }, 900);
  }
  var rankUp = ctx.save.profile.rank > snap.rankBefore;
  document.getElementById("rankUpBadge").classList.toggle("show", rankUp);
  document.getElementById("resultExpSub").textContent =
    "ランク " + ctx.save.profile.rank + " ／ 次のランクまであと " +
    ctx.battle.fmtNum(Math.max(0, ctx.save.profile.expNext - ctx.save.profile.exp));
  var fill = document.getElementById("resultExpFill");
  fill.style.transition = "none";
  fill.style.width = (rankUp ? 0
    : Math.min(100, snap.expBefore / ctx.save.profile.expNext * 100)) + "%";
  var resultScreen = document.getElementById("resultScreen");
  resultScreen.scrollTop = 0;
  resultScreen.classList.remove("show");
  void resultScreen.offsetWidth; // 巻物が開くアニメーションを最初から
  resultScreen.classList.add("show");
  document.getElementById("resultTime").textContent = ctx.ui.fmtTime(snap.timeMs); // 確定済みタイムは数え上げず固定表示
  /* スイープ確定済みの数値を最初から最終値で1回だけ描画する
     （Ver.2026-12-25-24。途中で書き換わらない）。ボール開封だけ
     約0.4秒の一呼吸＋0.65秒を置いて始める */
  document.getElementById("resultExp").textContent = ctx.battle.fmtNum(snap.expGain);
  document.getElementById("resultCoins").textContent = ctx.battle.fmtNum(snap.coins);
  document.getElementById("resultCombo").textContent = ctx.battle.fmtNum(snap.combo);
  var resultGen = ctx.state.resultSeqGen;
  setTimeout(function () {
    if (resultGen !== ctx.state.resultSeqGen || ctx.state.screen !== "result") return;
    fill.style.transition = "width 1s ease";
    fill.style.width = Math.min(100, ctx.save.profile.exp / ctx.save.profile.expNext * 100) + "%";
    setTimeout(function () {
      if (resultGen !== ctx.state.resultSeqGen || ctx.state.screen !== "result") return;
      ctx.ui.startResultAutoOpen(80);
    }, 650);
  }, 400);
};

/* 自動開封シーケンス開始：指定の間を置いて左端から開き始める */
ctx.ui.startResultAutoOpen = function startResultAutoOpen(delayMs) {
  if (!ctx.state.resultBallEntries.length) { ctx.state.resultSeqActive = false; return; }
  ctx.state.resultSeqActive = true;
  var gen = ctx.state.resultSeqGen;
  ctx.ui.resultLater(function () { ctx.ui.openNextResultBall(0, gen); },
    ctx.state.prefersReduced ? 60 : (delayMs == null ? 500 : delayMs), gen);
};

/* 左から順に1個ずつ：ブルブルッと揺れて発光 → 閃光＋開封SEで弾け、
   モンスターがポンッとバウンドして出現。次の珠は約0.65秒間隔
   （紅珠は溜めが少し長く約0.8秒、金珠は約0.95秒間隔）で始まる */
ctx.ui.openNextResultBall = function openNextResultBall(idx, gen) {
  if (gen !== ctx.state.resultSeqGen || ctx.state.screen !== "result") return;
  if (idx >= ctx.state.resultBallEntries.length) return;
  var entry = ctx.state.resultBallEntries[idx];
  if (entry.opened) { ctx.ui.openNextResultBall(idx + 1, gen); return; }
  var tier = entry.color === "gold" ? 2 : entry.color === "red" ? 1 : 0;
  ctx.ui.followResultBall(entry.btn); // 5個以上は今開くカードへ追従
  entry.btn.classList.add("opening");
  ctx.audio.resultBallChargeSound(entry.color);
  var shakeMs = ctx.state.prefersReduced ? 60 : [420, 580, 700][tier];
  var intervalMs = ctx.state.prefersReduced ? 180 : [650, 800, 950][tier];
  ctx.ui.resultLater(function () { ctx.ui.revealResultBall(entry, true); }, shakeMs, gen);
  ctx.ui.resultLater(function () { ctx.ui.openNextResultBall(idx + 1, gen); }, intervalMs, gen);
};

/* ボールが弾けてモンスター出現。初獲得なら NEW! バッジを付け、
   開封完了時点で図鑑（localStorage）へ登録する */
ctx.ui.revealResultBall = function revealResultBall(entry, withSound) {
  if (entry.opened) return null;
  entry.opened = true;
  var btn = entry.btn, color = entry.color;
  var special = color !== "blue"; // 紅珠・金珠は派手演出
  var colorLabel = color === "gold" ? "金珠" : color === "red" ? "紅珠" : "蒼珠";
  /* 3色珠開封：色に対応する枠を抽選（蒼珠は中・上級のみ左75%・
     右25%、紅珠・金珠と初級蒼珠は該当枠100%確定）。既開放枠でも
     モンスターは通常どおり獲得し、未開放枠は開放済みとして保存する */
  var mission = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  var def = ctx.save.STAGE_BOXES[mission.difficulty];
  var boxIdx = ctx.save.drawStageBoxIndex(mission.difficulty, color);
  var box = def.boxes[boxIdx];
  var monDef = ctx.save.MONSTERS[box.id];
  entry.monId = monDef.id;
  var mon = { id: monDef.id, name: monDef.name, rarity: monDef.rarity,
    img: ctx.save.monsterArt(monDef), artStyle: ctx.save.monsterArtStyle(monDef) };
  var boxNew = !(mission.boxes && mission.boxes[boxIdx]);
  if (!Array.isArray(mission.boxes)) mission.boxes = def.boxes.map(function () { return false; });
  mission.boxes[boxIdx] = true;
  var before = ctx.state.resultOwnedBefore || ctx.save.loadOwnedMonsters();
  var isNew = !before[mon.id] && !ctx.state.resultNewIds[mon.id];
  if (isNew) {
    ctx.state.resultNewIds[mon.id] = true; // 同じリザルト内の2体目には NEW! を付けない
    ctx.state.resultNewCount++;
  }
  ctx.save.grantMonster(mon.id); // 所持へ反映（新規owned／被りcount+1）。判定の後に登録する
  /* 全箱コンプリート：初回のみコンプ報酬を付与（2回目以降は再付与なし）。
     エリア5・6は龍玉500個。DEV仮モード中は付与も受取済み化も
     しない（恒常ルール：重複防止はcompClaimed、DEV保護） */
  var compMon = null, compRainbow = 0;
  var devActive = typeof ctx.save.devTestActive === "function" &&
    ctx.save.devTestActive();
  if (!mission.compClaimed && !devActive &&
      def.boxes.every(function (_, bi) { return mission.boxes[bi]; })) {
    mission.compClaimed = true;
    var banner = document.getElementById("resultCompBanner");
    if (def.comp && def.compRainbow) {
      /* エリア8上級W報酬：SRエクリプティ＋龍玉500を両方付与 */
      compRainbow = def.compRainbow;
      ctx.save.saveData.rainbowCoins =
        (ctx.save.saveData.rainbowCoins || 0) + compRainbow;
      compMon = ctx.save.MONSTERS[def.comp];
      var wIsNew = !before[compMon.id] && !ctx.state.resultNewIds[compMon.id];
      if (wIsNew) {
        ctx.state.resultNewIds[compMon.id] = true;
        ctx.state.resultNewCount++;
      }
      ctx.save.grantMonster(compMon.id);
      ctx.state.resultCompGranted = { id: compMon.id, isNew: wIsNew,
        rainbow: compRainbow };
      if (banner) {
        banner.className = "show w-reward";
        var contentElW = document.querySelector(".result-content");
        if (contentElW) contentElW.classList.add("comp-complete");
        banner.innerHTML = '<span class="comp-banner-title">コンプリートW報酬GET!!</span>' +
          '<span class="comp-banner-mon w-banner" data-mon-detail="' +
          compMon.id + '" data-mon-detail-reveal="1" role="button" ' +
          'tabindex="0" aria-label="' + compMon.name + 'の詳細">' +
          '<img draggable="false" src="' + ctx.save.monsterArt(compMon) +
          '" alt="' + compMon.name + '"' +
          ctx.save.monsterArtStyle(compMon) + ">" +
          "<span>" + compMon.name + "（" + compMon.rarity + "）" +
          (wIsNew ? " NEW!" : "") + "</span>" +
          '<span class="w-banner-rainbow">' + '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false">' +
          '龍玉×' + compRainbow +
          "</span></span>" +
          '<span class="comp-banner-welcome">ラスボスの子孫『エクリプティ』が仲間になったで☆ ちっちゃくても古龍の血筋、頼りになるわよ♪</span>';
      }
    } else if (def.compRainbow) {
      compRainbow = def.compRainbow;
      ctx.save.saveData.rainbowCoins =
        (ctx.save.saveData.rainbowCoins || 0) + compRainbow;
      ctx.state.resultCompGranted = { rainbow: compRainbow };
      if (banner) {
        banner.className = "show";
        var contentEl2 = document.querySelector(".result-content");
        if (contentEl2) contentEl2.classList.add("comp-complete");
        banner.innerHTML = '<span class="comp-banner-title">コンプリート報酬GET!!</span>' +
          '<span class="comp-banner-mon rainbow-banner" role="img" ' +
          'aria-label="龍玉×' + compRainbow + '">' +
          '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false">' +
          "<span>龍玉×" + compRainbow + "</span></span>";
      }
    } else {
      compMon = ctx.save.MONSTERS[def.comp];
      var compIsNew = !before[compMon.id] && !ctx.state.resultNewIds[compMon.id];
      if (compIsNew) {
        ctx.state.resultNewIds[compMon.id] = true;
        ctx.state.resultNewCount++;
      }
      ctx.save.grantMonster(compMon.id);
      ctx.state.resultCompGranted = { id: compMon.id, isNew: compIsNew };
      if (banner) {
        banner.className = "show";
        var contentEl = document.querySelector(".result-content");
        if (contentEl) contentEl.classList.add("comp-complete"); // 余白を締めて見切れ防止
        banner.innerHTML = '<span class="comp-banner-title">コンプリート報酬GET!!</span>' +
          '<span class="comp-banner-mon" data-mon-detail="' + compMon.id +
          '" data-mon-detail-reveal="1"' +
          '" role="button" tabindex="0" aria-label="' + compMon.name +
          'の詳細"><img draggable="false" src="' + ctx.save.monsterArt(compMon) +
          '" alt="' + compMon.name + '"' + ctx.save.monsterArtStyle(compMon) + ">" +
          "<span>" + compMon.name + "（" + compMon.rarity + "）" +
          (compIsNew ? " NEW!" : "") + "</span></span>";
      }
    }
  }
  ctx.ui.renderResultBoxRow(boxIdx);
  var card = btn.querySelector(".rb-card");
  card.innerHTML = '<span class="rb-img"><img draggable="false" src="' + mon.img +
    '" alt="' + mon.name + '"' + (mon.artStyle || "") + '></span>' +
    (isNew ? '<span class="rb-new">NEW!</span>' : "") +
    '<span class="rb-rarity">' + ctx.save.rarityLabel(ctx.save.MONSTERS[mon.id]) + "</span>" +
    '<span class="rb-name">' + mon.name + "</span>" +
    '<span class="rb-boxlabel ' + color + '">' +
    colorLabel + (boxNew ? " NEW!" : " 開放済") +
    "</span>";
  btn.classList.remove("opening");
  btn.classList.add("opened");
  /* 長いモンスター名はカード幅に収まるまで文字を自動縮小する */
  var nameEl = card.querySelector(".rb-name");
  if (nameEl && nameEl.scrollWidth > btn.clientWidth && btn.clientWidth > 0) {
    var fit = Math.max(9.5, 13 * btn.clientWidth / nameEl.scrollWidth);
    nameEl.style.fontSize = fit.toFixed(1) + "px";
  }
  if (isNew) btn.classList.add("is-new");
  btn.setAttribute("aria-label",
    mon.name + "（" + mon.rarity + "）をゲット" + (isNew ? "。初めての獲得" : "") +
    "。" + colorLabel + "枠" + (boxNew ? "を開放" : "は開放済み") +
    (compMon && compRainbow
      ? "。コンプリートW報酬" + compMon.name + "と龍玉×" + compRainbow + "もゲット"
      : compMon ? "。コンプリート報酬" + compMon.name + "もゲット"
      : compRainbow ? "。コンプリート報酬 龍玉×" + compRainbow + "もゲット" : ""));
  if (!ctx.state.prefersReduced) { // 閃光フラッシュ＋星の飛散（紅・金／NEW! は多め）
    var flash = document.createElement("span");
    flash.className = "rb-flash";
    btn.appendChild(flash);
    setTimeout(function () { flash.remove(); }, 560);
    if (btn.animate) {
      var sparkCount = special || isNew ? 12 : 8;
      for (var i = 0; i < sparkCount; i++) {
        var sp = document.createElement("span");
        sp.className = "rb-spark";
        sp.textContent = "★";
        if (special || isNew) sp.style.color = color === "gold" ? (i % 2 ? "#ffd75e" : "#fff3b0") : (i % 2 ? "#ff8a50" : "#ffca28");
        btn.appendChild(sp);
        var ang = i / sparkCount * Math.PI * 2;
        var dist = 46 + Math.random() * 26;
        (function (el, dx, dy) {
          el.animate([
            { transform: "translate(-50%,-50%) scale(.5)", opacity: 1 },
            { transform: "translate(calc(-50% + " + dx + "px), calc(-50% + " + dy +
              "px)) scale(1.25) rotate(120deg)", opacity: 0 }
          ], { duration: 640, easing: "ease-out" }).onfinish =
            function () { el.remove(); };
        })(sp, Math.cos(ang) * dist, Math.sin(ang) * dist - 12);
      }
    }
  }
  if (withSound) ctx.audio.resultBallOpenSound(
    (compMon || compRainbow) ? "gold" : color, isNew || !!compMon || !!compRainbow);
  ctx.save.syncProgressToSave(); // 箱開放・コンプ受取を永続化
  ctx.save.persistSave();
  ctx.state.resultOpened++;
  var total = ctx.state.resultBallEntries.length;
  if (ctx.state.resultOpened >= total) ctx.ui.finishResultOpening();
  else document.getElementById("resultBallHint").textContent =
    "あと " + (total - ctx.state.resultOpened) + " 個…（タップで全部開ける）";
  return { color: (compMon || compRainbow) ? "gold" : color,
    isNew: isNew || !!compMon || !!compRainbow };
};

/* 全部開き終わったら下部ボタンを活性化する */
ctx.ui.finishResultOpening = function finishResultOpening() {
  ctx.state.resultSeqActive = false;
  ctx.state.resultSeqTimers.forEach(function (t) { clearTimeout(t); });
  ctx.state.resultSeqTimers = [];
  /* 最下部の旧メッセージ（「ぜんぶ開けた！…」等）は表示しない。
     獲得・保存処理は開封時に完了済みで、コンプ達成は
     コンプリート報酬GET!!バナー側で伝える */
  document.getElementById("resultBallHint").textContent = "";
  ctx.ui.setResultButtonsEnabled(true, true);
  ctx.ui.scheduleResultBallAutoSlide(); // 全開封の1秒後から往復開始
  /* 緊急ミッション発生通知（Phase 2A）：開封完了後に表示し、
     紙芝居・開封演出と競合させない */
  if (typeof ctx.ui.maybeShowEmergencyNotice === "function") {
    ctx.ui.maybeShowEmergencyNotice();
  }
};

/* タップ早送り：残りの未開珠を左から一斉に即時オープン。
   開封SEは重ねず1回だけ（金＞紅＞蒼／NEW! があればそちらに合わせる） */
ctx.ui.fastForwardResultOpening = function fastForwardResultOpening() {
  if (ctx.state.screen !== "result" || !ctx.state.resultSeqActive) return;
  ctx.state.resultFastForwardAt = Date.now();
  ctx.ui.cancelResultOpening(); // 予約済みの自動開封を止める
  ctx.audio.ensureAudio(true);
  var bestColor = "blue", anyNew = false, openedAny = false;
  ctx.state.resultBallEntries.forEach(function (entry) {
    var r = ctx.ui.revealResultBall(entry, false);
    if (r) {
      openedAny = true;
      if (r.color === "gold") bestColor = "gold";
      else if (r.color === "red" && bestColor !== "gold") bestColor = "red";
      if (r.isNew) anyNew = true;
    }
  });
  if (openedAny) ctx.audio.resultBallOpenSound(bestColor, anyNew);
  // 最後の reveal で finishResultOpening が走り、ボタンが活性化する
};

ctx.ui.resultButtonGuard = function resultButtonGuard() {
  if (ctx.state.resultSeqActive) { ctx.ui.fastForwardResultOpening(); return false; }
  if (Date.now() - ctx.state.resultFastForwardAt < 500) return false;
  return true;
};


ctx.ui.applyDefaultsToUI = function applyDefaultsToUI() {
  document.getElementById("thick").value = ctx.phys.DEFAULTS.thick;
  document.getElementById("thickOut").textContent = ctx.phys.DEFAULTS.thick.toFixed(2);
  document.getElementById("coinWeight").value = ctx.phys.DEFAULTS.coinWeight;
  document.getElementById("coinWeightOut").textContent = "×" + ctx.phys.DEFAULTS.coinWeight.toFixed(2);
  document.getElementById("fric").value = ctx.phys.DEFAULTS.friction;
  document.getElementById("fricOut").textContent = ctx.phys.DEFAULTS.friction.toFixed(2);
  document.getElementById("landSlide").value = ctx.phys.DEFAULTS.landSlide;
  document.getElementById("landSlideOut").textContent = "ピタッと";
  document.getElementById("speed").value = ctx.phys.DEFAULTS.pusherSpeed;
  document.getElementById("speedOut").textContent = "×" + ctx.phys.DEFAULTS.pusherSpeed.toFixed(2);
  document.getElementById("stroke").value = ctx.phys.DEFAULTS.stroke;
  document.getElementById("strokeOut").textContent = ctx.phys.DEFAULTS.stroke.toFixed(2);
  document.getElementById("slope").value = ctx.phys.DEFAULTS.slope;
  document.getElementById("slopeOut").textContent = ctx.phys.DEFAULTS.slope.toFixed(2);
};

ctx.ui.applyParamsToUI = function applyParamsToUI() {
  document.getElementById("thick").value = ctx.phys.P.thick;
  document.getElementById("thickOut").textContent = ctx.phys.P.thick.toFixed(2);
  document.getElementById("coinWeight").value = ctx.phys.P.coinWeight;
  document.getElementById("coinWeightOut").textContent = "×" + ctx.phys.P.coinWeight.toFixed(2);
  document.getElementById("fric").value = ctx.phys.P.friction;
  document.getElementById("fricOut").textContent = ctx.phys.P.friction.toFixed(2);
  document.getElementById("landSlide").value = ctx.phys.P.landSlide;
  document.getElementById("landSlideOut").textContent =
    ctx.phys.P.landSlide <= 0 ? "ピタッと" : Math.round(ctx.phys.P.landSlide * 100) + "%";
  document.getElementById("speed").value = ctx.phys.P.pusherSpeed;
  document.getElementById("speedOut").textContent = "×" + ctx.phys.P.pusherSpeed.toFixed(2);
  document.getElementById("stroke").value = ctx.phys.P.stroke;
  document.getElementById("strokeOut").textContent = ctx.phys.P.stroke.toFixed(2);
  document.getElementById("slope").value = ctx.phys.P.slope;
  document.getElementById("slopeOut").textContent = ctx.phys.P.slope.toFixed(2);
};

ctx.ui.hideGuide = function hideGuide() {
  if (ctx.battle.emergencyRaidActive()) {
    if (ctx.state.toastEl) ctx.state.toastEl.classList.remove("show");
    return; // 緊急戦では通常チュートリアルを消費しない
  }
  if (ctx.state.guideHidden) return;
  ctx.state.guideHidden = true;
  ctx.state.toastEl.classList.remove("show");
  ctx.state.toastEl.remove(); // 完全に撤去し、二度と表示しない
};

ctx.ui.bindSlider = function bindSlider(id, outId, fmt, apply) {
  var el = document.getElementById(id), out = document.getElementById(outId);
  el.addEventListener("input", function () {
    var v = parseFloat(el.value);
    out.textContent = fmt(v);
    apply(v);
  });
};

/* ===== 緊急ミッション Phase 2A（Ver.1.2・2026-12-30-103） =====
   発生基盤・ホーム常駐バナー・作戦画面（余剰15枠編成）・
   2/3隊目の脱<input>カスタム・検証タブ確認フック。本戦バトルは
   未接続で出撃ボタンは disabled 固定。配属候補・残数・検証は
   実 inventory＋主人公確定編成基準の lendableMonsterCount／
   validateRaidAllyAssignments のみを使い、DEV仮解放・編成
   ドラフトを含む
   ownedCount／isOwned は使わない。ptmSubParties とは完全独立。
   状態変更関数は冒頭で devTestActive() を直接ガードし、検証
   セッション中のRNG消費・天井加算・初回フラグ・保存を止める。
   検証用の強制発生／Lv／余剰ボーナス／配属編集／カスタムは
   メモリ上のオーバーライドだけに書き、本セーブへ書かない */
ctx.state.emergencyDevOverride = null;
ctx.state.emergencyDevSpareBonusMode = 0; // 0=OFF／1=Nのみ+3／2=全種+3
ctx.state.emergencyDevProfiles = {};
ctx.state.emergencyPicker = null;
ctx.state.allyCustomDraft = null;
/* 本隊優先で空枠化された枠数の最小通知（メモリのみ・セーブ／
   スリープ不投入）。作戦画面のバリデーション行へ1回だけ出し、
   手動編集・おすすめ・画面を閉じたらクリアして残留させない */
ctx.state.emergencyReconcileNotice = 0;

ctx.ui.emergencyDevActive = function emergencyDevActive() {
  return typeof ctx.save.devTestActive === "function" &&
    ctx.save.devTestActive();
};
/* 表示・編成に使う実効状態（検証オーバーライド優先） */
/* 検証オーバーライド側にもrelayLeft不変条件を適用する。
   本セーブはnormalizeEmergency側で保証し、ここでは書かない */
ctx.ui.normalizeEmergencyRelayInvariant =
function normalizeEmergencyRelayInvariant(em) {
  if (!em || typeof em !== "object") return false;
  var next = ctx.save.normalizeEmergencyRelayLeft(
    !!em.active, em.relayLeft, D.EMERGENCY_BOSS.relayTotal);
  var changed = em.relayLeft !== next;
  em.relayLeft = next;
  return changed;
};
ctx.ui.effectiveEmergency = function effectiveEmergency() {
  if (ctx.state.emergencyDevOverride) {
    ctx.ui.normalizeEmergencyRelayInvariant(
      ctx.state.emergencyDevOverride);
    return ctx.state.emergencyDevOverride;
  }
  var sd = ctx.save.saveData || {};
  if (!sd.emergency || typeof sd.emergency !== "object" ||
      !Array.isArray(sd.emergency.assignments)) {
    sd.emergency = ctx.save.normalizeEmergency(sd.emergency);
  }
  return sd.emergency;
};
/* 実効貸出可能数（実所持−主人公確定編成中なら1）。検証ボーナス
   中だけ実所持へメモリ上で+3体分を上乗せする（1=Nのみ／2=全種。
   未所持・仮解放のみは対象外で、本セーブへは一切書かない） */
ctx.ui.emergencyDevSpareBonusLabel = function emergencyDevSpareBonusLabel() {
  return ["OFF", "Nのみ+3", "全種+3"][
    ctx.state.emergencyDevSpareBonusMode || 0] || "OFF";
};
ctx.ui.emergencyEffectiveSpare = function emergencyEffectiveSpare(id) {
  var spare = ctx.save.lendableMonsterCount(id);
  var mode = ctx.state.emergencyDevSpareBonusMode || 0;
  var mon = ctx.save.MONSTERS[id];
  if (mode && mon && ctx.save.realOwnedCount(id) >= 1 &&
      (mode === 2 || mon.rarity === "N")) spare += 3;
  return spare;
};
ctx.ui.emergencyUsage = function emergencyUsage(assignments) {
  var usage = {};
  (assignments || []).forEach(function (team) {
    (team || []).forEach(function (id) {
      if (id) usage[id] = (usage[id] || 0) + 1;
    });
  });
  return usage;
};
/* 配属検証。基本は Phase 1 の validateRaidAllyAssignments を使い、
   検証ボーナス中だけ貸出超過の判定を実効貸出数へ差し替える */
ctx.ui.validateEmergencyAssignments = function validateEmergencyAssignments(assignments) {
  var base = ctx.save.validateRaidAllyAssignments(assignments);
  if (!ctx.state.emergencyDevSpareBonusMode) return base;
  var errors = base.errors.filter(function (e) {
    return e.indexOf("貸出可能数") === -1;
  });
  Object.keys(base.usageById).forEach(function (id) {
    var spare = ctx.ui.emergencyEffectiveSpare(id);
    if (base.usageById[id] > spare) {
      errors.push(ctx.save.MONSTERS[id].name + "（" + id + "）の配属数" +
        base.usageById[id] + "体が貸出可能数" + spare +
        "体を超えています（主人公の確定編成中の1体は貸し出せません）");
    }
  });
  return { ok: errors.length === 0, errors: errors,
           usageById: base.usageById };
};
/* 検証セッション中の編集先をメモリ上オーバーライドへ寄せる */
ctx.ui.ensureEmergencyDevOverride = function ensureEmergencyDevOverride() {
  if (!ctx.state.emergencyDevOverride) {
    var cur = ctx.ui.effectiveEmergency();
    ctx.state.emergencyDevOverride = JSON.parse(JSON.stringify(cur));
    ctx.state.emergencyDevOverride.pendingNotice = false;
  }
  ctx.ui.normalizeEmergencyRelayInvariant(
    ctx.state.emergencyDevOverride);
  return ctx.state.emergencyDevOverride;
};
/* 配属の保存。検証中はオーバーライドのみ、通常は主セーブへ永続化。
   手動ピッカー・おすすめ編成・全消去はすべてここを通るため、
   本隊優先の空枠化通知はこの時点でクリアして残留させない */
ctx.ui.setEmergencyAssignments = function setEmergencyAssignments(next) {
  ctx.state.emergencyReconcileNotice = 0;
  var clone = next.map(function (team) { return team.slice(0, 5); });
  if (ctx.ui.emergencyDevActive()) {
    ctx.ui.ensureEmergencyDevOverride().assignments = clone;
    return;
  }
  ctx.save.saveData.emergency.assignments = clone;
  ctx.save.persistSave();
};

/* 狙い部位の保存（Ver.-105）：通常は主セーブ、検証中は
   emergencyDevOverride のみ（本番非破壊5.32）。おすすめ編成・
   全消去は assignments のみ書き換えるため targets は初期化
   されない */
ctx.ui.emergencyTargets = function emergencyTargets(em) {
  var src = em || ctx.ui.effectiveEmergency();
  return ctx.save.normalizeEmergencyTargets(src && src.targets);
};
ctx.ui.setEmergencyTarget = function setEmergencyTarget(teamIdx, target) {
  if (!(teamIdx >= 0 && teamIdx < 3)) return false;
  var value = (target === "right" || target === "body") ? target : "left";
  if (ctx.ui.emergencyDevActive()) {
    var over = ctx.ui.ensureEmergencyDevOverride();
    over.targets = ctx.ui.emergencyTargets(over);
    over.targets[teamIdx] = value;
    return true;
  }
  var em = ctx.save.saveData.emergency;
  em.targets = ctx.ui.emergencyTargets(em);
  em.targets[teamIdx] = value;
  ctx.save.persistSave();
  return true;
};
/* 予想ダメージ：3隊を順番にシミュレーションした実減少量。
   実適用と同じ emergencyTeamRawDamage＋applyEmergencyAllyDamage
   を使うため予想と実適用が一致する（検証HP／前哨倍率も反映） */
ctx.ui.emergencyForecastDamage = function emergencyForecastDamage(em) {
  var hooks = D.ENABLE_DEV_TAB ? ctx.state.emergencyDevRaid
    : { hpMult: 1, allyMult: 1 };
  var stats = ctx.battle.emergencyRaidStats(em.lv, hooks.hpMult);
  var parts = [
    { hp: stats.armHp, maxHp: stats.armHp, alive: true },
    { hp: stats.bodyHp, maxHp: stats.bodyHp, alive: true },
    { hp: stats.armHp, maxHp: stats.armHp, alive: true }
  ];
  var targets = ctx.ui.emergencyTargets(em);
  return [0, 1, 2].map(function (ti) {
    var calc = ctx.battle.emergencyTeamRawDamage(
      em.assignments[ti], hooks.allyMult);
    var result = ctx.battle.applyEmergencyAllyDamage(
      parts, calc.damage, stats.bodyFloor, targets[ti]);
    return result.applied;
  });
};

/* 貸出超過で空枠化される枠数だけを数える（隊内重複・不正IDの
   空枠化は含めない）。前隊優先・隊内重複 usage 非加算・別隊間は
   貸出上限内許可という既存正規化と同じ走査順で判定する */
ctx.ui.countEmergencyLendingExcess =
function countEmergencyLendingExcess(assignments, spareOf) {
  var usage = {}, excess = 0;
  [0, 1, 2].forEach(function (ti) {
    var team = Array.isArray(assignments && assignments[ti])
      ? assignments[ti] : [];
    var seen = {};
    [0, 1, 2, 3, 4].forEach(function (si) {
      var id = team[si];
      if (typeof id !== "string" || !ctx.save.MONSTERS[id]) return;
      if (seen[id]) return; // 隊内重複：usage 非加算
      seen[id] = true;
      usage[id] = (usage[id] || 0) + 1;
      if (usage[id] > spareOf(id)) excess++;
    });
  });
  return excess;
};
/* 主人公編成変更時の緊急配属 再正規化（Ver.-103）。
   呼び出しは編成確定・プリセット枠切替・作戦画面オープン冒頭
   （render 前）の3箇所のみ。ドラフト編集中は呼ばず、render 内
   では副作用を持たせない。
   通常モード：残留オーバーライドを破棄し、確定編成
   （partyPresets 有効枠）基準で再正規化して、変化時のみ保存。
   検証モード：本セーブへ一切書かず、オーバーライド側のみ
   確定編成＋余剰ボーナス（OFF／Nのみ+3／全種+3）込みの
   貸出上限で再正規化する。オーバーライド未作成でも超過が
   あれば、その時点で作成して表示側だけを寄せる。
   空枠化が1枠以上あれば通知件数をメモリへ積み、作戦画面の
   バリデーション行で1回表示する（セーブ不投入） */
ctx.ui.reconcileEmergencyAssignments =
function reconcileEmergencyAssignments() {
  var emptied = 0, active = false;
  if (ctx.ui.emergencyDevActive()) {
    var hadOverride = !!ctx.state.emergencyDevOverride;
    var source = hadOverride ? ctx.state.emergencyDevOverride
      : ctx.ui.effectiveEmergency();
    active = !!(source && source.active);
    /* relayLeft修復が必要なら、本セーブを書かずオーバーライド側へ
       寄せて表示・作戦画面の残回数とグレーアウトを一致させる */
    var relayNeedsRepair = !!source &&
      source.relayLeft !== ctx.save.normalizeEmergencyRelayLeft(
        active, source.relayLeft, D.EMERGENCY_BOSS.relayTotal);
    if (relayNeedsRepair) {
      source = hadOverride ? source
        : ctx.ui.ensureEmergencyDevOverride();
      hadOverride = true;
      ctx.ui.normalizeEmergencyRelayInvariant(source);
    }
    emptied = ctx.ui.countEmergencyLendingExcess(
      source && source.assignments,
      function (id) { return ctx.ui.emergencyEffectiveSpare(id); });
    var next = ctx.ui.normalizeEmergencyAssignmentsEffective(
      source && source.assignments);
    if (JSON.stringify(next) !==
        JSON.stringify(source && source.assignments)) {
      var over = hadOverride ? source
        : ctx.ui.ensureEmergencyDevOverride();
      over.assignments = next;
    }
  } else {
    if (ctx.state.emergencyDevOverride) {
      /* 非検証時の残留オーバーライド破棄・初期化 */
      ctx.state.emergencyDevOverride = null;
      ctx.state.emergencyDevSpareBonusMode = 0;
      ctx.state.emergencyDevWallet = null;
      ctx.state.emergencyShopDevMode = false;
      ctx.state.emergencyDevProfiles = {};
      ctx.state.emergencyReconcileNotice = 0;
    }
    var sd = ctx.save.saveData;
    if (!sd) return 0;
    var current = sd.emergency;
    active = !!(current && current.active);
    emptied = ctx.ui.countEmergencyLendingExcess(
      current && current.assignments,
      function (id) { return ctx.save.lendableMonsterCount(id); });
    var normalized = ctx.save.normalizeEmergency(current);
    if (JSON.stringify(normalized) !== JSON.stringify(current)) {
      sd.emergency = normalized;
      ctx.save.persistSave(); // 変化時のみ保存
    }
  }
  if (emptied > 0 && active) {
    ctx.state.emergencyReconcileNotice =
      (ctx.state.emergencyReconcileNotice || 0) + emptied;
  }
  return emptied;
};
/* 相棒プロフィール実効値（検証カスタムのオーバーライド反映） */
ctx.ui.effectiveAllyProfile = function effectiveAllyProfile(id) {
  var base = ctx.save.resolveAllyProfile(id);
  var over = ctx.state.emergencyDevProfiles[id];
  if (!base || !over) return base;
  var def = null;
  (D.ALLY_TEAM_PROFILES || []).forEach(function (d) {
    if (d.id === id) def = d;
  });
  var name = over.name || base.defaultName;
  var faceImage = def ? def.faceImage : base.faceImage;
  var facePos = def ? def.facePos : base.facePos;
  var faceScale = def ? def.faceScale : base.faceScale;
  if (over.iconId && ctx.save.MONSTERS[over.iconId]) {
    var mon = ctx.save.MONSTERS[over.iconId];
    faceImage = mon.battleSprite;
    facePos = mon.artPos || facePos;
    faceScale = mon.artScale || faceScale;
  } else if (!faceImage && def && def.leaderId &&
             ctx.save.MONSTERS[def.leaderId]) {
    faceImage = ctx.save.MONSTERS[def.leaderId].battleSprite;
  }
  return {
    id: base.id, name: name, customName: over.name,
    teamName: over.name ? over.name + "隊" : base.defaultTeamName,
    defaultName: base.defaultName,
    defaultTeamName: base.defaultTeamName,
    locked: base.locked, leaderId: base.leaderId,
    iconId: over.iconId, faceImage: faceImage,
    facePos: facePos, faceScale: faceScale,
    defaultIds: base.defaultIds
  };
};
ctx.ui.effectiveAllyProfiles = function effectiveAllyProfiles() {
  return (D.ALLY_TEAM_PROFILES || []).map(function (def) {
    return ctx.ui.effectiveAllyProfile(def.id);
  });
};

/* 緊急ミッション発生（本番経路）。DEV検証中・チュートリアル中・
   既に発生中は一切状態を変えない。同時ストックは1体上限 */
ctx.ui.spawnEmergency = function spawnEmergency() {
  if (ctx.ui.emergencyDevActive()) return false;
  if (ctx.state.tutorial || ctx.state.prologue) return false;
  var em = ctx.save.saveData.emergency;
  if (!em || em.active) return false;
  var boss = D.EMERGENCY_BOSS;
  em.active = true;
  em.bossId = boss.id;
  em.element = boss.element;
  em.lv = Math.min(boss.maxLv, Math.max(1, Math.floor(em.lv) || boss.initialLv));
  em.relayLeft = boss.relayTotal;
  em.ceilingCount = 0;
  em.firstSpawnDone = true;
  em.pendingNotice = true;
  em.assignments = ctx.save.normalizeEmergency(em).assignments;
  ctx.save.persistSave();
  if (ctx.state.screen === "home") ctx.ui.renderHome();
  return true;
};
/* 通常クエストクリア時の発生判定（showResult の resultCounted
   一度きりから呼ぶ）。初回はエリア8初級の初クリアで100%発生。
   2回目以降は30%＋天井5回（4連続未発生で5回目確定）。
   発生中は抽選・天井加算なし。塔・チュートリアル・DEVは対象外 */
ctx.ui.rollEmergencyOnQuestClear = function rollEmergencyOnQuestClear(mission, wasClearedBefore) {
  if (ctx.ui.emergencyDevActive()) return false;
  if (ctx.state.tutorial || ctx.state.prologue) return false;
  if (ctx.state.ptmRun && ctx.state.ptmRun.inBattle) return false;
  var em = ctx.save.saveData.emergency;
  if (!em || !mission) return false;
  if (!em.firstSpawnDone) {
    if (mission.difficulty === "castle_beginner" && !wasClearedBefore) {
      return ctx.ui.spawnEmergency();
    }
    return false;
  }
  if (em.active) return false; // 同時1体上限：抽選も天井加算もしない
  var spawn = D.EMERGENCY_SPAWN;
  if (em.ceilingCount >= spawn.ceiling - 1) {
    return ctx.ui.spawnEmergency(); // 天井到達：確定発生
  }
  if (Math.random() < spawn.rate) return ctx.ui.spawnEmergency();
  em.ceilingCount = Math.min(spawn.ceiling - 1, em.ceilingCount + 1);
  ctx.save.persistSave();
  return false;
};
ctx.ui.isCastleBeginnerCleared = function isCastleBeginnerCleared() {
  if (Array.isArray(ctx.save.MISSIONS)) {
    for (var i = 0; i < ctx.save.MISSIONS.length; i++) {
      if (ctx.save.MISSIONS[i].difficulty === "castle_beginner") {
        if (ctx.save.MISSIONS[i].cleared) return true;
        break;
      }
    }
  }
  var rec = ctx.save.saveData.missionRecords &&
    ctx.save.saveData.missionRecords.castle_beginner;
  return !!(rec && rec.cleared);
};
/* ===== 緊急ミッション発生警告演出（Ver.1.2.1 / -116） =====
   通常クエストクリア後のホーム遷移時（紙芝居・古龍の塔より後順位：5.32）
   に、#finishDark.pv-instant.show（z38・0ms同期暗転：5.22）＋
   #warnFx.emergency-yellow（z39：5.20）＋warHornSound（5.21）を
   約1.7秒再生し、終了時はクラスと操作ブロックを必ず完全除去する。
   出撃時の突入演出・PVスタジオ演出とはトークン分離で競合させない */
ctx.state.emergencySpawnFxActive = false;
ctx.state.emergencySpawnFxTimer = null;
ctx.state.emergencySpawnFxToken = 0;

ctx.ui.cancelEmergencySpawnWarningFx = function cancelEmergencySpawnWarningFx() {
  ctx.state.emergencySpawnFxToken = (ctx.state.emergencySpawnFxToken || 0) + 1;
  if (ctx.state.emergencySpawnFxTimer) {
    clearTimeout(ctx.state.emergencySpawnFxTimer);
    ctx.state.emergencySpawnFxTimer = null;
  }
  if (!ctx.state.emergencySpawnFxActive) return;
  ctx.state.emergencySpawnFxActive = false;
  var keepRaidFx = !!(ctx.state.emergencyRaidPending ||
    (ctx.state.screen === "battle" && typeof ctx.battle.raidActive === "function" &&
      ctx.battle.raidActive()));
  if (!keepRaidFx) {
    var fd = document.getElementById("finishDark");
    if (fd) fd.classList.remove("pv-instant", "show");
    if (typeof ctx.battle.hideWarningFx === "function") {
      ctx.battle.hideWarningFx();
    } else {
      var warn = document.getElementById("warnFx");
      if (warn) warn.classList.remove("show", "emergency-yellow");
    }
  }
};

ctx.ui.playEmergencySpawnWarningFx = function playEmergencySpawnWarningFx(onDone) {
  ctx.ui.cancelEmergencySpawnWarningFx();
  ctx.state.emergencySpawnFxActive = true;
  var token = ++ctx.state.emergencySpawnFxToken;
  var fd = document.getElementById("finishDark");
  if (fd) fd.classList.add("pv-instant", "show");
  ctx.audio.ensureAudio(true);
  if (typeof ctx.audio.warHornSound === "function") ctx.audio.warHornSound();
  var warn = document.getElementById("warnFx");
  if (warn) warn.classList.add("emergency-yellow");
  if (typeof ctx.battle.showWarningFx === "function") {
    ctx.battle.showWarningFx();
  }
  ctx.state.emergencySpawnFxTimer = setTimeout(function () {
    if (token !== ctx.state.emergencySpawnFxToken) return;
    ctx.state.emergencySpawnFxTimer = null;
    ctx.state.emergencySpawnFxActive = false;
    var fdEnd = document.getElementById("finishDark");
    if (fdEnd) fdEnd.classList.remove("pv-instant", "show");
    if (typeof ctx.battle.hideWarningFx === "function") {
      ctx.battle.hideWarningFx();
    } else {
      var wEnd = document.getElementById("warnFx");
      if (wEnd) wEnd.classList.remove("show", "emergency-yellow");
    }
    if (typeof onDone === "function") onDone();
  }, 1700);
};

/* ===== 緊急ミッション 塔式スポットライト5ステップ誘導（Ver.1.2.1 / -116） =====
   ストーリー紙芝居4ページ（EMERGENCY_INTRO_LINES）の完了／スキップ後に
   シームレス接続する実画面スポットライト＋コレット先生吹き出し誘導。
   既読フラグは既存 saveData.emergencyIntroDone を流用（新規セーブキーゼロ）。
   replay=true または DEV仮モード中は saveData へ1バイトも書かない */
ctx.state.emTutorial = null; // { step, replay, layoutToken }
ctx.ui.EM_TUTORIAL_STEPS = {
  1: { targets: ["#homeEmergencyBanner"], nextLabel: "作戦画面へ ›",
       text: "緊急ミッション発生中やで☆ この光る**緊急バナー**をタップして作戦画面へ入ろう♪" },
  2: { targets: ["#emergencyTeams"], nextLabel: "つぎへ ›",
       text: "ここが**仲間3隊（最大15枠）**の編成エリアやねん☆ 控えや重複して持ってる子を預けて強化できるよ！ **{name}のメインパーティの1体目は自動で守られる**から安心してな♪" },
  3: { targets: [".em-team-controls", ".em-target-note"], nextLabel: "つぎへ ›",
       text: "各隊ごとに**狙い部位（左腕・右腕・本体）**と予想ダメージを確認できるわよ☆ まずは**腕を先に壊す**と敵の攻撃を封じて、本体へのダメージも一気に上がるねん♪" },
  4: { targets: ["#emergencyShopOpenBtn"], nextLabel: "つぎへ ›",
       text: "討伐報酬の**『翠龍貨』**は、この**翠龍貨交換所**で強力な限定仲間や引換券と交換できるんよ☆" },
  5: { targets: ["#emergencySortieBtn"], nextLabel: "準備OK！ ›",
       text: "準備ができたらここから**出撃**やで☆ 仲間3隊が先陣を切って削ったあと、最後のトドメは{name}にお任せやで♪" }
};
ctx.ui.cancelEmTutorial = function cancelEmTutorial() {
  if (!ctx.state.emTutorial) return;
  ctx.state.emTutorial = null;
  var guide = document.getElementById("tutorialGuide");
  if (guide) guide.classList.remove("em-guide", "em-ops-guide", "em-guide-top");
  ctx.ui.hideTutorialGuide();
};
ctx.ui.completeEmTutorial = function completeEmTutorial() {
  var g = ctx.state.emTutorial;
  var replay = !!(g && g.replay);
  ctx.ui.cancelEmTutorial();
  if (!replay &&
      !(typeof ctx.save.devTestActive === "function" &&
        ctx.save.devTestActive()) &&
      !ctx.ui.emergencyDevActive() &&
      ctx.save.saveData && !ctx.save.saveData.emergencyIntroDone) {
    ctx.save.saveData.emergencyIntroDone = true;
    ctx.save.persistSave();
  }
};
ctx.ui.skipEmTutorial = function skipEmTutorial() {
  if (!ctx.state.emTutorial) return;
  ctx.audio.ensureAudio(true);
  ctx.ui.completeEmTutorial();
};
ctx.ui.showEmTutorialStep = function showEmTutorialStep(step) {
  var g = ctx.state.emTutorial;
  var def = ctx.ui.EM_TUTORIAL_STEPS[step];
  if (!g || !def) return;
  g.step = step;
  ctx.ui.setTutorialGuide("", {
    next: true, nextLabel: def.nextLabel, hideSkip: false });
  document.getElementById("tutorialText").innerHTML =
    ctx.ui.ptmTutorialTextHtml(def.text);
  var guide = document.getElementById("tutorialGuide");
  if (guide) {
    guide.classList.remove("post-guide", "ptm-guide", "ptm-map-guide",
      "ptm-guide-center", "ptm-guide-top");
    guide.classList.add("em-guide");
    guide.classList.toggle("em-ops-guide", step >= 2);
    guide.classList.toggle("em-guide-top", step === 5);
  }
  ["postGuideCloseBtn", "postGuideQuestBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.hidden = true;
  });
  ctx.ui.layoutEmTutorial(true);
};
ctx.ui.layoutEmTutorial = function layoutEmTutorial(allowScroll) {
  var g = ctx.state.emTutorial;
  var guide = document.getElementById("tutorialGuide");
  if (!g || !guide || guide.hidden) return;
  var def = ctx.ui.EM_TUTORIAL_STEPS[g.step];
  if (!def) return;
  var vh = window.innerHeight || 0;
  var firstRect = null;
  def.targets.forEach(function (selector, i) {
    var hl = document.getElementById(
      i === 0 ? "tutorialHighlight" : "tutorialHighlight2");
    if (!hl) return;
    var el = document.querySelector(selector);
    if (!el) { hl.hidden = true; return; }
    var r = el.getBoundingClientRect();
    if (i === 0) firstRect = r;
    if (r.width < 4 || r.height < 4) { hl.hidden = true; return; }
    hl.hidden = false;
    hl.classList.add("gold");
    var pad = 2;
    hl.style.left = (r.left - pad) + "px";
    hl.style.top = (r.top - pad) + "px";
    hl.style.width = (r.width + pad * 2) + "px";
    hl.style.height = (r.height + pad * 2) + "px";
  });
  if (def.targets.length < 2) {
    var hl2 = document.getElementById("tutorialHighlight2");
    if (hl2) hl2.hidden = true;
  }
  if (allowScroll && g.step >= 2 && g.step <= 4 && def.targets.length && firstRect) {
    var el0 = document.querySelector(def.targets[0]);
    var outOfSafe = firstRect.top < 72 || firstRect.bottom > vh - 190;
    if (el0 && outOfSafe && el0.scrollIntoView) {
      el0.scrollIntoView({ behavior: "smooth", block: "center" });
      var token = (g.layoutToken = (g.layoutToken || 0) + 1);
      [140, 340].forEach(function (ms) {
        setTimeout(function () {
          if (ctx.state.emTutorial === g && g.layoutToken === token) {
            ctx.ui.layoutEmTutorial(false);
          }
        }, ms);
      });
    }
  }
  /* 吹き出し上下自動配置：Step 5（#emergencySortieBtn）は常に上部固定。
     他ステップも対象と重なれば自動で上部へ逃がす */
  if (g.step === 5) {
    guide.classList.add("em-guide-top");
  } else if (firstRect && firstRect.height < vh * 0.6) {
    var row = guide.querySelector(".tut-bubble-row");
    if (row) {
      var br = row.getBoundingClientRect();
      var overlap = br.top < firstRect.bottom && br.bottom > firstRect.top;
      if (overlap) {
        guide.classList.toggle("em-guide-top",
          firstRect.top + firstRect.height / 2 > vh / 2);
      } else {
        guide.classList.remove("em-guide-top");
      }
    }
  }
};
ctx.ui.startEmTutorial = function startEmTutorial(replay, step) {
  ctx.state.emTutorial = {
    step: step || 1,
    replay: !!replay,
    layoutToken: 0
  };
  ctx.ui.showEmTutorialStep(step || 1);
};
ctx.ui.emTutorialNext = function emTutorialNext() {
  var g = ctx.state.emTutorial;
  if (!g) return;
  ctx.audio.ensureAudio(true);
  if (g.step === 1) {
    if (!ctx.ui.openEmergencyScreen()) {
      ctx.ui.completeEmTutorial();
    }
    return;
  }
  if (g.step >= 2 && g.step <= 4) {
    ctx.ui.showEmTutorialStep(g.step + 1);
    return;
  }
  ctx.ui.completeEmTutorial();
};
/* 設定メニューからの非破壊リプレイ（紙芝居4枚→発生中ならスポットライト5手） */
ctx.ui.startEmergencyTutorialReplay = function startEmergencyTutorialReplay() {
  if (ctx.state.screen === "battle" || ctx.state.battleOver ||
      ctx.state.finishPhase > 0) return;
  if (ctx.state.ptmRun && !ctx.state.ptmRun.finished) return;
  if (ctx.state.tutorial || ctx.state.prologue ||
      ctx.state.ptmTutorial || ctx.state.emTutorial ||
      ctx.state.emergencySpawnFxActive || ctx.state.postGachaGuide) return;
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal();
  ctx.ui.showHomeScreen(false, { skipStoryHooks: true });
  ctx.state.prologue = { kind: "emergencyIntro", step: 0, replay: true,
    chainSpotlight: true, lines: ctx.ui.EMERGENCY_INTRO_LINES };
  ctx.ui.setBottomNav(false);
  ctx.state.overlayScreenOpen = true;
  ctx.ui.renderPrologue();
  ctx.battle.syncBattleLoop();
};

/* 通知モーダル本体表示（preview=true の検証時は saveData へ一切書かない） */
ctx.ui.showEmergencyNoticeModal = function showEmergencyNoticeModal(em, preview) {
  if (!em || !em.active) return false;
  var modal = document.getElementById("emergencyNoticeModal");
  var screen = document.getElementById("emergencyScreen");
  if (!modal || !modal.hidden) return false;
  if (screen && !screen.hidden) return false;
  var boss = D.EMERGENCY_BOSS;
  var elemLabel = (ctx.save.ELEMENT_INFO[boss.element] || {}).label || "";
  document.getElementById("emergencyNoticeBody").textContent =
    boss.name + "（" + elemLabel + "属性）Lv" + em.lv +
    "が現れた！ 仲間3隊＋あなたの計4回リレーで挑む緊急ミッションです。" +
    "ホームのバナーから作戦画面を開いて、仲間3隊15枠を編成しましょう。";
  if (preview) {
    em.pendingNotice = false; // メモリ上オーバーライドのみ消費（persistSave 禁止）
  } else if (em.pendingNotice) {
    em.pendingNotice = false;
    ctx.save.persistSave();
  }
  modal.hidden = false;
  if (typeof ctx.audio.skillSound === "function") ctx.audio.skillSound();
  return true;
};

/* ホーム到達時の安全チェック：既クリア救済の初回発生と、
   発生演出（暗転＋黄色EMERGENCY＋角笛）→初回導入／2回目以降通知。
   紙芝居・古龍の塔チュートリアルより後順位（DEV_RULES 5.32） */
ctx.ui.emergencyHomeCheck = function emergencyHomeCheck() {
  if (ctx.state.screen !== "home") return false;
  if (ctx.ui.emergencyDevActive()) return false;
  if (ctx.state.prologue || ctx.state.tutorial || ctx.state.ptmTutorial ||
      ctx.state.emTutorial || ctx.state.emergencySpawnFxActive ||
      ctx.state.postGachaGuide || ctx.state.introGachaGuide ||
      ctx.state.loadingDone || ctx.state.resultSeqActive) return false;
  if (typeof ctx.ui.isMenuModalOpen === "function" &&
      ctx.ui.isMenuModalOpen()) return false;
  var em = ctx.save.saveData.emergency;
  if (!em) return false;
  if (!em.firstSpawnDone && ctx.ui.isCastleBeginnerCleared()) {
    ctx.ui.spawnEmergency(); // 既クリア救済（100%）
  }
  if (em.active && em.pendingNotice) {
    /* 同一発生の二重再生防止：演出開始前に pendingNotice を消費して保存 */
    em.pendingNotice = false;
    ctx.save.persistSave();
    ctx.ui.renderHome(); // ホーム常駐バナー反映
    var isFirst = !ctx.save.saveData.emergencyIntroDone;
    ctx.ui.playEmergencySpawnWarningFx(function () {
      if (ctx.state.screen !== "home") return;
      if (isFirst) {
        if (typeof ctx.ui.maybeStartEmergencyIntro === "function") {
          ctx.ui.maybeStartEmergencyIntro();
        }
      } else {
        ctx.ui.showEmergencyNoticeModal(em, false);
      }
    });
    return true;
  }
  if (typeof ctx.ui.maybeStartEmergencyIntro === "function" &&
      ctx.ui.maybeStartEmergencyIntro()) {
    return true;
  }
  return ctx.ui.maybeShowEmergencyNotice();
};
/* 発生通知の表示（ホーム限定：リザルト側で pendingNotice を先食いしない）。
   競合する画面では表示せず保留のまま次回ホーム到達時へ回す */
ctx.ui.maybeShowEmergencyNotice = function maybeShowEmergencyNotice() {
  if (ctx.state.screen !== "home") return false;
  if (ctx.ui.emergencyDevActive()) return false;
  var em = ctx.save.saveData.emergency;
  if (!em || !em.active || !em.pendingNotice) return false;
  if (ctx.state.prologue || ctx.state.tutorial || ctx.state.ptmTutorial ||
      ctx.state.emTutorial || ctx.state.emergencySpawnFxActive ||
      ctx.state.postGachaGuide || ctx.state.introGachaGuide ||
      ctx.state.loadingDone || ctx.state.resultSeqActive) return false;
  if (typeof ctx.ui.isMenuModalOpen === "function" &&
      ctx.ui.isMenuModalOpen()) return false;
  return ctx.ui.showEmergencyNoticeModal(em, false);
};
ctx.ui.closeEmergencyNotice = function closeEmergencyNotice() {
  var modal = document.getElementById("emergencyNoticeModal");
  if (modal) modal.hidden = true;
};

/* 属性の短縮表示用絵文字（バナー本文・5列カードのメタ短縮用） */
ctx.ui.emergencyElementEmoji = function emergencyElementEmoji(element) {
  return { fire: "🔥", water: "💧", wood: "🌿",
           light: "✨", dark: "🌑" }[element] || "";
};
/* ホーム常駐バナー同期（renderHome から呼ぶ）。発生中のみ
   ティッカーと入れ替え表示し、縦押し出しゼロを維持する。
   本文は [緊急] バッジと重複させず、属性アイコン＋ボス名＋Lv
   を先頭に置いて SE 幅でも Lv が切れないようにする */
ctx.ui.renderEmergencyBanner = function renderEmergencyBanner() {
  var banner = document.getElementById("homeEmergencyBanner");
  var ticker = document.getElementById("homeTicker");
  var home = document.getElementById("homeScreen");
  if (!banner) return;
  var em = ctx.ui.effectiveEmergency();
  var on = !!(em && em.active);
  banner.hidden = !on;
  if (ticker) ticker.hidden = on;
  if (home) home.classList.toggle("emergency-on", on);
  if (!on) return;
  var boss = D.EMERGENCY_BOSS;
  var bossElement = em.element || boss.element;
  /* 本文は「🔥紅蓮の古龍 Lv1」形式。🔥とLvは ellipsis 外の
     flex:none 別 span で、先頭・末尾とも絶対に切れない（-105）。
     ボス名側だけ ellipsis を許容する */
  document.getElementById("homeEmergencyIcon").textContent =
    ctx.ui.emergencyElementEmoji(bossElement);
  document.getElementById("homeEmergencyName").textContent = boss.name;
  document.getElementById("homeEmergencyLv").textContent = "Lv" + em.lv;
  document.getElementById("homeEmergencySub").textContent =
    "残" + em.relayLeft + "回";
  banner.setAttribute("aria-label",
    "緊急ミッション発生中。" + boss.name + "レベル" + em.lv +
    "。リレー残り" + em.relayLeft + "回。作戦画面を開く");
};

/* 属性相性倍率（攻撃側モンスター → 大ボス） */
ctx.ui.emergencyElementMult = function emergencyElementMult(mon) {
  var chart = D.ELEMENT_CHART[mon.element] || {};
  var mult = chart[D.EMERGENCY_BOSS.element];
  return (typeof mult === "number") ? mult : 1;
};
/* 実基準の戦力スコア：仮覚醒を混ぜず、実覚醒状態で effAtk/effHp */
ctx.ui.emergencyMonScore = function emergencyMonScore(mon) {
  var realAwakened = !!(ctx.save.saveData.awakened &&
    ctx.save.saveData.awakened[mon.id]);
  var atk = ctx.save.effAtk(mon, realAwakened);
  var hp = ctx.save.effHp(mon, realAwakened);
  return {
    atk: atk, hp: hp,
    mult: ctx.ui.emergencyElementMult(mon),
    score: atk * ctx.ui.emergencyElementMult(mon) + hp * 0.1
  };
};
/* おすすめ編成（属性有利）：貸出可能数（主人公確定編成連動）の
   容量制約付き貪欲割当。既存 applyRecommendParty は流用しない。
   1隊内ユニーク制約のため1種類の採用上限は min(3, lendable)
   とし（所持1・未編成のSR/Rも1隊分まで候補）、同種が未配属
   かつ合計スコア最小の隊へ割り当てる。上位種の貸出枠が足り
   ない枠は別種（N等）を繰り上げ、総貸出枠が不足する場合のみ
   空枠を正常扱いとする */
ctx.ui.recommendEmergencyAssignments = function recommendEmergencyAssignments() {
  var copies = [];
  Object.keys(ctx.save.MONSTERS).forEach(function (id) {
    var spare = ctx.ui.emergencyEffectiveSpare(id);
    if (spare <= 0) return;
    var mon = ctx.save.MONSTERS[id];
    var s = ctx.ui.emergencyMonScore(mon);
    var cap = Math.min(3, spare); // 1隊内ユニーク：最大でも3隊分
    for (var i = 0; i < cap; i++) {
      copies.push({ id: id, score: s.score, atk: s.atk, hp: s.hp });
    }
  });
  copies.sort(function (a, b) {
    return (b.score - a.score) || (b.atk - a.atk) || (b.hp - a.hp) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  var teams = [[], [], []];
  var totals = [0, 0, 0];
  var placed = 0;
  copies.forEach(function (copy) {
    if (placed >= 15) return;
    var best = -1;
    for (var ti = 0; ti < 3; ti++) {
      if (teams[ti].length >= 5) continue;
      var dupInTeam = teams[ti].some(function (c) {
        return c.id === copy.id;
      });
      if (dupInTeam) continue; // 1隊内ユニーク
      if (best === -1 || totals[ti] < totals[best]) best = ti;
    }
    if (best === -1) return; // 置ける隊なし：別種の繰り上げへ
    teams[best].push(copy);
    totals[best] += copy.score;
    placed++;
  });
  return teams.map(function (team) {
    team.sort(function (a, b) { return b.score - a.score; });
    var ids = team.map(function (c) { return c.id; });
    while (ids.length < 5) ids.push(null);
    return ids;
  });
};

/* 作戦画面の描画 */
ctx.ui.renderEmergencyScreen = function renderEmergencyScreen() {
  var em = ctx.ui.effectiveEmergency();
  var boss = D.EMERGENCY_BOSS;
  var profiles = ctx.ui.effectiveAllyProfiles();
  var elem = ctx.save.ELEMENT_INFO[boss.element] || {};
  var filled = 0;
  em.assignments.forEach(function (team) {
    team.forEach(function (id) { if (id) filled++; });
  });
  document.getElementById("emergencyBossInfo").innerHTML =
    '<span class="em-boss-name">' + ctx.ui.escapeHtmlText(boss.name) +
    '</span><span class="em-boss-chip" style="--c:' +
    (elem.color || "#888") + '">' + (elem.label || "") + '属性</span>' +
    '<span class="em-boss-lv">Lv' + em.lv + '</span>' +
    '<span class="em-boss-sub">配属 ' + filled + '／15枠</span>';
  var shopBtn = document.getElementById("emergencyShopOpenBtn");
  if (shopBtn) {
    shopBtn.textContent = "翠龍貨交換所（所持" +
      ctx.battle.fmtNum(
        ctx.ui.effectiveEmergencyWallet().emergencyCoins) + "）";
  }
  var relayLabels = profiles.map(function (p) { return p.teamName; })
    .concat(["あなた"]);
  var doneCount = Math.max(0, boss.relayTotal - em.relayLeft);
  document.getElementById("emergencyRelay").innerHTML =
    '<span class="em-relay-title">4回リレー（残り' + em.relayLeft +
    '回）</span>' + relayLabels.map(function (label, i) {
      var cls = i < doneCount ? "done" : i === doneCount ? "current" : "";
      return '<span class="em-relay-step ' + cls + '">' + (i + 1) + '．' +
        ctx.ui.escapeHtmlText(label) + '</span>';
    }).join('<span class="em-relay-arrow">→</span>');
  var validation = ctx.ui.validateEmergencyAssignments(em.assignments);
  var valEl = document.getElementById("emergencyValidation");
  /* 本隊優先の空枠化通知（メモリのみ）。render は表示だけを行い、
     件数のクリアや配属の書き換え等の副作用を持たない。クリアは
     手動編集・おすすめ（setEmergencyAssignments）と画面を閉じた
     時点で行うため、閉じて開き直すと残留しない */
  var noticeCount = ctx.state.emergencyReconcileNotice || 0;
  var noticeText = noticeCount > 0
    ? "主人公編成を優先し、貸出超過の" + noticeCount +
      "枠を空枠にしました"
    : "";
  if (validation.ok) {
    valEl.textContent = (noticeText ? noticeText + "／" : "") +
      "配属OK（" + filled + "／15枠）" +
      (filled < 15 ? "。空枠があっても出撃準備は進められます" : "");
    valEl.classList.remove("ng");
  } else {
    valEl.textContent = (noticeText ? noticeText + "／" : "") +
      validation.errors.join("／");
    valEl.classList.add("ng");
  }
  var targets = ctx.ui.emergencyTargets(em);
  var forecast = ctx.ui.emergencyForecastDamage(em);
  var targetDefs = [["left", "左腕"], ["right", "右腕"], ["body", "本体"]];
  var teamsEl = document.getElementById("emergencyTeams");
  teamsEl.innerHTML = profiles.map(function (prof, ti) {
    var faceMonId = prof.iconId || prof.leaderId;
    var faceMon = faceMonId ? ctx.save.MONSTERS[faceMonId] : null;
    var faceColor = faceMon
      ? (ctx.save.ELEMENT_INFO[faceMon.element] || {}).color : "#ffca28";
    var slots = em.assignments[ti].map(function (id, si) {
      if (!id || !ctx.save.MONSTERS[id]) {
        return '<button class="em-assign-slot empty" type="button" data-em-team="' +
          ti + '" data-em-assign-slot="' + si + '" aria-label="' +
          ctx.ui.escapeHtmlText(prof.teamName) + (si + 1) +
          '枠目・空枠。タップで配属を選ぶ"><span class="em-assign-slot-plus">＋</span>' +
          '<span class="em-assign-slot-empty-label">空枠</span></button>';
      }
      var mon = ctx.save.MONSTERS[id];
      var monElem = ctx.save.ELEMENT_INFO[mon.element] || {};
      var s = ctx.ui.emergencyMonScore(mon);
      /* 5列の狭幅でも切れない短縮メタ（例：💧有利／🔥火／🌑闇）。
         正式な属性名・相性は aria-label 側に残す */
      var metaShort = ctx.ui.emergencyElementEmoji(mon.element) +
        (s.mult > 1 ? '有利' : s.mult < 1 ? '不利' : (monElem.label || ""));
      var metaFormal = (monElem.label || "") + '属性' +
        (s.mult > 1 ? '・有利' : s.mult < 1 ? '・不利' : '');
      /* 💧有利は青ピル、🌑闇は明紫ピルで暗背景でも読めるように */
      var metaCls = s.mult > 1 ? ' em-meta-advantage'
        : mon.element === 'dark' ? ' em-meta-dark' : '';
      var nameLen = Array.from(mon.name).length;
      var nameCls = nameLen >= 8 ? ' em-name-8'
        : nameLen === 7 ? ' em-name-7'
        : nameLen === 6 ? ' em-name-long' : '';
      return '<button class="em-assign-slot" type="button" data-em-team="' + ti +
        '" data-em-assign-slot="' + si + '" aria-label="' +
        ctx.ui.escapeHtmlText(prof.teamName) + (si + 1) + '枠目・' +
        ctx.ui.escapeHtmlText(mon.name) + '（' + metaFormal +
        '）。タップで変更">' +
        '<span class="mon-card em-mon-card" style="--c:' +
        (monElem.color || "#888") + '">' +
        '<img draggable="false" src="' + mon.battleSprite + '" alt="">' +
        '<span class="mc-rarity">' + mon.rarity + '</span>' +
        '<span class="mc-name' + nameCls + '">' +
        ctx.ui.escapeHtmlText(mon.name) +
        '</span></span>' +
        '<span class="em-assign-slot-meta' + metaCls + '">' + metaShort +
        '</span></button>';
    }).join("");
    return '<section class="em-team" aria-label="' +
      ctx.ui.escapeHtmlText(prof.teamName) + '">' +
      '<div class="em-team-head">' +
      '<span class="mon-card em-face" style="--c:' + faceColor + '">' +
      (prof.faceImage
        ? '<img draggable="false" src="' + prof.faceImage + '" alt="" style="' +
          'object-position:' + prof.facePos + ';transform:scale(' +
          prof.faceScale + ');transform-origin:' + prof.facePos + '">'
        : '') + '</span>' +
      '<span class="em-team-name">' + ctx.ui.escapeHtmlText(prof.teamName) +
      '</span>' +
      (prof.locked
        ? '<span class="em-team-locked">固定</span>'
        : '<button class="em-team-edit" type="button" data-em-edit="' +
          prof.id + '">名前・アイコン</button>') +
      '</div>' +
      '<div class="em-team-controls">' +
      '<span class="em-target-label">狙い</span>' +
      targetDefs.map(function (def) {
        var on = targets[ti] === def[0];
        return '<button class="em-target-pill' + (on ? ' on' : '') +
          '" type="button" data-em-target-team="' + ti +
          '" data-em-target="' + def[0] + '" aria-pressed="' +
          (on ? 'true' : 'false') + '" aria-label="' +
          ctx.ui.escapeHtmlText(prof.teamName) + 'の狙い部位を' +
          def[1] + 'にする">' + def[1] + '</button>';
      }).join("") +
      '<span class="em-forecast">予想 約' +
      ctx.battle.fmtNum(forecast[ti] || 0) + '</span></div>' +
      '<div class="em-assign-slots">' + slots + '</div></section>';
  }).join("");
  teamsEl.querySelectorAll("[data-em-team]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.openEmergencyPicker(
        Number(btn.getAttribute("data-em-team")),
        Number(btn.getAttribute("data-em-assign-slot")));
    });
  });
  teamsEl.querySelectorAll("[data-em-target]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.setEmergencyTarget(
        Number(btn.getAttribute("data-em-target-team")),
        btn.getAttribute("data-em-target"));
      ctx.ui.renderEmergencyScreen(); // 予想を即時再計算
      if (typeof ctx.audio.skillSound === "function") {
        ctx.audio.skillSound();
      }
    });
  });
  teamsEl.querySelectorAll("[data-em-edit]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.openAllyCustom(btn.getAttribute("data-em-edit"));
    });
  });
};
ctx.ui.openEmergencyScreen = function openEmergencyScreen() {
  /* 開く冒頭・render 前に1回だけ整合チェック（Ver.-103）。
     通常時は残留オーバーライド破棄もここで効くため、発生中
     判定より先に実行する。render 内では再正規化しない */
  ctx.ui.reconcileEmergencyAssignments();
  var em = ctx.ui.effectiveEmergency();
  if (!em || !em.active) return false;
  ctx.audio.ensureAudio(true);
  if (typeof ctx.audio.skillSound === "function") ctx.audio.skillSound();
  ctx.state.emergencyPicker = null;
  document.getElementById("emergencyPicker").hidden = true;
  document.getElementById("allyCustomPanel").hidden = true;
  ctx.ui.renderEmergencyScreen();
  ctx.ui.preloadEmergencyRaidAssets(); // 演出素材事前decode（5.25）
  var screen = document.getElementById("emergencyScreen");
  screen.hidden = false;
  document.getElementById("emergencyScroll").scrollTop = 0;
  if (ctx.state.emTutorial && ctx.state.emTutorial.step === 1) {
    ctx.ui.showEmTutorialStep(2);
  }
  return true;
};
ctx.ui.closeEmergencyScreen = function closeEmergencyScreen() {
  if (ctx.state.emTutorial && ctx.state.emTutorial.step >= 2) {
    ctx.ui.cancelEmTutorial();
  }
  ctx.state.emergencyReconcileNotice = 0; // 通知は1回表示で終了
  document.getElementById("emergencyScreen").hidden = true;
  document.getElementById("emergencyPicker").hidden = true;
  document.getElementById("allyCustomPanel").hidden = true;
  ctx.state.emergencyPicker = null;
  ctx.state.allyCustomDraft = null;
  ctx.ui.renderHome();
};

/* 手動ピッカー：実所持かつ貸出残りのある候補だけ選べる */
ctx.ui.openEmergencyPicker = function openEmergencyPicker(team, slot) {
  ctx.state.emergencyPicker = { team: team, slot: slot };
  document.getElementById("allyCustomPanel").hidden = true;
  ctx.ui.renderEmergencyPicker();
  var picker = document.getElementById("emergencyPicker");
  picker.hidden = false;
  picker.scrollIntoView({ block: "nearest" });
};
ctx.ui.renderEmergencyPicker = function renderEmergencyPicker() {
  var pick = ctx.state.emergencyPicker;
  if (!pick) return;
  var em = ctx.ui.effectiveEmergency();
  var profiles = ctx.ui.effectiveAllyProfiles();
  var currentId = em.assignments[pick.team][pick.slot];
  var usage = ctx.ui.emergencyUsage(em.assignments);
  document.getElementById("emergencyPickerTitle").textContent =
    profiles[pick.team].teamName + " " + (pick.slot + 1) +
    "枠目に配属するモンスター";
  var candidates = Object.keys(ctx.save.MONSTERS)
    .filter(function (id) { return ctx.save.realOwnedCount(id) >= 1; })
    .map(function (id) {
      var mon = ctx.save.MONSTERS[id];
      var s = ctx.ui.emergencyMonScore(mon);
      var remaining = ctx.ui.emergencyEffectiveSpare(id) -
        (usage[id] || 0) + (currentId === id ? 1 : 0);
      /* 1隊内ユニーク：編集対象と同隊に配属済み（自枠を除く）は
         選択不可。別隊への配属は貸出上限内で許可する */
      var sameTeam = currentId !== id &&
        em.assignments[pick.team].indexOf(id) !== -1;
      var inParty = ctx.save.isMonsterInActiveParty(id);
      return { id: id, mon: mon, s: s, remaining: remaining,
               sameTeam: sameTeam, inParty: inParty };
    })
    .sort(function (a, b) {
      return (b.s.score - a.s.score) || (b.s.atk - a.s.atk) ||
        (a.id < b.id ? -1 : 1);
    });
  var list = document.getElementById("emergencyPickerList");
  list.innerHTML = candidates.map(function (c) {
    var elem = ctx.save.ELEMENT_INFO[c.mon.element] || {};
    var disabled = c.remaining <= 0 || c.sameTeam;
    var reason = c.sameTeam ? '同隊に編成済'
      : c.remaining <= 0 ? '貸出残り0体のため選択できません' : '';
    return '<button class="em-pick' + (currentId === c.id ? " current" : "") +
      (c.sameTeam ? " same-team" : "") +
      '" type="button" data-em-pick="' + c.id + '"' +
      (disabled ? " disabled" : "") + ' aria-label="' +
      ctx.ui.escapeHtmlText(c.mon.name) +
      (c.inParty ? '。主人公編成中' : '') +
      (reason ? '。' + reason : '') +
      '。貸出残り' +
      Math.max(0, c.remaining) + '体">' +
      '<span class="mon-card em-mon-card" style="--c:' +
      (elem.color || "#888") + '">' +
      '<img draggable="false" src="' + c.mon.battleSprite + '" alt="">' +
      '<span class="mc-rarity">' + c.mon.rarity + '</span>' +
      '<span class="mc-name">' + ctx.ui.escapeHtmlText(c.mon.name) +
      '</span></span>' +
      '<span class="em-pick-meta">' + (elem.label || "") + '属性' +
      (c.s.mult > 1 ? '・有利×1.5' : c.s.mult < 1 ? '・不利×0.75' : '') +
      '<br>ATK ' + ctx.battle.fmtNum(c.s.atk) + '／HP ' +
      ctx.battle.fmtNum(c.s.hp) + '<br>貸出残り ' +
      Math.max(0, c.remaining) + '体' +
      (c.inParty
        ? '<br><span class="em-in-party">主人公編成中</span>' : '') +
      (reason
        ? '<br><span class="em-same-team">' + reason + '</span>' : '') +
      '</span></button>';
  }).join("") || '<p class="em-picker-note">実所持モンスターがいません</p>';
  list.querySelectorAll("[data-em-pick]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var id = btn.getAttribute("data-em-pick");
      var next = ctx.ui.effectiveEmergency().assignments
        .map(function (team) { return team.slice(); });
      next[pick.team][pick.slot] = id;
      var check = ctx.ui.validateEmergencyAssignments(next);
      if (!check.ok) {
        ctx.ui.showPartyToast(check.errors[0], 3600);
        return;
      }
      ctx.ui.setEmergencyAssignments(next);
      document.getElementById("emergencyPicker").hidden = true;
      ctx.state.emergencyPicker = null;
      ctx.ui.renderEmergencyScreen();
    });
  });
};

/* ===== 相棒2・3隊目カスタム（脱<input>・共通モーダル） =====
   緊急ミッション作戦画面と古龍の塔ロビーの双方から開ける独立
   モーダル（Ver.-126）。コレット隊（locked）と不明IDは入口で
   拒否する（5.31）。名前はプリセット候補＋画面内英数ソフト
   キーボード（devAuth と同方式・キー高44px）、アイコンは実所持
   モンスターの既存 battleSprite から選ぶ。保存は通常時
   updateAllyProfile 経由、検証中はメモリ上オーバーライドのみで
   本セーブへ書かない（5.32）。保存・リセット・閉鎖時は呼出元
   （opts.source）に応じて作戦画面／塔ロビーを再描画し、呼出元の
   開閉状態・スクロール・overlayScreenOpen は壊さない */
ctx.ui.refreshAllyCustomSource = function refreshAllyCustomSource(source) {
  if (source === "ptm") {
    if (ctx.ptm && typeof ctx.ptm.renderPtmLobby === "function") {
      ctx.ptm.renderPtmLobby();
    }
  } else if (!document.getElementById("emergencyScreen").hidden) {
    ctx.ui.renderEmergencyScreen();
  }
};
ctx.ui.openAllyCustomModal = function openAllyCustomModal(id, opts) {
  var prof = ctx.ui.effectiveAllyProfile(id);
  if (!prof || prof.locked) return false; // colette／不明IDは拒否
  var source = (opts && opts.source === "ptm") ? "ptm" : "emergency";
  ctx.state.allyCustomDraft = {
    id: id,
    name: prof.customName || prof.defaultName,
    iconId: prof.iconId || "",
    shifted: false,
    source: source
  };
  if (source === "emergency") {
    document.getElementById("emergencyPicker").hidden = true;
    ctx.state.emergencyPicker = null;
  }
  document.getElementById("allyCustomTitle").textContent =
    prof.defaultTeamName + "の名前・アイコンカスタム";
  ctx.ui.buildAllyNameKeyboard();
  ctx.ui.renderAllyCustom();
  document.getElementById("allyCustomPanel").hidden = false;
  document.getElementById("allyCustomScroll").scrollTop = 0;
  return true;
};
/* 旧入口互換：作戦画面側の既存呼び出しはそのまま通す */
ctx.ui.openAllyCustom = function openAllyCustom(id) {
  return ctx.ui.openAllyCustomModal(id, { source: "emergency" });
};
ctx.ui.closeAllyCustomModal = function closeAllyCustomModal() {
  var draft = ctx.state.allyCustomDraft;
  document.getElementById("allyCustomPanel").hidden = true;
  ctx.state.allyCustomDraft = null;
  if (draft) ctx.ui.refreshAllyCustomSource(draft.source);
};
ctx.ui.buildAllyNameKeyboard = function buildAllyNameKeyboard() {
  var root = document.getElementById("allyNameKeys");
  if (!root || root.children.length) return;
  [
    "1234567890".split(""),
    "qwertyuiop".split(""),
    "asdfghjkl".split(""),
    ["shift"].concat("zxcvbnm".split(""), ["back"]),
    ["-", "_", ".", "!", "?", "clear"]
  ].forEach(function (row) {
    var rowEl = document.createElement("div");
    rowEl.className = "dev-auth-keyrow";
    row.forEach(function (key) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "dev-auth-key";
      b.setAttribute("data-ally-key", key);
      b.textContent = key === "shift" ? "⇧"
        : key === "back" ? "⌫" : key === "clear" ? "C" : key;
      if (key === "shift" || key === "back" || key === "clear") {
        b.classList.add("wide");
      }
      b.addEventListener("click", function () {
        ctx.audio.ensureAudio(true);
        ctx.ui.pressAllyNameKey(key);
      });
      rowEl.appendChild(b);
    });
    root.appendChild(rowEl);
  });
};
ctx.ui.pressAllyNameKey = function pressAllyNameKey(key) {
  var draft = ctx.state.allyCustomDraft;
  if (!draft) return;
  if (key === "shift") {
    draft.shifted = !draft.shifted;
  } else if (key === "back") {
    draft.name = Array.from(draft.name).slice(0, -1).join("");
  } else if (key === "clear") {
    draft.name = "";
  } else if (Array.from(draft.name).length < 12) {
    draft.name += (draft.shifted && key >= "a" && key <= "z")
      ? key.toUpperCase() : key;
  }
  ctx.ui.renderAllyCustom();
};
ctx.ui.renderAllyCustom = function renderAllyCustom() {
  var draft = ctx.state.allyCustomDraft;
  if (!draft) return;
  var prof = ctx.ui.effectiveAllyProfile(draft.id);
  var display = document.getElementById("allyCustomNameDisplay");
  display.textContent = draft.name
    ? draft.name + "（" + Array.from(draft.name).length + "／12文字）"
    : "（未入力：初期名「" + prof.defaultName + "」になります）";
  var presets = document.getElementById("allyNamePresets");
  presets.innerHTML = (D.ALLY_NAME_PRESETS || []).map(function (name) {
    return '<button class="em-preset' +
      (draft.name === name ? " current" : "") +
      '" type="button" data-ally-preset="' +
      ctx.ui.escapeHtmlText(name) + '">' +
      ctx.ui.escapeHtmlText(name) + '</button>';
  }).join("");
  presets.querySelectorAll("[data-ally-preset]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      draft.name = btn.getAttribute("data-ally-preset").slice(0, 12);
      ctx.ui.renderAllyCustom();
    });
  });
  document.querySelectorAll("#allyNameKeys [data-ally-key]")
    .forEach(function (b) {
      var key = b.getAttribute("data-ally-key");
      if (key.length === 1 && key >= "a" && key <= "z") {
        b.textContent = draft.shifted ? key.toUpperCase() : key;
      }
      if (key === "shift") b.classList.toggle("on", !!draft.shifted);
    });
  var leaderMon = prof.leaderId ? ctx.save.MONSTERS[prof.leaderId] : null;
  var iconItems = [{
    id: "", name: "初期アイコン",
    img: leaderMon ? leaderMon.battleSprite : prof.faceImage,
    color: leaderMon
      ? (ctx.save.ELEMENT_INFO[leaderMon.element] || {}).color : "#888"
  }].concat(Object.keys(ctx.save.MONSTERS)
    .filter(function (id) { return ctx.save.realOwnedCount(id) >= 1; })
    .map(function (id) {
      var mon = ctx.save.MONSTERS[id];
      return { id: id, name: mon.name, img: mon.battleSprite,
        color: (ctx.save.ELEMENT_INFO[mon.element] || {}).color };
    }));
  var iconList = document.getElementById("allyIconList");
  iconList.innerHTML = iconItems.map(function (item) {
    return '<button class="em-icon-pick' +
      (draft.iconId === item.id ? " current" : "") +
      '" type="button" data-ally-icon="' + item.id + '" aria-label="' +
      ctx.ui.escapeHtmlText(item.name) + '">' +
      '<span class="mon-card em-mon-card" style="--c:' +
      (item.color || "#888") + '">' +
      (item.img
        ? '<img draggable="false" src="' + item.img + '" alt="">' : '') +
      '<span class="mc-name">' + ctx.ui.escapeHtmlText(item.name) +
      '</span></span></button>';
  }).join("");
  iconList.querySelectorAll("[data-ally-icon]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      draft.iconId = btn.getAttribute("data-ally-icon");
      ctx.ui.renderAllyCustom();
    });
  });
};
ctx.ui.saveAllyCustom = function saveAllyCustom() {
  var draft = ctx.state.allyCustomDraft;
  if (!draft) return;
  var prof = ctx.ui.effectiveAllyProfile(draft.id);
  if (!prof || prof.locked) return;
  var name = draft.name.replace(/[\u0000-\u001F\u007F]/g, "")
    .trim().slice(0, 12);
  if (name === prof.defaultName) name = ""; // 初期名はデフォルト扱い
  var iconId = (draft.iconId && ctx.save.MONSTERS[draft.iconId] &&
    ctx.save.realOwnedCount(draft.iconId) >= 1) ? draft.iconId : "";
  if (ctx.ui.emergencyDevActive()) {
    /* 検証中は本セーブへ書かずメモリ上オーバーライドのみ */
    ctx.state.emergencyDevProfiles[draft.id] =
      { name: name, iconId: iconId };
  } else {
    var result = ctx.save.updateAllyProfile(draft.id,
      { name: name, iconId: iconId });
    if (!result.ok) {
      ctx.ui.showPartyToast(result.error || "保存できませんでした", 3200);
      return;
    }
  }
  var source = draft.source;
  document.getElementById("allyCustomPanel").hidden = true;
  ctx.state.allyCustomDraft = null;
  /* 呼出元（作戦画面／塔ロビー）を再描画して即時一致させる */
  ctx.ui.refreshAllyCustomSource(source);
  ctx.ui.showPartyToast("相棒の名前・アイコンを保存しました", 2600);
};

/* ===== 検証タブ Phase 2A 確認フック（本番セーブ完全非破壊） ===== */
ctx.ui.devEmergencyBlocked = function devEmergencyBlocked() {
  if (!D.ENABLE_DEV_TAB) return true;
  if (ctx.state.pvStudio) return true; // PVスタジオ中
  return ctx.ui.devReplayBlocked(); // バトル／塔ラン／リザルト／紙芝居中
};
ctx.ui.syncDevEmergency = function syncDevEmergency() {
  var blocked = ctx.ui.devEmergencyBlocked();
  ["devEmergencySpawnBtn", "devEmergencyClearBtn", "devEmergencyLvBtn",
   "devEmergencyBonusBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.disabled = blocked;
  });
  var bonusBtn = document.getElementById("devEmergencyBonusBtn");
  if (bonusBtn) {
    bonusBtn.textContent = ctx.ui.emergencyDevSpareBonusLabel();
    bonusBtn.classList.toggle("on",
      !!ctx.state.emergencyDevSpareBonusMode);
    bonusBtn.setAttribute("aria-pressed",
      ctx.state.emergencyDevSpareBonusMode ? "true" : "false");
  }
  var status = document.getElementById("devEmergencyStatus");
  if (!status) return;
  var em = ctx.ui.effectiveEmergency();
  var real = ctx.save.saveData.emergency || {};
  status.textContent = blocked
    ? "バトル／古龍の塔ラン／リザルト／紙芝居／PV中は操作できません。ホーム等へ戻ってから確認してください"
    : "表示中：" + (em.active
        ? D.EMERGENCY_BOSS.name + " Lv" + em.lv + "・リレー残り" +
          em.relayLeft + "回"
        : "緊急ミッションなし") +
      (ctx.state.emergencyDevOverride ? "（検証オーバーライド）" : "") +
      "／余剰ボーナス" + ctx.ui.emergencyDevSpareBonusLabel() +
      "\n本セーブ実状態：active=" + !!real.active + "・Lv" + real.lv +
      "・天井" + real.ceilingCount + "・初回発生済み=" +
      !!real.firstSpawnDone + "（検証操作では書き換わりません）";
};
ctx.ui.devEmergencyForceSpawn = function devEmergencyForceSpawn() {
  if (ctx.ui.devEmergencyBlocked()) return;
  var over = ctx.ui.ensureEmergencyDevOverride();
  over.active = true;
  over.bossId = D.EMERGENCY_BOSS.id;
  over.element = D.EMERGENCY_BOSS.element;
  over.relayLeft = D.EMERGENCY_BOSS.relayTotal;
  over.pendingNotice = false;
  ctx.ui.renderHome();
  ctx.ui.syncMenuState();
};
ctx.ui.devEmergencyForceClear = function devEmergencyForceClear() {
  if (ctx.ui.devEmergencyBlocked()) return;
  ctx.state.emergencyDevOverride = null;
  ctx.state.emergencyReconcileNotice = 0;
  ctx.ui.renderHome();
  ctx.ui.syncMenuState();
};
ctx.ui.devEmergencyCycleLv = function devEmergencyCycleLv() {
  if (ctx.ui.devEmergencyBlocked()) return;
  var over = ctx.ui.ensureEmergencyDevOverride();
  over.active = true;
  var levels = [1, 5, 10];
  var idx = levels.indexOf(over.lv);
  over.lv = levels[(idx + 1) % levels.length];
  /* Lv切替は新規発生として扱い、結果反映後の残0回を持ち越さない */
  over.relayLeft = D.EMERGENCY_BOSS.relayTotal;
  over.pendingNotice = false;
  ctx.ui.renderHome();
  ctx.ui.syncMenuState();
};
/* 検証タブ 非破壊通し確認①（Ver.-116）：本番 saveData／emergencyIntroDone／
   localStorage へ1バイトも書かず、メモリ上オーバーライドのみで
   「暗転＋黄色EMERGENCY＋角笛 → 紙芝居4枚 → スポットライト5手」を通し再生 */
ctx.ui.devReplayEmergencyFullFlow = function devReplayEmergencyFullFlow() {
  if (ctx.ui.devReplayBlocked()) return;
  if (typeof ctx.ui.cancelPtmTutorial === "function") ctx.ui.cancelPtmTutorial();
  ctx.ui.cancelEmTutorial();
  ctx.ui.suspendPostGachaGuide();
  var over = ctx.ui.ensureEmergencyDevOverride();
  over.active = true;
  over.bossId = D.EMERGENCY_BOSS.id;
  over.element = D.EMERGENCY_BOSS.element;
  over.lv = 1;
  over.relayLeft = D.EMERGENCY_BOSS.relayTotal;
  over.pendingNotice = true;
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal();
  ctx.ui.showHomeScreen(false, { skipStoryHooks: true });
  ctx.ui.renderHome();
  ctx.ui.playEmergencySpawnWarningFx(function () {
    over.pendingNotice = false;
    ctx.state.prologue = { kind: "emergencyIntro", step: 0, replay: true,
      chainSpotlight: true, lines: ctx.ui.EMERGENCY_INTRO_LINES };
    ctx.ui.setBottomNav(false);
    ctx.state.overlayScreenOpen = true;
    ctx.ui.renderPrologue();
    ctx.battle.syncBattleLoop();
  });
};
/* 検証タブ 非破壊通し確認②（Ver.-116）：本番セーブ非破壊のまま、
   「暗転＋黄色EMERGENCY＋角笛 → 2回目以降通知モーダル＆ホームバナー」を確認 */
ctx.ui.devReplayEmergencyRepeatFlow = function devReplayEmergencyRepeatFlow() {
  if (ctx.ui.devReplayBlocked()) return;
  if (typeof ctx.ui.cancelPtmTutorial === "function") ctx.ui.cancelPtmTutorial();
  ctx.ui.cancelEmTutorial();
  ctx.ui.suspendPostGachaGuide();
  var over = ctx.ui.ensureEmergencyDevOverride();
  over.active = true;
  over.bossId = D.EMERGENCY_BOSS.id;
  over.element = D.EMERGENCY_BOSS.element;
  over.lv = over.lv || 1;
  over.relayLeft = D.EMERGENCY_BOSS.relayTotal;
  over.pendingNotice = true;
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal();
  ctx.ui.showHomeScreen(false, { skipStoryHooks: true });
  ctx.ui.renderHome();
  ctx.ui.playEmergencySpawnWarningFx(function () {
    ctx.ui.showEmergencyNoticeModal(over, true);
  });
};
/* 検証配属を実効貸出数（ボーナス込み）で空枠化する。隊内重複は
   usage 非加算、前隊優先で後ろの隊から空枠化する（メモリのみ） */
ctx.ui.normalizeEmergencyAssignmentsEffective =
function normalizeEmergencyAssignmentsEffective(assignments) {
  var usage = {};
  return [0, 1, 2].map(function (ti) {
    var rawTeam = Array.isArray(assignments && assignments[ti])
      ? assignments[ti] : [];
    var seen = {};
    return [0, 1, 2, 3, 4].map(function (si) {
      var id = rawTeam[si];
      if (typeof id !== "string" || !ctx.save.MONSTERS[id]) return null;
      if (seen[id]) return null; // 隊内重複：usage 非加算
      seen[id] = true;
      usage[id] = (usage[id] || 0) + 1;
      if (usage[id] > ctx.ui.emergencyEffectiveSpare(id)) return null;
      return id;
    });
  });
};
ctx.ui.devEmergencyToggleBonus = function devEmergencyToggleBonus() {
  if (ctx.ui.devEmergencyBlocked()) return;
  /* OFF → Nのみ+3 → 全種+3 → OFF の3状態サイクル（メモリのみ。
     実 inventory.count・本セーブへは一切書かない） */
  ctx.state.emergencyDevSpareBonusMode =
    ((ctx.state.emergencyDevSpareBonusMode || 0) + 1) % 3;
  if (ctx.state.emergencyDevOverride) {
    /* 状態を下げて貸出超過になった検証配属だけ空枠化する */
    var over = ctx.state.emergencyDevOverride;
    over.assignments =
      ctx.ui.normalizeEmergencyAssignmentsEffective(over.assignments);
  }
  ctx.ui.syncMenuState();
};

/* ===== 翠龍貨ウォレット・専用交換所（Ver.1.2 Phase 2C） =====
   通常はトップレベルセーブ、検証中はメモリ上の
   emergencyDevWallet のみを更新する。検証ウォレットは実セーブの
   現在値から複製して開始し、翠龍貨・初回龍玉受取・在庫・
   モンスター所持数・引換券・龍玉のどれも本番へ書き戻さない。
   devRestore／非検証時の残留掃除で破棄する（5.32/5.34） */
ctx.state.emergencyDevWallet = null;
ctx.state.emergencyShopDevMode = false;
ctx.ui.emergencyShopItem = function emergencyShopItem(id) {
  var found = null;
  (D.EMERGENCY_SHOP || []).forEach(function (item) {
    if (item.id === id) found = item;
  });
  return found;
};
ctx.ui.normalizeEmergencyWallet =
function normalizeEmergencyWallet(wallet) {
  var out = (wallet && typeof wallet === "object") ? wallet : {};
  ctx.save.normalizeEmergencyRewardFields(out);
  ["rainbowCoins", "gachaTickets"].forEach(function (key) {
    var n = Number(out[key]);
    out[key] = isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  });
  if (!out.inventoryCounts ||
      typeof out.inventoryCounts !== "object") {
    out.inventoryCounts = {};
  }
  (D.EMERGENCY_SHOP || []).forEach(function (item) {
    if (item.kind !== "monster") return;
    var n = Math.floor(Number(out.inventoryCounts[item.id]));
    out.inventoryCounts[item.id] =
      isFinite(n) ? Math.max(0, n) : 0;
  });
  return out;
};
ctx.ui.ensureEmergencyDevWallet =
function ensureEmergencyDevWallet() {
  if (ctx.state.emergencyDevWallet) {
    return ctx.ui.normalizeEmergencyWallet(
      ctx.state.emergencyDevWallet);
  }
  var sd = ctx.save.saveData || {};
  ctx.save.normalizeEmergencyRewardFields(sd);
  ctx.save.normalizeRainbowFields();
  var wallet = {
    emergencyCoins: sd.emergencyCoins,
    emergencyRainbowClaimedLvs:
      sd.emergencyRainbowClaimedLvs.slice(),
    emergencyShopStock: JSON.parse(JSON.stringify(
      sd.emergencyShopStock || {})),
    rainbowCoins: sd.rainbowCoins,
    gachaTickets: sd.gachaTickets,
    inventoryCounts: {}
  };
  (D.EMERGENCY_SHOP || []).forEach(function (item) {
    if (item.kind === "monster") {
      wallet.inventoryCounts[item.id] =
        ctx.save.realOwnedCount(item.id);
    }
  });
  ctx.state.emergencyDevWallet =
    ctx.ui.normalizeEmergencyWallet(wallet);
  return ctx.state.emergencyDevWallet;
};
ctx.ui.emergencyWalletDevMode = function emergencyWalletDevMode() {
  return !!ctx.state.emergencyShopDevMode ||
    ctx.ui.emergencyDevActive();
};
ctx.ui.effectiveEmergencyWallet =
function effectiveEmergencyWallet(forceDev) {
  if (forceDev || ctx.ui.emergencyWalletDevMode()) {
    return ctx.ui.ensureEmergencyDevWallet();
  }
  var sd = ctx.save.saveData;
  ctx.save.normalizeEmergencyRewardFields(sd);
  ctx.save.normalizeRainbowFields();
  return sd;
};
ctx.ui.emergencyShopOwnedCount =
function emergencyShopOwnedCount(item, wallet, dev) {
  if (!item) return 0;
  if (item.kind === "ticket") return wallet.gachaTickets || 0;
  return dev
    ? ((wallet.inventoryCounts || {})[item.id] || 0)
    : ctx.save.realOwnedCount(item.id);
};
/* 交換処理：翠龍貨不足・上限到達では何も変更しない。
   モンスターはcount加算（未所持は新規加入）、引換券は
   gachaTickets加算。検証時はウォレット内だけで完結する */
ctx.ui.exchangeEmergencyShopItem =
function exchangeEmergencyShopItem(id) {
  var item = ctx.ui.emergencyShopItem(id);
  if (!item) return { ok: false, error: "交換対象が見つかりません" };
  var dev = ctx.ui.emergencyWalletDevMode();
  var wallet = ctx.ui.effectiveEmergencyWallet(dev);
  if (dev) ctx.ui.normalizeEmergencyWallet(wallet);
  var bought = wallet.emergencyShopStock[item.id] || 0;
  if (typeof item.limit === "number" && bought >= item.limit) {
    return { ok: false, error: "交換上限に達しています",
             item: item, bought: bought, remaining: 0,
             balance: wallet.emergencyCoins };
  }
  if (wallet.emergencyCoins < item.price) {
    return { ok: false, error: "翠龍貨が足りません",
             item: item, bought: bought,
             remaining: typeof item.limit === "number"
               ? item.limit - bought : null,
             balance: wallet.emergencyCoins };
  }
  wallet.emergencyCoins -= item.price;
  wallet.emergencyShopStock[item.id] = bought + 1;
  var ownedAfter = 0;
  if (item.kind === "ticket") {
    wallet.gachaTickets = (wallet.gachaTickets || 0) + 1;
    ownedAfter = wallet.gachaTickets;
  } else if (dev) {
    wallet.inventoryCounts[item.id] =
      (wallet.inventoryCounts[item.id] || 0) + 1;
    ownedAfter = wallet.inventoryCounts[item.id];
  } else {
    var inv = ctx.save.saveData.inventory;
    if (!inv[item.id] || !inv[item.id].owned) {
      inv[item.id] = { owned: true, count: 1, level: 1, exp: 0 };
    } else {
      inv[item.id].count =
        ctx.save.normalizeOwnedCount(inv[item.id]) + 1;
    }
    ownedAfter = inv[item.id].count;
  }
  if (dev) ctx.ui.normalizeEmergencyWallet(wallet);
  else ctx.save.persistSave();
  return { ok: true, item: item, bought: bought + 1,
           remaining: typeof item.limit === "number"
             ? item.limit - bought - 1 : null,
           balance: wallet.emergencyCoins,
           ownedAfter: ownedAfter, dev: dev };
};
ctx.ui.emeraldCoinHtml = function emeraldCoinHtml() {
  return '<span class="em-emerald-coin" aria-hidden="true"><i></i></span>';
};
ctx.ui.renderEmergencyShop = function renderEmergencyShop(statusText) {
  var root = document.getElementById("emergencyShop");
  if (!root) return;
  var dev = ctx.ui.emergencyWalletDevMode();
  var wallet = ctx.ui.effectiveEmergencyWallet(dev);
  document.getElementById("emergencyShopCoins").textContent =
    ctx.battle.fmtNum(wallet.emergencyCoins);
  var status = document.getElementById("emergencyShopStatus");
  if (status) {
    status.textContent = statusText ||
      (dev ? "検証ウォレットで交換中（本番セーブには反映されません）"
           : "翠龍貨は紅蓮の古龍を討伐すると獲得できます");
  }
  var groups = [
    { key: "SSR", title: "SSRモンスター" },
    { key: "SR", title: "SRモンスター" },
    { key: "R", title: "Rモンスター" },
    { key: "ticket", title: "引換券" }
  ];
  document.getElementById("emergencyShopList").innerHTML =
    groups.map(function (group) {
      var items = (D.EMERGENCY_SHOP || []).filter(function (item) {
        if (group.key === "ticket") return item.kind === "ticket";
        var mon = ctx.save.MONSTERS[item.id];
        return item.kind === "monster" && mon &&
          mon.rarity === group.key;
      });
      if (!items.length) return "";
      return '<section class="em-shop-group"><h3>' + group.title +
        '</h3><div class="em-shop-grid">' +
        items.map(function (item) {
          var bought = wallet.emergencyShopStock[item.id] || 0;
          var remaining = typeof item.limit === "number"
            ? Math.max(0, item.limit - bought) : null;
          var soldOut = remaining === 0;
          var afford = wallet.emergencyCoins >= item.price;
          var owned = ctx.ui.emergencyShopOwnedCount(
            item, wallet, dev);
          var visual, name, meta;
          if (item.kind === "ticket") {
            visual = '<span class="em-shop-ticket" aria-hidden="true">' +
              '<i>券</i></span>';
            name = "ガチャ引換券";
            meta = "龍玉ガチャ交換所で使用";
          } else {
            var mon = ctx.save.MONSTERS[item.id];
            var info = ctx.save.ELEMENT_INFO[mon.element] || {};
            visual = ctx.ui.monCardHtml(mon,
              ctx.ui.monCompactFootHtml(mon), true);
            name = mon.name;
            meta = ctx.save.rarityLabel(mon) + "・" +
              (info.label || "") + "属性";
          }
          var limitText = remaining === null
            ? "交換上限なし"
            : soldOut ? "交換上限に到達"
            : "残り" + remaining + "回交換可能";
          var buttonText = soldOut ? "上限到達"
            : afford ? "交換する" : "翠龍貨不足";
          return '<article class="em-shop-item' +
            (soldOut ? " sold-out" : "") + '">' +
            '<div class="em-shop-visual">' + visual + '</div>' +
            '<div class="em-shop-name">' +
              ctx.ui.escapeHtmlText(name) + '</div>' +
            '<div class="em-shop-meta">' +
              ctx.ui.escapeHtmlText(meta) + '</div>' +
            '<div class="em-shop-owned">所持 ' +
              ctx.battle.fmtNum(owned) +
              (item.kind === "ticket" ? "枚" : "体") + '</div>' +
            '<div class="em-shop-limit">' + limitText + '</div>' +
            '<button type="button" class="em-shop-buy" ' +
              'data-emergency-shop-item="' + item.id + '"' +
              (soldOut || !afford ? " disabled" : "") +
              ' aria-label="' + ctx.ui.escapeHtmlText(name) +
              'を翠龍貨' + item.price + '枚で交換">' +
              ctx.ui.emeraldCoinHtml() + '<span>' +
              ctx.battle.fmtNum(item.price) + '</span>' +
              '<small>' + buttonText + '</small></button>' +
            '</article>';
        }).join("") + '</div></section>';
    }).join("");
};
ctx.ui.openEmergencyShop = function openEmergencyShop(devMode) {
  ctx.state.emergencyShopDevMode = !!devMode ||
    ctx.ui.emergencyDevActive();
  var root = document.getElementById("emergencyShop");
  if (!root) return false;
  ctx.ui.renderEmergencyShop();
  root.hidden = false;
  document.getElementById("emergencyShopScroll").scrollTop = 0;
  return true;
};
ctx.ui.closeEmergencyShop = function closeEmergencyShop() {
  var root = document.getElementById("emergencyShop");
  if (root) root.hidden = true;
  ctx.state.emergencyShopDevMode = false;
};
ctx.ui.syncDevShop = function syncDevShop() {
  var blocked = ctx.ui.devRaidBlocked();
  ["devShopGrant100Btn", "devShopGrant1000Btn",
   "devShopResetClaimedBtn", "devShopOpenBtn",
   "devShopResetStockBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.disabled = blocked;
  });
  var status = document.getElementById("devShopStatus");
  if (!status) return;
  if (blocked) {
    status.textContent =
      "バトル／古龍の塔ラン／リザルト／紙芝居／PV中は操作できません";
    return;
  }
  var wallet = ctx.state.emergencyDevWallet;
  status.textContent = wallet
    ? "検証ウォレット：翠龍貨" +
      ctx.battle.fmtNum(wallet.emergencyCoins) +
      "／初回龍玉受取済みLv[" +
      wallet.emergencyRainbowClaimedLvs.join(",") +
      "]／在庫" + JSON.stringify(wallet.emergencyShopStock) +
      "（本番セーブ不書込・devRestoreで破棄）"
    : "未作成（付与・交換所オープン・リセットで検証ウォレットを作成。本番セーブ不書込）";
};
ctx.ui.devShopGrant = function devShopGrant(amount) {
  if (ctx.ui.devRaidBlocked()) return;
  var wallet = ctx.ui.ensureEmergencyDevWallet();
  wallet.emergencyCoins += Math.max(0, Math.floor(amount) || 0);
  ctx.ui.normalizeEmergencyWallet(wallet);
  ctx.ui.syncMenuState();
};
ctx.ui.devShopResetClaimed = function devShopResetClaimed() {
  if (ctx.ui.devRaidBlocked()) return;
  ctx.ui.ensureEmergencyDevWallet().emergencyRainbowClaimedLvs = [];
  ctx.ui.syncMenuState();
};
ctx.ui.devShopResetStock = function devShopResetStock() {
  if (ctx.ui.devRaidBlocked()) return;
  ctx.ui.ensureEmergencyDevWallet().emergencyShopStock = {};
  ctx.ui.syncMenuState();
};

/* ===== 緊急ミッション本戦（Ver.1.2 Phase 2B） =====
   出撃・結果反映・専用リザルト・検証タブ Phase 2B フック。
   検証フックはすべてメモリ上のみ（devRestore で破棄）で、
   バトル／塔／リザルト／紙芝居／PV中は disabled。
   検証中に出撃した場合は emergencyDevOverride 側のみ更新し、
   本番セーブ・所持コイン・進捗へ一切書き込まない（5.32） */
ctx.state.emergencyDevRaid = {
  hpMult: 1, timeSec: 120, skipVanguard: false, allyMult: 1
};
ctx.state.emergencyResultPreview = false;
ctx.ui.devRaidBlocked = function devRaidBlocked() {
  return ctx.ui.devEmergencyBlocked();
};
ctx.ui.syncDevRaid = function syncDevRaid() {
  if (typeof ctx.ui.syncDevShop === "function") ctx.ui.syncDevShop();
  var hooks = ctx.state.emergencyDevRaid;
  var blocked = ctx.ui.devRaidBlocked();
  var hpBtn = document.getElementById("devRaidHpBtn");
  if (hpBtn) {
    hpBtn.disabled = blocked;
    hpBtn.textContent = "×" + hooks.hpMult;
    hpBtn.classList.toggle("on", hooks.hpMult !== 1);
    hpBtn.setAttribute("aria-pressed",
      hooks.hpMult !== 1 ? "true" : "false");
  }
  var timeBtn = document.getElementById("devRaidTimeBtn");
  if (timeBtn) {
    timeBtn.disabled = blocked;
    timeBtn.textContent = hooks.timeSec + "秒";
    timeBtn.classList.toggle("on", hooks.timeSec !== 120);
    timeBtn.setAttribute("aria-pressed",
      hooks.timeSec !== 120 ? "true" : "false");
  }
  var skipBtn = document.getElementById("devRaidSkipBtn");
  if (skipBtn) {
    skipBtn.disabled = blocked;
    skipBtn.textContent = hooks.skipVanguard ? "ON" : "OFF";
    skipBtn.classList.toggle("on", !!hooks.skipVanguard);
    skipBtn.setAttribute("aria-pressed",
      hooks.skipVanguard ? "true" : "false");
  }
  var allyBtn = document.getElementById("devRaidAllyBtn");
  if (allyBtn) {
    allyBtn.disabled = blocked;
    allyBtn.textContent = "×" + hooks.allyMult;
    allyBtn.classList.toggle("on", hooks.allyMult !== 1);
    allyBtn.setAttribute("aria-pressed",
      hooks.allyMult !== 1 ? "true" : "false");
  }
  ["devRaidResultWinBtn", "devRaidResultLoseBtn"].forEach(function (id) {
    var b = document.getElementById(id);
    if (b) b.disabled = blocked;
  });
  var status = document.getElementById("devRaidStatus");
  if (status) {
    status.textContent = blocked
      ? "バトル／古龍の塔ラン／リザルト／紙芝居／PV中は操作できません"
      : "HP×" + hooks.hpMult + "／決戦" + hooks.timeSec + "秒／前哨" +
        (hooks.skipVanguard ? "スキップ" : "通常") + "／前哨倍率×" +
        hooks.allyMult +
        "（作戦画面「出撃！」へ反映。メモリのみ・本セーブ不書込）";
  }
};
/* 演出素材の事前 decode（5.25）：作戦画面オープン時に
   黄金ドラゴン・着弾PNG・戦角笛se15を先行取得する */
ctx.ui.preloadEmergencyRaidAssets =
function preloadEmergencyRaidAssets() {
  if (typeof ctx.battle.preloadBossWarning === "function") {
    ctx.battle.preloadBossWarning();
  }
  if (typeof ctx.battle.pvLoadRaidImages === "function") {
    ctx.battle.pvLoadRaidImages();
  }
  if (typeof ctx.audio.loadSample === "function") {
    ctx.audio.loadSample("se15");
  }
  var srcs = ["assets/ui/boss_warning_gold.webp",
    "assets/monsters/fx_raid_claw.png",
    "assets/monsters/fx_raid_bite.png"];
  /* 総動員リレー突撃用：配属最大15体の battleSprite＋相棒顔を
     作戦画面オープン時に事前 decode（5.25・追加画像ゼロ） */
  var em = ctx.ui.effectiveEmergency();
  (em.assignments || []).forEach(function (team) {
    (team || []).forEach(function (id) {
      var mon = id ? ctx.save.MONSTERS[id] : null;
      if (mon && mon.battleSprite) srcs.push(mon.battleSprite);
    });
  });
  ctx.ui.effectiveAllyProfiles().forEach(function (prof) {
    if (prof.faceImage) srcs.push(prof.faceImage);
  });
  srcs.filter(function (src, i) {
    return srcs.indexOf(src) === i;
  }).forEach(function (src) {
    var img = new Image();
    img.src = src;
    if (img.decode) img.decode().catch(function () {});
  });
};
/* 出撃！：直前 reconcile 済み配属で本戦リレーへ接続する。
   暗転・黄色EMERGENCY!!・se15・clear BGM事前アンロックは
   タップ同一タスク内で開始し（5.21/5.22）、通常敵・ROUND 1
   が1フレームも描画されないようにする。本戦中はスリープ
   保存を行わず、再読込時は active 維持で再挑戦できる */
ctx.ui.startEmergencySortie = function startEmergencySortie() {
  ctx.ui.reconcileEmergencyAssignments(); // 出撃直前の整合
  var dev = ctx.ui.emergencyDevActive();
  var em = dev ? ctx.ui.ensureEmergencyDevOverride()
               : ctx.ui.effectiveEmergency();
  if (!em || !em.active) return false;
  if (ctx.battle.raidActive() || ctx.state.screen === "battle") {
    return false;
  }
  var profiles = ctx.ui.effectiveAllyProfiles();
  var hooks = D.ENABLE_DEV_TAB ? ctx.state.emergencyDevRaid
    : { hpMult: 1, timeSec: 120, skipVanguard: false, allyMult: 1 };
  var session = {
    lv: em.lv,
    assignments: em.assignments.map(function (team) {
      return team.slice(0, 5);
    }),
    teamNames: profiles.map(function (p) { return p.teamName; }),
    targets: ctx.ui.emergencyTargets(em),
    teamProfiles: profiles.map(function (prof) {
      var faceMonId = prof.iconId || prof.leaderId;
      var faceMon = faceMonId ? ctx.save.MONSTERS[faceMonId] : null;
      return {
        faceImage: prof.faceImage, facePos: prof.facePos,
        faceScale: prof.faceScale,
        faceColor: faceMon
          ? (ctx.save.ELEMENT_INFO[faceMon.element] || {}).color
          : "#ffca28",
        speech: prof.id === "colette" ? "行くわよ☆ 全隊、突撃！"
          : prof.id === "ares" ? "俺たちに任せろ！"
          : "援護するよ、突っ込めー！"
      };
    }),
    hpMult: hooks.hpMult, timeSec: hooks.timeSec,
    skipVanguard: !!hooks.skipVanguard, allyMult: hooks.allyMult,
    dev: dev, phase: "intro", remain: hooks.timeSec,
    deferOpening: true, openingDone: false,
    vanguardApplied: [false, false, false], vanguardResults: [],
    contributions: [0, 0, 0, 0], pendingGaugeBonus: [],
    brokenArms: [], bodyHpBonusGranted: [false, false, false],
    clearCollectionBlocked: false, clearPusherHoldSec: 0,
    rewardBase: 0, rewardPart: 0, rewardTotal: 0,
    rewardBrokenArms: 0, rewardSpawned: 0,
    rewardVisualTotal: 0, rewardVisualSpawned: 0,
    rewardVisualCollected: 0, rewardVisualLost: 0,
    rewardAbsorbed: 0, rewardAbsorbedDone: false,
    firstRainbow: false, emergencyCoinsAfter: null,
    resultApplied: false, finished: false, result: null,
    coinsGained: 0, lvBefore: em.lv, lvAfter: em.lv, stats: null
  };
  ctx.state.emergencyRaid = session;
  ctx.state.emergencyRaidPending = true;
  ctx.battle.clearActiveBuffsAndSkillTimers({
    clearStock: true, resetPusherBlend: true
  });
  if (ctx.state.toastEl) ctx.state.toastEl.classList.remove("show");
  ctx.state.emergencyResultPreview = false;
  ctx.ui.cleanupAllInputs(); // バトル中は入力欄を残さない（5.18）
  ctx.audio.ensureAudio(true);
  ctx.ui.preloadEmergencyRaidAssets();
  if (typeof ctx.audio.unlockClearBgm === "function") {
    ctx.audio.unlockClearBgm(); // 遅延clear BGM事前アンロック（5.21）
  }
  if (typeof ctx.state.ptmRun !== "undefined" && ctx.state.ptmRun) {
    ctx.state.ptmRun = null;
    document.body.classList.remove("ptm-battle", "ptm-hurry");
    if (typeof ctx.ptm.ptmHideScreens === "function") {
      ctx.ptm.ptmHideScreens();
    }
  }
  ctx.battle.clearSleepSave(); // 新規バトル開始で古いスリープは消去
  ctx.ui.cancelResultOpening();
  /* 盤面はエリア1中級相当（初期BOX中央1個・ギミックなし）を
     土台にし、敵だけ大ボス3部位へ差し替える */
  var baseIdx = 0;
  ctx.save.MISSIONS.forEach(function (m, i) {
    if (m.difficulty === "middle") baseIdx = i;
  });
  ctx.state.currentMissionIndex = baseIdx;
  ctx.state.selectedArea = 1;
  ctx.state.screen = "battle";
  ctx.state.resultCounted = false;
  ctx.state.battleStartAt = 0;
  ctx.state.clearTimeMs = 0;
  ctx.state.clearTimeFrozen = false;
  document.getElementById("emergencyScreen").hidden = true;
  document.getElementById("emergencyPicker").hidden = true;
  document.getElementById("allyCustomPanel").hidden = true;
  document.getElementById("emergencyNoticeModal").hidden = true;
  document.getElementById("emergencyResult").hidden = true;
  ctx.ui.closeEmergencyShop();
  document.getElementById("homeScreen").classList.remove("show");
  document.getElementById("missionScreen").classList.remove("show");
  document.getElementById("resultScreen").classList.remove("show");
  ctx.ui.closePartyGachaScreens();
  ctx.ui.setBottomNav(false);
  ctx.battle.hideBattleBanner();
  ctx.battle.resetBattle(); // initWave末尾で暗転裏の大ボス化
  ctx.ui.resetCounters();
  /* 同一タスク内 0ms 同期暗転＋黄色EMERGENCY!!＋戦角笛（5.22）。
     resetBattle の暗転掃除を通過した直後のため、通常敵は
     1フレームも描画されない */
  var fd = document.getElementById("finishDark");
  if (fd) fd.classList.add("pv-instant", "show");
  ctx.audio.fadeOutBgm(200);
  ctx.audio.warHornSound(); // se_15 古の戦角笛
  var warn = document.getElementById("warnFx");
  if (warn) warn.classList.add("emergency-yellow");
  ctx.battle.showWarningFx();
  ctx.ui.prefetchPartyCutinImages();
  /* deferOpening（-105）：暗転〜前哨中は空盤面＆投入ロック。
     開幕コインはFIGHT!!同時 startOpeningSetup で降らせる */
  ctx.battle.clearEmergencyBoardForDefer();
  ctx.battle.emergencyRaidIntroSequence();
  ctx.battle.updateHud();
  ctx.battle.syncRaidTimer();
  ctx.battle.syncBattleLoop();
  return true;
};
/* 結果反映（1回限り）：勝利 active=false・lv=min(99,lv+1)、
   失敗 active=false・lv据え置き。回収した銀コインは通常通り
   所持へ加算する。検証中はオーバーライドのみ（5.32） */
ctx.ui.applyEmergencyRaidResult =
function applyEmergencyRaidResult(session, result) {
  if (!session || session.resultApplied) return false;
  session.resultApplied = true;
  session.lvBefore = session.lv;
  session.lvAfter = result === "win"
    ? Math.min(99, session.lv + 1) : session.lv;
  var coins = Math.max(0, Math.floor(ctx.state.fallenCount) || 0);
  var dev = !!(session.dev || ctx.ui.emergencyDevActive());
  var wallet = ctx.ui.effectiveEmergencyWallet(dev);
  if (dev) ctx.ui.normalizeEmergencyWallet(wallet);
  session.firstRainbow = false;
  if (result === "win") {
    /* 翠龍貨総数はfinishRaidで先に確定済み。視覚落下の回収
       成否にかかわらず、ここで1回だけ全額を加算する */
    wallet.emergencyCoins += Math.max(0,
      Math.floor(session.rewardTotal) || 0);
    var R = D.EMERGENCY_RAID || {};
    var maxLv = R.firstClearRainbowMaxLv || 10;
    if (session.lv >= 1 && session.lv <= maxLv &&
        wallet.emergencyRainbowClaimedLvs.indexOf(session.lv) < 0) {
      wallet.emergencyRainbowClaimedLvs.push(session.lv);
      wallet.emergencyRainbowClaimedLvs.sort(function (a, b) {
        return a - b;
      });
      wallet.rainbowCoins = (wallet.rainbowCoins || 0) +
        (R.firstClearRainbow || 300);
      session.firstRainbow = true;
    }
  }
  if (dev) ctx.ui.normalizeEmergencyWallet(wallet);
  else ctx.save.normalizeEmergencyRewardFields(wallet);
  session.emergencyCoinsAfter = wallet.emergencyCoins;
  if (dev) {
    session.coinsGained = 0; // 本番銀コイン不書込
    var over = ctx.ui.ensureEmergencyDevOverride();
    over.active = false;
    over.lv = session.lvAfter;
    over.relayLeft = 0;
    over.pendingNotice = false;
    return true;
  }
  session.coinsGained = coins;
  var em = ctx.save.saveData.emergency;
  em.active = false;
  em.lv = session.lvAfter;
  em.relayLeft = 0;
  em.pendingNotice = false;
  if (ctx.save.profile) ctx.save.profile.coins += coins;
  ctx.save.persistSave();
  return true;
};
/* 専用リザルト描画：4隊貢献ダメージ＆％横棒グラフ＋
   次Lv予告／同Lvリベンジ案内＋Phase 2C報酬予約枠 */
ctx.ui.showEmergencyResult = function showEmergencyResult(session, result) {
  var win = result === "win";
  var names = session.teamNames.concat(["あなた"]);
  var total = session.contributions.reduce(function (a, b) {
    return a + b;
  }, 0);
  var maxVal = Math.max(1, Math.max.apply(null, session.contributions));
  document.getElementById("emergencyResultTag").textContent =
    win ? "EMERGENCY CLEAR!" : "EMERGENCY MISSION";
  document.getElementById("emergencyResultTag")
    .classList.toggle("lose", !win);
  document.getElementById("emergencyResultTitle").textContent =
    win ? "討伐成功！" : "討伐失敗…";
  document.getElementById("emergencyResultSub").textContent =
    "紅蓮の古龍 Lv" + session.lvBefore + " ／ 4隊リレー" +
    (session.coinsGained > 0
      ? "／回収銀コイン +" + ctx.battle.fmtNum(session.coinsGained) + "枚"
      : "");
  document.getElementById("emergencyResultGraph").innerHTML =
    names.map(function (name, i) {
      var val = session.contributions[i] || 0;
      var pct = total > 0 ? Math.round(val / total * 100) : 0;
      return '<div class="em-result-row' + (i === 3 ? " you" : "") +
        '"><span class="em-result-name">' +
        ctx.ui.escapeHtmlText(name) + '</span>' +
        '<span class="em-result-bar"><i style="width:' +
        Math.round(val / maxVal * 100) + '%"></i></span>' +
        '<span class="em-result-val">' + ctx.battle.fmtNum(val) +
        '（' + pct + '%）</span></div>';
    }).join("");
  document.getElementById("emergencyResultNote").textContent = win
    ? (session.lvBefore >= 99
        ? "最高Lv99の古龍を討伐！ 次回もLv99で現れます。"
        : "次回は Lv" + session.lvAfter +
          " の紅蓮の古龍が現れます。仲間3隊の編成を整えて備えましょう。")
    : "次回再発生時は同Lv" + session.lvAfter +
      "・HP満タンでリベンジできます。仲間3隊の配属や主人公編成を見直してみましょう。";
  var rewardEl = document.getElementById("emergencyResultReward");
  if (win) {
    var coinsAfter = typeof session.emergencyCoinsAfter === "number"
      ? session.emergencyCoinsAfter
      : ctx.ui.effectiveEmergencyWallet(
          !!(session.dev || ctx.state.emergencyResultPreview))
          .emergencyCoins;
    rewardEl.innerHTML =
      '<div class="em-reward-main">' + ctx.ui.emeraldCoinHtml() +
      '<span>翠龍貨 <b>+' +
      ctx.battle.fmtNum(session.rewardTotal || 0) + '</b></span></div>' +
      '<div class="em-reward-detail">内訳：討伐 ' +
      ctx.battle.fmtNum(session.rewardBase || 0) +
      '＋部位破壊 ' + ctx.battle.fmtNum(session.rewardPart || 0) +
      '（' + (session.rewardBrokenArms || 0) + '部位）</div>' +
      '<div class="em-reward-detail">所持翠龍貨 ' +
      ctx.battle.fmtNum(coinsAfter) + '枚</div>' +
      (session.firstRainbow
        ? '<div class="em-reward-rainbow">初回討伐ボーナス：龍玉 ×300</div>'
        : "");
  } else {
    rewardEl.innerHTML =
      '<div class="em-reward-main">' + ctx.ui.emeraldCoinHtml() +
      '<span>翠龍貨 <b>+0</b></span></div>' +
      '<div class="em-reward-detail">討伐成功で翠龍貨を獲得できます。</div>';
  }
  var root = document.getElementById("emergencyResult");
  root.hidden = false;
  document.getElementById("emergencyResultScroll").scrollTop = 0;
};
/* リザルトからホーム復帰：bgm_06（メニュー曲）へ確実復帰。
   即時再挑戦ボタンは置かない。プレビュー時は閉じるだけ */
ctx.ui.emergencyResultHome = function emergencyResultHome() {
  if (ctx.state.emergencyRaid &&
      typeof ctx.battle.absorbEmergencyReward === "function") {
    ctx.battle.absorbEmergencyReward(ctx.state.emergencyRaid);
  }
  ctx.ui.closeEmergencyShop();
  document.getElementById("emergencyResult").hidden = true;
  if (ctx.state.emergencyResultPreview) {
    ctx.state.emergencyResultPreview = false;
    ctx.ui.syncMenuState();
    return;
  }
  ctx.battle.clearAllBattleTimersForExit();
  if (ctx.phys && typeof ctx.phys.releaseClearPusherHold === "function") {
    ctx.phys.releaseClearPusherHold(true);
  }
  ctx.battle.clearRaidVisual();
  ctx.state.emergencyRaid = null;
  ctx.state.emergencyRaidPending = false;
  ctx.state.battleOver = false;
  ctx.state.waveTransition = false;
  ctx.state.isWaveTransitioning = false;
  ctx.state.warnSeqActive = false;
  ctx.ui.showHomeScreen(); // enterMenuBgm で bgm_06 へ復帰
};
/* 検証タブ：専用リザルトプレビュー（勝利／失敗・非破壊） */
ctx.ui.devRaidResultPreview = function devRaidResultPreview(win) {
  if (ctx.ui.devRaidBlocked()) return;
  var profiles = ctx.ui.effectiveAllyProfiles();
  var em = ctx.ui.effectiveEmergency();
  var session = {
    lv: em.lv, lvBefore: em.lv,
    lvAfter: win ? Math.min(99, em.lv + 1) : em.lv,
    teamNames: profiles.map(function (p) { return p.teamName; }),
    contributions: [4200, 3100, 2600, 6800],
    coinsGained: 0,
    rewardBase: win
      ? ctx.battle.emergencyReward(em.lv, 1).base : 0,
    rewardPart: win
      ? ctx.battle.emergencyReward(em.lv, 1).part : 0,
    rewardTotal: win
      ? ctx.battle.emergencyReward(em.lv, 1).total : 0,
    rewardBrokenArms: win ? 1 : 0,
    firstRainbow: !!(win && em.lv >= 1 && em.lv <= 10),
    emergencyCoinsAfter:
      ctx.ui.ensureEmergencyDevWallet().emergencyCoins +
      (win ? ctx.battle.emergencyReward(em.lv, 1).total : 0),
    dev: true
  };
  ctx.state.emergencyResultPreview = true;
  ctx.ui.showEmergencyResult(session, win ? "win" : "timeout");
};

/* 緊急ミッション系UIのイベント結線（init から1回だけ） */
ctx.ui.bindEmergencyUi = function bindEmergencyUi() {
  document.getElementById("homeEmergencyBanner")
    .addEventListener("click", function () {
      ctx.ui.openEmergencyScreen();
    });
  document.getElementById("emergencyCloseBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.closeEmergencyScreen();
    });
  document.getElementById("emergencyScreen")
    .addEventListener("pointerdown", function (e) {
      if (e.target === this) ctx.ui.closeEmergencyScreen();
    });
  document.getElementById("emergencyRecommendBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.setEmergencyAssignments(
        ctx.ui.recommendEmergencyAssignments());
      document.getElementById("emergencyPicker").hidden = true;
      ctx.state.emergencyPicker = null;
      ctx.ui.renderEmergencyScreen();
      if (typeof ctx.audio.skillSound === "function") {
        ctx.audio.skillSound();
      }
    });
  document.getElementById("emergencyClearBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.setEmergencyAssignments([0, 1, 2].map(function () {
        return [null, null, null, null, null];
      }));
      document.getElementById("emergencyPicker").hidden = true;
      ctx.state.emergencyPicker = null;
      ctx.ui.renderEmergencyScreen();
    });
  document.getElementById("emergencyPickerCloseBtn")
    .addEventListener("click", function () {
      document.getElementById("emergencyPicker").hidden = true;
      ctx.state.emergencyPicker = null;
    });
  document.getElementById("emergencyPickerEmptyBtn")
    .addEventListener("click", function () {
      var pick = ctx.state.emergencyPicker;
      if (!pick) return;
      var next = ctx.ui.effectiveEmergency().assignments
        .map(function (team) { return team.slice(); });
      next[pick.team][pick.slot] = null;
      ctx.ui.setEmergencyAssignments(next);
      document.getElementById("emergencyPicker").hidden = true;
      ctx.state.emergencyPicker = null;
      ctx.ui.renderEmergencyScreen();
    });
  document.getElementById("allyCustomCloseBtn")
    .addEventListener("click", function () {
      ctx.ui.closeAllyCustomModal();
    });
  document.getElementById("allyNameResetBtn")
    .addEventListener("click", function () {
      var draft = ctx.state.allyCustomDraft;
      if (!draft) return;
      draft.name = ctx.ui.effectiveAllyProfile(draft.id).defaultName;
      ctx.ui.renderAllyCustom();
      ctx.ui.refreshAllyCustomSource(draft.source);
    });
  document.getElementById("allyNameClearBtn")
    .addEventListener("click", function () {
      var draft = ctx.state.allyCustomDraft;
      if (!draft) return;
      draft.name = "";
      ctx.ui.renderAllyCustom();
      ctx.ui.refreshAllyCustomSource(draft.source);
    });
  document.getElementById("allyCustomSaveBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.saveAllyCustom();
    });
  document.getElementById("emergencyNoticeLaterBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.closeEmergencyNotice();
    });
  document.getElementById("emergencyNoticeGoBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.closeEmergencyNotice();
      if (ctx.state.screen !== "home") ctx.ui.showHomeScreen();
      ctx.ui.openEmergencyScreen();
    });
  document.getElementById("emergencySortieBtn")
    .addEventListener("click", function () {
      ctx.ui.startEmergencySortie();
    });
  document.getElementById("emergencyResultHomeBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.emergencyResultHome();
    });
  document.getElementById("emergencyShopOpenBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.openEmergencyShop(false);
    });
  document.getElementById("emergencyResultShopBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.openEmergencyShop(
        !!ctx.state.emergencyResultPreview);
    });
  document.getElementById("emergencyShopCloseBtn")
    .addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.closeEmergencyShop();
      ctx.ui.syncMenuState();
    });
  document.getElementById("emergencyShop")
    .addEventListener("pointerdown", function (e) {
      if (e.target === this) {
        ctx.ui.closeEmergencyShop();
        ctx.ui.syncMenuState();
      }
    });
  document.getElementById("emergencyShopList")
    .addEventListener("click", function (e) {
      var btn = e.target.closest("[data-emergency-shop-item]");
      if (!btn || btn.disabled) return;
      ctx.audio.ensureAudio(true);
      var result = ctx.ui.exchangeEmergencyShopItem(
        btn.getAttribute("data-emergency-shop-item"));
      if (result.ok) {
        var name = result.item.kind === "ticket"
          ? "ガチャ引換券"
          : ctx.save.MONSTERS[result.item.id].name;
        ctx.ui.renderEmergencyShop(name + "と交換しました" +
          (result.remaining === null
            ? ""
            : "（残り" + result.remaining + "回交換可能）"));
        if (typeof ctx.audio.skillSound === "function") {
          ctx.audio.skillSound();
        }
        ctx.ui.renderHome();
        if (!document.getElementById("emergencyScreen").hidden) {
          ctx.ui.renderEmergencyScreen();
        }
      } else {
        ctx.ui.renderEmergencyShop(result.error);
      }
      ctx.ui.syncMenuState();
    });
  [["devShopGrant100Btn", function () {
      ctx.ui.devShopGrant(100);
    }],
   ["devShopGrant1000Btn", function () {
      ctx.ui.devShopGrant(1000);
    }],
   ["devShopResetClaimedBtn", ctx.ui.devShopResetClaimed],
   ["devShopOpenBtn", function () {
      if (ctx.ui.devRaidBlocked()) return;
      ctx.ui.openEmergencyShop(true);
    }],
   ["devShopResetStockBtn", ctx.ui.devShopResetStock]
  ].forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      pair[1]();
    });
  });
  [["devRaidHpBtn", function () {
      var order = [0.1, 1, 3];
      var hooks = ctx.state.emergencyDevRaid;
      hooks.hpMult = order[(order.indexOf(hooks.hpMult) + 1) % 3];
    }],
   ["devRaidTimeBtn", function () {
      var hooks = ctx.state.emergencyDevRaid;
      hooks.timeSec = hooks.timeSec === 120 ? 10 : 120;
    }],
   ["devRaidSkipBtn", function () {
      var hooks = ctx.state.emergencyDevRaid;
      hooks.skipVanguard = !hooks.skipVanguard;
    }],
   ["devRaidAllyBtn", function () {
      var order = [0, 1, 5];
      var hooks = ctx.state.emergencyDevRaid;
      hooks.allyMult = order[(order.indexOf(hooks.allyMult) + 1) % 3];
    }]
  ].forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener("click", function () {
      if (ctx.ui.devRaidBlocked()) return;
      ctx.audio.ensureAudio(true);
      pair[1]();
      ctx.ui.syncMenuState();
    });
  });
  [["devRaidResultWinBtn", true],
   ["devRaidResultLoseBtn", false]].forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.devRaidResultPreview(pair[1]);
    });
  });
  [["devEmergencySpawnBtn", ctx.ui.devEmergencyForceSpawn],
   ["devEmergencyClearBtn", ctx.ui.devEmergencyForceClear],
   ["devEmergencyLvBtn", ctx.ui.devEmergencyCycleLv],
   ["devEmergencyBonusBtn", ctx.ui.devEmergencyToggleBonus]
  ].forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      pair[1]();
    });
  });
};

ctx.ui.init = function () {
/* ===== ホーム画面・下部固定ナビ =====
   ホーム／クエスト（ミッション選択）／編成／ガチャ／図鑑はメニュー系
   画面として下部ナビを共通表示し、メニュー曲を途切れさせない。
   バトル中・リザルト中（およびバトルから開いた編成／ガチャ）は
   ナビを隠す。PTMは未実装のため案内モーダルのみ表示する */
ctx.state.bottomNavActive = "home";
ctx.ui.bindEmergencyUi(); // 緊急ミッション Phase 2A
ctx.state.bottomNavPrevActive = "home";


/* ===== TOP画面＆ロード画面 =====
   タイトルロゴは画像（assets/title/logo_title.webp）。
   案内役名はこの定数1か所の書き換えで変更できる */
ctx.ui.GAME_TITLE = D.GAME_TITLE;

ctx.ui.GAME_SUBTITLE = D.GAME_SUBTITLE;

ctx.ui.GUIDE_NAME = D.GUIDE_NAME;

/* TIPSは現行仕様に準拠（ココガニ／オブシナイト撃破は銀コイン15枚＝
   通常10枚の1.5倍、ヴォルガドラの灼熱覚醒は上級のみ） */
ctx.ui.GUIDE_TIPS = D.GUIDE_TIPS;

(function initTitleLoadingText() {
  var name = document.getElementById("guideName");
  if (name) name.textContent = ctx.ui.GUIDE_NAME;
})();

/* ロード画面：最低1.45秒表示し、タップで即スキップ。
   opts.waitBgm（曲ID）を渡した場合は、その曲が実際に鳴り始めるまで
   ロード画面で待ち、鳴り始めてから（最低表示時間も満たして）進む。
   通信が遅くても無限待ちにならないよう上限10秒で進むフォールバック付き
   （読み込み自体は継続し、ホームで鳴り始める）。音OFF時は鳴らさない
   設定なので待たない。終了後に done() を1回だけ呼ぶ */
ctx.state.loadingTimer = null;
ctx.state.loadingDone = null;

ctx.state.loadingWaitBgm = null;
ctx.state.loadingMinUntil = 0;
ctx.state.loadingDeadline = 0;

document.getElementById("loadingScreen")
  .addEventListener("click", ctx.ui.skipLoadingScreen);

document.getElementById("loadingScreen")
  .addEventListener("keydown", function (e) {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.ui.skipLoadingScreen(); }
  });

/* TOP画面：どこをタップしても開幕SE＋メニューBGM開始→
   ロード画面を経由してホームへ（自動再生制限の解除導線）。
   ロード画面ではメニュー曲が実際に鳴り始めるまで待ち、
   鳴り始めてからホームへ遷移する（通信遅延時はロード画面で待つ） */
ctx.state.titleStarted = false;

document.getElementById("titleScreen").addEventListener("click", ctx.ui.startFromTitle);

/* 新規導入フロー結線（Ver.-48） */
document.getElementById("introNameDecideBtn").addEventListener("click", ctx.ui.submitPlayerName);
document.getElementById("introNameCloseBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.closeNameModal();
});
document.getElementById("introNameInput").addEventListener("keydown", function (e) {
  if (e.key === "Enter") { e.preventDefault(); ctx.ui.submitPlayerName(); }
});
document.getElementById("tutorialNextBtn").addEventListener("click", ctx.ui.tutorialNext);
document.getElementById("tutorialSkipBtn").addEventListener("click", ctx.ui.askTutorialSkip);
/* 無料10連後の導線：右上×でいつでも終了、クエストへ進むで編成を
   確定してクエスト案内へ（Ver.-52） */
document.getElementById("postGuideCloseBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.completePostGachaGuide();
});
document.getElementById("postGuideQuestBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  if (document.getElementById("partyScreen").classList.contains("show")) {
    ctx.ui.partySave(); // ガイド中は保存→クエスト案内へ繋がる
  } else {
    ctx.ui.showMissionScreen(null, "areas");
  }
});
document.getElementById("tutorialSkipCancelBtn").addEventListener("click", ctx.ui.cancelTutorialSkip);
document.getElementById("tutorialSkipOkBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.finishTutorial(true);
});
document.getElementById("menuNameChangeBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal();
  ctx.ui.openNameModal("rename");
});
document.getElementById("menuPtmTutorialReplayBtn").addEventListener("click", function () {
  ctx.ui.startPtmTutorialReplay(); // PTM遊び方再体験（セーブ非破壊・Ver.-54）
});
var menuEmTutBtn = document.getElementById("menuEmergencyTutorialReplayBtn");
if (menuEmTutBtn) {
  menuEmTutBtn.addEventListener("click", function () {
    ctx.ui.startEmergencyTutorialReplay();
  });
}
var emScrollEl = document.getElementById("emergencyScroll");
if (emScrollEl) {
  emScrollEl.addEventListener("scroll", function () {
    if (ctx.state.emTutorial) ctx.ui.layoutEmTutorial(false);
  }, { passive: true });
}
document.getElementById("menuTutorialReplayBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  /* 再体験もプロローグ紙芝居→出発前タップ待ち→バトル（名前登録は
     省略・セーブ非破壊。Ver.-51） */
  ctx.ui.startPrologue(true);
});
/* プロローグ紙芝居のタップ送り／スキップ／キー送り */
document.getElementById("prologueScreen").addEventListener("click", function () {
  ctx.ui.prologueNext();
});
document.getElementById("prologueSkipBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  ctx.ui.prologueSkip();
});
document.getElementById("prologueScreen").addEventListener("keydown", function (e) {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.ui.prologueNext(); }
});
/* 登録証入力時はキーボードで見切れないよう入力欄へ寄せる */
document.getElementById("introNameInput").addEventListener("focus", function () {
  var input = this;
  setTimeout(function () {
    if (input.scrollIntoView) input.scrollIntoView({ block: "center" });
  }, 300);
});
window.addEventListener("resize", function () {
  var t = ctx.state.tutorial;
  if (t && t.hlSelector) ctx.ui.positionTutorialHighlight(t.hlSelector, t.hlGold);
  if (typeof ctx.ui.ptmTutorialRefresh === "function") {
    ctx.ui.ptmTutorialRefresh();
  }
});
/* ロビー等の内側スクロールでも黄色枠を対象へ追従させる（Ver.-54） */
document.addEventListener("scroll", function () {
  if (ctx.state.ptmTutorial &&
      typeof ctx.ui.ptmTutorialRefresh === "function") {
    ctx.ui.ptmTutorialRefresh();
  }
}, { passive: true, capture: true });
/* コレット先生画像の長押し飛び出し防止（iOS） */
["introNameModal", "tutorialGuide", "prologueScreen"].forEach(function (id) {
  var el = document.getElementById(id);
  if (!el) return;
  el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  el.addEventListener("dragstart", function (e) { e.preventDefault(); });
});

document.getElementById("titleScreen").addEventListener("keydown", function (e) {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.ui.startFromTitle(); }
});

/* ニュースティッカー（同じ内容を2回並べて途切れなく流す） */
(function buildHomeTicker() {
  var messages = [
    "エリア5〜8が登場し第一章が完結！翠緑の古代樹海から終焉の暗黒城まで、最終決戦へ進もう",
    "エリア4クリアで龍玉ガチャ解放！単発300個／10連3,000個、引換券交換も使えるよ",
    "古龍の塔 1F〜20F初回到達実績で龍玉各300個！エリア5〜8コンプ報酬は各500個だよ",
    "エリア4「月夜の雪原」はエリア3上級クリアで解放！雪崩のあと手前に雪山ができてコインをせき止めるよ",
    "エリア3「灼熱の溶岩神殿」はエリア2上級クリアで解放！マグマ玉は熱いうちに落として解除しよう",
    "所持モンスターを編成して強敵に挑もう",
    "スタミナ無制限・オフラインでいつでも出撃できるよ",
    "古龍の塔はエリア4初級クリアで解放！制限時間3:00で12マスを探索し、3F・6F・9F到達で仲間が増えるよ",
    "＋覚醒は古龍の塔で💎覚醒の結晶を集めてモンスターをN+／R+／SR+／SSR+へ育てよう"
  ];
  var html = messages.map(function (m) {
    return "<span><i>◆</i>" + m + "</span>";
  }).join("");
  document.getElementById("homeTickerTrack").innerHTML = html + html;
})();

/* ピックアップカルーセル（矢印・ドット・スワイプ、タップでエリアへ） */
ctx.state.homeCarouselIndex = 0;
ctx.state.homeCarouselSwipedAt = 0;

(function initHomeCarousel() {
  var dots = document.getElementById("homeCarDots");
  dots.innerHTML = [0, 1, 2, 3, 4, 5, 6, 7].map(function (i) {
    return '<button type="button" aria-label="エリア' + (i + 1) +
      'のバナー"><i></i></button>';
  }).join("");
  dots.querySelectorAll("button").forEach(function (btn, i) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true); ctx.audio.enterMenuBgm(); ctx.ui.setHomeCarousel(i);
    });
  });
  document.getElementById("homeCarPrev").addEventListener("click", function () {
    ctx.audio.ensureAudio(true); ctx.audio.enterMenuBgm(); ctx.ui.setHomeCarousel(ctx.state.homeCarouselIndex - 1);
  });
  document.getElementById("homeCarNext").addEventListener("click", function () {
    ctx.audio.ensureAudio(true); ctx.audio.enterMenuBgm(); ctx.ui.setHomeCarousel(ctx.state.homeCarouselIndex + 1);
  });
  var box = document.getElementById("homeCarousel"), startX = null;
  box.addEventListener("pointerdown", function (e) { startX = e.clientX; });
  box.addEventListener("pointerup", function (e) {
    if (startX === null) return;
    var dx = e.clientX - startX;
    startX = null;
    if (Math.abs(dx) >= 42) {
      ctx.state.homeCarouselSwipedAt = Date.now();
      ctx.audio.ensureAudio(true); ctx.audio.enterMenuBgm();
      ctx.ui.setHomeCarousel(ctx.state.homeCarouselIndex + (dx < 0 ? 1 : -1));
    }
  });
  box.addEventListener("pointercancel", function () { startX = null; });
  document.querySelectorAll(".hm-slide").forEach(function (slide) {
    slide.addEventListener("click", function () {
      if (Date.now() - ctx.state.homeCarouselSwipedAt < 350) return; // スワイプ直後の誤タップ防止
      ctx.ui.showMissionScreen(parseInt(slide.getAttribute("data-area"), 10));
    });
  });
  ctx.ui.setHomeCarousel(0);
})();

document.getElementById("homeEmblemBtn").addEventListener("click", ctx.ui.openHomeStats);

document.getElementById("homeStatsClose").addEventListener("click", ctx.ui.closeHomeStats);

document.getElementById("homeStatsModal").addEventListener("pointerdown", function (e) {
  if (e.target === this) ctx.ui.closeHomeStats();
});

document.getElementById("homeStatsSettingsBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.closeHomeStats();
  ctx.ui.openMenuModal();
});

document.getElementById("homeNameSaveBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  var name = document.getElementById("homeNameInput").value.trim().slice(0, 10);
  if (!name) return;
  ctx.save.profile.name = name;
  ctx.save.saveData.playerName = name;
  ctx.save.persistSave();
  ctx.ui.renderHome();
  ctx.ui.renderMission();
  ctx.ui.renderHomeStats();
});

window.addEventListener("keydown", function (e) {
  if (e.key !== "Escape") return;
  if (typeof ctx.ptm.closePtmConfirm === "function") ctx.ptm.closePtmConfirm();
  if (typeof ctx.ptm.closePtmPicker === "function") ctx.ptm.closePtmPicker();
  if (typeof ctx.ui.closeAwakenConfirm === "function") ctx.ui.closeAwakenConfirm();
  ctx.ui.closeHomeStats();
});

/* ホームの各ボタン */
document.getElementById("homeGearBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm();
  ctx.ui.openMenuModal();
});

document.getElementById("homeQuestBtn").addEventListener("click", function () {
  ctx.ui.showMissionScreen(null, "areas"); // クエスト入口はエリア一覧
});

document.getElementById("homePtmBtn").addEventListener("click", ctx.ptm.openPtmLobby);

document.getElementById("homePartyBtn").addEventListener("click", function () {
  ctx.ui.openPartyScreen("home");
});

/* ホーム画面追加は設定メニュー内ボタン（#menuPwaBtn）へ一本化し、
   クリック処理はindex.html末尾のPWAスクリプトが担当する（Ver.-59） */

/* リーダーバナー：タップで跳ねる／ガチャ・図鑑への導線 */
document.getElementById("homeLeader").addEventListener("click", function (e) {
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm();
  var link = e.target.closest("[data-leader-link]");
  if (link) {
    if (link.getAttribute("data-leader-link") === "gacha") ctx.ui.openGachaScreen("home");
    else ctx.ui.openDexScreen("home");
    return;
  }
  var img = document.getElementById("homeLeaderImg");
  img.classList.remove("bounce");
  void img.offsetWidth;
  img.classList.add("bounce");
});

/* 下部固定ナビ（6タブ） */
document.querySelectorAll("#bottomNav button").forEach(function (btn) {
  btn.addEventListener("click", function () {
    ctx.audio.ensureAudio(true);
    ctx.audio.enterMenuBgm(); // メニュー内の移動ではメニュー曲を止めずに継続
    var nav = btn.getAttribute("data-nav");
    /* 編成画面から別画面（ホーム・クエスト・ガチャ・PTM・図鑑）へ
       遷移する瞬間にドラフト案内を即消去する（Ver.-58） */
    if (document.getElementById("partyScreen").classList.contains("show")) {
      ctx.ui.hidePartyToast();
    }
    /* 編成→クエスト導線（Ver.-52）：編成／クエストタブは導線を継続し、
       他タブへ移動したら詰まらず終了。無料10連リザルトからガチャ
       タブを押した場合はリザルトを閉じた扱いで編成ガイドへ */
    if (nav === "gacha" && !ctx.state.postGachaGuide &&
        typeof ctx.ui.postGachaResultExitToParty === "function" &&
        ctx.ui.postGachaResultExitToParty()) return;
    if (nav !== "party" && nav !== "quest" &&
        (ctx.state.postGachaGuide ||
         (ctx.state.gachaResultEntries &&
          typeof ctx.ui.postGachaGuidePending === "function" &&
          ctx.ui.postGachaGuidePending()))) {
      ctx.ui.completePostGachaGuide();
    }
    if (nav === "home") { ctx.ui.showHomeScreen(); return; }
    if (nav === "quest") { ctx.ui.showMissionScreen(null, "areas"); return; }
    if (nav === "party") { ctx.ui.openPartyScreen(ctx.ui.baseMenuScreen()); return; }
    if (nav === "gacha") { ctx.ui.openGachaScreen(ctx.ui.baseMenuScreen()); return; }
    if (nav === "ptm") { ctx.ptm.openPtmLobby(); return; }
    if (nav === "book") { ctx.ui.openDexScreen(ctx.ui.baseMenuScreen()); return; }
  });
});

/* 戻る：第1層＝ホームへ／第2層＝エリア一覧へ */
document.getElementById("areaBackBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.audio.enterMenuBgm();
  if (ctx.state.questView === "stages") {
    ctx.state.questView = "areas";
    ctx.ui.renderMission(true);
  } else {
    ctx.ui.showHomeScreen();
  }
});

/* scroll誘導：リストのスクロール・画面リサイズで表示判定を更新 */
document.getElementById("missionList").addEventListener("scroll",
  ctx.ui.updateQuestScrollGuide, { passive: true });
window.addEventListener("resize", ctx.ui.updateQuestScrollGuide);


/* ===== パーティ編成・初回無料10連ガチャ画面 =====
   編成は下書き（draftParty）を編集し、保存で初めてセーブへ反映する。
   バトル中に開いた間は盤面を一時停止し、保存したら新パーティで
   バトルをリスタート、戻るだけならそのまま再開する。
   ガチャは確認→宝箱イラスト（閉→開封、SR有無で絵が分岐）→
   玉が並んで左から一つずつ開封（SRはその場でステータス）→結果一覧
   の演出で、右下スキップでいつでも結果へ進める */
ctx.state.overlayScreenOpen = false;
 // 編成／ガチャ表示中はバトルを止める
ctx.state.partyReturnTo = "mission";
ctx.state.gachaReturnTo = "mission";

ctx.state.draftParty = ctx.save.PARTY_IDS.slice();
ctx.state.draftLeaderIndex = ctx.save.leaderIndex();
ctx.state.selectedSlot = 0;
ctx.state.statusMonsterId = ctx.save.PARTY_IDS[0];

ctx.state.invFilter = "all";

ctx.state.gachaResultEntries = null;
 // [{ id, isNew, count }] 直近の10連結果
ctx.state.gachaFxTimers = [];


/* ===== 共通キャラ詳細カードの起動結線（Ver.-37） =====
   data-mon-detail を付けた見えているアイコン（リザルト獲得・
   コンプ進捗／報酬、クエスト、PTM到達報酬・1P〜4P、ガチャ結果・
   ラインナップ、図鑑）はタップで詳細。未開放珠には属性を付けず
   秘匿維持。ガチャFX中は openMonDetail 側でもガードする。
   編成画面だけは通常タップ＝入れ替えを守るため長押し起動 */
document.addEventListener("click", function (e) {
  var el = e.target.closest ? e.target.closest("[data-mon-detail]") : null;
  if (!el) return;
  if (el.closest("#gachaFx")) return; // FX演出中は対象外
  if (e.target.closest && e.target.closest(".ptm-slot-plus")) return;
  ctx.ui.openMonDetail(el.getAttribute("data-mon-detail"),
    { revealUnowned: el.getAttribute("data-mon-detail-reveal") === "1" });
});
document.addEventListener("keydown", function (e) {
  if (e.key !== "Enter" && e.key !== " ") return;
  var el = e.target.closest ? e.target.closest("[data-mon-detail]") : null;
  if (!el || el.tagName === "BUTTON") return; // buttonはclick経由
  if (el.closest("#gachaFx")) return;
  e.preventDefault();
  ctx.ui.openMonDetail(el.getAttribute("data-mon-detail"),
    { revealUnowned: el.getAttribute("data-mon-detail-reveal") === "1" });
});
/* 背景タップで閉じる。pointerdown判定なので、編成長押しで開いた
   直後に指を離しても、その離し動作で即閉じしない */
document.getElementById("monDetailModal")
  .addEventListener("pointerdown", function (e) {
    if (e.target === this) ctx.ui.closeMonDetail();
  });
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") ctx.ui.closeMonDetail();
});

/* iOS画像長押し飛び出し完全禁止（Ver.-41）：詳細モーダル・編成
   アイコン領域・全画面キャラアイコンで contextmenu／dragstart を
   抑止する。タップ／長押しは親コンテナ側で受ける（imgはCSSで
   pointer-events:none＋draggable=false）。長押しで開いた直後の
   指離しで閉じないよう、閉じる判定は従来通りpointerdownのみ */
["contextmenu", "dragstart"].forEach(function (type) {
  document.addEventListener(type, function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest("#monDetailModal") || t.closest("#partySlots") ||
        t.closest("#questPrepSlots") ||
        t.closest("#invGrid") || t.closest("[data-mon-detail]") ||
        t.closest(".mon-card") || t.tagName === "IMG" ||
        t.tagName === "CANVAS") e.preventDefault();
  });
});

/* 編成長押し（500ms・移動10pxで取消・発火後のclick抑止）。
   縦スクロールは touch-action:pan-y＋pointercancel／移動取消で
   誤爆させず、iOS標準長押しメニューはCSSで抑止する */
ctx.state.partyLongPress = null;
ctx.state.partyLongPressSuppressUntil = 0;
function partyLongPressTarget(e) {
  if (e.target.closest && e.target.closest("[data-leader-slot]")) return null;
  var slot = e.target.closest ? e.target.closest("[data-slot]") : null;
  if (slot && slot.closest("#partySlots")) {
    return ctx.state.draftParty[parseInt(slot.getAttribute("data-slot"), 10)];
  }
  var inv = e.target.closest ? e.target.closest("[data-monster]") : null;
  if (inv && inv.closest("#invGrid")) {
    return inv.getAttribute("data-monster");
  }
  return null;
}
function cancelPartyLongPress() {
  var lp = ctx.state.partyLongPress;
  if (lp && lp.timer) clearTimeout(lp.timer);
  ctx.state.partyLongPress = null;
}

/* ===== 編成 L1〜L5 タップ＆ドラッグ入替（Ver.-127） =====
   #partySlots 委譲の pointerdown/move/up/cancel＋touchcancel で、
   既存の通常タップ選択・500ms長押し詳細・上部☆Lリーダー切替と
   競合しないドラッグ入替を行う。移動10px超で初めてドラッグ確定
   （長押し取消＋ゴースト生成）し、それ未満は従来経路へ委ねる。
   入替は draftParty／draftLeaderIndex のみ変更する下書き操作で、
   persistSave は呼ばない（保存で PTM控え補充・緊急 reconcile、
   リセットで復元、という既存原則をそのまま守る） */
ctx.state.partyDrag = null;
/* 2枠スワップ（空き枠への移動可）。リーダー追随は既存 #invGrid
   スワップと同一ルール：リーダーが from なら to へ、to なら from
   へ移す。ただし指す枠が空き枠だった場合は移動させず、入替後に
   非空になる側へ保持して空き枠リーダーを作らない */
ctx.ui.swapDraftSlots = function swapDraftSlots(fromSlot, toSlot) {
  if (!Number.isInteger(fromSlot) || !Number.isInteger(toSlot)) return false;
  if (fromSlot < 0 || fromSlot > 4 || toSlot < 0 || toSlot > 4) return false;
  if (fromSlot === toSlot) return false;
  var party = ctx.state.draftParty;
  if (!Array.isArray(party) || party.length !== 5) return false;
  var fromId = party[fromSlot], toId = party[toSlot];
  if (ctx.state.draftLeaderIndex === fromSlot && fromId) {
    ctx.state.draftLeaderIndex = toSlot;
  } else if (ctx.state.draftLeaderIndex === toSlot && toId) {
    ctx.state.draftLeaderIndex = fromSlot;
  }
  party[fromSlot] = toId;
  party[toSlot] = fromId;
  ctx.state.selectedSlot = toSlot;
  ctx.state.statusMonsterId = party[toSlot] || ctx.state.statusMonsterId;
  ctx.ui.renderPartyScreen();
  return true;
};
/* 共通クリーンアップ（DEV_RULES 5.18）：ゴーストDOM・ハイライト
   クラス・追跡状態・長押しタイマーを一括消去し残留0にする。
   pointercancel／touchcancel／blur／画面閉鎖／プリセット切替／
   おすすめ適用／リセット／保存の各入口からも呼ぶ */
function cancelPartyDrag() {
  var drag = ctx.state.partyDrag;
  if (drag && drag.ghost && drag.ghost.parentNode) {
    drag.ghost.parentNode.removeChild(drag.ghost);
  }
  var stray = document.getElementById("partyDragGhost");
  if (stray && stray.parentNode) stray.parentNode.removeChild(stray);
  document.querySelectorAll(
    "#partySlots .dragging-source, #partySlots .drag-over")
    .forEach(function (el) {
      el.classList.remove("dragging-source");
      el.classList.remove("drag-over");
    });
  ctx.state.partyDrag = null;
  cancelPartyLongPress();
}
ctx.ui.cancelPartyDrag = cancelPartyDrag;
function partyDragSlotAt(x, y) {
  var slots = document.querySelectorAll("#partySlots .pslot[data-slot]");
  for (var i = 0; i < slots.length; i++) {
    var r = slots[i].getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      return parseInt(slots[i].getAttribute("data-slot"), 10);
    }
  }
  return null;
}
function updatePartyDrag(e) {
  var drag = ctx.state.partyDrag;
  if (!drag || !drag.active) return;
  if (drag.ghost) {
    drag.ghost.style.transform = "translate3d(" +
      (e.clientX - drag.offsetX) + "px," +
      (e.clientY - drag.offsetY) + "px,0)";
  }
  var over = partyDragSlotAt(e.clientX, e.clientY);
  drag.overSlot = (over != null && over !== drag.fromSlot) ? over : null;
  document.querySelectorAll("#partySlots .pslot.drag-over")
    .forEach(function (el) { el.classList.remove("drag-over"); });
  if (drag.overSlot != null) {
    var target = document.querySelector(
      '#partySlots .pslot[data-slot="' + drag.overSlot + '"]');
    if (target) target.classList.add("drag-over");
  }
}
function activatePartyDrag(e) {
  var drag = ctx.state.partyDrag;
  if (!drag || drag.active) return;
  drag.active = true;
  cancelPartyLongPress(); // 500ms長押し詳細の発火を確実に止める
  var slotEl = document.querySelector(
    '#partySlots .pslot[data-slot="' + drag.fromSlot + '"]');
  if (!slotEl) { cancelPartyDrag(); return; }
  slotEl.classList.add("dragging-source");
  var card = slotEl.querySelector(".mon-card");
  if (card) {
    var rect = card.getBoundingClientRect();
    drag.offsetX = drag.startX - rect.left;
    drag.offsetY = drag.startY - rect.top;
    var ghost = card.cloneNode(true);
    ghost.id = "partyDragGhost";
    ghost.classList.add("party-drag-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    document.body.appendChild(ghost);
    drag.ghost = ghost;
  }
  updatePartyDrag(e);
}
(function () {
  var box = document.getElementById("partySlots");
  box.addEventListener("pointerdown", function (e) {
    if (ctx.state.partyDrag) return; // マルチタッチ二重開始防止
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.button != null && e.button !== 0) return;
    if (e.target.closest && e.target.closest("[data-leader-slot]")) return;
    var btn = e.target.closest ? e.target.closest("[data-slot]") : null;
    if (!btn || !btn.closest("#partySlots")) return;
    var fromSlot = parseInt(btn.getAttribute("data-slot"), 10);
    if (!(fromSlot >= 0 && fromSlot <= 4)) return;
    if (!ctx.state.draftParty[fromSlot]) return; // 空き枠は開始対象外
    ctx.state.partyDrag = { pointerId: e.pointerId, fromSlot: fromSlot,
      startX: e.clientX, startY: e.clientY, active: false,
      overSlot: null, ghost: null, offsetX: 0, offsetY: 0 };
    /* マウスでも枠外move/upを #partySlots 委譲で受け続ける */
    try { btn.setPointerCapture(e.pointerId); } catch (err) {}
  });
  box.addEventListener("pointermove", function (e) {
    var drag = ctx.state.partyDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      var dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (dx * dx + dy * dy <= 100) return; // 10px以内はタップ／長押し
      activatePartyDrag(e);
    } else {
      updatePartyDrag(e);
    }
    if (ctx.state.partyDrag && ctx.state.partyDrag.active) {
      e.preventDefault();
    }
  });
  box.addEventListener("pointerup", function (e) {
    var drag = ctx.state.partyDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      /* 未確定のまま離した：追跡のみ消去し通常click／長押しへ委ねる */
      ctx.state.partyDrag = null;
      return;
    }
    var fromSlot = drag.fromSlot;
    var overSlot = partyDragSlotAt(e.clientX, e.clientY);
    /* ドロップ直後の誤click（枠選択）を既存抑止変数で防ぐ */
    ctx.state.partyLongPressSuppressUntil = Date.now() + 800;
    cancelPartyDrag();
    if (overSlot != null && overSlot !== fromSlot) {
      ctx.ui.swapDraftSlots(fromSlot, overSlot);
    }
  });
  box.addEventListener("pointercancel", function (e) {
    var drag = ctx.state.partyDrag;
    if (drag && e.pointerId != null && e.pointerId !== drag.pointerId) return;
    cancelPartyDrag();
  });
  box.addEventListener("touchcancel", function () { cancelPartyDrag(); });
  window.addEventListener("blur", function () { cancelPartyDrag(); });
})();
["partySlots", "invGrid"].forEach(function (cid) {
  var box = document.getElementById(cid);
  box.addEventListener("pointerdown", function (e) {
    if (e.button != null && e.button > 0) return;
    var id = partyLongPressTarget(e);
    if (!id || !ctx.save.isOwned(id)) return;
    cancelPartyLongPress();
    var lp = { id: id, x: e.clientX, y: e.clientY,
      pointerId: e.pointerId, timer: null };
    lp.timer = setTimeout(function () {
      if (ctx.state.partyLongPress !== lp) return;
      ctx.state.partyLongPress = null;
      ctx.state.partyDrag = null; // 詳細表示後の移動でドラッグ開始させない
      /* 発火直後のclick（編成入れ替え誤爆）を抑止 */
      ctx.state.partyLongPressSuppressUntil = Date.now() + 800;
      ctx.ui.openMonDetail(id);
    }, 500);
    ctx.state.partyLongPress = lp;
  });
  box.addEventListener("pointermove", function (e) {
    var lp = ctx.state.partyLongPress;
    if (!lp || e.pointerId !== lp.pointerId) return;
    var dx = e.clientX - lp.x, dy = e.clientY - lp.y;
    if (dx * dx + dy * dy > 100) cancelPartyLongPress(); // 10px超＝スクロール
  }, { passive: true });
  ["pointerup", "pointercancel", "touchmove"].forEach(function (type) {
    box.addEventListener(type, function (e) {
      var lp = ctx.state.partyLongPress;
      if (!lp) return;
      if (type === "touchmove") {
        var t = e.touches && e.touches[0];
        if (t) {
          var dx = t.clientX - lp.x, dy = t.clientY - lp.y;
          if (dx * dx + dy * dy <= 100) return;
        }
      }
      cancelPartyLongPress();
    }, { passive: true });
  });
  box.addEventListener("contextmenu", function (e) {
    if (partyLongPressTarget(e)) e.preventDefault();
  });
});
/* 長押し発火後のclickをキャプチャ段階で止め、背後の編成
   入れ替え・スロット選択を誤爆させない */
document.addEventListener("click", function (e) {
  if (!e.target.closest) return;
  if (Date.now() < ctx.state.partyLongPressSuppressUntil &&
      (e.target.closest("#partySlots") || e.target.closest("#invGrid"))) {
    e.preventDefault();
    e.stopPropagation();
    ctx.state.partyLongPressSuppressUntil = 0;
    return;
  }
  if (Date.now() < (ctx.state.questPrepSuppressUntil || 0) &&
      e.target.closest("#questPrepSlots")) {
    e.preventDefault();
    e.stopPropagation();
    ctx.state.questPrepSuppressUntil = 0;
  }
}, true);

function setDraftLeader(slot) {
  if (!(slot >= 0 && slot < 5) || !ctx.state.draftParty[slot]) slot = 0;
  if (!ctx.state.draftParty[slot]) return;
  /* 未保存ドラフトが無ければ従来通り即保存（有効枠＋ミラー）。
     おすすめ仮反映等でドラフトに未保存変更がある時は
     draftLeaderIndex のみ更新し、保存で確定・リセットで復元 */
  var wasDirty = typeof ctx.ui.draftPartyDirty === "function" &&
    ctx.ui.draftPartyDirty();
  ctx.state.draftLeaderIndex = slot;
  if (!wasDirty) {
    ctx.save.commitActiveParty(ctx.state.draftParty, slot);
    ctx.save.persistSave(); // DEV中は既存ルールで本セーブ停止
    ctx.save.applyParty(ctx.save.PARTY_IDS); // バトル／PTMの★表示へ即反映
  }
  ctx.ui.renderPartyScreen(); // 編成強調＋ホーム現在リーダーも追随
}
document.getElementById("partySlots").addEventListener("click", function (e) {
  var badge = e.target.closest ? e.target.closest("[data-leader-slot]") : null;
  if (badge) {
    e.stopPropagation(); // 枠本体の選択・入れ替えと干渉させない
    e.preventDefault();
    ctx.audio.ensureAudio(true);
    setDraftLeader(parseInt(badge.getAttribute("data-leader-slot"), 10));
    return;
  }
  var btn = e.target.closest("[data-slot]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  ctx.state.selectedSlot = parseInt(btn.getAttribute("data-slot"), 10);
  ctx.state.statusMonsterId = ctx.state.draftParty[ctx.state.selectedSlot];
  ctx.ui.renderPartyScreen();
});
document.getElementById("partySlots").addEventListener("keydown", function (e) {
  var badge = e.target.closest ? e.target.closest("[data-leader-slot]") : null;
  if (!badge || (e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault();
  e.stopPropagation();
  ctx.audio.ensureAudio(true);
  setDraftLeader(parseInt(badge.getAttribute("data-leader-slot"), 10));
});

/* ===== 通常クエスト出撃準備モーダル（Ver.-128） =====
   クエスト第2層「スタート」→ startMission の間だけ挟む軽量確認。
   既存 #partySlots（Ver.-127）の下書き処理とは分離した専用軽量
   ヘルパーで、枠切替・ドラッグ入替・リーダー変更はすべて即時
   確定（commitActiveParty→applyParty→PTM控え自動補充→緊急
   配属 reconcile→persistSave）する。DEV検証中は persistSave の
   既存遮断でメモリのみ更新され devRestore で復元される。
   初期スキルBOX位置は physics.js initialLayoutContext() と一致
   する静的導出：初級（/beginner$/）は L2・L4（添字1,3）に2個、
   中級・上級は L3（添字2）に1個（エリア差・ランダムなし） */
ctx.state.questPrepMissionIdx = null;
ctx.state.questPrepDrag = null;
ctx.state.questPrepLongPress = null;
ctx.state.questPrepSuppressUntil = 0;
ctx.ui.questPrepInitialBoxLanes = function questPrepInitialBoxLanes(mission) {
  return /beginner$/.test(String(mission && mission.difficulty || ""))
    ? [1, 3] : [2];
};
function cancelQuestPrepLongPress() {
  var lp = ctx.state.questPrepLongPress;
  if (lp && lp.timer) clearTimeout(lp.timer);
  ctx.state.questPrepLongPress = null;
}
/* 共通クリーンアップ（DEV_RULES 5.18）：ゴーストDOM・ハイライト
   クラス・追跡状態・長押しタイマーを一括消去し残留0にする。
   pointercancel／touchcancel／blur／モーダル閉鎖／出撃／枠切替／
   詳細編成遷移の各入口からも呼ぶ */
function cancelQuestPrepDrag() {
  var drag = ctx.state.questPrepDrag;
  if (drag && drag.ghost && drag.ghost.parentNode) {
    drag.ghost.parentNode.removeChild(drag.ghost);
  }
  var stray = document.getElementById("questPrepDragGhost");
  if (stray && stray.parentNode) stray.parentNode.removeChild(stray);
  document.querySelectorAll(
    "#questPrepSlots .dragging-source, #questPrepSlots .drag-over")
    .forEach(function (el) {
      el.classList.remove("dragging-source");
      el.classList.remove("drag-over");
    });
  ctx.state.questPrepDrag = null;
  cancelQuestPrepLongPress();
}
ctx.ui.cancelQuestPrepDrag = cancelQuestPrepDrag;
ctx.ui.renderQuestPrepModal = function renderQuestPrepModal() {
  var idx = ctx.state.questPrepMissionIdx;
  var m = ctx.save.MISSIONS[idx];
  if (!m) return;
  var area = ctx.save.AREAS[m.area];
  document.getElementById("questPrepArea").textContent =
    area ? area.name : "";
  document.getElementById("questPrepTitle").textContent = m.name;
  var diff = document.getElementById("questPrepDiff");
  diff.textContent = m.level;
  diff.className = "qp-diff " + ctx.ui.diffClass(m);
  var waves = 3;
  var def = ctx.save.STAGE_DIFFICULTY[m.difficulty];
  if (def && def.waves) waves = def.waves.length;
  document.getElementById("questPrepGimmick").textContent =
    (m.gimmick || "盤面ギミックなし") + "／" + waves + "WAVE";
  document.querySelectorAll("[data-qp-preset]").forEach(function (btn) {
    var slot = parseInt(btn.getAttribute("data-qp-preset"), 10);
    var active = slot === ctx.save.saveData.activePartySlot;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
  var preset = ctx.save.activePartyPreset();
  var totals = ctx.save.partyTotals(preset.party);
  document.getElementById("questPrepTotals").textContent =
    "合計HP " + ctx.battle.fmtNum(totals.hp) +
    "／ATK " + ctx.battle.fmtNum(totals.atk);
  var boxLanes = ctx.ui.questPrepInitialBoxLanes(m);
  document.getElementById("questPrepBoxNote").textContent =
    boxLanes.length > 1
      ? "初期スキルBOX：L2・L4に2個"
      : "初期スキルBOX：L3（中央）に1個";
  var leader = (preset.leaderIndex >= 0 && preset.leaderIndex < 5)
    ? preset.leaderIndex : 0;
  document.getElementById("questPrepSlots").innerHTML =
    preset.party.map(function (id, i) {
      var mon = ctx.save.MONSTERS[id];
      var isLeader = i === leader;
      var hasBox = boxLanes.indexOf(i) >= 0;
      var badge = '<span class="qp-box-badge' + (hasBox ? "" : " off") +
        '" aria-hidden="true">BOX</span>';
      if (!mon) { // 空き枠：リーダー指定・ドラッグ開始不可
        return '<button type="button" class="qp-slot empty" ' +
          'data-qp-slot="' + i + '" aria-label="レーン' + (i + 1) +
          ' 空き枠' + (hasBox ? "（初期スキルBOX配置レーン）" : "") + '">' +
          '<span class="lane-label leader-label disabled" ' +
          'aria-disabled="true">☆L' + (i + 1) + "</span>" + badge +
          '<span class="mon-card empty-card"></span></button>';
      }
      return '<button type="button" class="qp-slot' +
        (isLeader ? " is-leader" : "") + '" data-qp-slot="' + i +
        '" aria-label="レーン' + (i + 1) + " " + mon.name +
        (isLeader ? "（リーダー）" : "") +
        (hasBox ? "（初期スキルBOX配置レーン）" : "") + '">' +
        '<span class="lane-label leader-label' + (isLeader ? " on" : "") +
        '" data-qp-leader-slot="' + i + '" role="button" tabindex="0" ' +
        'aria-label="' + mon.name +
        (isLeader ? "はリーダーです" : "をリーダーにする") + '">' +
        (isLeader ? "★リーダー" : "☆L" + (i + 1)) + "</span>" + badge +
        ctx.ui.monCardHtml(mon, ctx.ui.monCompactFootHtml(mon), true) +
        "</button>";
    }).join("");
  ctx.ui.syncQuestPrepUI();
};
ctx.ui.openQuestPrepModal = function openQuestPrepModal(idx) {
  if (!ctx.save.MISSIONS[idx] || !ctx.ui.missionUnlocked(idx)) return;
  cancelQuestPrepDrag();
  ctx.audio.ensureAudio(true);
  ctx.state.questPrepMissionIdx = idx;
  ctx.ui.renderQuestPrepModal();
  document.getElementById("questPrepModal").hidden = false;
  document.getElementById("questPrepScroll").scrollTop = 0;
  ctx.state.overlayScreenOpen = true;
};
ctx.ui.closeQuestPrepModal = function closeQuestPrepModal() {
  cancelQuestPrepDrag();
  document.getElementById("questPrepModal").hidden = true;
  ctx.state.questPrepMissionIdx = null;
  ctx.state.overlayScreenOpen = false;
};
/* 即時確定の共通ヘルパー（編成画面 saveDraftParty と同じ手順。
   描画は出撃準備モーダルのみで renderPartyScreen は呼ばない） */
ctx.ui.commitQuestPrepParty = function commitQuestPrepParty(ids, leaderIndex) {
  var preset = ctx.save.commitActiveParty(ids, leaderIndex);
  ctx.save.applyParty(preset.party);
  var refill = (typeof ctx.ptm.ptmNormalizeSubParties === "function")
    ? ctx.ptm.ptmNormalizeSubParties({ autoRefill: true })
    : { refilled: 0, emptied: 0 };
  if (typeof ctx.ui.reconcileEmergencyAssignments === "function") {
    ctx.ui.reconcileEmergencyAssignments();
  }
  ctx.save.persistSave(); // DEV中は既存遮断でメモリのみ
  ctx.ui.renderQuestPrepModal();
  ctx.ui.updateMenuActionButtons();
  ctx.ui.partyRefillToast(refill);
  return preset;
};
/* 枠1〜3切替（未保存確認モーダルは出さない即時切替） */
ctx.ui.switchQuestPrepPreset = function switchQuestPrepPreset(slot) {
  cancelQuestPrepDrag();
  slot = Math.floor(slot);
  if (!(slot >= 0 && slot <= 2)) return;
  if (slot === ctx.save.saveData.activePartySlot) {
    ctx.ui.renderQuestPrepModal();
    return;
  }
  ctx.save.normalizePartyPresets();
  ctx.save.saveData.activePartySlot = slot;
  var preset = ctx.save.syncPartyMirror();
  ctx.save.applyParty(preset.party);
  var refill = (typeof ctx.ptm.ptmNormalizeSubParties === "function")
    ? ctx.ptm.ptmNormalizeSubParties({ autoRefill: true })
    : { refilled: 0, emptied: 0 };
  if (typeof ctx.ui.reconcileEmergencyAssignments === "function") {
    ctx.ui.reconcileEmergencyAssignments();
  }
  ctx.save.persistSave(); // DEV中は既存遮断でメモリのみ
  ctx.ui.renderQuestPrepModal();
  ctx.ui.updateMenuActionButtons();
  ctx.ui.partyRefillToast(refill);
};
function questPrepSlotAt(x, y) {
  var slots = document.querySelectorAll(
    "#questPrepSlots .qp-slot[data-qp-slot]");
  for (var i = 0; i < slots.length; i++) {
    var r = slots[i].getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      return parseInt(slots[i].getAttribute("data-qp-slot"), 10);
    }
  }
  return null;
}
function updateQuestPrepDrag(e) {
  var drag = ctx.state.questPrepDrag;
  if (!drag || !drag.active) return;
  if (drag.ghost) {
    drag.ghost.style.transform = "translate3d(" +
      (e.clientX - drag.offsetX) + "px," +
      (e.clientY - drag.offsetY) + "px,0)";
  }
  var over = questPrepSlotAt(e.clientX, e.clientY);
  drag.overSlot = (over != null && over !== drag.fromSlot) ? over : null;
  document.querySelectorAll("#questPrepSlots .qp-slot.drag-over")
    .forEach(function (el) { el.classList.remove("drag-over"); });
  if (drag.overSlot != null) {
    var target = document.querySelector(
      '#questPrepSlots .qp-slot[data-qp-slot="' + drag.overSlot + '"]');
    if (target) target.classList.add("drag-over");
  }
}
function activateQuestPrepDrag(e) {
  var drag = ctx.state.questPrepDrag;
  if (!drag || drag.active) return;
  drag.active = true;
  cancelQuestPrepLongPress(); // 500ms長押し詳細の発火を確実に止める
  var slotEl = document.querySelector(
    '#questPrepSlots .qp-slot[data-qp-slot="' + drag.fromSlot + '"]');
  if (!slotEl) { cancelQuestPrepDrag(); return; }
  slotEl.classList.add("dragging-source");
  var card = slotEl.querySelector(".mon-card");
  if (card) {
    var rect = card.getBoundingClientRect();
    drag.offsetX = drag.startX - rect.left;
    drag.offsetY = drag.startY - rect.top;
    var ghost = card.cloneNode(true);
    ghost.id = "questPrepDragGhost";
    ghost.classList.add("qp-drag-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.width = rect.width + "px";
    ghost.style.height = rect.height + "px";
    document.body.appendChild(ghost);
    drag.ghost = ghost;
  }
  updateQuestPrepDrag(e);
}
(function () {
  var modal = document.getElementById("questPrepModal");
  var box = document.getElementById("questPrepSlots");
  if (!modal || !box) return;
  modal.addEventListener("click", function (e) {
    if (e.target === modal) ctx.ui.closeQuestPrepModal();
  });
  document.getElementById("questPrepCloseBtn")
    .addEventListener("click", function () {
      ctx.ui.closeQuestPrepModal();
    });
  document.querySelectorAll("[data-qp-preset]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.switchQuestPrepPreset(
        parseInt(btn.getAttribute("data-qp-preset"), 10));
    });
  });
  document.getElementById("questPrepPartyBtn")
    .addEventListener("click", function () {
      cancelQuestPrepDrag();
      ctx.ui.closeQuestPrepModal();
      ctx.ui.openPartyScreen("mission"); // 戻る／保存でクエスト第2層へ
    });
  document.getElementById("questPrepSkipBtn")
    .addEventListener("click", function () {
      ctx.save.saveData.skipQuestPrep =
        !(ctx.save.saveData.skipQuestPrep === true);
      ctx.save.persistSave(); // DEV中は既存遮断でメモリのみ
      ctx.ui.syncQuestPrepUI();
    });
  document.getElementById("questPrepGoBtn")
    .addEventListener("click", function () {
      var idx = ctx.state.questPrepMissionIdx;
      cancelQuestPrepDrag();
      ctx.ui.closeQuestPrepModal();
      if (idx != null) ctx.ui.startMission(idx);
    });
  /* リーダーラベルはドラッグ・長押し対象外で、タップ即リーダー
     切替→即時確定（編成画面の☆L分離と同型） */
  box.addEventListener("click", function (e) {
    var badge = e.target.closest
      ? e.target.closest("[data-qp-leader-slot]") : null;
    if (!badge) return;
    e.stopPropagation();
    e.preventDefault();
    ctx.audio.ensureAudio(true);
    var preset = ctx.save.activePartyPreset();
    ctx.ui.commitQuestPrepParty(preset.party.slice(),
      parseInt(badge.getAttribute("data-qp-leader-slot"), 10));
  });
  box.addEventListener("keydown", function (e) {
    var badge = e.target.closest
      ? e.target.closest("[data-qp-leader-slot]") : null;
    if (!badge || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    e.stopPropagation();
    ctx.audio.ensureAudio(true);
    var preset = ctx.save.activePartyPreset();
    ctx.ui.commitQuestPrepParty(preset.party.slice(),
      parseInt(badge.getAttribute("data-qp-leader-slot"), 10));
  });
  box.addEventListener("pointerdown", function (e) {
    if (ctx.state.questPrepDrag) return; // マルチタッチ二重開始防止
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (e.button != null && e.button !== 0) return;
    if (e.target.closest &&
        e.target.closest("[data-qp-leader-slot]")) return;
    var btn = e.target.closest ? e.target.closest("[data-qp-slot]") : null;
    if (!btn || !btn.closest("#questPrepSlots")) return;
    var fromSlot = parseInt(btn.getAttribute("data-qp-slot"), 10);
    if (!(fromSlot >= 0 && fromSlot <= 4)) return;
    var id = ctx.save.activePartyPreset().party[fromSlot];
    if (!id || !ctx.save.MONSTERS[id]) return; // 空き枠は開始対象外
    ctx.state.questPrepDrag = { pointerId: e.pointerId,
      fromSlot: fromSlot, startX: e.clientX, startY: e.clientY,
      active: false, overSlot: null, ghost: null,
      offsetX: 0, offsetY: 0 };
    try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    /* 500ms長押し詳細（10px以内で発火、#monDetailModal z60） */
    if (ctx.save.isOwned(id)) {
      cancelQuestPrepLongPress();
      var lp = { id: id, x: e.clientX, y: e.clientY,
        pointerId: e.pointerId, timer: null };
      lp.timer = setTimeout(function () {
        if (ctx.state.questPrepLongPress !== lp) return;
        ctx.state.questPrepLongPress = null;
        ctx.state.questPrepDrag = null; // 詳細表示後の移動で開始させない
        ctx.state.questPrepSuppressUntil = Date.now() + 800;
        ctx.ui.openMonDetail(id);
      }, 500);
      ctx.state.questPrepLongPress = lp;
    }
  });
  box.addEventListener("pointermove", function (e) {
    var drag = ctx.state.questPrepDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      var dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (dx * dx + dy * dy <= 100) return; // 10px以内は長押し
      activateQuestPrepDrag(e); // 長押し取消＋ゴースト生成
    } else {
      updateQuestPrepDrag(e);
    }
    if (ctx.state.questPrepDrag && ctx.state.questPrepDrag.active) {
      e.preventDefault();
    }
  });
  box.addEventListener("pointerup", function (e) {
    var drag = ctx.state.questPrepDrag;
    cancelQuestPrepLongPress();
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      ctx.state.questPrepDrag = null; // 未確定：追跡のみ消去
      return;
    }
    var fromSlot = drag.fromSlot;
    var overSlot = questPrepSlotAt(e.clientX, e.clientY);
    ctx.state.questPrepSuppressUntil = Date.now() + 800;
    cancelQuestPrepDrag();
    if (overSlot != null && overSlot !== fromSlot) {
      var preset = ctx.save.activePartyPreset();
      var ids = preset.party.slice();
      var leader = preset.leaderIndex;
      /* リーダー追随は編成画面スワップと同一ルール（空き枠を
         指す場合は移動させず非空側へ保持） */
      if (leader === fromSlot && ids[fromSlot]) leader = overSlot;
      else if (leader === overSlot && ids[overSlot]) leader = fromSlot;
      var tmp = ids[fromSlot];
      ids[fromSlot] = ids[overSlot];
      ids[overSlot] = tmp;
      ctx.ui.commitQuestPrepParty(ids, leader);
    }
  });
  box.addEventListener("pointercancel", function (e) {
    var drag = ctx.state.questPrepDrag;
    if (drag && e.pointerId != null && e.pointerId !== drag.pointerId) {
      return;
    }
    cancelQuestPrepDrag();
  });
  box.addEventListener("touchcancel", function () {
    cancelQuestPrepDrag();
  });
  box.addEventListener("contextmenu", function (e) {
    if (e.target.closest && e.target.closest("[data-qp-slot]") &&
        !e.target.closest("[data-qp-leader-slot]")) {
      e.preventDefault();
    }
  });
  window.addEventListener("blur", function () {
    cancelQuestPrepDrag();
  });
})();

document.getElementById("invGrid").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-monster]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  var id = btn.getAttribute("data-monster");
  if (!ctx.save.isOwned(id)) return;
  var existing = ctx.state.draftParty.indexOf(id);
  if (existing >= 0 && existing !== ctx.state.selectedSlot) {
    // すでに別スロットに編成中なら位置を入れ替える（スワップ）。
    // リーダーはキャラに追随して枠を移し、空き・不正を指さない
    if (ctx.state.draftLeaderIndex === ctx.state.selectedSlot) {
      ctx.state.draftLeaderIndex = existing;
    } else if (ctx.state.draftLeaderIndex === existing) {
      ctx.state.draftLeaderIndex = ctx.state.selectedSlot;
    }
    ctx.state.draftParty[existing] = ctx.state.draftParty[ctx.state.selectedSlot];
    ctx.state.draftParty[ctx.state.selectedSlot] = id;
  } else {
    ctx.state.draftParty[ctx.state.selectedSlot] = id;
  }
  ctx.state.statusMonsterId = id;
  ctx.ui.renderPartyScreen();
});

document.getElementById("invTabs").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-filter]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  ctx.state.invFilter = btn.getAttribute("data-filter");
  ctx.ui.renderPartyScreen();
});


/* ===== モンスター図鑑（全37体・編成画面とは分離） =====
   収集率・属性／レア度フィルタ・タップで詳細（未所持はシルエット
   ＋入手方法のみ）。右上歯車から設定（音・手触り・テスト設定・
   ホーム画面追加案内）を開ける */
ctx.state.dexReturnTo = "home";

ctx.state.dexElementFilter = "all";
ctx.state.dexRarityFilter = "all";

ctx.state.dexSelectedId = null;

document.getElementById("dexBackBtn").addEventListener("click", ctx.ui.dexBack);

document.getElementById("dexSettingsBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.openMenuModal();
});

document.getElementById("dexElementTabs").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-dex-element]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  ctx.state.dexElementFilter = btn.getAttribute("data-dex-element");
  ctx.ui.renderDexScreen();
});

document.getElementById("dexRarityTabs").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-dex-rarity]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  ctx.state.dexRarityFilter = btn.getAttribute("data-dex-rarity");
  ctx.ui.renderDexScreen();
});

document.getElementById("dexGrid").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-dex-monster]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  ctx.state.dexSelectedId = btn.getAttribute("data-dex-monster");
  ctx.ui.renderDexScreen();
});


/* ===== ＋覚醒画面 =====
   ホーム（結晶プレート）／編成／図鑑／PTMロビーから開ける。
   所持一覧（覚醒可能→未覚醒→覚醒済み順）→ビフォー/アフター→
   確認→約1.35秒の覚醒演出（タップ即進行） */
ctx.state.awakenReturnTo = "home";

ctx.state.awakenSelectedId = null;

ctx.state.awakenFxTimer = null;
ctx.state.awakenFxSoundTimer = null;

document.getElementById("awakenFx").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.cancelAwakenFx();
});

document.getElementById("awakenFx").addEventListener("keydown", function (e) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    ctx.ui.cancelAwakenFx();
  }
});

document.getElementById("awakenBackBtn").addEventListener("click", ctx.ui.awakenBack);

document.getElementById("awakenGrid").addEventListener("click", function (e) {
  var btn = e.target.closest("[data-awaken-monster]");
  if (!btn) return;
  ctx.audio.ensureAudio(true);
  ctx.state.awakenSelectedId = btn.getAttribute("data-awaken-monster");
  ctx.ui.renderAwakenScreen();
});

document.getElementById("awakenConfirmOk")
  .addEventListener("click", function () {
    ctx.ui.executeAwaken(
      ctx.state.awakenSelectedId,
      ctx.state.awakenConfirmMode || "crystal"
    );
  });

document.getElementById("awakenConfirmCancel")
  .addEventListener("click", ctx.ui.closeAwakenConfirm);

document.getElementById("awakenConfirmModal")
  .addEventListener("pointerdown", function (e) {
    if (e.target === this) ctx.ui.closeAwakenConfirm();
  });

document.getElementById("homeAwakenBtn").addEventListener("click", function () {
  ctx.ui.openAwakenScreen("home");
});

document.getElementById("partyAwakenBtn").addEventListener("click", function () {
  ctx.ui.hidePartyToast(); // 別画面へ案内を持ち越さない（Ver.-58）
  ctx.ui.openAwakenScreen("party");
});

document.getElementById("dexAwakenBtn").addEventListener("click", function () {
  ctx.ui.openAwakenScreen("dex");
});

document.getElementById("ptmLobbyWallet").addEventListener("click", function () {
  ctx.ui.openAwakenScreen("ptmLobby");
});


document.getElementById("partyBackBtn").addEventListener("click", ctx.ui.partyBack);

document.getElementById("partySettingsBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.openMenuModal();
});

document.getElementById("partySaveBtn").addEventListener("click", ctx.ui.partySave);
document.getElementById("partyResetBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.resetDraftParty();
});
document.getElementById("partyPresetBar").addEventListener("click", function (e) {
  var presetBtn = e.target.closest ? e.target.closest("[data-party-preset]") : null;
  if (presetBtn && !presetBtn.disabled) {
    ctx.audio.ensureAudio(true);
    ctx.ui.switchPartyPreset(
      parseInt(presetBtn.getAttribute("data-party-preset"), 10), false);
    return;
  }
  if (e.target.closest && e.target.closest("#partyRecommendBtn")) {
    var recommendBtn = document.getElementById("partyRecommendBtn");
    if (recommendBtn.disabled) return;
    ctx.audio.ensureAudio(true);
    ctx.ui.openRecommendModal();
  }
});
document.getElementById("partyRecommendModal").addEventListener("click", function (e) {
  var areaBtn = e.target.closest ? e.target.closest("[data-recommend-area]") : null;
  if (areaBtn && !areaBtn.disabled) {
    ctx.audio.ensureAudio(true);
    ctx.ui.applyRecommendParty("gimmick",
      parseInt(areaBtn.getAttribute("data-recommend-area"), 10));
    return;
  }
  var modeBtn = e.target.closest ? e.target.closest("[data-recommend]") : null;
  if (modeBtn && !modeBtn.disabled) {
    ctx.audio.ensureAudio(true);
    ctx.ui.applyRecommendParty(modeBtn.getAttribute("data-recommend"), null);
  }
});
document.getElementById("partyRecommendClose").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.closePartyPresetModals();
});
document.getElementById("partyRecommendModal")
  .addEventListener("pointerdown", function (e) {
    if (e.target === this) ctx.ui.closePartyPresetModals();
  });
document.getElementById("partyPresetConfirmOk").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  var slot = ctx.state.pendingPartyPresetSlot;
  ctx.ui.closePartyPresetModals();
  if (slot != null) ctx.ui.switchPartyPreset(slot, true);
});
document.getElementById("partyPresetConfirmCancel").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.closePartyPresetModals();
});
document.getElementById("partyPresetConfirmModal")
  .addEventListener("pointerdown", function (e) {
    if (e.target === this) ctx.ui.closePartyPresetModals();
  });

document.getElementById("partyGachaBanner").addEventListener("click", function () {
  ctx.ui.hidePartyToast(); // 別画面へ案内を持ち越さない（Ver.-58）
  ctx.ui.openGachaScreen("party");
});


/* Ver.2026-12-25-24：バトル上段の「編成」ボタンは削除
   （誤タップ防止。編成導線は下部フッター／リザルトに一本化） */

/* Ver.-23：メニュー内の「編成を開く」「初回無料10連ガチャ」は
   下部フッターと重複するため削除（導線はフッターに一本化） */


/* ===== ガチャ（トップ／召喚演出／結果） =====
   トップ：金装飾バナー＋白〜水色の後光で回るSR5体スライドショー
   （約2.5秒ごとにフラッシュを挟んで切替、右下に黒枠金縁プレート）。
   演出：Step1 宝箱イラスト（閉）が全画面でゆっくりズームし、
   コイン投入→震えて発光（SR入りは開封直前に虹の光柱＋強振動）→
   Step2 白フラッシュで開封イラストへ切替（SRなし=通常絵＋軽い
   キラキラ約1.5秒／SR入り=激アツ絵＋強シェイク・金虹の粒約1.9秒。
   SR絵の!!・金玉と二重になる玉アニメは宝箱段階では出さない）→
   Step3 黒×金市松模様＋黄金エンブレムの上に引いた玉（N青／R赤／
   SR黄金）が並び、クリア後リザルトの赤・青ボール自動開封と同じ
   テンポで左から一つずつ割れてカードが出る（タップで早送り、
   もう一度タップ／「一斉オープン」で全部開ける）。
   SRの玉が開いた瞬間は強い閃光＋金オーラのあと MONSTER STATUS を
   挟み、閉じたら次の玉の開封へ戻る（SR複数ならその都度）。
   全部開き終わったら結果一覧。右下スキップは全段階で有効。
   単発テストも玉1個で同じ流れ。
   通常確率はSR4%／R31%／N65%、10枠目R以上確定（SR5%/R95%）。初回無料10連はSR必ず1体・上限1体＋R最低1体（Ver.-50） */
ctx.ui.GACHA_SR_SHOWCASE = D.GACHA_SR_SHOWCASE;

ctx.state.gachaShowcaseIdx = 0;
ctx.state.gachaShowcaseTimer = null;
ctx.state.gachaShowcaseSwapTimer = null;

ctx.state.gachaFxState = null;
 // { entries, phase, ballIndex, openedCount, fast, pending, srQueue, srShown }
ctx.state.gachaResultIsSingle = false;

ctx.ui.GACHA_CHEST_IMAGES = D.GACHA_CHEST_IMAGES;

/* 編成中5体のカットイン画像（フルサイズ）は、最初の画面の表示を
   邪魔しないようアイドル時／バトル開始時に先読みする */
ctx.state.cutinPrefetched = {};

ctx.state.gachaChestPreloaded = [];

document.getElementById("gachaFx").addEventListener("click", function (e) {
  ctx.audio.ensureAudio(true);
  // SR詳細中はどこをタップしても次枠へ進む（Ver.-50）
  if (ctx.state.gachaFxState && ctx.state.gachaFxState.phase === "sr") {
    ctx.ui.advanceGachaSrStatus();
    return;
  }
  // 玉開封中のタップは早送り（早送り中にもう一度で一斉オープン）
  if (ctx.state.gachaFxState && ctx.state.gachaFxState.phase === "balls") ctx.ui.fastForwardGachaBalls();
});

document.getElementById("gachaSkipBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  ctx.audio.ensureAudio(true);
  ctx.ui.finishGachaFx();
});

document.getElementById("gachaAllOpenBtn").addEventListener("click", function (e) {
  e.stopPropagation();
  ctx.audio.ensureAudio(true);
  ctx.ui.allOpenGachaBalls();
});

document.getElementById("gachaPullBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  if (!ctx.save.saveData.hasClaimedFreeTenPull) {
    ctx.state.gachaConfirmMode = "freeTen";
    document.getElementById("gachaConfirmTitle").innerHTML =
      "初回無料で10連ガチャるよ！<br>よろしいですか？";
    document.getElementById("gachaConfirmBody").innerHTML =
      "SR三大ドラゴンが必ず1体（上限1体）<br>残り9体はR/N（R最低1体保証）";
    document.getElementById("gachaConfirm").classList.add("show");
    return;
  }
  /* 龍玉10連：未解放・不足時は確認モーダルも開かない */
  if (ctx.ui.normalGachaLocked() ||
      ctx.save.rainbowCoins() < ctx.ui.RAINBOW_GACHA_COST_TEN) return;
  ctx.state.gachaConfirmMode = "normalTen";
  document.getElementById("gachaConfirmTitle").innerHTML =
    '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 龍玉10連ガチャ<br>よろしいですか？';
  document.getElementById("gachaConfirmBody").innerHTML =
    "消費：龍玉 <b>3,000個</b>（所持 " +
    ctx.battle.fmtNum(ctx.save.rainbowCoins()) + "個 → " +
    ctx.battle.fmtNum(ctx.save.rainbowCoins() -
      ctx.ui.RAINBOW_GACHA_COST_TEN) + "個）<br>" +
    "通常枠 SR4%／R31%／N65%・10枠目 SR5%／R95%<br>" +
    "🎟 ガチャ引換券 +10枚";
  document.getElementById("gachaConfirm").classList.add("show");
});
document.getElementById("gachaConfirmCancel").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  document.getElementById("gachaConfirm").classList.remove("show");
});

document.getElementById("gachaConfirmOk").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  document.getElementById("gachaConfirm").classList.remove("show");
  if (ctx.state.gachaConfirmMode === "normalTen") ctx.ui.pullNormalTenGacha();
  else if (ctx.state.gachaConfirmMode === "normalSingle") ctx.ui.pullNormalSingleGacha();
  else if (ctx.state.gachaConfirmMode === "exchange") {
    var exchangeId = ctx.state.gachaExchangePendingId;
    ctx.state.gachaExchangePendingId = null;
    if (exchangeId) ctx.ui.exchangeGachaTicket(exchangeId);
  }
  else ctx.ui.pullFreeTenGacha();
});

document.getElementById("gachaLineupBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.renderGachaLineup();
  document.getElementById("gachaLineup").classList.add("show");
});

document.getElementById("gachaLineupClose").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  document.getElementById("gachaLineup").classList.remove("show");
});

document.getElementById("gachaTestSingleBtn").addEventListener("click", function () {
  if (ctx.save.saveData.hasClaimedFreeTenPull) {
    /* 龍玉単発：未解放・不足時は確認モーダルも開かない */
    if (ctx.ui.normalGachaLocked() ||
        ctx.save.rainbowCoins() < ctx.ui.RAINBOW_GACHA_COST_SINGLE) return;
    ctx.audio.ensureAudio(true);
    ctx.state.gachaConfirmMode = "normalSingle";
    document.getElementById("gachaConfirmTitle").innerHTML =
      '<img class="orb-icon" src="assets/ui/dragon_orb.webp" alt="" draggable="false"> 龍玉単発ガチャ<br>よろしいですか？';
    document.getElementById("gachaConfirmBody").innerHTML =
      "消費：龍玉 <b>300個</b>（所持 " +
      ctx.battle.fmtNum(ctx.save.rainbowCoins()) + "個 → " +
      ctx.battle.fmtNum(ctx.save.rainbowCoins() -
        ctx.ui.RAINBOW_GACHA_COST_SINGLE) + "個）<br>" +
      "SR4%／R31%／N65%（SR5体を含む全15体）<br>" +
      "🎟 ガチャ引換券 +1枚";
    document.getElementById("gachaConfirm").classList.add("show");
    return;
  }
  if (!D.ENABLE_DEV_TAB) return;
  ctx.audio.ensureAudio(true);
  ctx.ui.pullTestSingleGacha();
});
document.getElementById("gachaExchangeBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.renderGachaExchange();
  document.getElementById("gachaExchange").classList.add("show");
});
document.getElementById("gachaExchangeClose").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  document.getElementById("gachaExchange").classList.remove("show");
  ctx.ui.renderGachaScreen();
});
document.getElementById("gachaExchangeList").addEventListener("click", function (e) {
  var btn = e.target.closest ? e.target.closest("[data-gacha-exchange]") : null;
  if (!btn || btn.disabled) return;
  e.stopPropagation();
  var id = btn.getAttribute("data-gacha-exchange");
  var mon = ctx.save.MONSTERS[id];
  if (!mon) return;
  ctx.audio.ensureAudio(true);
  var cost = ctx.ui.gachaExchangeCost(mon);
  ctx.state.gachaConfirmMode = "exchange";
  ctx.state.gachaExchangePendingId = id;
  document.getElementById("gachaConfirmTitle").innerHTML =
    "🎟 " + mon.name + "（" + mon.rarity + "）と<br>交換しますか？";
  document.getElementById("gachaConfirmBody").innerHTML =
    "消費：ガチャ引換券 <b>" + cost + "枚</b>（所持 " +
    ctx.battle.fmtNum(ctx.save.gachaTickets()) + "枚 → " +
    ctx.battle.fmtNum(ctx.save.gachaTickets() - cost) + "枚）" +
    (ctx.save.isOwned(id)
      ? "<br>所持済みのため所持数 +1 になります" : "");
  document.getElementById("gachaConfirm").classList.add("show");
});
document.getElementById("gachaAgainBtn").addEventListener("click", function () {
  if (typeof ctx.ui.postGachaResultExitToParty === "function" &&
      ctx.ui.postGachaResultExitToParty()) return;
  ctx.audio.ensureAudio(true);
  ctx.ui.resetGachaState(); // リザルトを閉じてガチャトップへ
  ctx.ui.renderGachaScreen(); // 受取後は龍玉ガチャ表示へ切替
});
document.getElementById("gachaBackBtn").addEventListener("click", ctx.ui.gachaBack);

document.getElementById("gachaToPartyBtn").addEventListener("click", function () {
  ctx.ui.openPartyScreen(ctx.state.screen === "battle" ? "battle" : ctx.ui.baseMenuScreen());
});

document.getElementById("gachaToMissionBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.gachaBack();
});


/* セーブ初期化は設定（歯車）メニュー内だけに残す（Ver.-59） */
["dataResetBtn"].forEach(function (id) {
  var btn = document.getElementById(id);
  if (!btn) return;
  var label0 = btn.textContent; // 二段階確認の解除時に元の表記へ戻す
  var armed = false, armTimer = null;
  btn.addEventListener("click", function () {
    if (typeof ctx.save.devTestActive === "function" &&
        ctx.save.devTestActive()) return; // DEV仮解放中は初期化無効
    ctx.audio.ensureAudio(true);
    if (!armed) {
      armed = true;
      btn.classList.add("armed");
      btn.textContent = "本当に初期状態に戻す？ もう一度タップで実行";
      armTimer = setTimeout(function () {
        armed = false;
        btn.classList.remove("armed");
        btn.textContent = label0;
      }, 8000);
      return;
    }
    clearTimeout(armTimer);
    armed = false;
    btn.classList.remove("armed");
    btn.textContent = label0;
    ctx.save.resetSaveData();
  });
});

ctx.ui.updateMenuActionButtons();


/* ===== クリア後リザルト =====
   表示から約0.4秒の一呼吸のあと獲得コイン／EXP加算が始まり、
   続いて獲得ボールが左から右へ順番に自動開封する
   （1個あたり約0.65秒間隔、赤は溜めが少し長く約0.8秒）。
   開封途中で画面をタップすると残りを一斉に即時オープンし、
   全部開き終わるまで下部ボタンは押せない。
   初獲得モンスターには「NEW!」バッジを付け、獲得済みID（図鑑）は
   localStorage に保存して次回以降は付けない。同じリザルト内で
   同じ新モンスターが複数出たら、最初に開いた1体目だけに付ける
   （開封完了時点で登録するので2体目は自動的に付かない） */
ctx.state.resultSnapshot = null;
ctx.state.resultOpened = 0;
ctx.state.lastMonsterImg = "";

ctx.state.resultBallEntries = [];
 // { btn, color, opened } 左から順
ctx.state.resultSeqTimers = [];
ctx.state.resultSeqGen = 0;
ctx.state.resultSeqActive = false;
ctx.state.resultBallSlideStopped = false;
ctx.state.resultBallSlideArmed = false;
ctx.state.resultBallSlideTimer = null;
ctx.state.resultBallSlideRaf = null;
ctx.state.resultBallFollowRaf = null;
ctx.state.resultBallSlideCount = 0;

ctx.state.resultNewCount = 0;
ctx.state.resultFastForwardAt = 0;

ctx.state.resultOwnedBefore = null;
 // リザルト表示直前の図鑑（NEW!判定の基準）
ctx.state.resultNewIds = {};

/* 開封途中の画面タップで早送り。下部ボタンを直接タップした場合も、
   1回目は全開封だけを行い、同じタップの click で遷移しないよう
   直後のボタン操作を少しだけ受け付けない */
document.getElementById("resultScreen").addEventListener("pointerdown",
  function () {
    if (ctx.state.screen === "result" && ctx.state.resultSeqActive) ctx.ui.fastForwardResultOpening();
  });

document.getElementById("resultRetryBtn").addEventListener("click", function () {
  if (!ctx.ui.resultButtonGuard()) return;
  ctx.ui.startMission(ctx.state.currentMissionIndex); // 同じミッションで開幕セットアップから
});

document.getElementById("resultMissionBtn").addEventListener("click", function () {
  if (!ctx.ui.resultButtonGuard()) return;
  ctx.ui.goMissionSelect();
});

document.getElementById("resultPartyBtn").addEventListener("click", function () {
  if (!ctx.ui.resultButtonGuard()) return;
  ctx.ui.openPartyScreen("result"); // 戻るとリザルトへ、保存するとミッション選択へ
});

document.getElementById("bannerMissionBtn").addEventListener("click", ctx.ui.goMissionSelect);

document.getElementById("retryBtn").addEventListener("click", function () {
  ctx.ui.startMission(ctx.state.currentMissionIndex); // ゲームオーバー後も同じミッションで再開
});

/* 敵モンスター（またはそのHPバー）をタップでターゲット指定。
   軽い反応アニメーション付きで、マーカーが拡大→収束する */
for (var ti2 = 0; ti2 < 3; ti2++) {
  (function (idx) {
    var onTap = function (e) {
      e.preventDefault();
      ctx.audio.ensureAudio();
      if (ctx.state.screen !== "battle") return;
      if (ctx.state.battleOver || ctx.state.waveTransition || ctx.state.openingActive) return;
      if (!ctx.state.enemies[idx] || !ctx.state.enemies[idx].alive) return;
      ctx.battle.setTarget(idx);
      if (ctx.state.tutorial && typeof ctx.ui.tutorialOnTarget === "function") {
        ctx.ui.tutorialOnTarget();
      }
      var el = document.getElementById("enemy" + idx);
      if (el) {
        el.classList.remove("tap"); void el.offsetWidth; el.classList.add("tap");
        setTimeout(function () { el.classList.remove("tap"); }, 340);
      }
    };
    var enemyEl = document.getElementById("enemy" + idx);
    var enemyUiEl = document.getElementById("enemyUi" + idx);
    if (enemyEl) enemyEl.addEventListener("pointerdown", onTap);
    if (enemyUiEl) enemyUiEl.addEventListener("pointerdown", onTap);
  })(ti2);
}

/* ===== 設定メニュー3タブの結線（Ver.2026-12-25-23） ===== */
document.querySelectorAll("[data-menu-tab]").forEach(function (tab) {
  tab.addEventListener("click", function () {
    ctx.audio.ensureAudio(true);
    ctx.ui.hideMenuConfirm();
    ctx.ui.selectMenuTab(tab.getAttribute("data-menu-tab"));
    ctx.ui.syncMenuState();
  });
});
document.getElementById("menuConfirmCancel").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.hideMenuConfirm();
});
document.getElementById("menuConfirmOk").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  var fn = ctx.state.menuConfirmFn;
  ctx.ui.hideMenuConfirm();
  if (fn) fn();
});
document.getElementById("menuResumeBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.closeMenuModal(); // 残り時間からバトル再開
});

/* 最初からやり直す（旧「リセット」改称・確認付き・バトル中のみ）。
   通常クエストは同じステージを開幕から、PTMは同じ部屋へ入り直す。
   物理パラメータは触らない（検証タブの「確定値に戻す」が担当） */
document.getElementById("resetBtn").addEventListener("click", function () {
  if (ctx.state.screen !== "battle") return;
  /* 緊急ミッション本戦中はやり直し不可（リタイアのみ） */
  if (ctx.battle.emergencyRaidActive()) return;
  var ptm = ctx.ui.isPtmBattle();
  ctx.ui.askMenuConfirm("最初からやり直しますか？",
    ptm ? "同じ部屋へ入り直します。HPは部屋に入った時点に戻り、盤面の結晶は配置し直されます。"
        : "同じステージを最初からやり直します。保持中の珠とこのバトルの獲得分は失われます。",
    "最初からやり直す", function () {
      ctx.ui.closeMenuModal(true); // 止めたタイマーは復活させない
      ctx.battle.clearAllBattleTimersForExit();
      ctx.battle.clearSleepSave(); // スリープ途中保存は破棄
      ctx.ui.cancelResultOpening();
      if (ptm) ctx.ptm.ptmRestartRoom();
      else ctx.ui.startMission(ctx.state.currentMissionIndex, true);
    });
});

/* 中断して戻る（新設・確認付き）：全タイマークリア＋スリープ
   途中保存を破棄して、クエスト／PTMの元画面へ安全に戻る */
document.getElementById("menuRetreatBtn").addEventListener("click", function () {
  if (ctx.state.screen !== "battle") return;
  /* 緊急ミッション本戦のリタイア：確認付き討伐失敗扱い
     （active=false・lv据え置き→専用失敗リザルト） */
  if (ctx.battle.emergencyRaidActive()) {
    ctx.ui.askMenuConfirm("リタイアしますか？",
      "討伐失敗扱いとなり、緊急ミッションは終了します（Lvは据え置き。次回再発生時は同Lv・HP満タンでリベンジできます）。回収済みの銀コインは持ち帰れます。",
      "リタイアする", function () {
        ctx.ui.closeMenuModal(true); // 止めたタイマーは復活させない
        ctx.battle.clearBattleTimers(); // 前哨等の残留タイマー掃除
        ctx.battle.finishRaid("emergency", "retire");
      });
    return;
  }
  var ptm = ctx.ui.isPtmBattle();
  ctx.ui.askMenuConfirm("バトルを中断して戻りますか？",
    ptm ? "部屋を中断してマップへ戻ります。盤面の結晶と落としたコインは回収されません（HPと門番の削り具合は保持、時間ペナルティなし）。"
        : "クエスト選択へ戻ります。保持中の珠とこのバトルの獲得分は失われ、途中保存も破棄されます。",
    "中断して戻る", function () {
      ctx.ui.closeMenuModal(true); // 止めたタイマーは復活させない
      ctx.battle.clearAllBattleTimersForExit();
      ctx.battle.clearSleepSave(); // スリープ途中保存は破棄
      ctx.ui.cancelResultOpening();
      if (ptm) ctx.ptm.ptmRetreatToMap();
      else ctx.ui.goMissionSelect(); // 直前エリアの難易度選択へ
    });
});

/* 検証タブ：珠ドロップ強制（メモリ保持のみ・再読み込みで通常） */
document.getElementById("ballForceSel").addEventListener("change", function () {
  ctx.state.ballForceColor = this.value;
  ctx.save.updateEcoTestBadge(); // 左端バッジ（蒼珠100%等）を同期
});

/* 検証タブ：スキル検証（Ver.2026-12-26-33）。
   一時仮解放／一時＋覚醒トグルと全員スキルゲージMAX。
   ENABLE_DEV_TAB=false では結線自体を無効化する */
ctx.ui.refreshAfterDevToggle = function refreshAfterDevToggle() {
  ctx.ui.syncMenuState();
  ctx.save.updateEcoTestBadge();
  ctx.ui.updateMenuActionButtons(); // ホーム・ガチャ所持数へ反映
  if (document.getElementById("partyScreen").classList.contains("show")) {
    ctx.ui.renderPartyScreen();
  }
  if (document.getElementById("dexScreen").classList.contains("show")) {
    ctx.ui.renderDexScreen();
  }
  if (document.getElementById("awakenScreen").classList.contains("show")) {
    ctx.ui.renderAwakenScreen();
  }
  if (document.getElementById("ptmLobbyScreen").classList.contains("show")) {
    ctx.ptm.renderPtmLobby();
  }
  if (document.getElementById("missionScreen").classList.contains("show")) {
    ctx.ui.renderMission();
  }
  if (document.getElementById("homeScreen").classList.contains("show")) {
    ctx.ui.renderHome();
  }
};
[["devUnlockBtn", "unlock", "devUnlockAll"],
 ["devAwakenBtn", "awaken", "devAwakenAll"],
 ["devAllStagesBtn", "allStages", "devAllStages"]].forEach(function (t) {
  document.getElementById(t[0]).addEventListener("click", function () {
    if (!D.ENABLE_DEV_TAB) return;
    ctx.audio.ensureAudio(true);
    /* 切替不可（バトル／PTMラン／リザルト中）は状態を変えず同期のみ */
    ctx.save.setDevTestFlag(t[1], !ctx.state[t[2]]);
    ctx.ui.refreshAfterDevToggle();
  });
});
/* 検証タブ：仮RANK 10（PTM解放テスト、Ver.2026-12-27-55）。
   ONで歯車を閉じてホームを再描画し、解放バナー＋コレット先生の
   PTMチュートリアル（フェーズ1→2→3）をそのまま通し検証できる。
   OFFはメニューを開いたまま元のRANK・ロック表示へ復元するので、
   OFF→ONで何度でも再テストできる */
document.getElementById("devRank10Btn").addEventListener("click", function () {
  if (!D.ENABLE_DEV_TAB) return;
  ctx.audio.ensureAudio(true);
  var turningOn = !ctx.state.devRank10;
  var changed = ctx.save.setDevTestFlag("rank10", turningOn);
  if (!changed || !!ctx.state.devRank10 !== turningOn) {
    ctx.ui.refreshAfterDevToggle(); // 切替不可時は状態を変えず同期のみ
    return;
  }
  if (turningOn) {
    ctx.ui.closeMenuModal();
    ctx.ui.showHomeScreen(); // 再描画＋PTMチュートリアル自動発火
    ctx.save.updateEcoTestBadge();
  } else {
    /* 元RANKが10未満へ戻ったら案内中の吹き出しを畳む（詰まり防止） */
    if (!(ctx.ptm && typeof ctx.ptm.ptmUnlocked === "function" && ctx.ptm.ptmUnlocked()) && ctx.state.ptmTutorial) {
      ctx.ui.cancelPtmTutorial();
    }
    ctx.ui.refreshAfterDevToggle();
  }
});
/* 検証タブ：チュートリアル／紙芝居確認4ボタン（Ver.-97）。
   いずれも再生専用で、既読フラグ・報酬・セーブへ触れない。
   プロローグは名前登録を省略し、古龍の塔はRANK 10条件付き */
[["devReplayPrologueBtn", function () {
    ctx.audio.ensureAudio(true);
    ctx.ui.startPrologue(true);
  }],
 ["devReplayArea4Btn", function () {
    ctx.ui.startStoryReplay("area4Clear");
  }],
 ["devReplayEndingBtn", function () {
    ctx.ui.startStoryReplay("ch1Ending");
  }],
 ["devReplayPtmBtn", function () {
    ctx.ui.startPtmTutorialReplay();
  }],
 ["devReplayEmergencyFullBtn", function () {
    ctx.ui.devReplayEmergencyFullFlow();
  }],
 ["devReplayEmergencyRepeatBtn", function () {
    ctx.ui.devReplayEmergencyRepeatFlow();
  }]].forEach(function (pair) {
  var el = document.getElementById(pair[0]);
  if (!el) return;
  el.addEventListener("click", function () {
    if (ctx.ui.devReplayBlocked()) return;
    pair[1]();
  });
});
document.getElementById("devSkillMaxBtn").addEventListener("click", function () {
  if (!D.ENABLE_DEV_TAB) return;
  if (ctx.state.screen !== "battle" || ctx.state.battleOver) return;
  if (ctx.ui.isPtmBattle() && (ctx.state.ptmRun.transitioning ||
      ctx.state.ptmRun.finished)) return;
  ctx.audio.ensureAudio(true);
  /* スキル持ち全員をストック上限1（即発動可）へ。珠専用N4体
     （noSkill）は addStock 側でも対象外。roundActive・一時停止・
     3点セットには触れない（メニューは開いたまま＝完全一時停止維持） */
  var stocked = 0;
  for (var i = 0; i < 5; i++) {
    var mon = ctx.save.partyMonster(i);
    if (mon && !mon.noSkill) {
      ctx.battle.addStock(i);
      if (ctx.state.laneStock[i] >= ctx.battle.STOCK_MAX) stocked++;
    }
  }
  ctx.battle.updateHud();
  var status = document.getElementById("devSkillStatus");
  if (status) {
    status.textContent = "スキル持ち" + stocked +
      "体をストック1（発動可能）にしました。メニューを閉じてカードをタップ";
  }
  ctx.ui.syncMenuState();
});

/* 検証タブ：PV撮影スタジオ（Ver.-79）。スタジオON/OFFは
   setDevTestFlag("pv") 経由でDEV仮モード保護（退避／復元・
   セーブ完全停止）へ載せる。開始は startMissionNow(idx) 経由で
   未解放ステージも起動でき、大ボス開始は initWave 末尾の
   差し替えフラグを立ててから開始する */
document.getElementById("devPvBtn").addEventListener("click", function () {
  if (!D.ENABLE_DEV_TAB) return;
  ctx.audio.ensureAudio(true);
  var turningOn = !ctx.state.pvStudio;
  ctx.save.setDevTestFlag("pv", turningOn);
  /* Ver.-92：PVスタジオON時（ジェスチャー内）に法螺貝角笛se15の
     取得・デコードと黄金ドラゴンの事前decodeを済ませ、押下同期の
     直前演出（5.22）で初回から確実に出す（5.21・5.25）。冪等 */
  if (turningOn) {
    ctx.audio.loadSample("se15");
    ctx.battle.preloadBossWarning();
  }
  ctx.ui.refreshAfterDevToggle();
});
[["pvStartBtn", false], ["pvStartRaidBtn", true]].forEach(function (pair) {
  document.getElementById(pair[0]).addEventListener("click", function () {
    if (!D.ENABLE_DEV_TAB || !ctx.state.pvStudio) return;
    ctx.audio.ensureAudio(true);
    /* Ver.-89大ボス突入ジェスチャー内：着弾PNG先行decode＋
       clear BGM無音アンロック＋BGMフェード＋直前演出アーム。
       通常開始（pair[1]=false）では一切行わない */
    ctx.state.pvIntroArmed = !!pair[1];
    if (pair[1]) {
      /* Ver.-90：円形ドラゴン画像の読み込み漏れ防止＋PV STUDIO
         パネル自動収納（復帰ドットのみ）。通常開始・他ボタンでは
         pvHudHidden を立てない */
      ctx.battle.preloadBossWarning();
      ctx.audio.loadSample("se15"); // Ver.-92 角笛事前デコード（冪等）
      ctx.battle.pvLoadRaidImages();
      ctx.audio.unlockClearBgm();
      ctx.state.pvIntroDeferBgm = true;
      ctx.audio.fadeOutBgm(200);
      ctx.state.pvHudHidden = true;
    }
    var sel = document.getElementById("pvMissionSel");
    var idx = sel ? parseInt(sel.value, 10) : 0;
    if (!(idx >= 0 && idx < ctx.save.MISSIONS.length)) idx = 0;
    ctx.state.pvRaidPending = pair[1];
    ctx.state.pvEmergencyBusy = false;
    ctx.ui.closeMenuModal(true); // 止めたタイマーは復活させない
    ctx.battle.clearAllBattleTimersForExit();
    ctx.ui.startMissionNow(idx);
    ctx.battle.pvSyncHud();
  });
});
/* PV操作パネル（メニュー外の浮動HUD）：撮影中ギミックは
   バトル内切替の別フラグ。HUD非表示は極小ドットで復帰する */
[["pvCoinBtn", "pvCoinRefill"], ["pvKakashiBtn", "pvKakashi"],
 ["pvSkillBtn", "pvSkillLoop"], ["pvAutoBtn", "pvAutoDemo"]]
.forEach(function (pair) {
  document.getElementById(pair[0]).addEventListener("click", function () {
    if (!ctx.battle.pvStudioActive()) return;
    ctx.audio.ensureAudio(true);
    ctx.state[pair[1]] = !ctx.state[pair[1]];
    if (pair[1] === "pvAutoDemo" && ctx.state.pvAutoDemo) {
      ctx.state.pvAutoNextAt = 0; // 即デモ開始
    }
    ctx.battle.pvSyncHud();
  });
});
document.getElementById("pvEmergencyBtn").addEventListener("click", function () {
  if (!ctx.battle.pvStudioActive()) return;
  ctx.audio.ensureAudio(true);
  ctx.audio.unlockClearBgm(); // Ver.-89：討伐後clearの事前アンロック
  ctx.battle.pvEmergencySequence();
});
document.getElementById("pvRetakeBtn").addEventListener("click", function () {
  if (!ctx.battle.pvStudioActive()) return;
  ctx.audio.ensureAudio(true);
  ctx.battle.pvRetake();
});
[["pvArmLBtn", 0], ["pvBiteBtn", 1], ["pvArmRBtn", 2]].forEach(function (pair) {
  document.getElementById(pair[0]).addEventListener("click", function () {
    if (!ctx.battle.pvStudioActive()) return;
    ctx.audio.ensureAudio(true);
    ctx.battle.pvRaidPartAction(pair[1]);
  });
});
/* 特大カットイン（PV用・Ver.-80）：DEVメニュー／PV操作パネル
   共通の再生ボタン。pvStudioActive() 配下でのみ再生する */
document.querySelectorAll("[data-pv-cutin]").forEach(function (b) {
  b.addEventListener("click", function () {
    if (!ctx.battle.pvStudioActive()) return;
    ctx.audio.ensureAudio(true);
    ctx.battle.pvPlayCutin(b.getAttribute("data-pv-cutin"));
  });
});
document.getElementById("pvHideBtn").addEventListener("click", function () {
  if (!ctx.battle.pvStudioActive()) return;
  ctx.state.pvHudHidden = true;
  ctx.battle.pvSyncHud();
});
document.getElementById("pvDot").addEventListener("click", function () {
  ctx.state.pvHudHidden = false;
  ctx.battle.pvSyncHud();
});

/* 検証タブ：3色即テスト投下（通常クエスト中のみ・金珠は本番演出） */
[["devDropBlue", "blue"], ["devDropRed", "red"], ["devDropGold", "gold"]]
  .forEach(function (pair) {
    document.getElementById(pair[0]).addEventListener("click", function () {
      ctx.audio.ensureAudio(true);
      ctx.ui.closeMenuModal(); // 先に閉じてバトルへ復帰してから出現させる
      ctx.battle.devDropBall(pair[1]);
    });
  });

/* 検証タブ：現ステージの珠進捗だけリセット（確認付き）。
   珠開放フラグ・初回コンプ受取済みフラグのみ初期化し、
   所持キャラ・コイン・他ステージ・レコードは消さない */
document.getElementById("devStageResetBtn").addEventListener("click", function () {
  if (ctx.state.screen !== "battle" || ctx.ui.isPtmBattle()) return;
  var mission = ctx.save.MISSIONS[ctx.state.currentMissionIndex];
  if (!mission) return;
  ctx.ui.askMenuConfirm("珠進捗だけリセットしますか？",
    "「" + mission.name + "（" + mission.level + "）」の珠開放とコンプ報酬受取済みだけを初期化します。所持モンスター・コイン・他ステージ・レコードは消えません。",
    "珠進捗をリセット", function () {
      var def = ctx.save.STAGE_BOXES[mission.difficulty];
      mission.boxes = def ? def.boxes.map(function () { return false; }) : [];
      mission.compClaimed = false;
      ctx.save.persistSave();
      var status = document.getElementById("devBallStatus");
      if (status) {
        status.textContent = "「" + mission.name + "」の珠進捗をリセットしました";
      }
      ctx.ui.syncMenuState();
    });
});

/* 検証タブ：物理7項目を確定値へ戻す（厚み0.15／重さ×1.00／
   摩擦1.10／着地ピタッと／速さ×0.60／前後1.70／横傾斜0.03） */
ctx.ui.resetPhysicsToDefaults = function resetPhysicsToDefaults() {
  ctx.phys.P.thick = ctx.phys.DEFAULTS.thick;
  ctx.phys.P.coinWeight = ctx.phys.DEFAULTS.coinWeight;
  ctx.phys.P.friction = ctx.phys.DEFAULTS.friction;
  ctx.phys.P.landSlide = ctx.phys.DEFAULTS.landSlide;
  ctx.phys.P.pusherSpeed = ctx.phys.DEFAULTS.pusherSpeed;
  ctx.phys.P.stroke = ctx.phys.DEFAULTS.stroke;
  ctx.phys.P.slope = ctx.phys.DEFAULTS.slope;
  ctx.phys.rebuildSlabs();
  ctx.phys.bodies.forEach(function (b) {
    if (b.kind === "coin" || b.kind === "box") ctx.phys.refreshShape(b);
    b.asleep = false; b.sleepT = 0;
  });
  ctx.ui.applyDefaultsToUI();
};
document.getElementById("physicsResetBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.resetPhysicsToDefaults();
});

ctx.state.soundBtn = document.getElementById("soundBtn");

ctx.state.soundBtn.addEventListener("click", function () {
  // 音ON/OFFはすべてのBGM・SEに効く（audio.setSoundOn 内で
  // SEマスターゲインとBGM要素のミュート／復帰を一括処理）
  var on = ctx.audio.setSoundOn(!ctx.audio.isSoundOn());
  ctx.state.soundBtn.textContent = on ? "ON" : "OFF";
  ctx.state.soundBtn.classList.toggle("on", on);
  ctx.state.soundBtn.setAttribute("aria-pressed", on ? "true" : "false");
});

/* 省電力モード＆テスト検証スイッチ（設定モーダル）。変更は即保存し、
   バッジと（ロビー表示中なら）PTMロビーの制限時間表示へ反映する */
document.getElementById("ecoModeBtn").addEventListener("click", function () {
  ctx.state.ecoMode = !ctx.state.ecoMode;
  ctx.save.persistEcoTest();
  ctx.ui.applyEcoMode(); // DPR上限・body.eco-mode・バッジを即反映
  ctx.ui.syncEcoTestUI();
});

var rankingOptInBtn = document.getElementById("rankingOptInBtn");
if (rankingOptInBtn) {
  rankingOptInBtn.addEventListener("click", function () {
    var nextOn = (ctx.save.saveData.rankingOptIn === false);
    ctx.save.saveData.rankingOptIn = nextOn;
    ctx.save.persistSave();
    ctx.ui.syncRankingOptInUI();
    ctx.ui.updateTowerRankFooterNote();
    if (!nextOn && !ctx.save.devTestActive() && ctx.save.saveData.playerId) {
      ctx.ui.apiFetch("/api/tower/delete", {
        method: "POST",
        body: { player_id: ctx.save.saveData.playerId }
      }).catch(function () { return null; });
    }
  });
}

var questPrepToggleBtn = document.getElementById("questPrepToggleBtn");
if (questPrepToggleBtn) {
  questPrepToggleBtn.addEventListener("click", function () {
    ctx.save.saveData.skipQuestPrep =
      !(ctx.save.saveData.skipQuestPrep === true);
    ctx.save.persistSave(); // DEV中は既存遮断でメモリのみ
    ctx.ui.syncQuestPrepUI();
  });
}

var trRefreshBtn = document.getElementById("towerRankRefreshBtn");
if (trRefreshBtn) trRefreshBtn.addEventListener("click", function () {
  ctx.audio.ensureAudio(true);
  ctx.ui.fetchTowerRanking();
});
var trCloseBtn = document.getElementById("towerRankCloseBtn");
if (trCloseBtn) trCloseBtn.addEventListener("click", function () {
  ctx.ui.closeTowerRankingModal();
});
var trFootCloseBtn = document.getElementById("towerRankFootCloseBtn");
if (trFootCloseBtn) trFootCloseBtn.addEventListener("click", function () {
  ctx.ui.closeTowerRankingModal();
});
var trModal = document.getElementById("towerRankingModal");
if (trModal) trModal.addEventListener("click", function (e) {
  if (e.target === trModal) ctx.ui.closeTowerRankingModal();
});

document.getElementById("ptmTest60Btn").addEventListener("click", function () {
  ctx.state.ptmTest60 = !ctx.state.ptmTest60;
  ctx.save.persistEcoTest();
  ctx.ui.syncEcoTestUI();
  if (document.getElementById("ptmLobbyScreen").classList.contains("show")) {
    ctx.ptm.renderPtmLobby();
  }
});

document.getElementById("ptmForceGimmickSel").addEventListener("change", function () {
  ctx.state.ptmForceGimmick = this.value;
  ctx.save.persistEcoTest();
  ctx.ui.syncEcoTestUI();
  if (document.getElementById("ptmLobbyScreen").classList.contains("show")) {
    ctx.ptm.renderPtmLobby();
  }
});

ctx.state.panel = document.getElementById("panel");

ctx.state.tuneBtn = document.getElementById("tuneBtn");

ctx.state.tuneBtn.addEventListener("click", function () {
  ctx.state.panel.classList.toggle("open");
  ctx.state.tuneBtn.setAttribute("aria-expanded", ctx.state.panel.classList.contains("open") ? "true" : "false");
});

/* 歯車メニュー：設定／遊び方／検証の3タブ（Ver.-23） */
ctx.state.menuModal = document.getElementById("menuModal");

document.getElementById("gearBtn").addEventListener("click", function () {
  ctx.audio.ensureAudio();
  ctx.ui.openMenuModal();
});

document.getElementById("menuClose").addEventListener("click", function () {
  ctx.ui.closeMenuModal();
});

ctx.state.menuModal.addEventListener("pointerdown", function (e) {
  if (e.target === ctx.state.menuModal) ctx.ui.closeMenuModal();
});

window.addEventListener("keydown", function (e) {
  if (e.key === "Escape") ctx.ui.closeMenuModal();
});

/* 操作ガイド：初回コイン投入か起動3秒後に自動でフェードアウトし、
   プレイ中の盤面手前を遮らない */
ctx.state.toastEl = document.getElementById("toast");

ctx.state.guideHidden = false;

setTimeout(function () {
  if (!ctx.state.guideHidden && ctx.state.screen === "battle" &&
      !ctx.state.openingActive &&
      !ctx.battle.emergencyRaidActive()) {
    ctx.state.toastEl.classList.add("show");
  }
}, 400);
 // 開幕セットアップ中は出さず、ROUND 1/3表示後に見せる
setTimeout(function () {
  if (ctx.state.screen === "battle" && !ctx.state.openingActive &&
      !ctx.battle.emergencyRaidActive()) ctx.ui.hideGuide();
}, 3000);
 // バトル開始後3秒で完全撤去（ミッション選択中は消さない）
/* ガイド撤去（音声の有効化は画面のどこへのタップでも行うリスナーを
   音声セクションで登録済み。コイン投入を待たずにBGM・SEが鳴り始める） */
window.addEventListener("pointerdown", function () {
  if (ctx.state.screen === "battle") ctx.ui.hideGuide();
}, true);

ctx.ui.bindSlider("thick", "thickOut", function(v){return v.toFixed(2);}, function (v) {
  ctx.phys.P.thick = v; // 厚みだけ変える。台の高さ（直径分）は変えない
  ctx.phys.rebuildSlabs();
  ctx.phys.bodies.forEach(function (b) { if (b.kind === "coin") { ctx.phys.refreshShape(b); b.asleep = false; b.sleepT = 0; } });
});

ctx.ui.bindSlider("coinWeight", "coinWeightOut", function(v){return "×"+v.toFixed(2);}, function (v) {
  ctx.phys.P.coinWeight = v; // コイン質量2.0×倍率、Boxはコイン2枚分の比率を維持
  ctx.phys.bodies.forEach(function (b) {
    if (b.kind === "coin" || b.kind === "box") {
      ctx.phys.refreshShape(b);
      if (!b.counted && !b.sideFallen) { b.asleep = false; b.sleepT = 0; }
    }
  });
});

ctx.ui.bindSlider("fric", "fricOut", function(v){return v.toFixed(2);}, function (v) {
  ctx.phys.P.friction = v;
  ctx.phys.bodies.forEach(function (b) { b.asleep = false; b.sleepT = 0; });
});

ctx.ui.bindSlider("landSlide", "landSlideOut",
  function(v){ return v <= 0 ? "ピタッと" : Math.round(v * 100) + "%"; },
  function (v) { ctx.phys.P.landSlide = v; });
 // 次に着地するコインから反映
ctx.ui.bindSlider("speed", "speedOut", function(v){return "×"+v.toFixed(2);}, function (v) { ctx.phys.P.pusherSpeed = v; });

ctx.ui.bindSlider("stroke", "strokeOut", function(v){return v.toFixed(2);}, function (v) { ctx.phys.P.stroke = v; });

ctx.ui.bindSlider("slope", "slopeOut", function(v){return v.toFixed(2);}, function (v) {
  ctx.phys.P.slope = v; ctx.phys.rebuildSlabs();
  ctx.phys.bodies.forEach(function (b) { b.asleep = false; b.sleepT = 0; });
});

/* Ver.-23：旧2色時代の珠スライダー2本は削除。ドロップ確率は
   本番固定（100%出現・蒼88/紅10/金2）＋検証タブの
   珠ドロップ強制のみで決まる */
};
return ctx.ui;
};
