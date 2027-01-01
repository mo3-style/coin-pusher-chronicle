/* COIN PUSHER CHRONICLE マスターデータ・定数群（Step 1分離）
   index.html 本体から移した副作用のない純粋な定数・マスターデータ。
   本体は window.CPC.DATA を var D = window.CPC.DATA; で受け取る。
   実行中に書き換わるもの（P／LANE_CSS_COLORS等）は初期値のみここに
   置き、本体側でコピーして使う。MISSIONSは INITIAL_MISSIONS を
   cloneInitialMissions() でディープコピーして生成する。 */
window.CPC = window.CPC || {};
(function () {
"use strict";

/* 検証タブの単一フラグ（Ver.2026-12-25-23）。falseにすると
   設定メニューの「検証」タブ・検証UI・左端テストバッジが丸ごと
   非表示になり、珠ドロップ強制とPTMテスト設定も無効化される
   （公開時はここ1か所を false にするだけ）。
   Ver.2026-12-27-58：公開候補版として false へ切替済み。
   Ver.2026-12-29-83：ソースは false 固定のまま、合言葉URL
   （#dev=...）のハッシュ照合に成功したセッションだけメモリ上で
   true へ上書きして検証UIを解放する（手動で true へ戻す運用は
   失効。平文はコード・資料のどこにも書かない）。
   Ver.2026-12-29-84：ホーム画面PWA全画面対応として、タイトル
   版表記／スリープ再開見出しの5回連打→専用パスワードモーダル
   でも同じハッシュ照合（auth.verify 共通）で解放できるように
   した（ソースは引き続き false 固定） */
var ENABLE_DEV_TAB = false;
var CPC_API_BASE = "https://cpc-api.mo3-style-com.workers.dev";

/* ===== 物理・基本定数 ===== */
var DEFAULTS = { thick: 0.15, coinWeight: 1.00, friction: 1.10, landSlide: 0, pusherSpeed: 0.60, stroke: 1.70, slope: 0.03 };
var P = { thick: DEFAULTS.thick, coinWeight: DEFAULTS.coinWeight, friction: DEFAULTS.friction, landSlide: DEFAULTS.landSlide, pusherSpeed: DEFAULTS.pusherSpeed, stroke: DEFAULTS.stroke, slope: DEFAULTS.slope };
var COIN_R = 0.5, COIN_MASS = 2.0, MAX_COINS = 160, GRAV = -24; // コインの重さは従来（1.0）の2倍。台上が180枚超で詰まらないよう上限も抑える
var BALL_R = 0.62; // コイン直径1.0より一回り大きい直径1.24
var SKILL_BOX_SIZE = 0.92, SKILL_BOX_HALF = SKILL_BOX_SIZE / 2;
var BALL_DEFAULTS = { chance: 100, redRate: 10, goldRate: 2 }; // 3色珠本番：各WAVE全滅時100%出現・蒼珠88%/紅珠10%/金珠2%
/* スキルチャージ必要枚数（案B・Ver.-73で軽減）。バランス調整は
   ここ1箇所だけを変更する。通常攻撃用 need（1〜3枚）とは別物。
   未覚醒 N12／R16／SR24／SSR30、覚醒後 N10／R14／SR21／SSR27 */
var SKILL_CHARGE_NEED = {
  normal:   { N: 12, R: 16, SR: 24, SSR: 30 },
  awakened: { N: 10, R: 14, SR: 21, SSR: 27 }
};
var CHARGE_NEED_BY_RARITY = SKILL_CHARGE_NEED.normal;
var AWAKEN_CHARGE_NEED = SKILL_CHARGE_NEED.awakened;
var STOCK_MAX = 1;

/* ===== 音声マップ ===== */
var SAMPLE_URLS = {
  se03: "assets/se_03_coin_get_smooth.m4a",
  se01: "assets/se_01_skill_cutin_ally.m4a",
  se12: "assets/se_12_attack_hit_voice.m4a",
  se13: "assets/se_13_player_damage_voice.m4a",
  se14: "assets/se_14_critical_hit_voice.m4a",
  se05: "assets/se_05_box_orb_get.m4a",
  se06: "assets/se_06_skill_god_pusher.m4a",
  se07: "assets/se_07_skill_wall_barrier.m4a",
  se08: "assets/se_08_skill_daipan_impact.m4a",
  se09: "assets/se_09_skill_stop_time.m4a",
  se10: "assets/se_10_mission_complete.m4a",
  se11: "assets/se_11_boss_warning_roar.m4a",
  se15: "assets/se_15_war_horn.m4a" /* Ver.-92 法螺貝戦角笛（3.76秒・無加工） */
};
var BGM_URLS = { // 軽量AAC版（64kbps・faststart、Ver.2026-12-26-29で96→64kbps）。鳴らす曲だけ取得する
  bgm05: "assets/bgm_05_clear_hero_reward_loop.m4a",
  bgm06: "assets/bgm_06_menu_palace_at_dawn_loop.m4a",
  bgm07: "assets/bgm_07_battle_golden_hour_duel_loop.m4a",
  bgm08: "assets/bgm_08_boss_steel_against_the_throne_loop.m4a",
  bgm09: "assets/bgm_09_battle2_fair_winds_ahead_loop.m4a",
  bgm10: "assets/bgm_10_battle3_through_the_molten_gate_loop.m4a",
  bgm11: "assets/bgm_11_ptm_gilded_vault_standoff_loop.m4a",
  bgm12: "assets/bgm_12_battle4_steel_beneath_the_aurora_loop.m4a",
  bgm13: "assets/bgm_13_boss_eclipse_throne_loop.m4a" /* 第一章ラスボス専用（Ver.1.1 Phase3） */
};
var BGM_ASSET = { menu: "bgm06", battle: "bgm07", battle2: "bgm09", battle3: "bgm10", battle4: "bgm12", ptm: "bgm11", final: "bgm08", clear: "bgm05", eclipseBoss: "bgm13" };
/* BGM個別音量（Ver.2026-12-26-30で従来0.35〜0.48の約1.4倍、
   0.50〜0.67帯へ引き上げ。曲同士の相対バランスは従来通り） */
var BGM_VOL = { menu: 0.50, battle: 0.59, battle2: 0.63, battle3: 0.63, battle4: 0.60, ptm: 0.59, final: 0.67, clear: 0.64, eclipseBoss: 0.67 };
var FALL_PITCH_STEPS = [1.00, 1.122, 1.260, 1.498, 1.682, 2.00];

/* ===== モンスター・属性・覚醒定数 ===== */
var MONSTERS = {
  fire_n:   { id:"fire_n",   element:"fire",  rarity:"N",  name:"ヒノコ",         hp:320, atk:110, need:1, skillName:"ひのこヒート",     short:"ヒート",   effect:"critBuff",    role:"crit-up", duration:8, awakenDuration:9.5, critBonus:0.30, awakenCritBonus:0.35, coins:2, skillDesc:"8.0秒間、味方全員のクリティカル率＋30%＋盤面にコイン2枚落下", battleSprite:"assets/monsters/fire_n.webp" , artPos:"46% 36%", artScale:1.95 },
  fire_r:   { id:"fire_r",   element:"fire",  rarity:"R",  name:"サラマン",       hp:520, atk:330, need:2, skillName:"コンボブースト",   short:"コンボ", effect:"comboBoost",  role:"combo-boost", duration:10, awakenDuration:12, awakenCoins:2, skillDesc:"10.0秒間、コンボ維持を約2.5秒へ延長し、落下1枚でコンボ＋2", battleSprite:"assets/monsters/fire_r.webp" , artPos:"50% 34%", artScale:1.95 },
  fire_sr:  { id:"fire_sr",  element:"fire",  rarity:"SR", name:"フレアインプ",   hp:780, atk:440, need:2, skillName:"台パン",             short:"台パン",   effect:"taipan",      skillDesc:"台をドンッと叩く一撃衝撃で、落ちかけのコイン・スキルBOX・ボム・マグマ玉を一気に手前へ跳ねさせる（1回）", battleSprite:"assets/monsters/fire_sr.webp" , artPos:"50% 34%", artScale:1.9 },
  water_n:  { id:"water_n",  element:"water", rarity:"N",  name:"ミズィ",         hp:400, atk:95,  need:1, skillName:"しずくヒール",       short:"ヒール",   effect:"heal",        healRate:0.25, skillDesc:"パーティ最大HPの25%を回復", battleSprite:"assets/monsters/water_n.webp" , artPos:"50% 38%", artScale:1.9 },
  water_r:  { id:"water_r",  element:"water", rarity:"R",  name:"アクアフィン",   hp:640, atk:290, need:2, skillName:"タイダルヒール",     short:"タイダル", effect:"healCoins",   healRate:0.45, coins:3, skillDesc:"パーティ最大HPの45%を回復＋盤面のランダム位置にコイン3枚落下", battleSprite:"assets/monsters/water_r.webp" , artPos:"52% 36%", artScale:1.9 },
  water_sr: { id:"water_sr", element:"water", rarity:"SR", name:"アクアドラゴン", hp:920, atk:480, need:3, skillName:"時間凍結",       short:"時間凍結", effect:"stop",        skillDesc:"5秒間、敵の攻撃カウントを停止＋0.5秒長押しの自動連打解禁（プッシャーは通常通り。盤面ギミックの凍結とは別）", battleSprite:"assets/monsters/water_sr.webp" , artPos:"46% 40%", artScale:1.9 },
  wood_n:   { id:"wood_n",   element:"wood",  rarity:"N",  name:"コノハ",         hp:420, atk:90,  need:1, skillName:"リーフバリア",       short:"バリア",   effect:"barrier",     skillDesc:"次に受ける敵の攻撃ダメージを50%軽減（1回発動で消費）", battleSprite:"assets/monsters/wood_n.webp" , artPos:"50% 42%", artScale:1.85 },
  wood_r:   { id:"wood_r",   element:"wood",  rarity:"R",  name:"リーフホーン",   hp:580, atk:130, need:2, skillName:"左壁", short:"左壁", effect:"leftWall", role:"wall-left", duration:9, awakenDuration:10.5, skillDesc:"9秒間、左側のみエネルギー壁を展開", battleSprite:"assets/monsters/wood_r.webp" , artPos:"50% 40%", artScale:1.9 },
  wood_sr:  { id:"wood_sr",  element:"wood",  rarity:"SR", name:"フォレストウルフ", hp:900, atk:230, need:1, skillName:"両壁",             short:"両壁",     effect:"wall",        role:"wall-both", duration:10.5, awakenDuration:12, skillDesc:"一定時間、左右にエネルギー壁を展開（10.5秒）", battleSprite:"assets/monsters/wood_sr.webp" , artPos:"54% 40%", artScale:1.9 },
  light_n:  { id:"light_n",  element:"light", rarity:"N",  name:"ピカリ",         hp:350, atk:210, need:2, skillName:"コインドロップ",     short:"ドロップ", effect:"coinRain",    coins:5,  skillDesc:"盤面のランダム位置にコインを5枚降らせる", battleSprite:"assets/monsters/light_n.webp" , artPos:"50% 40%", artScale:1.9 },
  light_r:  { id:"light_r",  element:"light", rarity:"R",  name:"ルミナス",       hp:540, atk:195, need:2, skillName:"ゴールドシャワー",   short:"シャワー", effect:"coinRain",    coins:6,  skillDesc:"盤面のランダム位置にコインを6枚降らせる", battleSprite:"assets/monsters/light_r.webp" , artPos:"46% 38%", artScale:1.9 },
  light_sr: { id:"light_sr", element:"light", rarity:"SR", name:"ゴッドドラゴン", hp:820, atk:360, need:3, skillName:"神威衝",         short:"神威衝",   effect:"godPusher",   duration:6.5, awakenDuration:8, skillDesc:"6.5秒間、プッシャースピードアップ＆手前まで押し出す", battleSprite:"assets/monsters/light_sr.webp" , artPos:"48% 40%", artScale:1.9 },
  dark_n:   { id:"dark_n",   element:"dark",  rarity:"N",  name:"ヤミィ",         hp:300, atk:230, need:2, skillName:"ダークスロウ",       short:"スロウ",   effect:"slowTurn",    skillDesc:"ターゲット中の敵1体の攻撃ターンを＋5ターン延長", battleSprite:"assets/monsters/dark_n.webp" , artPos:"50% 42%", artScale:1.9 },
  dark_r:   { id:"dark_r",   element:"dark",  rarity:"R",  name:"ナイトメア",     hp:520, atk:380, need:3, skillName:"シャドウカース",     short:"カース",   effect:"takenDebuff", skillDesc:"10秒間、敵全体に与えるダメージを1.5倍にする", battleSprite:"assets/monsters/dark_r.webp" , artPos:"52% 40%", artScale:1.9 },
  dark_sr:  { id:"dark_sr",  element:"dark",  rarity:"SR", name:"シャドウドラゴン", hp:860, atk:510, need:3, skillName:"終焉衝",         short:"終焉衝",   effect:"endPusher",   skillDesc:"プッシャーが奥まで引き込んでから一気に押し出す×2往復", battleSprite:"assets/monsters/dark_sr.webp" , artPos:"50% 40%", artScale:1.9 },
  /* エリア2「蒼海の海賊船」の6体。battleSprite＝透過立ち絵（敵・カード・編成・図鑑・カットイン共通。
     カード類は artPos/artScale で顔〜上半身トリミング）。レヴィアードは新段階SSR。
     battleScale＝ザコ基準の表示倍率
     （クラーケス約1.3倍／レヴィアード約1.55倍）、attackPattern＝
     敵攻撃モーション（突進rush／射撃shot）。
     数値は設計上のHP・スキル倍率・効果を取り入れ、必要
     コスト10〜26は現行の必要コイン1〜3へ比率マッピング
     （N=1／R=2／SR・SSR=3）。ATKは既存SR水準に合わせ
     ココガニ135→150・クラーケス245→320・レヴィアード330→450
     だけ微調整し、他は設計通り */
  penguid:  { id:"penguid",  element:"water", rarity:"R",  name:"ペンギード",     hp:550, atk:155, need:2, skillName:"お宝ポン！", short:"お宝ポン", effect:"treasurePon", role:"treasure-bounce", coins:2, skillDesc:"盤面の珠・スキルBOX・結晶を手前へピョンと跳ねさせる＋盤面にコイン2枚落下", battleSprite:"assets/monsters/penguid.webp", seaMonster:true, artPos:"52% 40%", artScale:2.2, battleScale:1.0, attackPattern:"rush" },
  cocogani: { id:"cocogani", element:"wood",  rarity:"R",  name:"ココガニ",       hp:720, atk:150, need:2, skillName:"クラッシュエール", short:"エール", effect:"atkBuff", skillDesc:"10秒間、味方全員の攻撃力を1.3倍にする", battleSprite:"assets/monsters/cocogani.webp", seaMonster:true, artPos:"52% 44%", artScale:2.15, battleScale:1.02, attackPattern:"rush" },
  krakes:   { id:"krakes",   element:"dark",  rarity:"SR", name:"クラーケス",     hp:780, atk:290, need:3, skillName:"大海震",   short:"大海震", effect:"seaQuake", role:"quake-bomb-convert", convertCoins:2, awakenConvertCoins:4, skillDesc:"ボムを即解除（1個につき2枚コイン化）し、プッシャーを止めて中波でタメてから引き潮で手前へ回収する", battleSprite:"assets/monsters/krakes.webp", seaMonster:true, artPos:"50% 41%", artScale:2.2, battleScale:1.30, attackPattern:"shot" },
  leviard:  { id:"leviard",  element:"water", rarity:"SSR", name:"レヴィアード",   hp:1180, atk:580, need:3, skillName:"アビス・ダブル", short:"アビス",     effect:"abyssDouble", role:"double-count", duration:5, awakenDuration:6.5, skillDesc:"5.0秒間、手前落下1枚が攻撃・ゲージ・コンボ2倍カウント＋大波動で手前へ押し出す", battleSprite:"assets/monsters/leviard.webp", seaMonster:true, artPos:"48% 36%", artScale:2.3, battleScale:1.55, attackPattern:"shot" },
  /* エリア2の新規Nランク2体。エリア2の蒼珠枠／コンプ報酬で入手でき
     （ballDrop）、ガチャ対象外のまま。
     敵サイズはNザコ同等〜やや小ぶり（battleScale 0.9前後） */
  kamomeppo:{ id:"kamomeppo",element:"water", rarity:"N",  name:"カモメッポ",     hp:380, atk:105, need:1, skillName:"ボムつつき",       short:"ボムつつき",     effect:"bombPeck", role:"bomb-fuse", coins:3, skillDesc:"盤面にコイン3枚落下＋時限ボムの導火線を＋4秒延長", battleSprite:"assets/monsters/kamomeppo.webp", seaMonster:true, ballDrop:true, artPos:"50% 41%", artScale:2.3, battleScale:0.92, attackPattern:"rush" },
  yadobarrel:{ id:"yadobarrel",element:"fire", rarity:"N",  name:"ヤドバレル",     hp:420, atk:85, need:1, skillName:"バレルプッシュ",   short:"バレル",     effect:"barrelPush", role:"pusher-push", coins:2, skillDesc:"プッシャーが1回ぐっと前進＋盤面にコイン2枚落下", battleSprite:"assets/monsters/yadobarrel.webp", seaMonster:true, ballDrop:true, artPos:"47% 43%", artScale:2.5, battleScale:0.90, attackPattern:"rush" },
  /* エリア3「灼熱の溶岩神殿」の6体。立ち絵透過・
     カットイン分離・カード顔トリミングはエリア2と同じ仕様。
     seaMonster は専用アート扱い（ティントなし・ガチャ対象外）の
     共通フラグとして流用し、volcanoMonster でエリア3と区別する。
     サイズ：N小ぶり〜標準／R標準／SR約1.3倍／SSR約1.52倍。
     攻撃：N・R突進、ヘルベロス射撃（紫炎弾）、ヴォルガドラ
     ブレス（射撃モーション流用） */
  hinotokage:{ id:"hinotokage",element:"fire", rarity:"N",  name:"ヒノトカゲ",     hp:390, atk:110, need:1, skillName:"ミニシェイク",   short:"シェイク",   effect:"miniShake",   role:"mini-shake", coins:2, skillDesc:"盤面を軽く揺らして手前へ寄せる＋盤面にコイン2枚落下", battleSprite:"assets/monsters/hinotokage.webp", seaMonster:true, volcanoMonster:true, ballDrop:true, artPos:"46% 38%", artScale:2.3, battleScale:0.92, attackPattern:"rush" },
  sumibozu:  { id:"sumibozu",  element:"dark", rarity:"N",  name:"スミボーズ",     hp:410, atk:90,  need:1, skillName:"スミかくし",         short:"スミかくし",   effect:"sumiHide",    role:"enemy-delay-all", skillDesc:"敵全体の攻撃カウント＋2", battleSprite:"assets/monsters/sumibozu.webp", seaMonster:true, volcanoMonster:true, ballDrop:true, artPos:"50% 42%", artScale:2.3, battleScale:0.90, attackPattern:"rush" },
  magmadon:  { id:"magmadon",  element:"fire", rarity:"R",  name:"マグマドン",       hp:590, atk:150, need:2, skillName:"マグマクール",     short:"クール",     effect:"magmaCool", role:"heal-magma-convert", healRate:0.20, awakenHealRate:0.24, convertCoins:2, awakenConvertCoins:4, skillDesc:"パーティ最大HPの20%回復＋盤面のマグマ玉を消去（1個につき2枚コイン化）", battleSprite:"assets/monsters/magmadon.webp", seaMonster:true, volcanoMonster:true, artPos:"47% 36%", artScale:2.2, battleScale:1.0, attackPattern:"rush" },
  obsiknight:{ id:"obsiknight",element:"dark", rarity:"R",  name:"オブシナイト",     hp:700, atk:160, need:2, skillName:"右壁", short:"右壁", effect:"rightWall", role:"wall-right", duration:12, awakenDuration:14, coins:3, skillDesc:"12秒間、右側のみエネルギー壁を展開＋盤面にコイン3枚落下", battleSprite:"assets/monsters/obsiknight.webp", seaMonster:true, volcanoMonster:true, artPos:"50% 32%", artScale:2.4, battleScale:1.02, attackPattern:"rush" },
  helberos:  { id:"helberos",  element:"dark", rarity:"SR", name:"ヘルベロス",       hp:800, atk:300, need:3, skillName:"獄炎引力",   short:"獄炎引力", effect:"magnet", role:"magnet-magma-convert", convertCoins:3, awakenConvertCoins:5, skillDesc:"マグマ玉を一掃（1個につき3枚コイン化）し、炎のコアにコイン・珠・BOX・結晶（最大14個）を球状に集め、塊ごと転がして押し出す", battleSprite:"assets/monsters/helberos.webp", seaMonster:true, volcanoMonster:true, artPos:"52% 36%", artScale:2.2, battleScale:1.30, attackPattern:"shot" },
  volgadra:  { id:"volgadra",  element:"fire", rarity:"SSR",name:"ヴォルガドラ",     hp:1200,atk:600, need:3, skillName:"インフェルノ・オール", short:"インフェルノ", effect:"infernoAll", role:"all-lane", duration:6, awakenDuration:7.5, coins:12, awakenCoins:15, skillDesc:"盤面にコイン12枚を大量落下＋6.0秒間、どのレーンに落ちても全5レーンの攻撃チャージが進行", battleSprite:"assets/monsters/volgadra.webp", seaMonster:true, volcanoMonster:true, artPos:"50% 32%", artScale:2.3, battleScale:1.52, attackPattern:"shot" },
  /* エリア4「月夜の雪原」の6体（全33体）。立ち絵透過・カットイン分離・
     カード顔トリミングはエリア2・3と同じ仕様。seaMonster は専用
     アート扱い（ティントなし・ガチャ対象外）の共通フラグとして
     流用し、snowMonster でエリア4と区別する。覚醒倍率・回復率は
     設計上の確定値（awakenHealRate等）で汎用計算を上書き。
     サイズ：N小ぶり／R標準／SR約1.3倍／SSR約1.52倍。
     攻撃：ユキダマ／ツララコ／スノウハンマー突進、他は射撃 */
  yukidama:  { id:"yukidama",  element:"water",rarity:"N",  name:"ユキダマ",       hp:480, atk:95,  need:1, skillName:"スノーロール",       short:"スノー",     effect:"snowRoll",      role:"freeze-progress", coins:4, skillDesc:"盤面にコイン4枚落下＋凍結中は氷結クラッシュ進捗＋3枚（到達で即クラッシュ）", battleSprite:"assets/monsters/yukidama.webp", seaMonster:true, snowMonster:true, ballDrop:true, artPos:"48% 36%", artScale:2.3, battleScale:0.92, attackPattern:"rush" },
  tsurarako: { id:"tsurarako", element:"water",rarity:"N",  name:"ツララコ",       hp:370, atk:105, need:1, skillName:"アイシクルスリップ",   short:"スリップ", effect:"slip", role:"slip", duration:6, awakenDuration:7.5, skillDesc:"6秒間、盤面の摩擦を下げてコインを滑りやすくする（凍結中はさらに滑りUP）", battleSprite:"assets/monsters/tsurarako.webp", seaMonster:true, snowMonster:true, ballDrop:true, artPos:"50% 38%", artScale:2.3, battleScale:0.95, attackPattern:"rush" },
  snowhammer:{ id:"snowhammer",element:"water",rarity:"R",  name:"スノウハンマー", hp:600, atk:160, need:2, skillName:"フロストブレイク",   short:"ブレイク",   effect:"frostBreak", role:"taipan-slip", duration:3, awakenDuration:4.5, skillDesc:"盤面へ軽めの台パン衝撃＋凍結中は氷結クラッシュ即発動＆3秒間スリップ化", battleSprite:"assets/monsters/snowhammer.webp", seaMonster:true, snowMonster:true, artPos:"52% 36%", artScale:2.25, battleScale:1.0, attackPattern:"rush" },
  lunaowl:   { id:"lunaowl",   element:"light",rarity:"R",  name:"ルナオウル",     hp:740, atk:160, need:2, skillName:"ムーンベール",       short:"ムーン",     effect:"moonVeil",      healRate:0.12, awakenHealRate:0.15, skillDesc:"8.0秒間、受けるダメージを40%軽減＋味方HPを最大HPの12%回復", battleSprite:"assets/monsters/lunaowl.webp", seaMonster:true, snowMonster:true, artPos:"50% 40%", artScale:2.25, battleScale:1.02, attackPattern:"shot" },
  frostia:   { id:"frostia",   element:"dark", rarity:"SR", name:"フロスティア",   hp:820, atk:310, need:3, skillName:"幻影壁", short:"幻影壁",   effect:"phantomWall", role:"wall-phantom", duration:7.5, awakenDuration:9, awakenCoins:3, skillDesc:"7.5秒間、左右に幻影壁を展開し横落ちしたコイン・珠・BOX・結晶を上段へワープ還元＋凍結解除", battleSprite:"assets/monsters/frostia.webp", seaMonster:true, snowMonster:true, artPos:"52% 40%", artScale:2.2, battleScale:1.30, attackPattern:"shot" },
  lunafenrir:{ id:"lunafenrir",element:"light",rarity:"SSR",name:"ルナフェンリル", hp:1240,atk:620, need:3, skillName:"ムーンライト・ハウル", short:"ハウル",   effect:"moonlightHowl", role:"avalanche-delay-slip", duration:6, awakenDuration:7.5, skillDesc:"雪崩級の大押し出し＋敵全体の攻撃カウント＋3＋凍結即クラッシュ＆6.0秒間スリップ化", battleSprite:"assets/monsters/lunafenrir.webp", seaMonster:true, snowMonster:true, artPos:"50% 38%", artScale:2.3, battleScale:1.52, attackPattern:"shot" },
  /* Phase2-A 珠専用N4体（全37体）。紅珠・金珠枠専用でガチャ対象外、
     スキルなし＝通常攻撃のみ（noSkill：ゲージ／ストック／BOXでも
     発動不可）。画像は他33体と同じ透過立ち絵 battleSprite
     （assets/monsters/<id>.webp、512×512・下端余白48px統一。
     Ver.2026-12-26-28で旧フレーム原画を廃止。敵としては出現しない）。
     boxOnly はガチャ除外・入手案内の共通フラグ */
  n_coinie:    { id:"n_coinie",    element:"light", rarity:"N", name:"コイニー",   hp:420, atk:150, need:1, skillName:"なし", short:"なし", effect:"none", skillDesc:"通常攻撃のみ（スキルなし）", battleSprite:"assets/monsters/n_coinie.webp",    boxOnly:true, noSkill:true, artPos:"50% 46%", artScale:1.8, battleScale:0.92, attackPattern:"rush" },
  n_pakabock:  { id:"n_pakabock",  element:"dark",  rarity:"N", name:"パカボック", hp:500, atk:120, need:1, skillName:"なし", short:"なし", effect:"none", skillDesc:"通常攻撃のみ（スキルなし）", battleSprite:"assets/monsters/n_pakabock.webp",  boxOnly:true, noSkill:true, artPos:"48% 44%", artScale:1.9,  battleScale:0.92, attackPattern:"rush" },
  n_jewelurn:  { id:"n_jewelurn",  element:"water", rarity:"N", name:"ジュエルン", hp:460, atk:110, need:1, skillName:"なし", short:"なし", effect:"none", skillDesc:"通常攻撃のみ（スキルなし）", battleSprite:"assets/monsters/n_jewelurn.webp",  boxOnly:true, noSkill:true, artPos:"50% 50%", artScale:1.75, battleScale:0.92, attackPattern:"rush" },
  n_kinpikaryu:{ id:"n_kinpikaryu",element:"fire",  rarity:"N", name:"きんぴか竜", hp:400, atk:180, need:2, skillName:"なし", short:"なし", effect:"none", skillDesc:"通常攻撃のみ（スキルなし）", battleSprite:"assets/monsters/n_kinpikaryu.webp",boxOnly:true, noSkill:true, artPos:"44% 36%", artScale:1.9,  battleScale:0.92, attackPattern:"rush" },
  /* Ver.1.1 Phase2 新規24体（図鑑No.038〜061、エリア5→6→7→8順）。
     seaMonster は専用アート扱い（色替えフィルタなし・ガチャ対象外）の
     共通フラグとして流用し、dexArea で図鑑のエリアを区別する。
     蒼珠N8体は ballDrop、敵専用（温存）15体は reserved、
     エクリプティは futureReward（Phase3のW報酬）。画像は全員
     assets/monsters/<id>.webp の透過立ち絵のみ。直接ダメージ
     スキルはなし（盤面・回復・バフ・デバフ・カウント操作のみ） */
  mosslin:    { id:"mosslin",    element:"wood", rarity:"N",  name:"モスリン",       hp:440, atk:100, need:1, skillName:"リーフヒール",       short:"リーフ",   effect:"leafHeal",      role:"heal-vine-relief", healRate:0.20, awakenHealRate:0.24, duration:6, awakenDuration:7.5, skillDesc:"パーティ最大HPの20%を回復＋6秒間、「大樹の根の突上げ」の押し出し力を大幅軽減", battleSprite:"assets/monsters/mosslin.webp",    seaMonster:true, dexArea:5, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  tsutamaru:  { id:"tsutamaru",  element:"wood", rarity:"N",  name:"ツタマル",       hp:410, atk:115, need:1, skillName:"ツタつつき",         short:"ツタつつき", effect:"podPeck",     role:"pod-fuse", coins:3, awakenCoins:5, skillDesc:"盤面にコイン3枚落下＋敵全体の行動カウント＋2延長", battleSprite:"assets/monsters/tsutamaru.webp",  seaMonster:true, dexArea:5, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  kinoking:   { id:"kinoking",   element:"dark", rarity:"R",  name:"キノキング",     hp:710, atk:170, need:2, skillName:"胞子ガード",         short:"胞子ガード", effect:"sporeGuard",  role:"guard", duration:8, awakenDuration:9.5, coins:2, awakenCoins:4, skillDesc:"8秒間、受けるダメージを35%軽減＋盤面にコイン2枚落下", battleSprite:"assets/monsters/kinoking.webp",   seaMonster:true, dexArea:5, reserved:true, artPos:"50% 40%", artScale:2.2, battleScale:1.02, attackPattern:"rush" },
  dryad:      { id:"dryad",      element:"wood", rarity:"R",  name:"ドリアード",     hp:670, atk:185, need:2, skillName:"フォレストブレス",   short:"ブレス",   effect:"forestBreath",  role:"heal-atk-buff", healRate:0.40, duration:8, awakenDuration:9.5, skillDesc:"パーティ最大HPの40%を回復＋8秒間、味方全員の攻撃力を1.2倍にする", battleSprite:"assets/monsters/dryad.webp",      seaMonster:true, dexArea:5, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.02, attackPattern:"shot" },
  treantlord: { id:"treantlord", element:"wood", rarity:"SR", name:"トレントロード", hp:880, atk:330, need:3, skillName:"大樹の根張り",       short:"根張り",   effect:"rootWall",      role:"wall-both-vine-clear", duration:6.5, awakenDuration:8, coins:3, awakenCoins:5, skillDesc:"6.5秒間、左右にエネルギー壁を展開＋盤面にコイン3枚落下＋発生中の「大樹の根の突上げ」を即解除", battleSprite:"assets/monsters/treantlord.webp", seaMonster:true, dexArea:5, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.30, attackPattern:"rush" },
  yggdrasiln: { id:"yggdrasiln", element:"wood", rarity:"SSR",name:"ユグドラシルン", hp:1260,atk:610, need:3, skillName:"世界樹の恵み",       short:"世界樹",   effect:"worldTree",     role:"heal-all-lane", healRate:0.50, duration:5, awakenDuration:6.5, coins:8, awakenCoins:10, skillDesc:"パーティ最大HPの50%を回復＋5秒間、どのレーンに落ちても全5レーンの攻撃チャージが進行＋盤面にコイン8枚落下", battleSprite:"assets/monsters/yggdrasiln.webp", seaMonster:true, dexArea:5, reserved:true, artPos:"50% 36%", artScale:2.2, battleScale:1.52, attackPattern:"shot" },
  snatch:     { id:"snatch",     element:"light",rarity:"N",  name:"スナッチ",       hp:400, atk:120, need:1, skillName:"砂かき",             short:"砂かき",   effect:"sandDig",       role:"gentle-forward", coins:3, awakenCoins:5, skillDesc:"穏やかな衝撃で盤面のコインを手前へ寄せる＋盤面にコイン3枚落下", battleSprite:"assets/monsters/snatch.webp",     seaMonster:true, dexArea:6, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  sabotenda:  { id:"sabotenda",  element:"wood", rarity:"N",  name:"サボテンダ",     hp:480, atk:95,  need:1, skillName:"とげガード",         short:"とげガード", effect:"thornGuard",  role:"barrier", coins:2, awakenCoins:4, skillDesc:"次に受ける敵の攻撃ダメージを45%軽減（1回発動で消費）＋盤面にコイン2枚落下", battleSprite:"assets/monsters/sabotenda.webp",  seaMonster:true, dexArea:6, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  scarabeus:  { id:"scarabeus",  element:"light",rarity:"R",  name:"スカラベウス",   hp:690, atk:190, need:2, skillName:"黄金転がし",         short:"黄金転がし", effect:"goldenRoll",  role:"quicksand-clear-treasure", coins:2, awakenCoins:4, skillDesc:"発生中の「流砂の渦」を即解除＋盤面のお宝（珠・BOX・覚醒の結晶・黄金の宝玉）を手前へ寄せる＋盤面にコイン2枚落下", battleSprite:"assets/monsters/scarabeus.webp",  seaMonster:true, dexArea:6, reserved:true, artPos:"50% 40%", artScale:2.2, battleScale:1.02, attackPattern:"rush" },
  anubion:    { id:"anubion",    element:"dark", rarity:"R",  name:"アヌビオン",     hp:660, atk:200, need:2, skillName:"砂時計の呪い",       short:"砂時計",   effect:"hourglassCurse",role:"delay-taken-debuff", duration:8, awakenDuration:9.5, skillDesc:"敵全体の攻撃カウント＋3＋8秒間、敵全体に与えるダメージを1.3倍にする", battleSprite:"assets/monsters/anubion.webp",    seaMonster:true, dexArea:6, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.02, attackPattern:"shot" },
  sphinxa:    { id:"sphinxa",    element:"light",rarity:"SR", name:"スフィンクスァ", hp:900, atk:345, need:3, skillName:"王の砂嵐",           short:"王の砂嵐", effect:"kingSandstorm", role:"delay-center-pull", coins:8, awakenCoins:10, skillDesc:"敵全体の攻撃カウント＋2＋盤面のコインを中央へ寄せる＋盤面にコイン8枚落下", battleSprite:"assets/monsters/sphinxa.webp",    seaMonster:true, dexArea:6, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.30, attackPattern:"shot" },
  pharaohdra: { id:"pharaohdra", element:"light",rarity:"SSR",name:"ファラオドラ",   hp:1250,atk:630, need:3, skillName:"サン・レガリア",     short:"レガリア", effect:"sunRegalia",    role:"double-count", duration:6, awakenDuration:7.5, coins:10, awakenCoins:12, skillDesc:"6秒間、手前落下1枚が攻撃・ゲージ・コンボ2倍カウント＋盤面にコイン10枚落下", battleSprite:"assets/monsters/pharaohdra.webp", seaMonster:true, dexArea:6, reserved:true, artPos:"50% 36%", artScale:2.2, battleScale:1.52, attackPattern:"shot" },
  pikabot:    { id:"pikabot",    element:"light",rarity:"N",  name:"ピカボット",     hp:420, atk:120, need:1, skillName:"スパーク",           short:"スパーク", effect:"spark",         role:"crit-up", duration:8, awakenDuration:10, coins:3, awakenCoins:5, skillDesc:"盤面にコイン3枚落下＋8秒間、味方全員のクリティカル率＋20%", battleSprite:"assets/monsters/pikabot.webp",    seaMonster:true, dexArea:7, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  kumoppi:    { id:"kumoppi",    element:"water",rarity:"N",  name:"クモッピ",       hp:460, atk:105, need:1, skillName:"追い風",             short:"追い風",   effect:"tailwind",      role:"push-assist", duration:5, awakenDuration:6.5, coins:2, awakenCoins:4, skillDesc:"5秒間、盤面のコインの押し出しを補助する＋盤面にコイン2枚落下", battleSprite:"assets/monsters/kumoppi.webp",    seaMonster:true, dexArea:7, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  valkyria:   { id:"valkyria",   element:"light",rarity:"R",  name:"ヴァルキリア",   hp:680, atk:210, need:2, skillName:"ライトニングエール", short:"エール",   effect:"lightningCheer",role:"atk-crit-buff", duration:10, awakenDuration:11.5, skillDesc:"10秒間、味方全員の攻撃力を1.3倍＋クリティカル率＋20%", battleSprite:"assets/monsters/valkyria.webp",   seaMonster:true, dexArea:7, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.02, attackPattern:"shot" },
  thunderdrake:{ id:"thunderdrake",element:"water",rarity:"R", name:"サンダードレイク",hp:720, atk:195, need:2, skillName:"サンダーショック",   short:"サンダー", effect:"thunderShock",  role:"taipan", coins:4, awakenCoins:6, skillDesc:"中規模の台パン衝撃で落ちかけのコイン・スキルBOXを手前へ跳ねさせる＋盤面にコイン4枚落下", battleSprite:"assets/monsters/thunderdrake.webp",seaMonster:true, dexArea:7, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.02, attackPattern:"shot" },
  raijinger:  { id:"raijinger",  element:"light",rarity:"SR", name:"ライジンガー",   hp:920, atk:355, need:3, skillName:"雷神の鼓動",         short:"雷神",     effect:"thunderHeart",  role:"avalanche-combo", duration:8, awakenDuration:9.5, skillDesc:"落雷衝撃で盤面のコインを手前へ弾き出す＋8秒間、コンボ維持を延長する", battleSprite:"assets/monsters/raijinger.webp",  seaMonster:true, dexArea:7, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.30, attackPattern:"shot" },
  zeusdrag:   { id:"zeusdrag",   element:"light",rarity:"SSR",name:"ゼウスドラグ",   hp:1270,atk:650, need:3, skillName:"天雷降臨",           short:"天雷",     effect:"heavenThunder", role:"god-pusher-delay", duration:8, awakenDuration:9.5, skillDesc:"8秒間、プッシャースピードアップ＆手前まで押し出す＋敵全体の攻撃カウント＋2", battleSprite:"assets/monsters/zeusdrag.webp",   seaMonster:true, dexArea:7, reserved:true, artPos:"50% 36%", artScale:2.2, battleScale:1.52, attackPattern:"shot" },
  shadbit:    { id:"shadbit",    element:"dark", rarity:"N",  name:"シャドビット",   hp:430, atk:125, need:1, skillName:"影縫い",             short:"影縫い",   effect:"shadowStitch",  role:"slow-turn", coins:2, awakenCoins:4, skillDesc:"ターゲット中の敵1体の攻撃カウント＋4＋盤面にコイン2枚落下", battleSprite:"assets/monsters/shadbit.webp",    seaMonster:true, dexArea:8, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  gargoim:    { id:"gargoim",    element:"dark", rarity:"N",  name:"ガーゴイム",     hp:500, atk:100, need:1, skillName:"石の守り",           short:"石の守り", effect:"stoneGuard",    role:"guard", duration:6, awakenDuration:8, coins:3, awakenCoins:5, skillDesc:"6秒間、受けるダメージを30%軽減＋盤面にコイン3枚落下", battleSprite:"assets/monsters/gargoim.webp",    seaMonster:true, dexArea:8, ballDrop:true, artPos:"50% 40%", artScale:2.2, battleScale:0.92, attackPattern:"rush" },
  deathknight:{ id:"deathknight",element:"dark", rarity:"R",  name:"デスナイト",     hp:740, atk:215, need:2, skillName:"ダークオーダー",     short:"ダーク",   effect:"darkOrder",     role:"taken-debuff", duration:8, awakenDuration:9.5, coins:3, awakenCoins:5, skillDesc:"8秒間、敵全体に与えるダメージを1.5倍にする＋盤面にコイン3枚落下", battleSprite:"assets/monsters/deathknight.webp",seaMonster:true, dexArea:8, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.02, attackPattern:"rush" },
  chaoswitch: { id:"chaoswitch", element:"fire", rarity:"R",  name:"カオスウィッチ", hp:670, atk:220, need:2, skillName:"カオスシャワー",     short:"カオス",   effect:"chaosShower",   role:"magnet-quicksand-clear", coins:7, awakenCoins:9, skillDesc:"発生中の「暗黒の引力」または「流砂の渦」を即解除＋盤面にコイン7枚落下", battleSprite:"assets/monsters/chaoswitch.webp", seaMonster:true, dexArea:8, reserved:true, artPos:"50% 38%", artScale:2.2, battleScale:1.02, attackPattern:"shot" },
  eclipti:    { id:"eclipti",    element:"dark", rarity:"SR", name:"エクリプティ",   hp:860, atk:340, need:3, skillName:"ミニ・エクリプス",   short:"エクリプス", effect:"miniEclipse", role:"magnet-clear-wave", coins:4, awakenCoins:6, skillDesc:"発生中の「暗黒の引力」を即解除＋中波動で手前へ押し出す＋盤面にコイン4枚落下", battleSprite:"assets/monsters/eclipti.webp",    seaMonster:true, dexArea:8, futureReward:true, artPos:"50% 40%", artScale:2.2, battleScale:1.05, attackPattern:"shot" },
  eclipsedrag:{ id:"eclipsedrag",element:"dark", rarity:"SSR",name:"エクリプスドラグ",hp:1300,atk:680, need:3, skillName:"終焉の蝕",           short:"終焉の蝕", effect:"eclipseEnd",    role:"avalanche-delay-double", duration:5, awakenDuration:6.5, skillDesc:"重力解放の大押し出し＋敵全体の攻撃カウント＋3＋5秒間、手前落下1枚が2倍カウント", battleSprite:"assets/monsters/eclipsedrag.webp",seaMonster:true, dexArea:8, reserved:true, artPos:"50% 36%", artScale:2.2, battleScale:1.55, attackPattern:"shot" }
};
var ELEMENT_INFO = {
  fire:  { label: "火", color: "#ff5252", color2: "#c62828", hex: 0xff5252,
    icon: "M13.5 1.8s.8 3.2-1.2 5.6C10.6 9.5 9 11 9 13.6A4.6 4.6 0 0 0 18.2 13c0-2-1-3.6-2-5-.3 1.2-1 2-2 2.6.4-3.2-.3-6.4-2.7-8.8zM12 22.2A6.8 6.8 0 0 1 5.2 15.4c0-2.6 1.3-4.6 2.7-6.5C9.4 7 10.8 5.2 11 2.4c3 2 4.4 4.8 4.2 7.6.9-.7 1.5-1.7 1.9-3 1.7 1.9 3.7 4.4 3.7 8.4A6.8 6.8 0 0 1 12 22.2z" },
  water: { label: "水", color: "#29b6f6", color2: "#1565c0", hex: 0x29b6f6,
    icon: "M12 2.7s6.5 7 6.5 11.6a6.5 6.5 0 1 1-13 0C5.5 9.7 12 2.7 12 2.7z" },
  wood:  { label: "木", color: "#2ecc71", color2: "#15914c", hex: 0x2ecc71,
    icon: "M20 4C10 4 4 10 4 20c10 0 16-6 16-16zM6.5 17.5C8 13 11 9.5 15.5 6.5 12 10 9 13.5 6.5 17.5z" },
  light: { label: "光", color: "#ffca28", color2: "#c9930f", hex: 0xffca28,
    icon: "M12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-15 1.2 3.2L12 8l-1.2-2.8L12 2zm7.1 2.9-.6 3.4L15.6 9.5l1-2.9 2.5-1.7zM22 12l-3.2 1.2L16 12l2.8-1.2L22 12zm-2.9 7.1-3.4-.6 1.2-2.9 2.9 1-.7 2.5zM12 22l-1.2-3.2L12 16l1.2 2.8L12 22zm-7.1-2.9.6-3.4 2.9 1.2-1 2.9-2.5.3zM2 12l3.2-1.2L8 12l-2.8 1.2L2 12zm2.9-7.1 3.4.6-1.2 2.9-2.9-1 .7-2.5z" },
  dark:  { label: "闇", color: "#ab47bc", color2: "#6a1b9a", hex: 0xab47bc,
    icon: "M20.5 15.5A8.5 8.5 0 1 1 8.5 3.5a7 7 0 1 0 12 12z" }
};
var ELEMENT_CHART = {
  fire:  { fire:1.0,  water:0.75, wood:1.5,  light:1.0, dark:1.0 },
  water: { fire:1.5,  water:1.0,  wood:0.75, light:1.0, dark:1.0 },
  wood:  { fire:0.75, water:1.5,  wood:1.0,  light:1.0, dark:1.0 },
  light: { fire:1.0,  water:1.0,  wood:1.0,  light:1.0, dark:1.5 },
  dark:  { fire:1.0,  water:1.0,  wood:1.0,  light:1.5, dark:1.0 }
};
var CRIT_RATE = { N: 0.08, R: 0.10, SR: 0.15, SSR: 0.18 }; // コンボ10以上で+5%、ダメージ1.8倍
var INITIAL_PARTY = ["fire_n", "water_n", "wood_n", "light_n", "dark_n"];
var AWAKEN_COST = {           // 結晶（PTM専用）＋所持銀コイン
  N:   { crystals: 10, coins: 500 },
  R:   { crystals: 24, coins: 1500 },
  SR:  { crystals: 50, coins: 4000 },
  SSR: { crystals: 90, coins: 8000 }
};
var AWAKEN_STAT_MULT = { N: 1.50, R: 1.40, SR: 1.35, SSR: 1.30 }; // HP・ATK
/* AWAKEN_CHARGE_NEED は冒頭 SKILL_CHARGE_NEED.awakened が正本（Ver.-73） */
/* 持続+1.5秒の汎用覚醒が付く効果（Ver.2026-12-26-31の左壁・右壁・
   幻影壁・スリップ・フロストブレイクと、Ver.2026-12-26-32の
   クリ率UP・コンボブースト・ダブルカウント・全レーン連動・
   ムーンライト・ハウルは awakenDuration の確定値で個別に置換する
   ため、ここには入れない） */
var AWAKEN_DURATION_EFFECTS = { wall: 1, godPusher: 1, stop: 1, atkBuff: 1,
  takenDebuff: 1, moonVeil: 1 };

/* ===== ステージ・ミッション・ギミック定数 ===== */
var AREAS = {
  1: { name: "王城のコイン遺跡" },
  2: { name: "蒼海の海賊船" },
  3: { name: "灼熱の溶岩神殿" },
  4: { name: "月夜の雪原" },
  5: { name: "翠緑の古代樹海" },
  6: { name: "黄金の砂漠神殿" },
  7: { name: "雷鳴の天空城" },
  8: { name: "終焉の暗黒城" }
};
var INITIAL_MISSIONS = [
  { name: "はじまりの石窟", level: "初級", difficulty: "beginner", area: 1, exp: 120,
    cleared: false, recordCoins: 0, recordTimeMs: 0 },
  { name: "きらめく地下水路", level: "中級", difficulty: "middle", area: 1, exp: 180,
    cleared: false, recordCoins: 0, recordTimeMs: 0 },
  { name: "黄金竜の祭壇", level: "上級", difficulty: "upper", area: 1, exp: 260,
    cleared: false, recordCoins: 0, recordTimeMs: 0 },
  { name: "出航の甲板", level: "初級", difficulty: "sea_beginner", area: 2, exp: 160,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "ギミック：時限ボム（手前に落として解除！）・波のうねり" },
  { name: "荒波の艦隊戦", level: "中級", difficulty: "sea_middle", area: 2, exp: 240,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "ギミック：時限ボム・波のうねり（3ラウンド）" },
  { name: "深海の海賊王", level: "上級", difficulty: "sea_upper", area: 2, exp: 340,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "ギミック：時限ボム・ボス怒りENRAGED!!・波のうねり（3ラウンド）" },
  { name: "溶岩の回廊", level: "初級", difficulty: "volcano_beginner", area: 3, exp: 200,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・光／ギミック：マグマ玉（熱いうちに落として解除！）・噴火揺れ" },
  { name: "黒曜石の祭壇", level: "中級", difficulty: "volcano_middle", area: 3, exp: 300,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・光／ギミック：マグマ玉・噴火揺れ（3ラウンド）" },
  { name: "灼熱の古龍殿", level: "上級", difficulty: "volcano_upper", area: 3, exp: 420,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・光／ギミック：マグマ玉・噴火揺れ・ボス灼熱覚醒OVERHEAT!!（3ラウンド）" },
  { name: "月明かりの雪道", level: "初級", difficulty: "snow_beginner", area: 4, exp: 240,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：凍結（6枚投入で氷結クラッシュ！）・満月（最終WAVE）" },
  { name: "オーロラの石柱群", level: "中級", difficulty: "snow_middle", area: 4, exp: 360,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：凍結・満月・雪崩（3ラウンド）" },
  { name: "満月の狼王座", level: "上級", difficulty: "snow_upper", area: 4, exp: 500,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：凍結・満月・雪崩・ボス永続満月（3ラウンド）" },
  { name: "木漏れ日の獣道", level: "初級", difficulty: "forest_beginner", area: 5, exp: 280,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：敵カウント0「大樹の根の突上げ」（リーダー先手撃破で封じよう！）" },
  { name: "大樹の迷宮", level: "中級", difficulty: "forest_middle", area: 5, exp: 420,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：敵カウント0「大樹の根の突上げ」（3ラウンド）" },
  { name: "世界樹の玉座", level: "上級", difficulty: "forest_upper", area: 5, exp: 580,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：大樹の根の突上げ・ボスOVERGROWTH!!（3ラウンド）" },
  { name: "砂塵の参道", level: "初級", difficulty: "desert_beginner", area: 6, exp: 320,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・闇／ギミック：敵カウント0「流砂の渦」＆黄金の宝玉（手前に落として大ボーナス！）" },
  { name: "黄金のピラミッド", level: "中級", difficulty: "desert_middle", area: 6, exp: 480,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・闇／ギミック：流砂の渦・黄金の宝玉（3ラウンド）" },
  { name: "太陽王の玄室", level: "上級", difficulty: "desert_upper", area: 6, exp: 660,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・闇／ギミック：流砂の渦・黄金の宝玉・ボスSANDSTORM!!（3ラウンド）" },
  { name: "雲海の回廊", level: "初級", difficulty: "sky_beginner", area: 7, exp: 360,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：闇・水／ギミック：敵カウント0「天空の突風」＆終了後・帯電タイム（ゲージ2倍！）" },
  { name: "雷雲の闘技場", level: "中級", difficulty: "sky_middle", area: 7, exp: 540,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：闇・水／ギミック：天空の突風・帯電タイム（3ラウンド）" },
  { name: "蒼穹の雷神殿", level: "上級", difficulty: "sky_upper", area: 7, exp: 740,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：闇・水／ギミック：天空の突風・帯電タイム・ボスOVERDRIVE!!（3ラウンド）" },
  { name: "暗黒の城門", level: "初級", difficulty: "castle_beginner", area: 8, exp: 400,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：光／ギミック：敵カウント0「暗黒の引力」（左右交互吸引！物理壁・幻影壁で対策！）" },
  { name: "虚無の玉座前", level: "中級", difficulty: "castle_middle", area: 8, exp: 600,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：光／ギミック：暗黒の引力（左右交互吸引・3ラウンド）" },
  { name: "終焉の祭壇", level: "上級", difficulty: "castle_upper", area: 8, exp: 820,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：光／ギミック：暗黒の引力・ラスボスECLIPSE!!（3ラウンド）" },
  { name: "蒼海の極限覇王", level: "極上級", difficulty: "sea_extreme", area: 2, exp: 900,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "ギミック：時限ボム・ボス怒りENRAGED!!・波のうねり（極上級・1WAVE決戦）" },
  { name: "灼熱の極限覇王", level: "極上級", difficulty: "volcano_extreme", area: 3, exp: 950,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：水・光／ギミック：マグマ玉・噴火揺れ・ボス灼熱覚醒OVERHEAT!!（極上級・1WAVE決戦）" },
  { name: "銀嶺の極限覇王", level: "極上級", difficulty: "snow_extreme", area: 4, exp: 1000,
    cleared: false, recordCoins: 0, recordTimeMs: 0,
    gimmick: "推奨属性：火・光／ギミック：凍結・満月・雪崩・ボス永続満月（極上級・1WAVE決戦）" }
];
/* 3色珠ドロップ（全12ステージ、Ver.2026-12-25-22）。
   枠の中身はすべてN。蒼枠＝そのエリアの既存N、紅枠・金枠＝箱専用N4体。
   初級＝蒼1・紅1・金1／中級・上級＝蒼2・紅1・金1（左から蒼→紅→金の順。
   旧青赤箱の添字対応そのまま＝開放済みセーブ互換）。
   盤面の？珠は各WAVE全滅時100%出現で蒼珠88%／紅珠10%／金珠2%。
   開封は蒼珠のみ中・上級で左75%／右25%、それ以外は該当枠100%確定。
   comp＝全枠開放の初回コンプ報酬（初級N・エリア1初級のみR／中級R／上級SR、SSR温存）。
   仮称（草ウサギ等）は同エリア・同属性・同レアの実モンスターへ
   読み替え済み（エリア2〜4で同属性が無い枠は同エリア同レアの
   残り1体／SR1体を割り当て） */
var STAGE_BOXES = {
  beginner:         { boxes: [ { color:"blue", id:"wood_n" },     { color:"red", id:"n_coinie" },    { color:"gold", id:"n_jewelurn" } ],   comp: "wood_r" },
  middle:           { boxes: [ { color:"blue", id:"water_n" },    { color:"blue", id:"fire_n" },     { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_kinpikaryu" } ], comp: "light_r" },
  upper:            { boxes: [ { color:"blue", id:"dark_n" },     { color:"blue", id:"light_n" },    { color:"red", id:"n_coinie" },      { color:"gold", id:"n_kinpikaryu" } ], comp: "light_sr" },
  sea_beginner:     { boxes: [ { color:"blue", id:"kamomeppo" },  { color:"red", id:"n_coinie" },    { color:"gold", id:"n_jewelurn" } ],   comp: "yadobarrel" },
  sea_middle:       { boxes: [ { color:"blue", id:"kamomeppo" },  { color:"blue", id:"yadobarrel" }, { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_jewelurn" } ],   comp: "penguid" },
  sea_upper:        { boxes: [ { color:"blue", id:"kamomeppo" },  { color:"blue", id:"yadobarrel" }, { color:"red", id:"n_coinie" },      { color:"gold", id:"n_kinpikaryu" } ], comp: "krakes" },
  volcano_beginner: { boxes: [ { color:"blue", id:"hinotokage" }, { color:"red", id:"n_pakabock" },  { color:"gold", id:"n_kinpikaryu" } ], comp: "sumibozu" },
  volcano_middle:   { boxes: [ { color:"blue", id:"hinotokage" }, { color:"blue", id:"sumibozu" },   { color:"red", id:"n_coinie" },      { color:"gold", id:"n_kinpikaryu" } ], comp: "magmadon" },
  volcano_upper:    { boxes: [ { color:"blue", id:"hinotokage" }, { color:"blue", id:"sumibozu" },   { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_jewelurn" } ],   comp: "helberos" },
  snow_beginner:    { boxes: [ { color:"blue", id:"yukidama" },   { color:"red", id:"n_coinie" },    { color:"gold", id:"n_jewelurn" } ],   comp: "tsurarako" },
  snow_middle:      { boxes: [ { color:"blue", id:"yukidama" },   { color:"blue", id:"tsurarako" },  { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_jewelurn" } ],   comp: "snowhammer" },
  snow_upper:       { boxes: [ { color:"blue", id:"yukidama" },   { color:"blue", id:"tsurarako" },  { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_kinpikaryu" } ], comp: "frostia" },
  /* エリア5・6（Ver.1.1 Phase2）：コンプ報酬はキャラではなく
     龍玉500個（compRainbow。初回全枠開放時のみ1回、
     compClaimed で重複防止、DEV仮モード中は付与・保存なし） */
  forest_beginner:  { boxes: [ { color:"blue", id:"mosslin" },    { color:"red", id:"n_coinie" },    { color:"gold", id:"n_jewelurn" } ],   compRainbow: 500 },
  forest_middle:    { boxes: [ { color:"blue", id:"mosslin" },    { color:"blue", id:"tsutamaru" },  { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_kinpikaryu" } ], compRainbow: 500 },
  forest_upper:     { boxes: [ { color:"blue", id:"mosslin" },    { color:"blue", id:"tsutamaru" },  { color:"red", id:"n_coinie" },      { color:"gold", id:"n_kinpikaryu" } ], compRainbow: 500 },
  desert_beginner:  { boxes: [ { color:"blue", id:"snatch" },     { color:"red", id:"n_pakabock" },  { color:"gold", id:"n_jewelurn" } ],   compRainbow: 500 },
  desert_middle:    { boxes: [ { color:"blue", id:"snatch" },     { color:"blue", id:"sabotenda" },  { color:"red", id:"n_coinie" },      { color:"gold", id:"n_jewelurn" } ],   compRainbow: 500 },
  desert_upper:     { boxes: [ { color:"blue", id:"snatch" },     { color:"blue", id:"sabotenda" },  { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_kinpikaryu" } ], compRainbow: 500 },
  /* エリア7・8（Ver.1.1 Phase3）：コンプ龍玉500。エリア8上級のみ
     W報酬＝SRエクリプティ＋龍玉500（comp＋compRainbow併記） */
  sky_beginner:     { boxes: [ { color:"blue", id:"pikabot" },    { color:"red", id:"n_coinie" },    { color:"gold", id:"n_jewelurn" } ],   compRainbow: 500 },
  sky_middle:       { boxes: [ { color:"blue", id:"pikabot" },    { color:"blue", id:"kumoppi" },    { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_kinpikaryu" } ], compRainbow: 500 },
  sky_upper:        { boxes: [ { color:"blue", id:"pikabot" },    { color:"blue", id:"kumoppi" },    { color:"red", id:"n_coinie" },      { color:"gold", id:"n_kinpikaryu" } ], compRainbow: 500 },
  castle_beginner:  { boxes: [ { color:"blue", id:"shadbit" },    { color:"red", id:"n_pakabock" },  { color:"gold", id:"n_jewelurn" } ],   compRainbow: 500 },
  castle_middle:    { boxes: [ { color:"blue", id:"shadbit" },    { color:"blue", id:"gargoim" },    { color:"red", id:"n_coinie" },      { color:"gold", id:"n_jewelurn" } ],   compRainbow: 500 },
  castle_upper:     { boxes: [ { color:"blue", id:"shadbit" },    { color:"blue", id:"gargoim" },    { color:"red", id:"n_pakabock" },    { color:"gold", id:"n_kinpikaryu" } ], comp: "eclipti", compRainbow: 500 },
  /* エリア2〜4 極上級（Ver.1.3.6）：金珠1枠（副賞SR）＋即コンプ報酬SSR1体確定 */
  sea_extreme:      { boxes: [ { color:"gold", id:"krakes" } ],   comp: "leviard" },
  volcano_extreme:  { boxes: [ { color:"gold", id:"helberos" } ], comp: "volgadra" },
  snow_extreme:     { boxes: [ { color:"gold", id:"frostia" } ],  comp: "lunafenrir" }
};
/* 全24ステージ3WAVE固定（Ver.-73）：W1前哨戦→W2中盤／中ボス
   （midboss＝スキルBOX確定ドロップ）→W3最終ボス。エリア2〜8の
   中級（旧4WAVE）・上級（旧5WAVE）は圧縮し、削除WAVE固有の敵は
   W1／W2へ組み込み済み（図鑑登録漏れなし）。珠ドロップは battle.js
   waveBallDropCount（Ver.-78〜全難易度1WAVE1個・計3個、旧珠補填は廃止） */
var STAGE_DIFFICULTY = {
  beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "wood_n",  hp: 520, atk: 150, turn: 16 },
        { slot: 1, id: "fire_n",  hp: 630, atk: 190, turn: 20 } ],
      [ { slot: 0, id: "water_n", hp: 540, atk: 140, turn: 14 },
        { slot: 1, id: "light_n", hp: 660, atk: 200, turn: 19 },
        { slot: 2, id: "dark_n",  hp: 550, atk: 170, turn: 16 } ],
      [ { slot: 0, id: "wood_n",  hp: 520, atk: 160, turn: 16 },
        { slot: 1, id: "light_n", hp: 1250, atk: 300, turn: 18, boss: true },
        { slot: 2, id: "dark_n",  hp: 580, atk: 180, turn: 14 } ]
    ]
  },
  middle: {
    label: "中級", hpScale: 1.8, atkScale: 1.4, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "fire_n",  hp: 380, atk: 120, turn: 16 },
        { slot: 1, id: "water_r", hp: 460, atk: 150, turn: 20 },
        { slot: 2, id: "wood_n",  hp: 380, atk: 120, turn: 14 } ],
      [ { slot: 0, id: "wood_r",  hp: 580, atk: 170, turn: 17 },
        { slot: 1, id: "fire_r",  hp: 640, atk: 210, turn: 20 },
        { slot: 2, id: "water_n", hp: 520, atk: 150, turn: 14 } ],
      [ { slot: 0, id: "water_r", hp: 560, atk: 170, turn: 14 },
        { slot: 1, id: "fire_r",  hp: 1250, atk: 290, turn: 18, boss: true },
        { slot: 2, id: "wood_r",  hp: 560, atk: 170, turn: 16 } ]
    ]
  },
  upper: {
    label: "上級", hpScale: 4.3, atkScale: 2.6, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "dark_r",  hp: 360, atk: 120, turn: 15 },
        { slot: 1, id: "fire_sr", hp: 480, atk: 170, turn: 20 },
        { slot: 2, id: "wood_r",  hp: 360, atk: 120, turn: 17 } ],
      [ { slot: 0, id: "water_sr", hp: 580, atk: 190, turn: 18 },
        { slot: 1, id: "dark_sr",  hp: 640, atk: 210, turn: 20 },
        { slot: 2, id: "light_r",  hp: 480, atk: 160, turn: 14 } ],
      [ { slot: 0, id: "fire_r",   hp: 500, atk: 170, turn: 16 },
        { slot: 1, id: "light_sr", hp: 1300, atk: 300, turn: 18, boss: true },
        { slot: 2, id: "dark_r",   hp: 500, atk: 180, turn: 14 } ]
    ]
  },
  /* ===== エリア2「蒼海の海賊船」 =====
     エリア2の6体が主役（序盤は新規N2体）。bomb＝その敵が投げる
     時限ボムの総数、enrage＝HP50%以下で怒りモード（上級最終
     ボスのみ）。
     エリア2はエリア1クリア前提のため、初級から全体的に
     強め（旧水準から初級×約1.45／中級×約1.3／上級×約1.2）。
     敵HP・ATKは相対関係（初級<中級<上級、ココガニHP高め、
     クラーケス中ボス、レヴィアード最終ボス）を保ち、係数なし
     （hpScale／atkScale=1.0）の実数値で直接書く。
     スキル・コンボ・属性相性を使えば勝てる範囲に収める。
     攻撃カウントは確定仕様通り全難易度14〜20・ボス18で
     同WAVE内は重ならないよう分散（上級W4も14／17）。
     ココガニ撃破時のボーナスコインは10枚（Ver.-76。HP50%で半分＋
     撃破時に残り、killEnemy側） */
  sea_beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "kamomeppo", hp: 1100, atk: 210, turn: 16 },
        { slot: 2, id: "yadobarrel", hp: 1400, atk: 245, turn: 19 } ],
      [ { slot: 0, id: "penguid",  hp: 1700, atk: 275, turn: 15 },
        { slot: 2, id: "cocogani", hp: 2100, atk: 310, turn: 19 } ],
      [ { slot: 1, id: "krakes",   hp: 4200, atk: 420, turn: 18, boss: true, bomb: 1 } ]
    ]
  },
  sea_middle: {
    label: "中級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "kamomeppo", hp: 1500, atk: 275, turn: 16 },
        { slot: 1, id: "yadobarrel", hp: 1900, atk: 325, turn: 20 },
        { slot: 2, id: "penguid",  hp: 2100, atk: 345, turn: 14 } ],
      [ { slot: 0, id: "cocogani", hp: 2600, atk: 395, turn: 17 },
        { slot: 1, id: "krakes",   hp: 3600, atk: 500, turn: 18, bomb: 2, midboss: true },
        { slot: 2, id: "penguid",  hp: 2100, atk: 345, turn: 14 } ],
      [ { slot: 1, id: "leviard",  hp: 5800, atk: 605, turn: 18, boss: true },
        { slot: 2, id: "cocogani", hp: 2600, atk: 395, turn: 15 } ]
    ]
  },
  sea_upper: {
    label: "上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "penguid",  hp: 2400, atk: 500, turn: 15 },
        { slot: 1, id: "cocogani", hp: 3200, atk: 580, turn: 19 },
        { slot: 2, id: "penguid",  hp: 2400, atk: 500, turn: 17 } ],
      [ { slot: 0, id: "cocogani", hp: 3200, atk: 580, turn: 16 },
        { slot: 1, id: "krakes",   hp: 5200, atk: 700, turn: 18, bomb: 3, midboss: true },
        { slot: 2, id: "penguid",  hp: 2400, atk: 500, turn: 14 } ],
      [ { slot: 0, id: "penguid",  hp: 2400, atk: 500, turn: 15 },
        { slot: 1, id: "leviard",  hp: 7680, atk: 840, turn: 18, boss: true, bomb: 2, enrage: true },
        { slot: 2, id: "cocogani", hp: 3200, atk: 580, turn: 14 } ]
    ]
  },
  /* ===== エリア3「灼熱の溶岩神殿」 =====
     設計上のHP/ATK/カウントを基礎値として書き、エリア2で掛けた
     全体強化係数（初級×1.45／中級×1.3／上級×1.2）をエリア3にも
     同じく hpScale／atkScale で掛ける（エリア2クリア前提の硬さに
     揃える。例：初級ボス ヘルベロス HP2400→3480・ATK350→508、
     上級ヴォルガドラ HP8000→9600・ATK840→1008）。
     bomb＝マグマ玉の投下総数（ヘルベロス／ヴォルガドラのみ。
     初級は総数1）、overheat＝上級最終ボスの灼熱覚醒。
     オブシナイト撃破コインは10枚（Ver.-76、killEnemy側） */
  volcano_beginner: {
    label: "初級", hpScale: 1.45, atkScale: 1.45, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "hinotokage", hp: 1050, atk: 175, turn: 15 },
        { slot: 2, id: "sumibozu",   hp: 1300, atk: 200, turn: 19 } ],
      [ { slot: 0, id: "magmadon",   hp: 1600, atk: 230, turn: 16 },
        { slot: 2, id: "obsiknight", hp: 2000, atk: 255, turn: 20 } ],
      [ { slot: 1, id: "helberos",   hp: 3850, atk: 350, turn: 18, boss: true, bomb: 1 } ]
    ]
  },
  volcano_middle: {
    label: "中級", hpScale: 1.3, atkScale: 1.3, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "hinotokage", hp: 1600, atk: 250, turn: 15 },
        { slot: 1, id: "sumibozu",   hp: 2000, atk: 295, turn: 19 },
        { slot: 2, id: "magmadon",   hp: 2300, atk: 320, turn: 16 } ],
      [ { slot: 0, id: "obsiknight", hp: 2600, atk: 365, turn: 17 },
        { slot: 1, id: "helberos",   hp: 3300, atk: 460, turn: 18, bomb: 3, midboss: true },
        { slot: 2, id: "magmadon",   hp: 2300, atk: 320, turn: 14 } ],
      [ { slot: 1, id: "volgadra",   hp: 5550, atk: 560, turn: 18, boss: true, bomb: 3 },
        { slot: 2, id: "obsiknight", hp: 2600, atk: 365, turn: 15 } ]
    ]
  },
  volcano_upper: {
    label: "上級", hpScale: 1.2, atkScale: 1.2, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "magmadon",   hp: 2600, atk: 495, turn: 15 },
        { slot: 1, id: "obsiknight", hp: 3500, atk: 580, turn: 19 },
        { slot: 2, id: "magmadon",   hp: 2600, atk: 495, turn: 17 } ],
      [ { slot: 0, id: "obsiknight", hp: 3500, atk: 580, turn: 16 },
        { slot: 1, id: "helberos",   hp: 4800, atk: 700, turn: 18, bomb: 4, midboss: true },
        { slot: 2, id: "magmadon",   hp: 2600, atk: 495, turn: 14 } ],
      [ { slot: 0, id: "magmadon",   hp: 2600, atk: 495, turn: 15 },
        { slot: 1, id: "volgadra",   hp: 8000, atk: 840, turn: 18, boss: true, bomb: 4, overheat: true },
        { slot: 2, id: "obsiknight", hp: 3500, atk: 580, turn: 14 } ]
    ]
  },
  /* ===== エリア4「月夜の雪原」 =====
     設計上のHP/ATK/カウントを実数値で直接書く（hpScale／atkScale=1.0）。
     moonrage＝上級最終ボスの永続満月（HP50%以下でATK×1.5・
     カウント14）。ギミック：凍結（全難易度）／満月（初級W3のみ・
     中級上級全WAVE）／雪崩（中級上級のみ） */
  snow_beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "yukidama",   hp: 1700,  atk: 175, turn: 16 },
        { slot: 2, id: "tsurarako",  hp: 2000,  atk: 200, turn: 19 } ],
      [ { slot: 0, id: "snowhammer", hp: 2600,  atk: 245, turn: 15 },
        { slot: 2, id: "lunaowl",    hp: 3300, atk: 230, turn: 19 } ],
      [ { slot: 1, id: "frostia",    hp: 6500, atk: 340, turn: 18, boss: true } ]
    ]
  },
  snow_middle: {
    label: "中級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "yukidama",   hp: 2300,  atk: 240, turn: 16 },
        { slot: 1, id: "tsurarako",  hp: 2200,  atk: 275, turn: 19 },
        { slot: 2, id: "snowhammer", hp: 3200, atk: 310, turn: 14 } ],
      [ { slot: 0, id: "lunaowl",    hp: 3800, atk: 300, turn: 17 },
        { slot: 1, id: "frostia",    hp: 4200, atk: 435, turn: 18, midboss: true },
        { slot: 2, id: "snowhammer", hp: 3200, atk: 310, turn: 14 } ],
      [ { slot: 1, id: "lunafenrir", hp: 7000, atk: 530, turn: 18, boss: true },
        { slot: 2, id: "lunaowl",    hp: 3800, atk: 300, turn: 15 } ]
    ]
  },
  snow_upper: {
    label: "上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "snowhammer", hp: 3600, atk: 460, turn: 15 },
        { slot: 1, id: "lunaowl",    hp: 4400, atk: 445, turn: 19 },
        { slot: 2, id: "snowhammer", hp: 3600, atk: 460, turn: 17 } ],
      [ { slot: 0, id: "tsurarako",  hp: 2800, atk: 480, turn: 14 },
        { slot: 1, id: "frostia",    hp: 6200, atk: 630, turn: 18, midboss: true },
        { slot: 2, id: "snowhammer", hp: 3600, atk: 460, turn: 15 } ],
      [ { slot: 0, id: "lunaowl",    hp: 4400, atk: 445, turn: 15 },
        { slot: 1, id: "lunafenrir", hp: 8200, atk: 780, turn: 18, boss: true, moonrage: true },
        { slot: 2, id: "snowhammer", hp: 3600, atk: 460, turn: 14 } ]
    ]
  },
  /* ===== エリア5「翠緑の古代樹海」（Ver.2026-12-31-113刷新） =====
     HP/ATKは実数値（hpScale/atkScale=1.0）。敵リーダーのカウント0で
     「大樹の根の突上げ」が発動（爆弾系は廃止）。
     ボス目安：初級7200/420・中級8200/620・上級9800/840 */
  forest_beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "mosslin",    hp: 1700, atk: 230, turn: 16 },
        { slot: 2, id: "tsutamaru",  hp: 1900, atk: 250, turn: 19 } ],
      [ { slot: 0, id: "kinoking",   hp: 2400, atk: 285, turn: 15 },
        { slot: 2, id: "dryad",      hp: 2600, atk: 300, turn: 19 } ],
      [ { slot: 1, id: "treantlord", hp: 7200, atk: 420, turn: 18, boss: true } ]
    ]
  },
  forest_middle: {
    label: "中級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "mosslin",    hp: 2100, atk: 300, turn: 16 },
        { slot: 1, id: "tsutamaru",  hp: 2300, atk: 320, turn: 20 },
        { slot: 2, id: "kinoking",   hp: 2500, atk: 340, turn: 14 } ],
      [ { slot: 0, id: "dryad",      hp: 3000, atk: 380, turn: 17 },
        { slot: 1, id: "treantlord", hp: 4600, atk: 520, turn: 18, midboss: true },
        { slot: 2, id: "kinoking",   hp: 3200, atk: 400, turn: 14 } ],
      [ { slot: 1, id: "yggdrasiln", hp: 8200, atk: 620, turn: 18, boss: true },
        { slot: 2, id: "kinoking",   hp: 3200, atk: 400, turn: 15 } ]
    ]
  },
  forest_upper: {
    label: "上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "kinoking",   hp: 3400, atk: 500, turn: 15 },
        { slot: 1, id: "dryad",      hp: 3600, atk: 520, turn: 19 },
        { slot: 2, id: "treantlord", hp: 3800, atk: 540, turn: 17 } ],
      [ { slot: 0, id: "mosslin",    hp: 3000, atk: 470, turn: 14 },
        { slot: 1, id: "treantlord", hp: 5600, atk: 680, turn: 18, midboss: true },
        { slot: 2, id: "tsutamaru",  hp: 3000, atk: 480, turn: 15 } ],
      [ { slot: 0, id: "treantlord", hp: 3800, atk: 540, turn: 15 },
        { slot: 1, id: "yggdrasiln", hp: 9800, atk: 840, turn: 18, boss: true, overgrowth: true },
        { slot: 2, id: "kinoking",   hp: 3400, atk: 500, turn: 14 } ]
    ]
  },
  /* ===== エリア6「黄金の砂漠神殿」（Ver.1.1 Phase2） =====
     Ver.-113でスカラベ玉を撤廃し、敵カウント0「流砂の渦」＋
     黄金の宝玉へ刷新。sandstorm＝上級最終ボスのSANDSTORM!!。
     ボス目安：初級8000/460・中級9400/680・上級11200/900 */
  desert_beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "snatch",     hp: 1800, atk: 240, turn: 16 },
        { slot: 2, id: "sabotenda",  hp: 2000, atk: 255, turn: 19 } ],
      [ { slot: 0, id: "scarabeus",  hp: 2500, atk: 300, turn: 15 },
        { slot: 2, id: "anubion",    hp: 2700, atk: 315, turn: 19 } ],
      [ { slot: 1, id: "sphinxa",    hp: 8000, atk: 460, turn: 18, boss: true } ]
    ]
  },
  desert_middle: {
    label: "中級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "snatch",     hp: 2200, atk: 320, turn: 16 },
        { slot: 1, id: "sabotenda",  hp: 2400, atk: 335, turn: 20 },
        { slot: 2, id: "scarabeus",  hp: 2600, atk: 355, turn: 14 } ],
      [ { slot: 0, id: "anubion",   hp: 3100, atk: 400, turn: 17 },
        { slot: 1, id: "sphinxa",   hp: 4800, atk: 545, turn: 18, midboss: true },
        { slot: 2, id: "scarabeus", hp: 3000, atk: 390, turn: 14 } ],
      [ { slot: 1, id: "pharaohdra", hp: 9400, atk: 680, turn: 18, boss: true },
        { slot: 2, id: "scarabeus",  hp: 3000, atk: 390, turn: 15 } ]
    ]
  },
  desert_upper: {
    label: "上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "scarabeus",  hp: 3500, atk: 525, turn: 15 },
        { slot: 1, id: "anubion",    hp: 3700, atk: 545, turn: 19 },
        { slot: 2, id: "sphinxa",    hp: 3900, atk: 565, turn: 17 } ],
      [ { slot: 0, id: "snatch",    hp: 3100, atk: 490, turn: 14 },
        { slot: 1, id: "sphinxa",   hp: 5800, atk: 705, turn: 18, midboss: true },
        { slot: 2, id: "sabotenda", hp: 3100, atk: 500, turn: 15 } ],
      [ { slot: 0, id: "sphinxa",    hp: 3900, atk: 565, turn: 15 },
        { slot: 1, id: "pharaohdra", hp: 11200, atk: 900, turn: 18, boss: true, sandstorm: true },
        { slot: 2, id: "scarabeus",  hp: 3500, atk: 525, turn: 14 } ]
    ]
  },
  /* ===== エリア7「雷鳴の天空城」（Ver.1.1 Phase3） =====
     overdrive＝上級最終ボスのOVERDRIVE!!（Ver.-113で天空の突風＋帯電タイム）。
     ボス目安：初級8800/500・中級10400/740・上級12400/960 */
  sky_beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "pikabot",      hp: 1900, atk: 255, turn: 16 },
        { slot: 2, id: "kumoppi",      hp: 2100, atk: 270, turn: 19 } ],
      [ { slot: 0, id: "valkyria",     hp: 2650, atk: 320, turn: 15 },
        { slot: 2, id: "thunderdrake", hp: 2850, atk: 335, turn: 19 } ],
      [ { slot: 1, id: "raijinger",    hp: 8800, atk: 500, turn: 18, boss: true } ]
    ]
  },
  sky_middle: {
    label: "中級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "pikabot",      hp: 2350, atk: 340, turn: 16 },
        { slot: 1, id: "kumoppi",      hp: 2550, atk: 355, turn: 20 },
        { slot: 2, id: "valkyria",     hp: 2750, atk: 375, turn: 14 } ],
      [ { slot: 0, id: "thunderdrake", hp: 3250, atk: 425, turn: 17 },
        { slot: 1, id: "raijinger",    hp: 5200, atk: 580, turn: 18, midboss: true },
        { slot: 2, id: "valkyria",     hp: 3350, atk: 420, turn: 14 } ],
      [ { slot: 1, id: "zeusdrag",     hp: 10400, atk: 740, turn: 18, boss: true },
        { slot: 2, id: "valkyria",     hp: 3350, atk: 420, turn: 15 } ]
    ]
  },
  sky_upper: {
    label: "上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "valkyria",     hp: 3650, atk: 555, turn: 15 },
        { slot: 1, id: "thunderdrake", hp: 3850, atk: 575, turn: 19 },
        { slot: 2, id: "raijinger",    hp: 4050, atk: 595, turn: 17 } ],
      [ { slot: 0, id: "pikabot",   hp: 3250, atk: 520, turn: 14 },
        { slot: 1, id: "raijinger", hp: 6100, atk: 740, turn: 18, midboss: true },
        { slot: 2, id: "kumoppi",   hp: 3250, atk: 530, turn: 15 } ],
      [ { slot: 0, id: "raijinger", hp: 4050, atk: 595, turn: 15 },
        { slot: 1, id: "zeusdrag",  hp: 12400, atk: 960, turn: 18, boss: true, overdrive: true },
        { slot: 2, id: "valkyria",  hp: 3650, atk: 555, turn: 14 } ]
    ]
  },
  /* ===== エリア8「終焉の暗黒城」（Ver.1.1 Phase3） =====
     Ver.-113で暗黒オーブを撤廃し、敵カウント0「暗黒の引力」
     （左右交互2列吸引）へ刷新。eclipse＝ラスボスのECLIPSE!!。
     ボス目安：初級9600/540・中級11800/800・上級14500/1020 */
  castle_beginner: {
    label: "初級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.25,
    waves: [
      [ { slot: 0, id: "shadbit",     hp: 2000, atk: 270, turn: 16 },
        { slot: 2, id: "gargoim",     hp: 2200, atk: 285, turn: 19 } ],
      [ { slot: 0, id: "deathknight", hp: 2800, atk: 340, turn: 15 },
        { slot: 2, id: "chaoswitch",  hp: 3000, atk: 355, turn: 19 } ],
      [ { slot: 1, id: "eclipti",     hp: 9600, atk: 540, turn: 18, boss: true } ]
    ]
  },
  castle_middle: {
    label: "中級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.20,
    waves: [
      [ { slot: 0, id: "shadbit",     hp: 2500, atk: 360, turn: 16 },
        { slot: 1, id: "gargoim",     hp: 2700, atk: 375, turn: 20 },
        { slot: 2, id: "deathknight", hp: 2900, atk: 395, turn: 14 } ],
      [ { slot: 0, id: "chaoswitch",  hp: 3400, atk: 450, turn: 17 },
        { slot: 1, id: "eclipti",     hp: 5500, atk: 615, turn: 18, midboss: true },
        { slot: 2, id: "deathknight", hp: 3500, atk: 445, turn: 14 } ],
      [ { slot: 1, id: "eclipsedrag", hp: 11800, atk: 800, turn: 18, boss: true },
        { slot: 2, id: "deathknight", hp: 3500, atk: 445, turn: 15 } ]
    ]
  },
  castle_upper: {
    label: "上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "deathknight", hp: 3800, atk: 585, turn: 15 },
        { slot: 1, id: "chaoswitch",  hp: 4000, atk: 605, turn: 19 },
        { slot: 2, id: "eclipti",     hp: 4200, atk: 625, turn: 17 } ],
      [ { slot: 0, id: "shadbit", hp: 3400, atk: 550, turn: 14 },
        { slot: 1, id: "eclipti", hp: 6400, atk: 775, turn: 18, midboss: true },
        { slot: 2, id: "gargoim", hp: 3400, atk: 560, turn: 15 } ],
      [ { slot: 0, id: "eclipti",     hp: 4200, atk: 625, turn: 15 },
        { slot: 1, id: "eclipsedrag", hp: 14500, atk: 1020, turn: 18, boss: true, eclipse: true },
        { slot: 2, id: "deathknight", hp: 3800, atk: 585, turn: 14 } ]
    ]
  },
  /* ===== エリア2〜4 極上級（Ver.1.3.6：1WAVE激ムズ決戦・hpScale/atkScale=1.0） ===== */
  sea_extreme: {
    label: "極上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "penguid",  hp: 4800,  atk: 640,  turn: 15 },
        { slot: 1, id: "leviard",  hp: 19500, atk: 1080, turn: 15, boss: true, bomb: 2, enrage: true },
        { slot: 2, id: "cocogani", hp: 5200,  atk: 680,  turn: 14 } ]
    ]
  },
  volcano_extreme: {
    label: "極上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "magmadon",   hp: 4300,  atk: 660,  turn: 15 },
        { slot: 1, id: "volgadra",   hp: 20500, atk: 1120, turn: 15, boss: true, bomb: 4, overheat: true },
        { slot: 2, id: "obsiknight", hp: 5700,  atk: 720,  turn: 14 } ]
    ]
  },
  snow_extreme: {
    label: "極上級", hpScale: 1.0, atkScale: 1.0, waveClearHealRate: 0.15,
    waves: [
      [ { slot: 0, id: "lunaowl",    hp: 5600,  atk: 670,  turn: 15 },
        { slot: 1, id: "lunafenrir", hp: 21000, atk: 1020, turn: 14, boss: true, moonrage: true },
        { slot: 2, id: "snowhammer", hp: 4600,  atk: 700,  turn: 14 } ]
    ]
  }
};
var BOMB_PARAMS = {
  sea_beginner: { fuse: 11.0, max: 1, defuseDmg: 550, interval: 16 },
  sea_middle:   { fuse: 9.0,  max: 1, defuseDmg: 590, interval: 14 },
  sea_upper:    { fuse: 10.5, max: 2, defuseDmg: 1080, interval: 10.0 }, /* Ver.-76緩和：導火線7.5→10.5秒・投下間隔4.5→10.0秒（上限2・総数5個不変） */
  sea_extreme:  { fuse: 9.0,  max: 2, defuseDmg: 1350, interval: 8.5 }
};
var MAGMA_PARAMS = {
  volcano_beginner: { fuse: 11.0, max: 1, burstDmg: 700, interval: 16 },
  volcano_middle:   { fuse: 9.0,  max: 1, burstDmg: 750, interval: 14 },
  volcano_upper:    { fuse: 7.5,  max: 2, burstDmg: 1380, interval: 4.5 },
  volcano_extreme:  { fuse: 6.5,  max: 2, burstDmg: 1550, interval: 4.0 }
};
/* エリア5 胞子ポッド（手前落下で敵全体固定ダメージ＋落下レーン
   スキルストック+1、時間切れ破裂で生存敵カウント-2） */
var SPORE_PARAMS = {
  forest_beginner: { fuse: 11.0, max: 1, burstDmg: 750, interval: 16 },
  forest_middle:   { fuse: 9.0,  max: 1, burstDmg: 850, interval: 14 },
  forest_upper:    { fuse: 7.5,  max: 2, burstDmg: 1450, interval: 5 }
};
/* エリア6 呪いのスカラベ玉（手前落下で敵全体固定ダメージ＋
   ボーナス銀コイン3〜5枚、時間切れで砂の渦） */
var SCARAB_PARAMS = {
  desert_beginner: { fuse: 11.0, max: 1, burstDmg: 800, interval: 16 },
  desert_middle:   { fuse: 9.0,  max: 1, burstDmg: 900, interval: 14 },
  desert_upper:    { fuse: 7.5,  max: 2, burstDmg: 1500, interval: 5 }
};
/* エリア8 暗黒オーブ（手前落下で敵全体大ダメージ＋落下レーン
   スキルストック+1、時間切れ爆発で周囲のコインを吹き飛ばす） */
var ORB_PARAMS = {
  castle_beginner: { fuse: 11.0, max: 1, burstDmg: 850, interval: 16 },
  castle_middle:   { fuse: 9.0,  max: 1, burstDmg: 950, interval: 14 },
  castle_upper:    { fuse: 7.5,  max: 2, burstDmg: 1600, interval: 5 }
};

/* ===== UI・ガチャ・演出定数 ===== */
var GAME_TITLE = "COIN PUSHER CHRONICLE";
var GAME_SUBTITLE = "OFFLINE EDITION";
var GUIDE_NAME = "コレット先生";
var GUIDE_TIPS = [
  "コインは<b>タップ連打</b>でどんどん落とせるのよ♪ <b>時間凍結中</b>だけ<b>0.5秒長押し</b>で自動連打もできるから覚えておいてね！",
  "敵のカウントが<b>0</b>になると<b>敵の攻撃中</b>になるよ。その間はコイン投入も<b>スキル発動もロック</b>されるから、カウントが減る前にスキルを使い切っておこうね♪",
  "スキルは<b>レア度別の枚数</b>（N12／R16／SR24／SSR30枚、覚醒後はN10／R14／SR21／SSR27枚）でゲージが満タンになるよ！<b>スキルBOX</b>を落とせば、通常・古龍の塔とも落ちたレーンの味方だけが発動可能で、古龍の塔では上の階へも持ち越せる♪ 上限は<b>1回分</b>だから、溜まったらどんどん使おうね！",
  "エリア2の<b>時限ボム</b>は、手前に落とせば<b>スキルストック＋1＆敵全体ダメージ＋コイン5枚</b>の大チャンスになるのよ♪",
  "エリア3の<b>マグマ玉</b>は熱いうちに手前へ落とそう！冷えて<b>黒曜石</b>になると盤面を塞いじゃうから気をつけてね！",
  "<b>ココガニ</b>と<b>オブシナイト</b>はコインを<b>10枚</b>落とすのよ♪ 敵は<b>HP半分で半分、倒すと残り</b>のコインを落とすから、見かけたら積極的に狙おう！",
  "<b>『？』珠</b>は各WAVE全滅で必ず出るよ！<b>蒼珠88%・紅珠10%・金珠2%</b>で、ステージの<b>蒼珠・紅珠・金珠</b>の枠が開くの。全枠開けると<b>コンプ報酬</b>がもらえるから図鑑埋めも楽しんでね！",
  "エリア3上級のボス・<b>ヴォルガドラ</b>はHP半分以下で<b>灼熱覚醒</b>するよ！エリア2の<b>水属性</b>モンスターを編成すると有利に戦えるのよ♪",
  "💎<b>覚醒の結晶</b>は古龍の塔専用の育成素材よ！盤面の結晶を<b>手前に落として回収</b>（横落ちはロスト！）したり、門番を倒すとフロア確定でもらえるの。集めたらホームの結晶プレートから<b>＋覚醒</b>してね♪",
  "エリア4の<b>凍結</b>中は盤面がツルツル滑るよ！コインを<b>6枚投入</b>するか<b>台パン系スキル</b>で<b>氷結クラッシュ</b>、敵全体に固定ダメージよ♪",
  "エリア4の<b>満月</b>中は敵の攻撃力が1.5倍で危険だけど、倒せば<b>撃破コイン1.3倍</b>！中級・上級の<b>雪崩</b>は予兆のあとに<b>両壁</b>を張ると大量回収できるのよ♪",
  "エリア5の<b>大樹の根の突上げ</b>中は中央からコインが外へ押し出されるよ！<b>モスリン</b>の<b>リーフヒール</b>で勢いを抑えられ、<b>トレントロード</b>なら即解除できるの。敵リーダーを先に倒せば発動も防げるよ♪",
  "エリア6の<b>流砂の渦</b>は中央のコインを奥へ戻しちゃうよ！同時に出る<b>黄金の宝玉</b>は爆発しない<b>当たり玉</b>だから、手前に落として<b>全体ダメージ＋銀コイン4枚＋全ゲージ+1</b>を狙おうね♪",
  "エリア7の<b>天空の突風</b>は<b>落下中のコイン</b>だけを左右へ流すよ！上の風向きを見て狙いをずらしてね。突風が終わった直後の<b>帯電タイム（5秒）</b>はスキルゲージが<b>2倍</b>溜まる大チャンスよ♪",
  "エリア8の<b>暗黒の引力</b>は左2列・右2列を交互に横端へ引っ張るよ！<b>物理壁</b>で引力を完全ブロック（GUARD!）できるし、<b>幻影壁</b>なら落ちたコインを中央へワープ還元してくれるのよ♪",
  "エリア8初級をクリアすると、本物の古龍が暴走する<b>緊急ミッション</b>が発生するよ！先生3隊＋あなたの<b>計4回リレー</b>で挑んで、<b>左腕・右腕の部位破壊</b>で一気に攻めようね☆",
  "緊急ミッションの作戦画面では、<b>控えや重複所持のモンスター</b>を先生3隊（最大15枠）へ預けて強化できるのよ♪ 自分のメインパーティ用の1体目は保護されるから安心してね！",
  "緊急ミッションで古龍を討伐すると<b>翠龍貨</b>やLv初回報酬の<b>龍玉</b>がもらえるよ！集めた翠龍貨は作戦画面の<b>翠龍貨交換所</b>で強力な仲間や引換券と交換できるのよ☆"
];
var GACHA_SR_SHOWCASE = ["light_sr", "water_sr", "dark_sr"]; // SRは三大ドラゴンのみ（Ver.-36）
var GACHA_CHEST_IMAGES = {
  closed: "assets/gacha/chest_closed.webp",
  openNormal: "assets/gacha/chest_open_normal.webp",
  openSr: "assets/gacha/chest_open_sr.webp"
};
var BALL_PALETTES = {
  blue: { edge:0x1589ff, mid:0x28a9ff, body:0x49d6ff, light:0x7bebff,
          core:0xddfbff, rim:0xbef6ff, mark:0xf4feff, markGlow:0x9fdcff },
  red:  { edge:0xd90429, mid:0xff3355, body:0xff6b6b, light:0xffa3b0,
          core:0xffe3e8, rim:0xffc6d0, mark:0xfff6f7, markGlow:0xffb3c0 },
  gold: { edge:0xd98a00, mid:0xffb300, body:0xffd54a, light:0xffe98a,
          core:0xfffbe0, rim:0xfff0aa, mark:0xfffdf0, markGlow:0xffd75e }
};
var CLEAR_SPARK_COLORS = ["#ffd75e", "#ffb01e", "#ffffff", "#fff3b0",
  "#ff6b9d", "#4fc3f7", "#81c784", "#ba68c8", "#ff8a65"];
var LANE_CSS_COLORS = ["#2ecc71", "#29b6f6", "#ffca28", "#ff5252", "#ab47bc"];
var LANE_CSS_COLORS2 = ["#15914c", "#1565c0", "#c9930f", "#c62828", "#6a1b9a"];

/* ===== ソロPTM定数 ===== */
var PTM_TACTICS = {
  explore:  { label: "上り階段探し", sub: "探索速度+15%", desc: "探索速度+15%・門番の発見優先" },
  treasure: { label: "トレハン", sub: "宝箱率+20%", desc: "宝箱出現率+20%" },
  vanguard: { label: "露払い",   sub: "門番削り45%", desc: "門番発見時の先制削り45%" },
  balance:  { label: "バランス", sub: "援護コイン+2", desc: "援護銀コインの枚数アップ" }
};
var PTM_NPC_TEAMS = [
  { name: "コレット隊", ids: ["light_r", "water_r", "wood_n", "fire_n", "dark_n"] },
  { name: "アレス隊",   ids: ["fire_r", "wood_r", "water_n", "light_n", "kamomeppo"] },
  { name: "ミラ隊",     ids: ["penguid", "cocogani", "dark_n", "light_r", "hinotokage"] }
];
/* ===== 共通相棒プロフィール既定定義（Ver.1.2 Phase 1） =====
   緊急ミッション／古龍の塔で共通利用する相棒3隊の不変ID・既定名・
   顔・既定編成。既存 PTM_NPC_TEAMS は参照互換のため無変更で残し、
   defaultIds はその ids と同内容を保持する。faceImage が null の隊は
   leaderId の既存立ち絵（battleSprite）へフォールバックする。
   コレット隊は locked で名前・アイコン変更不可（セーブ側も空固定） */
var ALLY_TEAM_PROFILES = [
  { id: "colette", defaultName: "コレット", defaultTeamName: "コレット隊",
    locked: true, leaderId: null,
    faceImage: "assets/img/colette_sensei.webp",
    facePos: "50% 18%", faceScale: 2.15,
    defaultIds: ["light_r", "water_r", "wood_n", "fire_n", "dark_n"] },
  { id: "ares", defaultName: "アレス", defaultTeamName: "アレス隊",
    locked: false, leaderId: "fire_r", faceImage: null,
    facePos: "50% 34%", faceScale: 1.95,
    defaultIds: ["fire_r", "wood_r", "water_n", "light_n", "kamomeppo"] },
  { id: "mira", defaultName: "ミラ", defaultTeamName: "ミラ隊",
    locked: false, leaderId: "penguid", faceImage: null,
    facePos: "52% 40%", faceScale: 2.2,
    defaultIds: ["penguid", "cocogani", "dark_n", "light_r", "hinotokage"] }
];
/* ===== 緊急ミッション第1弾大ボス定義（Ver.1.2 Phase 2A/2B） =====
   発生基盤・ホームバナー・作戦画面（余剰15枠編成）・相棒
   カスタム（2A）に、本戦リレー（2B：前哨3隊→決戦120秒）を
   接続。リレーは仲間3隊各1回＋プレイヤー1回の計4回 */
var EMERGENCY_BOSS = {
  id: "raid_crimson_dragon", name: "紅蓮の古龍", element: "fire",
  initialLv: 1, maxLv: 99, relayTotal: 4
};
/* 2回目以降の発生条件：通常クエストクリア時30%＋天井5回
   （4回連続未発生なら5回目で確定発生、発生時に天井リセット） */
var EMERGENCY_SPAWN = { rate: 0.30, ceiling: 5 };
/* ===== 緊急ミッション本戦数値（Ver.1.2 Phase 2C・一元管理） =====
   k = lv - 1（lv 1〜99）。脱・5本指連打ループ新バランス：
   本体HP = 25000 + 2600k + 120k^2（Lv1 25000／Lv5 37320／
   Lv10 58120／Lv99 1432280）、両腕HP = round(本体HP×0.30)
   （Lv1 各7500・総40000／Lv5 各11196・総59712／Lv10 各17436・
   総92992／Lv99 各429684・総2291648）、本体ATK =
   round(620 + 18k + 0.05k^2)（Lv1 620／Lv5 693／Lv10 786／
   Lv99 2864）、両腕ATK = round(本体×0.75)。
   緊急限定カウントは初期 左腕25／本体40／右腕55、再チャージ
   他生存最大残+25（腕）／+35（本体）。PVスタジオの25/50/75・
   +24/+28とは完全分離し、HP・カウント・ATK・前哨倍率は
   同時設計すること（5.33）。
   前哨ダメージ = Σ(実覚醒 effAtk × 属性倍率) × allyDamageRate
   （2.4）。前哨で本体は max(1, ceil(本体最大HP×
   allyBodyFloorRate)) 未満へ減らさず、トドメは必ずプレイヤー
   へ渡す。部位破壊で本体被ダメージ +partBreakBonusRate／腕
   （最大+0.60）。前哨破壊は封印＋倍率＋決戦開始時ゲージ
   +partBreakGaugeBonusのみ、BOX確定＋銀コイン
   partBreakCoinBonus 枚は決戦中プレイヤー破壊限定。
   決戦中の本体HP75%／50%／25%補充は各bodyHpBonusCoins枚
   （6枚・計18枚、開始時通過済み閾値はスキップ）。
   翠龍貨はLv1〜10基本30+10k（累計750）、Lv11以降
   120+5(lv-10)（Lv99 565）、実際に破壊した腕1本につき+5。
   Lv1〜10初回討伐の龍玉は300個（表示龍玉・内部rainbow）。
   専用交換所の単価・上限もここで一元管理する（5.34） */
var EMERGENCY_RAID = {
  bodyHpBase: 25000, bodyHpPerLv: 2600, bodyHpQuad: 120,
  armHpRate: 0.30,
  bodyAtkBase: 620, bodyAtkPerLv: 18, bodyAtkQuad: 0.05,
  armAtkRate: 0.75,
  allyDamageRate: 2.4, allyBodyFloorRate: 0.30,
  timeLimitSec: 120,
  partBreakBonusRate: 0.30,
  partBreakCoinBonus: 6, partBreakGaugeBonus: 2,
  turnLeftArm: 25, turnBody: 40, turnRightArm: 55,
  rechargeArm: 25, rechargeBody: 35,
  bodyHpBonusThresholds: [0.75, 0.50, 0.25],
  bodyHpBonusCoins: 6,
  rewardBaseLv1: 30, rewardBasePerLv: 10,
  rewardBaseLv10: 120, rewardBaseAfterLv10PerLv: 5,
  rewardPartBreak: 5,
  firstClearRainbow: 300, firstClearRainbowMaxLv: 10,
  rewardVisualMax: 70
};
var EMERGENCY_SHOP = [
  { id: "treantlord", kind: "monster", price: 500, limit: 5 },
  { id: "sphinxa", kind: "monster", price: 500, limit: 5 },
  { id: "raijinger", kind: "monster", price: 500, limit: 5 },
  { id: "kinoking", kind: "monster", price: 200, limit: 5 },
  { id: "dryad", kind: "monster", price: 200, limit: 5 },
  { id: "scarabeus", kind: "monster", price: 200, limit: 5 },
  { id: "anubion", kind: "monster", price: 200, limit: 5 },
  { id: "valkyria", kind: "monster", price: 200, limit: 5 },
  { id: "thunderdrake", kind: "monster", price: 200, limit: 5 },
  { id: "deathknight", kind: "monster", price: 200, limit: 5 },
  { id: "chaoswitch", kind: "monster", price: 200, limit: 5 },
  { id: "gachaTickets", kind: "ticket", price: 35, limit: null }
];
/* 相棒2・3隊目の名前プリセット候補（脱<input>カスタム用） */
var ALLY_NAME_PRESETS = ["アレス", "ミラ", "レオ", "カイ", "ルナ",
  "ソラ", "ハル", "リク", "ユキ", "ジン"];
var PTM_GIMMICK_INFO = {
  bomb:  { label: "時限ボム", desc: "手前に落として解除！スキルストック+1＆敵全体ダメージ＋コイン5枚" },
  magma: { label: "マグマ玉＆噴火揺れ", desc: "熱いうちに手前へ落とそう！冷えると黒曜石化" },
  wave:  { label: "波のうねり＋時限ボム", desc: "コインが横へ流れる！ボムは手前に落として解除" },
  snow:  { label: "凍結・満月・雪崩", desc: "凍結中は6枚投入で氷結クラッシュ！満月中は撃破コイン1.3倍" }
};
var PTM_ICONS = {
  chest: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="26" width="48" height="30" rx="4" fill="#8a5a24" stroke="#f5d682" stroke-width="3"/><path d="M8 30a24 16 0 0 1 48 0z" fill="#a96f2e" stroke="#f5d682" stroke-width="3"/><rect x="27" y="24" width="10" height="16" rx="2" fill="#f2c94c" stroke="#8a6421" stroke-width="2"/><circle cx="32" cy="33" r="3" fill="#5a3a14"/></svg>',
  chestRare: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="26" width="48" height="30" rx="4" fill="#c9930f" stroke="#fff3d0" stroke-width="3"/><path d="M8 30a24 16 0 0 1 48 0z" fill="#f2c94c" stroke="#fff3d0" stroke-width="3"/><rect x="27" y="24" width="10" height="16" rx="2" fill="#fff3b0" stroke="#8a6421" stroke-width="2"/><path d="M32 12l3 6 6 1-4.5 4 1.2 6.5L32 26l-5.7 3.5L27.5 23 23 19l6-1z" fill="#fff3b0" stroke="#c9930f" stroke-width="1.5"/></svg>',
  skull: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6a20 18 0 0 1 20 18c0 8-4 13-9 16v8H21v-8c-5-3-9-8-9-16A20 18 0 0 1 32 6z" fill="#f3e5c3" stroke="#8a1212" stroke-width="3"/><circle cx="24" cy="27" r="5" fill="#3a0a0a"/><circle cx="40" cy="27" r="5" fill="#3a0a0a"/><path d="M32 33l-3 7h6z" fill="#3a0a0a"/><path d="M25 48v6M32 48v6M39 48v6" stroke="#8a6421" stroke-width="3" stroke-linecap="round"/></svg>',
  clock: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="36" r="22" fill="#e8f6ff" stroke="#29b6f6" stroke-width="4"/><path d="M32 24v12l9 6" fill="none" stroke="#154a8a" stroke-width="4" stroke-linecap="round"/><rect x="26" y="4" width="12" height="7" rx="2" fill="#f2c94c" stroke="#8a6421" stroke-width="2"/></svg>',
  power: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M36 4L14 38h14l-4 22L48 24H33z" fill="#ffe95e" stroke="#c9930f" stroke-width="3" stroke-linejoin="round"/></svg>',
  heal: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4s20 22 20 36a20 20 0 1 1-40 0C12 26 32 4 32 4z" fill="#7ce8c9" stroke="#0e7a5f" stroke-width="3"/><path d="M32 26v20M22 36h20" stroke="#fff" stroke-width="6" stroke-linecap="round"/></svg>',
  stairs: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 14h16v10h14v10h14v10h8v10H6z" fill="#c9a2ff" stroke="#f5d682" stroke-width="3" stroke-linejoin="round"/><path d="M44 8l6 8h-4v8h-5v-8h-4z" fill="#ffe95e"/></svg>',
  crystal: '<svg viewBox="0 0 24 24" aria-hidden="true" style="width:14px;height:14px;vertical-align:-2px"><path d="M12 2l6 7-6 13L6 9z" fill="#bfe6ff" stroke="#7cc4ff" stroke-width="1.6"/><path d="M6 9h12M12 2L9.5 9 12 22l2.5-13z" fill="none" stroke="#7cc4ff" stroke-width="1.2"/></svg>'
};
var PTM_BOX_IMG = {
  closed: "assets/ptm/ptm_box_closed.webp",
  boss: "assets/ptm/ptm_box_boss.webp",
  treasure: "assets/ptm/ptm_box_treasure.webp",
  stairs: "assets/ptm/ptm_box_stairs.webp"
};

window.CPC.DATA = {
  ENABLE_DEV_TAB: ENABLE_DEV_TAB,
  DEFAULTS: DEFAULTS,
  P: P,
  COIN_R: COIN_R,
  COIN_MASS: COIN_MASS,
  MAX_COINS: MAX_COINS,
  GRAV: GRAV,
  BALL_R: BALL_R,
  SKILL_BOX_SIZE: SKILL_BOX_SIZE,
  SKILL_BOX_HALF: SKILL_BOX_HALF,
  BALL_DEFAULTS: BALL_DEFAULTS,
  SKILL_CHARGE_NEED: SKILL_CHARGE_NEED,
  CHARGE_NEED_BY_RARITY: CHARGE_NEED_BY_RARITY,
  STOCK_MAX: STOCK_MAX,
  SAMPLE_URLS: SAMPLE_URLS,
  BGM_URLS: BGM_URLS,
  BGM_ASSET: BGM_ASSET,
  BGM_VOL: BGM_VOL,
  FALL_PITCH_STEPS: FALL_PITCH_STEPS,
  MONSTERS: MONSTERS,
  ELEMENT_INFO: ELEMENT_INFO,
  ELEMENT_CHART: ELEMENT_CHART,
  CRIT_RATE: CRIT_RATE,
  INITIAL_PARTY: INITIAL_PARTY,
  AWAKEN_COST: AWAKEN_COST,
  AWAKEN_STAT_MULT: AWAKEN_STAT_MULT,
  AWAKEN_CHARGE_NEED: AWAKEN_CHARGE_NEED,
  AWAKEN_DURATION_EFFECTS: AWAKEN_DURATION_EFFECTS,
  AREAS: AREAS,
  INITIAL_MISSIONS: INITIAL_MISSIONS,
  STAGE_BOXES: STAGE_BOXES,
  STAGE_DIFFICULTY: STAGE_DIFFICULTY,
  BOMB_PARAMS: BOMB_PARAMS,
  MAGMA_PARAMS: MAGMA_PARAMS,
  SPORE_PARAMS: SPORE_PARAMS,
  SCARAB_PARAMS: SCARAB_PARAMS,
  ORB_PARAMS: ORB_PARAMS,
  GAME_TITLE: GAME_TITLE,
  GAME_SUBTITLE: GAME_SUBTITLE,
  GUIDE_NAME: GUIDE_NAME,
  GUIDE_TIPS: GUIDE_TIPS,
  GACHA_SR_SHOWCASE: GACHA_SR_SHOWCASE,
  GACHA_CHEST_IMAGES: GACHA_CHEST_IMAGES,
  BALL_PALETTES: BALL_PALETTES,
  CLEAR_SPARK_COLORS: CLEAR_SPARK_COLORS,
  LANE_CSS_COLORS: LANE_CSS_COLORS,
  LANE_CSS_COLORS2: LANE_CSS_COLORS2,
  PTM_TACTICS: PTM_TACTICS,
  PTM_NPC_TEAMS: PTM_NPC_TEAMS,
  ALLY_TEAM_PROFILES: ALLY_TEAM_PROFILES,
  EMERGENCY_BOSS: EMERGENCY_BOSS,
  EMERGENCY_SPAWN: EMERGENCY_SPAWN,
  EMERGENCY_RAID: EMERGENCY_RAID,
  EMERGENCY_SHOP: EMERGENCY_SHOP,
  ALLY_NAME_PRESETS: ALLY_NAME_PRESETS,
  PTM_GIMMICK_INFO: PTM_GIMMICK_INFO,
  PTM_ICONS: PTM_ICONS,
  PTM_BOX_IMG: PTM_BOX_IMG,
  CPC_API_BASE: CPC_API_BASE
};
})();
