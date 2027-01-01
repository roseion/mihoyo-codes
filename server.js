// 米哈游兑换码 & 线下活动 H5 页面 —— 零依赖 Node 服务
// 功能：托管前端 / 提供 /api/data / 手动与每日自动更新 / 从米游社官方接口抓取联名/活动/兑换码
// 运行：node server.js   （默认端口 8787，可用 PORT 环境变量覆盖）
// Railway 触发时间戳: 2026-07-09T17:46:00+08:00

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'data', 'data.json');
const PUBLIC_DIR = ROOT;
const PORT = process.env.PORT || 3000;

// 手动刷新密码（公网/本地均需，防误触与滥用）。部署时在环境变量中设定；
// 这里写入的仅为默认值，运行时以环境变量 REFRESH_KEY 为准。
const REFRESH_KEY = process.env.REFRESH_KEY || '522529';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

// ---------- 数据读写 ----------
function loadData() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    console.error('读取 data.json 失败:', e.message);
    return null;
  }
}
function saveData(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (e) {
    console.error('写入 data.json 失败:', e.message);
    return false;
  }
}

// ---------- 米游社官方接口抓取（2026-07-09 实测可用） ----------
// game_id 映射（bbs-api.miyoushe.com/searchPosts?gids=N 验证）：
//   gids=1 → 原神  |  gids=5 → 崩坏：星穹铁道  |  gids=6 → 绝区零
// 注意：gids 搜索接口对原神/绝区零会返回跨游戏污染内容（崩坏3 / 星铁官方帖），
// 故正式抓取改用已实测确认的官方版块 forum_id：原神=28 | 星穹铁道=53 | 绝区零=58 （2026-07-18 验证）
// API: https://bbs-api.miyoushe.com/post/wapi/searchPosts?gids={gids}&keyword={kw}&page_size=10
// 关键字段: post.is_official=true 为官方账号 post.certification.type=1 为认证
// URL格式: https://miyoushe.com/{game_slug}/article/{post_id}
// game_slug: ys=原神  sr=星穹铁道  zzz=绝区零

const GAME_META = {
  genshin: {
    gids: 1,
    name: '原神',
    slug: 'ys',
    community: 'https://www.miyoushe.com/ys/',
  },
  sr: {
    gids: 5,
    name: '崩坏：星穹铁道',
    slug: 'sr',
    community: 'https://www.miyoushe.com/sr/',
  },
  zzz: {
    gids: 6,
    name: '绝区零',
    slug: 'zzz',
    community: 'https://www.miyoushe.com/zzz/',
  },
  // 以下三款游戏不在米游社，无官方 BBS API，保持空结构
  // 数据来源由前端 __SEED__ 种子数据 + 人工维护
  wuwa:    { gids: null, name: '鸣潮',     slug: 'wuwa',      community: 'https://www.kurogame.com/' },
  endfield:{ gids: null, name: '终末地',   slug: 'endfield', community: 'https://ak.hypergryph.com/' },
  yuhuan:  { gids: null, name: '异环',     slug: 'yuhuan',    community: 'https://www.taptap.com/app/198030' },
};

// 兑换码为人工维护种子数据：米游社官方兑换码发布于直播画面/图片/专门兑换页/游戏内邮件，
// 不在帖子正文纯文本中，正则自动提取不可行（实测 30 条绝区零官方帖正文 0 条含明文码）。
// 在此维护各游戏当前可用兑换码；每日更新只刷新联名/活动，绝不在此处清空种子。
// 字段：{ code: 'XXXXXX', reward: '说明', published: 'YYYY-MM-DD', source: '官方/手动', reliable: true }
// 种子码须满足：①仍在兑换期限内 ②发布于近一周内（人工核验）。
// 每条字段：code / reward / published(YYYY-MM-DD) / publishedAt(发布时间) /
//          location(发布地点) / expires(有效期至) / source / reliable
// 绝区零 3.1 前瞻特别节目直播码（2026-07-17 19:30），官方页与 IT之家均确认
// 有效期至 2026-07-19 23:59:59。其余游戏近一周内无权威源确认的在期码。
const SEED_CODES = {
  genshin:  [
    {
      code: 'GENSHINGIFT',
      reward: '原石×50 + 冒险家的经验×3',
      publishedAt: '长期有效（官方永久通用码）',
      location: '官方永久通用码 · 每个账号限领一次',
      source: 'HoYoverse 官方通用礼包码',
      reliable: true,
    },
    {
      code: '无神怜爱的雪国',
      reward: '原石×100（7.0「无神怜爱的雪国」前瞻直播限时福利）',
      published: '2026-07-31',
      publishedAt: '2026-07-31（7.0 前瞻特别节目）',
      location: '原神 7.0 前瞻特别节目直播间（B站/抖音/米游社）',
      expires: '2026-08-03 12:00:00',
      source: '原神官方前瞻回顾（ys.mihoyo.com/news/165472）+ 腾讯新闻/今日头条多家转载核验',
      reliable: true,
    },
    {
      code: '欢迎来到至冬',
      reward: '原石×100（7.0「无神怜爱的雪国」前瞻直播限时福利）',
      published: '2026-07-31',
      publishedAt: '2026-07-31（7.0 前瞻特别节目）',
      location: '原神 7.0 前瞻特别节目直播间（B站/抖音/米游社）',
      expires: '2026-08-03 12:00:00',
      source: '原神官方前瞻回顾（ys.mihoyo.com/news/165472）+ 腾讯新闻/今日头条多家转载核验',
      reliable: true,
    },
    {
      code: '冰中雪影奥黛塔',
      reward: '原石×100（7.0「无神怜爱的雪国」前瞻直播限时福利）',
      published: '2026-07-31',
      publishedAt: '2026-07-31（7.0 前瞻特别节目）',
      location: '原神 7.0 前瞻特别节目直播间（B站/抖音/米游社）',
      expires: '2026-08-03 12:00:00',
      source: '原神官方前瞻回顾（ys.mihoyo.com/news/165472）+ 腾讯新闻/今日头条多家转载核验',
      reliable: true,
    },
    {
      code: '可叹落叶飘零',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '神里流霜灭',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '此刻寂灭之时',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '知识与你分享',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '潮水啊我已归来',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '欢唱以我之名',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '将此月夜献予众生',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '最好的伙伴',
      reward: '初雪将至时 活动礼物（8 选 1 领全部：角色专属料理 + 原石×160 + 摩拉）',
      published: '2026-08-12',
      publishedAt: '2026-08-12（7.0「无神怜爱的雪国」上线 · 初雪将至时 活动）',
      location: '《原神》7.0 上线特别活动「初雪将至时」（游戏内 设置-账户-兑换码）',
      expires: '2026-10-31 00:00:00',
      source: '3DM(ol.3dmgame.com/gl/349751.html) + doyo.cn(m.doyo.cn/news/232127) + QQ新闻(so.html5.qq.com) 三独立源一致；官方 7.0 上线活动码',
      reliable: true,
    },
    {
      code: '往冥府的安魂歌',
      reward: '原石×100（7.1「往冥府的安魂歌」六周年前瞻直播限时福利，三码合计 300 原石）',
      published: '2026-09-12',
      publishedAt: '2026-09-12（7.1「往冥府的安魂歌」六周年前瞻特别节目，20:00 UTC+8）',
      location: '《原神》7.1 版本前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内【设置】→【账户】→【兑换码】',
      expires: '2026-09-15 12:00:00',
      source: '多源独立交叉核验一致：① 原神官方 7.1 前瞻特别节目回顾（ys.mihoyo.com，明载「本次兑换码将于9月15日中午12点过期」）；② 新浪新闻 sina.cn 国服前瞻汇总（「300原石截止9月15号中午」）；③ QQ新闻 so.html5.qq.com 六周年前瞻报道同三码同有效期；④ 多家聚合前瞻回顾帖一致。国服码。',
      reliable: true,
    },
    {
      code: '风仙薇斯纳为你效劳',
      reward: '原石×100（7.1「往冥府的安魂歌」六周年前瞻直播限时福利，三码合计 300 原石）',
      published: '2026-09-12',
      publishedAt: '2026-09-12（7.1「往冥府的安魂歌」六周年前瞻特别节目，20:00 UTC+8）',
      location: '《原神》7.1 版本前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内【设置】→【账户】→【兑换码】',
      expires: '2026-09-15 12:00:00',
      source: '多源独立交叉核验一致：① 原神官方 7.1 前瞻特别节目回顾（ys.mihoyo.com，明载「本次兑换码将于9月15日中午12点过期」）；② 新浪新闻 sina.cn 国服前瞻汇总（「300原石截止9月15号中午」）；③ QQ新闻 so.html5.qq.com 六周年前瞻报道同三码同有效期；④ 多家聚合前瞻回顾帖一致。国服码。',
      reliable: true,
    },
    {
      code: '首席女高音沃雅妮莎',
      reward: '原石×100（7.1「往冥府的安魂歌」六周年前瞻直播限时福利，三码合计 300 原石）',
      published: '2026-09-12',
      publishedAt: '2026-09-12（7.1「往冥府的安魂歌」六周年前瞻特别节目，20:00 UTC+8）',
      location: '《原神》7.1 版本前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内【设置】→【账户】→【兑换码】',
      expires: '2026-09-15 12:00:00',
      source: '多源独立交叉核验一致：① 原神官方 7.1 前瞻特别节目回顾（ys.mihoyo.com，明载「本次兑换码将于9月15日中午12点过期」）；② 新浪新闻 sina.cn 国服前瞻汇总（「300原石截止9月15号中午」）；③ QQ新闻 so.html5.qq.com 六周年前瞻报道同三码同有效期；④ 多家聚合前瞻回顾帖一致。国服码。',
      reliable: true,
    },
    {
      code: '她所眷爱的世界',
      reward: '原石×100 + 精锻用魔矿×10（7.3「她所眷爱的世界」前瞻直播限时福利，三码合计 300 原石）',
      published: '2026-12-04',
      publishedAt: '2026-12-04（7.3「她所眷爱的世界」前瞻特别节目，20:00 UTC+8）',
      location: '《原神》7.3 版本前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内【设置】→【账户】→【兑换码】',
      expires: '2026-12-07 12:00:00',
      source: '多源独立交叉核验一致：① smzdm post/awwm5ozp（12/4 20:00 开播、三组中文口令、300 原石、截止 12/7 12:00，并贴官方直播兑换码图）；② 微信「提瓦特万事通」12/4 20:43 前瞻汇总（三码 + 直播图有效期至 2026/12/7 12:00）；③ 微信「原神7.3前瞻300原石」号（三码同、有效期至 12/7 中午 12 点）；④ 微信「大拿」前瞻汇总（三码同、截止 12/7 中午 12 点）；⑤ 微信「7.3前瞻速报」号（三码同、12/7 中午 12 点过期）；⑥ 网易 163.com LDB41TBN05561FY3（国际服 THEWORLDSHELOVES = 100 原石 + 10 精锻用魔矿，对应国服首码奖励）。命中 12/4 前瞻日 + 国服中文口令（沿 7.1 惯例）+ 明确 expires → 高置信。国际服码 THEWORLDSHELOVES/CRYOARCHONAFS/THEHEADMAID 非国服，不收录。',
      reliable: true,
    },
    {
      code: '冰之女皇安娜丝塔夏',
      reward: '原石×100（7.3「她所眷爱的世界」前瞻直播限时福利，三码合计 300 原石；直播图另示一份道具×5，具体物品名未见文字源明确，故不臆测）',
      published: '2026-12-04',
      publishedAt: '2026-12-04（7.3「她所眷爱的世界」前瞻特别节目，20:00 UTC+8）',
      location: '《原神》7.3 版本前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内【设置】→【账户】→【兑换码】',
      expires: '2026-12-07 12:00:00',
      source: '多源独立交叉核验一致：① smzdm post/awwm5ozp；② 微信「提瓦特万事通」12/4 20:43（含官方直播图有效期至 2026/12/7 12:00）；③ 微信「原神7.3前瞻300原石」号；④ 微信「大拿」前瞻汇总；⑤ 微信「7.3前瞻速报」号。五源三码逐字一致、有效期一致。命中 12/4 前瞻日 + 国服中文口令 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: '冬宫侍影达妮卡',
      reward: '原石×100（7.3「她所眷爱的世界」前瞻直播限时福利，三码合计 300 原石；直播图另示一份道具×50000，具体物品名未见文字源明确，故不臆测）',
      published: '2026-12-04',
      publishedAt: '2026-12-04（7.3「她所眷爱的世界」前瞻特别节目，20:00 UTC+8）',
      location: '《原神》7.3 版本前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内【设置】→【账户】→【兑换码】',
      expires: '2026-12-07 12:00:00',
      source: '多源独立交叉核验一致：① smzdm post/awwm5ozp；② 微信「提瓦特万事通」12/4 20:43（含官方直播图有效期至 2026/12/7 12:00）；③ 微信「原神7.3前瞻300原石」号；④ 微信「大拿」前瞻汇总；⑤ 微信「7.3前瞻速报」号。五源三码逐字一致、有效期一致。命中 12/4 前瞻日 + 国服中文口令 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: 'HappyNewYear',
      reward: '摩拉×20000 + 大英雄的经验×3 + 永冬的恩宠×1 + 早晨的秩序×1 + 霜寒浓汤×1 + 虹彩咏叹×1 + 能量补给餐×1',
      published: '2026-12-28',
      publishedAt: '2026-12-28（原神「来自雪国的新年祝福」元旦社媒活动）',
      location: '《原神》游戏内【设置】→【账户】→【兑换码】；HoYoverse 官方 12/28「来自雪国的新年祝福 / New Year's Blessings from the Land of Snow」社媒活动',
      expires: '2027-01-10 00:00:00',
      source: '高置信·元旦官方限时码，≥6 独立源一致：① HoYoverse 官方 12/28 雪国新年祝福活动放出（Player.One 引 HoYoverse 公告明载「expires on January 10 at midnight UTC+8」；HoyoBuild 标注为 'New Year's Blessings from the Land of Snow' 社媒活动奖励码）；② 游侠网《原神元旦活动清单》列「新年兑换码 HappyNewYear，1月10日00:00前兑换」，与国服元旦档活动并列；③ GachaFans 核验 HappyNewYear 有效（6 人实测成功、0 失败、until January 10 at 00:00 UTC+8）；④ VGTimes 中文版列 HAPPYNEWYEAR（12/27 发布、1/10 到期、20000 摩拉 + 3 大英雄经验 + 5 料理道具）；⑤ LDShop 列 HappyNewYear（Valid until January 10, 2027 00:00 UTC+8）；⑥ 多个独立微信创作者帖明示国服游戏内兑换入口直接输入、1月10日凌晨失效。命中元旦官方活动日 + 明确 expires + ≥2 中文源确认国服游戏内可兑 → 高置信。注：Kaption 标 1/10 23:59、Gachafeed/GameNotif 标 1/9 均系时区换算差异，取官方 UTC+8 最早口径 2027-01-10 00:00:00。',
      reliable: true,
    },
  ],
  sr: [
    {
      code: 'STARRAILGIFT',
      reward: '星琼×100 + 漫游指南×4 + 信用点×50000',
      publishedAt: '长期有效（官方永久通用码）',
      location: '官方永久通用码 · 每个账号限领一次',
      source: 'HoYoverse 官方通用礼包码',
      reliable: true,
    },
    {
      code: 'JEGAZZ6YQN6L',
      reward: '星琼×100（4.4 前瞻直播限时福利）',
      published: '2026-07-04',
      publishedAt: '2026-07-04（4.4 前瞻直播）',
      location: '崩坏：星穹铁道 4.4 前瞻特别节目直播间（B站/微博/米游社）',
      expires: '2026-07-05 23:59:59',
      source: '星穹铁道官方前瞻总结（米游社 76423388）+ 代练通转载',
      reliable: true,
    },
    {
      code: '5XYAZG6GQ7N8',
      reward: '星琼×100（4.4 前瞻直播限时福利）',
      published: '2026-07-04',
      publishedAt: '2026-07-04（4.4 前瞻直播）',
      location: '崩坏：星穹铁道 4.4 前瞻特别节目直播间（B站/微博/米游社）',
      expires: '2026-07-05 23:59:59',
      source: '星穹铁道官方前瞻总结（米游社 76423388）+ 代练通转载',
      reliable: true,
    },
    {
      code: 'NXHSHG7Z96QC',
      reward: '星琼×100（4.4 前瞻直播限时福利）',
      published: '2026-07-04',
      publishedAt: '2026-07-04（4.4 前瞻直播）',
      location: '崩坏：星穹铁道 4.4 前瞻特别节目直播间（B站/微博/米游社）',
      expires: '2026-07-05 23:59:59',
      source: '星穹铁道官方前瞻总结（米游社 76423388）+ 代练通转载',
      reliable: true,
    },
    {
      code: 'NEYSCGAWKE98',
      reward: '星琼×100 + 信用点×50000（4.5 前瞻特别节目三码之一，三码合计 300 星琼）',
      published: '2026-08-14',
      publishedAt: '2026-08-14（4.5「挥掷千星的筹码」前瞻特别节目，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.5 版本前瞻特别节目直播间（B站 / 抖音 / 微博官方同步）· 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-08-15 23:59:59',
      source: '多源独立交叉核验一致：① 官方微信公众号「崩坏星穹铁道」前瞻节目速览原文（明载「本次前瞻特别节目兑换码(星琼*300)：NEYSCGAWKE98 / UWZBVYTW3UBC / NXYBCZTF3CAY，兑换码将于2026年8月15日23:59:59失效」）；② TapTap 官方论坛（m.taptap.com/app/224267）三码逐条奖励明细；③ A9VG 论坛前瞻回顾帖 bbs.a9vg.com/thread-9071748（区分国服/国际服两套码）；④ 新浪 k.sina.com.cn 前瞻兑换码说明。国服码，与国际服 2TKRKAR6YG2X 系列不通用。',
      reliable: true,
    },
    {
      code: 'UWZBVYTW3UBC',
      reward: '星琼×100 + 旅者的指南×5（4.5 前瞻特别节目三码之一，三码合计 300 星琼）',
      published: '2026-08-14',
      publishedAt: '2026-08-14（4.5「挥掷千星的筹码」前瞻特别节目，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.5 版本前瞻特别节目直播间（B站 / 抖音 / 微博官方同步）· 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-08-15 23:59:59',
      source: '多源独立交叉核验一致：① 官方微信公众号「崩坏星穹铁道」前瞻节目速览原文（明载三码及「兑换码将于2026年8月15日23:59:59失效」）；② TapTap 官方论坛 m.taptap.com/app/224267（UWZBVYTW3UBC：星琼×100、旅者的指南×5）；③ A9VG 论坛前瞻回顾帖 bbs.a9vg.com/thread-9071748；④ 新浪 k.sina.com.cn 前瞻兑换码说明。国服码。',
      reliable: true,
    },
    {
      code: 'NXYBCZTF3CAY',
      reward: '星琼×100 + 提纯以太×4（4.5 前瞻特别节目三码之一，三码合计 300 星琼）',
      published: '2026-08-14',
      publishedAt: '2026-08-14（4.5「挥掷千星的筹码」前瞻特别节目，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.5 版本前瞻特别节目直播间（B站 / 抖音 / 微博官方同步）· 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-08-15 23:59:59',
      source: '多源独立交叉核验一致：① 官方微信公众号「崩坏星穹铁道」前瞻节目速览原文（明载三码及「兑换码将于2026年8月15日23:59:59失效」）；② TapTap 官方论坛 m.taptap.com/app/224267（NXYBCZTF3CAY：星琼×100、提纯以太×4）；③ A9VG 论坛前瞻回顾帖 bbs.a9vg.com/thread-9071748；④ 新浪 k.sina.com.cn 前瞻兑换码说明。国服码，4.5 版本 8/26 上线。',
      reliable: true,
    },
    {
      code: 'KXHN8W7FGB6U',
      reward: '星琼×100 + 信用点×50000（4.6「月升之前，与兽共舞」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-09-20',
      publishedAt: '2026-09-20（4.6「月升之前，与兽共舞」前瞻特别节目，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.6 版本前瞻特别节目直播间（B站 / 微博 / 米游社官方同步）+ 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-09-21 23:59:59',
      source: '多源独立交叉核验一致：① 星铁万事铺 / 随风的星穹游记 / 小星帖等多家社区 4.6 前瞻总结一致列出三码（国服）；② 星铁万事铺明确 KXHN8W7FGB6U 有效期至 2026-09-21 23:59:59、奖励星琼×100+信用点×50000；③ 新浪新闻 k.sina.com.cn 确认 4.6 前瞻（月升之前，与兽共舞）9/20 19:30 开播、300 星琼兑换码有效期至 9/21 24:00；④ 用户（老高）人工提供三码原文。国服码，与国际服 KA5SV3FJM7WX / 7S4AD2X35NE3 / MALSV2F247FP 系列不通用。',
      reliable: true,
    },
    {
      code: 'XEZNQE6FZSNY',
      reward: '星琼×100（4.6「月升之前，与兽共舞」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-09-20',
      publishedAt: '2026-09-20（4.6「月升之前，与兽共舞」前瞻特别节目，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.6 版本前瞻特别节目直播间（B站 / 微博 / 米游社官方同步）+ 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-09-21 23:59:59',
      source: '多源独立交叉核验一致：① 星铁万事铺 / 随风的星穹游记 / 小星帖等多家社区 4.6 前瞻总结一致列出三码（国服）；② 新浪新闻 k.sina.com.cn 确认 4.6 前瞻（月升之前，与兽共舞）9/20 19:30 开播、300 星琼兑换码有效期至 9/21 24:00；③ 用户（老高）人工提供三码原文。国服码，与国际服 KA5SV3FJM7WX / 7S4AD2X35NE3 / MALSV2F247FP 系列不通用。',
      reliable: true,
    },
    {
      code: 'ZXH68F7WYTN4',
      reward: '星琼×100（4.6「月升之前，与兽共舞」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-09-20',
      publishedAt: '2026-09-20（4.6「月升之前，与兽共舞」前瞻特别节目，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.6 版本前瞻特别节目直播间（B站 / 微博 / 米游社官方同步）+ 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-09-21 23:59:59',
      source: '多源独立交叉核验一致：① 星铁万事铺 / 随风的星穹游记 / 小星帖等多家社区 4.6 前瞻总结一致列出三码（国服）；② 新浪新闻 k.sina.com.cn 确认 4.6 前瞻（月升之前，与兽共舞）9/20 19:30 开播、300 星琼兑换码有效期至 9/21 24:00；③ 用户（老高）人工提供三码原文。国服码，与国际服 KA5SV3FJM7WX / 7S4AD2X35NE3 / MALSV2F247FP 系列不通用。',
      reliable: true,
    },
    {
      code: '永远不会抛弃你',
      reward: '星琼×100（4.7「此刻，将群星付之一笑」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-10-30',
      publishedAt: '2026-10-30（4.7「此刻，将群星付之一笑」前瞻特别节目《阿哈之夜》，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.7 版本前瞻特别节目直播间（B站 / 微博 / 米游社官方同步）+ 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-10-31 23:59:59',
      source: '高置信·国服码，≥4 独立源交叉核验一致：① 哔哩哔哩游戏 Wiki（wiki.biligame.com/sr/4.7版本…前瞻直播总结，明列「国服兑换码: 永远不会抛弃你 / 永远不会欺骗你 / 星神阿哈祝福你，有效期至2026年10月31日 23:59」）；② 什么值得买 smzdm 三篇（a4q4l348 / arzd35rw / a704q3pd 均列三码，截止 10/31 23:59:59）；③ 微信创作者「随风的星穹游记」「doro」等多篇 4.7 前瞻总结同列三码。命中 10/30 前瞻日 + 明确 expires + 国服专属（国际服对应英文码 NEVERGONNAGIVE/NEVERGONNAMAKE/AHABLESSYOU，不通用）→ 高置信。注：本码今日(10/31)23:59:59 到期，约 8 小时窗口。',
      reliable: true,
    },
    {
      code: '永远不会欺骗你',
      reward: '星琼×100（4.7「此刻，将群星付之一笑」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-10-30',
      publishedAt: '2026-10-30（4.7「此刻，将群星付之一笑」前瞻特别节目《阿哈之夜》，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.7 版本前瞻特别节目直播间（B站 / 微博 / 米游社官方同步）+ 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-10-31 23:59:59',
      source: '高置信·国服码，≥4 独立源交叉核验一致：① 哔哩哔哩游戏 Wiki（wiki.biligame.com/sr）明列国服三码 + 有效期至 2026/10/31 23:59；② 什么值得买 smzdm 三篇（a4q4l348 / arzd35rw / a704q3pd）均列本三码，截止 10/31 23:59:59；③ 微信创作者「随风的星穹游记」「doro」等多篇 4.7 前瞻总结同列三码。命中 10/30 前瞻日 + 明确 expires + 国服专属 → 高置信。注：今日(10/31)23:59:59 到期，约 8 小时窗口。',
      reliable: true,
    },
    {
      code: '星神阿哈祝福你',
      reward: '星琼×100（4.7「此刻，将群星付之一笑」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-10-30',
      publishedAt: '2026-10-30（4.7「此刻，将群星付之一笑」前瞻特别节目《阿哈之夜》，19:30 UTC+8）',
      location: '崩坏：星穹铁道 4.7 版本前瞻特别节目直播间（B站 / 微博 / 米游社官方同步）+ 游戏内左上角手机菜单 →「…」→【兑换码】',
      expires: '2026-10-31 23:59:59',
      source: '高置信·国服码，≥4 独立源交叉核验一致：① 哔哩哔哩游戏 Wiki（wiki.biligame.com/sr）明列国服三码 + 有效期至 2026/10/31 23:59；② 什么值得买 smzdm 三篇（a4q4l348 / arzd35rw / a704q3pd）均列本三码，截止 10/31 23:59:59；③ 微信创作者「随风的星穹游记」「doro」等多篇 4.7 前瞻总结同列三码。本码为第三组（阿哈式「祝福」收尾，非「永远不会」句式）。命中 10/30 前瞻日 + 明确 expires + 国服专属 → 高置信。注：今日(10/31)23:59:59 到期，约 8 小时窗口。',
      reliable: true,
    },
    {
      code: '7EBJM6NXLB28',
      reward: '星琼×100 + 信用点×50000（4.8「来自胶卷的旅客」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-12-11',
      publishedAt: '2026-12-11（4.8「来自胶卷的旅客」前瞻特别节目，19:30 UTC+8）',
      location: '《崩坏：星穹铁道》4.8 前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内左上角【手机菜单】→【…】→【兑换码】',
      expires: '2026-12-14 00:00:00',
      source: '高置信·国服前瞻码，≥5 独立源交叉核验一致：① 微信「星铁万事铺」4.8 前瞻汇总（明列三码 + 官方直播图「兑换码有效期至 12月14日 00:00:00」+ x100/x50000 奖励）；② 微信「MzkxMDQ5MzU2OA」《崩坏：星穹铁道》4.8 前瞻直播星琼兑换码专文（7EBJM6NXLB28 / 6WTK4PNELT4C / UWTJ4N7W5SLG）；③ 微信「随风的星穹游记」4.8 前瞻总结（同三码）；④ 微信「MzI3MTYyMDQ0MQ」4.8 前瞻内容（同三码 + 13日23:59 过期 = 12/14 00:00 同一时刻）；⑤ 微信「MzkxNTcxOTczNQ」4.8 前瞻 300 星琼兑换码（同三码 + 截止 2026/12/14 00:00）。18183 亦确认 4.8 前瞻 12/11 开播、三组码各 100 星琼+信用点/旅情见闻/精锻用魔矿。命中 12/11 19:30 前瞻日 + 国服米游社兑换 + 明确 expires → 高置信。注：来源①第三、四码末位 G/C 抄录混淆，以②③④⑤四源一致的 6WTK4PNELT4C / UWTJ4N7W5SLG 为准。',
      reliable: true,
    },
    {
      code: '6WTK4PNELT4C',
      reward: '星琼×100 + 旅情见闻×5（4.8「来自胶卷的旅客」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-12-11',
      publishedAt: '2026-12-11（4.8「来自胶卷的旅客」前瞻特别节目，19:30 UTC+8）',
      location: '《崩坏：星穹铁道》4.8 前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内左上角【手机菜单】→【…】→【兑换码】',
      expires: '2026-12-14 00:00:00',
      source: '高置信·国服前瞻码，≥5 独立源逐字一致（6WTK4PNELT4C）：① 微信「星铁万事铺」4.8 前瞻汇总（官方图有效期至 12月14日 00:00:00）；② 微信「MzkxMDQ5MzU2OA」前瞻兑换码专文；③ 微信「随风的星穹游记」4.8 前瞻总结；④ 微信「MzI3MTYyMDQ0MQ」前瞻内容（13日23:59 过期）；⑤ 微信「MzkxNTcxOTczNQ」前瞻 300 星琼兑换码（截止 2026/12/14 00:00）。18183 确认第二组为 100 星琼+旅情见闻×5。命中 12/11 前瞻日 + 明确 expires → 高置信。末位为 C（非 G），四源一致，排除来源①抄录误差。',
      reliable: true,
    },
    {
      code: 'UWTJ4N7W5SLG',
      reward: '星琼×100 + 精锻用魔矿×4（4.8「来自胶卷的旅客」前瞻直播限时福利，三码合计 300 星琼）',
      published: '2026-12-11',
      publishedAt: '2026-12-11（4.8「来自胶卷的旅客」前瞻特别节目，19:30 UTC+8）',
      location: '《崩坏：星穹铁道》4.8 前瞻特别节目直播间（B站/抖音/米游社同步）+ 游戏内左上角【手机菜单】→【…】→【兑换码】',
      expires: '2026-12-14 00:00:00',
      source: '高置信·国服前瞻码，≥5 独立源逐字一致（UWTJ4N7W5SLG）：① 微信「星铁万事铺」4.8 前瞻汇总（官方图有效期至 12月14日 00:00:00）；② 微信「MzkxMDQ5MzU2OA」前瞻兑换码专文；③ 微信「随风的星穹游记」4.8 前瞻总结；④ 微信「MzI3MTYyMDQ0MQ」前瞻内容（13日23:59 过期）；⑤ 微信「MzkxNTcxOTczNQ」前瞻 300 星琼兑换码（截止 2026/12/14 00:00）。18183 确认第三组为 100 星琼+精锻用魔矿×4。命中 12/11 前瞻日 + 明确 expires → 高置信。末位为 G（非 C），四源一致。',
      reliable: true,
    },
  ],
  zzz: [
{
    code: 'CLARET0909',
    reward: '菲林×300（3.2「她与她的隐秘往事」前瞻特别节目限时福利，单组兑换码）',
    published: '2026-08-28',
    publishedAt: '2026-08-28（3.2「她与她的隐秘往事」前瞻特别节目，19:30 UTC+8）',
    location: '绝区零 3.2 版本前瞻特别节目直播间（B站/抖音/小红书/微博/视频号/米游社等 10 平台同步，19:30）+ 游戏内【菜单】→【更多】→【兑换码】',
    expires: '2026-08-30 23:59:59',
    source: '绝区零官方公众号/视频号前瞻回顾（明载「本次特别节目中的兑换码(菲林*300)：CLARET0909，兑换码将于8月30日23:59:59失效」）+ 官方预告页 zzz.mihoyo.com/news/165853（「节目直播期间不仅会发放兑换码福利」）+ 多源搬运（随风绝区零游记等）一致；国服码，3.2 版本 9/9 上线。注意：本次 3.2 前瞻为单组兑换码（共 300 菲林），非往届三组。',
    reliable: true,
  },
    {
      code: 'ZENLESSGIFT',
      reward: '菲林×50 + 正式调查员记录×2 + 变频音擎电源×3 + 邦布算法模组×1',
      publishedAt: '长期有效（官方永久通用码）',
      location: '官方永久通用码 · 每个账号限领一次',
      source: 'HoYoverse 官方通用礼包码',
      reliable: true,
    },
    {
      code: '0729XUSHOU',
      reward: '菲林（3.1 前瞻特别节目直播限时福利）',
      published: '2026-07-17',
      publishedAt: '2026-07-17 19:30',
      location: '绝区零 3.1 前瞻特别节目直播间（B站/微博/官网）',
      expires: '2026-07-19 23:59:59',
      source: '绝区零官方 + IT之家转载',
      reliable: true,
    },
    {
      code: 'JRNY2SKY',
      reward: '菲林×300 + 丁尼×30000 + 资深调查员记录×2 + W-引擎能量模组×3（3.3「重返天空的旅程」前瞻特别节目限时福利，单组兑换码，合计 300 菲林）',
      published: '2026-10-09',
      publishedAt: '2026-10-09（3.3「重返天空的旅程」前瞻特别节目，19:30 UTC+8）',
      location: '绝区零 3.3 版本前瞻特别节目直播间（B站/抖音/小红书/微博/视频号/米游社等 10 平台同步）+ 游戏内【菜单】→【更多】→【兑换码】',
      expires: '2026-10-11 23:59:59',
      source: '绝区零官方米游社公告（www.miyoushe.com/zzz/home/2 明载「本次特别节目中的兑换码将于10月11日 23:59:59失效」）+ PocketTactics / u7buy / Fandom Wiki 三源独立一致确认码 JRNY2SKY 及奖励（菲林×300 + 丁尼×30000 + 资深调查员记录×2 + W-引擎能量模组×3）。国服码，3.3 版本 10/21 上线。',
      reliable: true,
    },
    {
      code: 'PHOENIX1021',
      reward: '菲林×300（3.3「重返天空的旅程」前瞻特别节目国服限时福利，单组兑换码，合计 300 菲林）',
      published: '2026-10-09',
      publishedAt: '2026-10-09（3.3「重返天空的旅程」前瞻特别节目，19:30 UTC+8）',
      location: '绝区零 3.3 版本前瞻特别节目直播间（B站/抖音/小红书/微博/视频号/米游社等 10 平台同步）+ 游戏内【菜单】→【更多】→【兑换码】',
      expires: '2026-10-11 23:59:59',
      source: '国服码，双重独立源交叉核验一致：① A9VG 论坛 bbs.a9vg.com/thread-9074180（10/9 21:49，直接复刻官方前瞻回顾长图，明列「国服兑换码: phoenix1021 / 国际服兑换码: jrny2sky」，并注明「本次特别节目中的兑换码将于10月11日 23:59:59失效」）；② 游侠网 ali213 两篇（m.ali213.net/news/gl2610/1814869.html 与 1814851.html）均列「兑换码 PHOENIX1021，至10月11日23:59」。命中 3.3 前瞻日(10/9)、明确 expires(10/11 23:59)、≥2 独立源一致 → 高置信。注：站内既有 JRNY2SKY 经本次核验实为「国际服」码（A9VG 同图明示），此前被误标为国服，国服玩家请使用本码 PHOENIX1021。',
      reliable: true,
    },
    {
      code: 'SUNBRINGER',
      reward: '菲林×30（3.4「挽昼」先导演示直播限时福利，国服国际服通用兑换码）',
      published: '2026-10-24',
      publishedAt: '2026-10-23（3.4 先导演示直播·全新虚狩「挽昼」立绘曝光，压轴揭晓兑换码）',
      location: '绝区零官方 10/23 先导演示直播（B站/抖音/小红书等同步）+ 游戏内【菜单】→【更多】→【兑换码】',
      expires: '2026-10-29 23:59:59',
      source: '三源独立交叉核验一致：① A9VG 论坛（bbs.a9vg.com/thread-9074828，小鹤姬 2026-10-24 帖，附官方直播截图，明列「国服国际服通用兑换码: SUNBRINGER 有效期截止10月29日23:59」）；② 微信创作者「绝区零」前瞻/活动帖（同码同有效期）；③ smzdm 什么值得买社区（ak8lgqve 文，列 10/23 直播发放 30 菲林兑换码 SUNBRINGER）。命中 10/23 先导演示直播 + 明确 expires(10/29 23:59) + ≥3 独立源一致 → 高置信。注：明日(10/29)到期，已优先捕获发布。',
      reliable: true,
    },
    {
      code: 'WANZHOU1202',
      reward: '菲林×300 + 丁尼×30000 + 资深调查员记录×2 + 音擎能源模块×3（3.4「长日终尽」前瞻特别节目国服限时福利，单组兑换码，合计 300 菲林）',
      published: '2026-11-20',
      publishedAt: '2026-11-20（3.4「长日终尽」前瞻特别节目，18:30 UTC+8，比往届提前 1 小时）',
      location: '绝区零 3.4 版本前瞻特别节目直播间（B站/微博/抖音等同步）+ 游戏内【菜单】→【更多】→【兑换码】',
      expires: '2026-11-22 23:59:59',
      source: '绝区零官方 3.4 前瞻特别节目回顾页（微信「绝区零3.4版本前瞻特别节目回顾」正文明载「WANZHOU1202，本次兑换码将于11月22日晚12点前过期」+ 直播长图明示「有效期至 11.22 23:59:59」）+ smzdm post/a6z4nk3e（11/20 18:30 开播、WANZHOU1202、300 菲林、11月22日前、国服码，国际服为 SUNCHASER）+ 微信「小天的次元小屋」3.4 前瞻汇总（WANZHOU1202 = 菲林×300/丁尼×30000/资深调查员记录×2/音擎能源模块×3，11月22日 23:59:59 失效）+ 微信 Mzk0ODQ2ODQ2Mg 快讯（WANZHOU1202 截止 2026/11/22 23:59，国服，300 菲林）+ 微信前瞻福利汇总（有效期至 22 日 23:59:59）。≥4 独立源一致 + 命中 11/20 前瞻日 + 明确 expires + 国服码 → 高置信。国际服码 SUNCHASER 非国服，不收录。',
      reliable: true,
    },
    {
      code: 'SAIXILIYA0113',
      reward: '菲林×300 + 丁尼×30000 + 资深调查员记录×2 + 音擎能源模块×3',
      published: '2026-12-30',
      publishedAt: '2026-12-30 19:30（绝区零 3.5 版本「在我们的时代里」前瞻特别节目直播中公布）',
      location: '《绝区零》游戏内【菜单】→【更多】→【兑换码】；官方 12/30 19:30 3.5 版本前瞻特别节目「情报总览」长图',
      expires: '2027-01-01 23:59:59',
      source: '高置信·国服 3.5 前瞻单组限时码，≥6 独立源一致：① 官方前瞻「情报总览」长图（微信创作者全文附官方原图，明列 SAIXILIYA0113 + 300 菲林/30000 丁尼/2 资深调查员记录/3 音擎能源模块 + 有效期至 01.01 23:59:59）；米游社官方号、新浪微博@绝区零、mhyhub 官方动态均明载「本次特别节目中的兑换码将于2027年1月1日23:59:59失效」，游民星空/游侠网同步确认；② 4399 游戏盒「绝区零直播兑换码查询器」列 SAIXILIYA0113 及同奖励、1月1日23:59:59失效；③ 9k9k 手游网《绝区零3.5前瞻兑换码一览》明确区分国服 SAIXILIYA0113 与国际服 WITHCECILIA、有效期 2027-01-01 23:59:59；④ 米游社创作者「最爱鶴莉」前瞻总结帖列 SAIXILIYA0113、截止1.1晚；⑤ 多个独立微信创作者号（小咖等）附游戏内兑换界面截图逐项核对码与奖励；⑥ TapTap 官方前瞻预告帖评论区两名独立用户总结均列 SAIXILIYA0113。命中 12/30 前瞻日 + 官方明确 expires + 国服码（国际服 WITHCECILIA 不通用）→ 高置信。',
      reliable: true,
    },
  ],
  wuwa:     [
    {
      code: 'WUTHERINGGIFT',
      reward: '星声×50 + 高级共鸣药剂×2 + 中型复活吸入器×2 + 中型能量包×2 + 贝币×15000',
      publishedAt: '长期有效（官方永久通用码）',
      location: '官方永久通用码 · 每个账号限领一次',
      source: '库洛游戏官方通用礼包码',
      reliable: true,
    },
    {
      code: 'HEARTOFSWORD',
      reward: '星声×100 + 高级共鸣药剂×3 + 中型复活吸入器×2（3.6 前瞻特别节目限时码）',
      published: '2026-08-07',
      publishedAt: '2026-08-07（3.6「幻中灯火·剑在心中」前瞻特别节目）',
      location: '鸣潮 3.6 版本前瞻通讯直播间（微博官方直播间 / YouTube / Twitch，19:00 UTC+8）',
      expires: '2026-08-09 23:59:59',
      source: '三源交叉核验一致：wuwastatus.com 直播码追踪（08-07 更新）+ allthings.how + sportsdunia；官方标注 08-09 08:59 PT，换算北京时间 08-09 23:59',
      reliable: true,
    },
    {
      code: 'ETERNALFLAME',
      reward: '星声×100 + 高级能量核心×3 + 中型营养块×2（3.6 前瞻特别节目限时码）',
      published: '2026-08-07',
      publishedAt: '2026-08-07（3.6「幻中灯火·剑在心中」前瞻特别节目）',
      location: '鸣潮 3.6 版本前瞻通讯直播间（微博官方直播间 / YouTube / Twitch，19:00 UTC+8）',
      expires: '2026-08-09 23:59:59',
      source: '三源交叉核验一致：wuwastatus.com 直播码追踪（08-07 更新）+ allthings.how + sportsdunia；官方标注 08-09 08:59 PT，换算北京时间 08-09 23:59',
      reliable: true,
    },
    {
      code: 'THEANSWER',
      reward: '星声×100 + 养成材料（3.6 前瞻通讯三码之一，三码合计 300 星声）',
      published: '2026-08-07',
      publishedAt: '2026-08-07（3.6「蜃云灯影，凡尘剑心」版本前瞻通讯，19:00 UTC+8）',
      location: '鸣潮 3.6 版本前瞻通讯直播间（微博官方直播间）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-08-09 23:59:59',
      source: '三源独立交叉核验一致：新浪 k.sina.cn 游域研习社《鸣潮3.6前瞻》两篇（明列 HEARTOFSWORD/ETERNALFLAME/THEANSWER 共 300 星声，有效期至 8 月 9 日 23:59）+ 搜狐《3.6前瞻速览》《3.6前瞻终极汇总》（同三码，8 月 9 日 24 时失效）+ 微博「鸣潮外网搬运菌」2026-08-07 20:17 前瞻汇总实时发布；与站内已收录同批次 HEARTOFSWORD、ETERNALFLAME 有效期完全一致',
      reliable: true,
    },
    {
      code: 'F5F4D3B2A2',
      reward: '科考摩托联动涂装「逃离鸭科夫」×1（《鸣潮》×《逃离鸭科夫》联动限定首尾涂装，每个 UID 限成功兑换一次）',
      published: '2026-07-11',
      publishedAt: '2026-07-11（官方「秧秧的梦境撤离」解谜活动谜底揭晓，坐标「先纵后横」组合得码）',
      location: '鸣潮官方解谜活动（官方公众号 / TapTap 官方版主帖 / 官方 Facebook 同步公布谜底）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-08-19 23:59:59',
      source: '官方源直证 + 多源独立交叉核验：① TapTap《鸣潮》官方版主帖 moment/824726648216620110 原文「最终兑换码为：F5F4D3B2A2……该兑换码有效期持续至3.5版本结束，每个UID最多可成功兑换一次」；② 17173 新闻 content/07132026/145324421.shtml 转载官方公众号同文；③ 官方 Facebook（PTT C_Chat 转录 M.1783782480.A.E60）；④ Game8 明确标注 Expiry: August 19, 2026 (end of Version 3.5)；⑤ allthings.how「redeemable through August 19 2026」；⑥ mrguider「Added: July 11th, 2026 / Expiry: August 19, 2026」；⑦ buffbuff 到期日 2026-08-19 状态可用。3.6 版本 8/20 上线即 3.5 结束，故保守取 8/19 23:59:59',
      reliable: true,
    },
    {
      code: 'FALLINGSANCTUM',
      reward: '星声×100 + 高级共鸣药剂×3 + 中级复苏吸入剂×2（3.7「镜锁妄世，心照红尘」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-09-19',
      publishedAt: '2026-09-19（3.7「镜锁妄世，心照红尘」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》3.7 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，9/19 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-09-21 23:59:59',
      source: '官方域名 mc.kurogames.com 3.7 前瞻通讯回顾页（明载「兑换码有效期至2026年9月21日23:59」）+ Game8（expires Sept 21 2026 8:59 PT）+ bdtype 聚合官方推文 + 多家中文创作者一致；国服/国际服同码',
      reliable: true,
    },
    {
      code: 'FINDSENTINEL',
      reward: '星声×100 + 封印仓箱III×2 + 贝币×40000（3.7「镜锁妄世，心照红尘」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-09-19',
      publishedAt: '2026-09-19（3.7「镜锁妄世，心照红尘」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》3.7 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，9/19 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-09-21 23:59:59',
      source: '官方域名 mc.kurogames.com 3.7 前瞻通讯回顾页（明载「兑换码有效期至2026年9月21日23:59」）+ Game8（expires Sept 21 2026 8:59 PT）+ bdtype 聚合官方推文 + 多家中文创作者一致；国服/国际服同码',
      reliable: true,
    },
    {
      code: 'WAKINGMOON',
      reward: '星声×100 + 高级调谐器×20 + 高级封印管×5（3.7「镜锁妄世，心照红尘」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-09-19',
      publishedAt: '2026-09-19（3.7「镜锁妄世，心照红尘」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》3.7 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，9/19 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-09-21 23:59:59',
      source: '官方域名 mc.kurogames.com 3.7 前瞻通讯回顾页（明载「兑换码有效期至2026年9月21日23:59」）+ Game8（expires Sept 21 2026 8:59 PT）+ bdtype 聚合官方推文 + 多家中文创作者一致；国服/国际服同码',
      reliable: true,
    },
    {
      code: 'TRAINOFSOULS',
      reward: '星声×100 + 特级共鸣促剂×3 + 高级复苏吸雾×2（3.8「旧梦凋零的百合」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-11-06',
      publishedAt: '2026-11-06（3.8「旧梦凋零的百合」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》3.8 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，11/6 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-11-08 23:59:59',
      source: '高置信·国服/国际服同码，≥4 独立源交叉核验一致：① 腾讯新闻 news.qq.com（11/6 前瞻速览，明列三码、截止 11 月 8 日 24 时）；② 微信公众号「漂泊者之家」等原创前瞻帖（列 TRAINOFSOULS/BLOOMINGFLOWERS/SCHOOLLIFE + 300 星声）；③ 创作者「轩儿Xuaner」3.8 前瞻简记（逐码奖励明细、到期 11/8 23:59）；④ 多个独立微信创作者号同列同有效期。命中 11/6 前瞻日 + 明确 expires + 多源一致 → 高置信。',
      reliable: true,
    },
    {
      code: 'BLOOMINGFLOWERS',
      reward: '星声×100 + 高级共鸣药剂×3 + 高级调谐器×2 + 贝币×20000（3.8「旧梦凋零的百合」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-11-06',
      publishedAt: '2026-11-06（3.8「旧梦凋零的百合」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》3.8 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，11/6 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-11-08 23:59:59',
      source: '高置信·国服/国际服同码，≥4 独立源交叉核验一致：① 腾讯新闻 news.qq.com（11/6 前瞻速览，明列三码、截止 11 月 8 日 24 时）；② 微信公众号「漂泊者之家」等原创前瞻帖；③ 创作者「轩儿Xuaner」3.8 前瞻简记（BLOOMINGFLOWERS 星声×100 + 高级共鸣药剂×3 + 贝币×20000、到期 11/8 23:59）；④ 多个独立微信创作者号同列同有效期。命中 11/6 前瞻日 + 明确 expires + 多源一致 → 高置信。',
      reliable: true,
    },
    {
      code: 'SCHOOLLIFE',
      reward: '星声×100 + 高级调谐器×20 + 高级封印管×5（3.8「旧梦凋零的百合」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-11-06',
      publishedAt: '2026-11-06（3.8「旧梦凋零的百合」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》3.8 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，11/6 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-11-08 23:59:59',
      source: '高置信·国服/国际服同码，≥4 独立源交叉核验一致：① 腾讯新闻 news.qq.com（11/6 前瞻速览，明列三码、截止 11 月 8 日 24 时）；② 微信公众号「漂泊者之家」等原创前瞻帖；③ 创作者「轩儿Xuaner」3.8 前瞻简记（SCHOOLLIFE 星声×100 + 高级调谐器×20 + 高级封印管×5、到期 11/8 23:59）；④ 多个独立微信创作者号同列同有效期。命中 11/6 前瞻日 + 明确 expires + 多源一致 → 高置信。',
      reliable: true,
    },
    {
      code: 'NEWFEDERATION',
      reward: '星声×100（4.0「永明的烬焰 / 归于暮乡的旧痂」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-12-11',
      publishedAt: '2026-12-11（4.0「永明的烬焰」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》4.0 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，12/11 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-12-14 00:00:00',
      source: '高置信·前瞻码，≥5 独立源逐字一致：① 微信「MzY5ODA0NjA5Mw」鸣潮 4.0 前瞻总结（NEWFEDERATION/CHAPTEROFTHEYEAR/MECHREADY 各 100 星声，12/14 00:00 截止）；② 微信「Mzk0NzY0MzY4NQ」4.0 前瞻重点资讯（同三码 300 星声）；③ 微信「Mzk2NDE0NzE2Mg」4.0 前瞻兑换码专文（同三码 + 有效期至 2026/12/14 00:00）；④ 微信「漂泊者酒馆」4.0 前瞻汇总（同三码 + 12月14号0点过期）；⑤ 微信「鸣潮万事通」4.0 前瞻汇总（同三码 + 官方前瞻图「有效期至2026年12月14日00:00」）；⑥ 微信「漂泊者之家」（同三码 + 12月14日截止）。命中 12/11 19:00 前瞻日 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: 'CHAPTEROFTHEYEAR',
      reward: '星声×100（4.0「永明的烬焰 / 归于暮乡的旧痂」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-12-11',
      publishedAt: '2026-12-11（4.0「永明的烬焰」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》4.0 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，12/11 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-12-14 00:00:00',
      source: '高置信·前瞻码，≥5 独立源逐字一致（CHAPTEROFTHEYEAR）：① 微信「MzY5ODA0NjA5Mw」4.0 前瞻总结；② 微信「Mzk0NzY0MzY4NQ」4.0 前瞻重点；③ 微信「Mzk2NDE0NzE2Mg」（有效期至 2026/12/14 00:00）；④ 微信「漂泊者酒馆」（12月14号0点过期）；⑤ 微信「鸣潮万事通」（官方前瞻图有效期至 2026/12/14 00:00）；⑥ 微信「漂泊者之家」。命中 12/11 前瞻日 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: 'MECHREADY',
      reward: '星声×100 + 特级调谐器×20 + 高级密音筒×5（4.0「永明的烬焰 / 归于暮乡的旧痂」前瞻通讯限时码，三码合计 300 星声）',
      published: '2026-12-11',
      publishedAt: '2026-12-11（4.0「永明的烬焰」前瞻通讯，19:00 UTC+8）',
      location: '《鸣潮》4.0 版本前瞻通讯直播间（官方直播间 / YouTube / Twitch，12/11 19:00 UTC+8）· 游戏内【设置】→【其他设置】→【兑换码】',
      expires: '2026-12-14 00:00:00',
      source: '高置信·前瞻码，≥5 独立源逐字一致（MECHREADY）：① 微信「MzY5ODA0NjA5Mw」4.0 前瞻总结；② 微信「Mzk0NzY0MzY4NQ」4.0 前瞻重点；③ 微信「Mzk2NDE0NzE2Mg」（有效期至 2026/12/14 00:00）；④ 微信「漂泊者酒馆」；⑤ 微信「鸣潮万事通」（官方前瞻图明列 MECHREADY 星声×100 + 特级调谐器×20 + 高级密音筒×5，有效期至 2026/12/14 00:00）；⑥ 微信「漂泊者之家」。命中 12/11 前瞻日 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: 'ABBYANDAPPLE',
      reward: '「苹果时刻」Apple 定制专属头像（《鸣潮》× iPhone 18 Pro 系列活动定制头像，无需购买苹果产品，游戏内输入兑换码免费领取）',
      published: '2026-12-22',
      publishedAt: '2026-12-22 04:00（鸣潮 4.0「归于暮乡的旧痂」版本上线 + × iPhone 18 Pro 联动系列活动定制头像开放领取）',
      location: '《鸣潮》游戏内【设置】→【其他设置】→【兑换码】（联觉等级≥2级）；官方微信公众号「鸣潮」/ 官方 B站动态同步公布',
      expires: '2027-02-02 04:00:00',
      source: '高置信·国服限时联动码，≥5 独立源交叉核验一致：① 鸣潮官方微信公众号「鸣潮」12/22 活动长图明载「CDK兑换码：ABBYANDAPPLE，CDK有效时间：2026年12月22日 04:00——2027年2月2日 04:00」；② 鸣潮官方 B站动态 bilibili.com/opus/1284611835555741719（12/22，明示输入兑换码 ABBYANDAPPLE 免费领取定制头像）；③ 微信「鸣潮万事通」12/22 转载同官方图并确认有效期；④ wuwawiki.com/codes（12/23 官方账号核验，列为国服唯一在期码并附官方 B站源链接）；⑤ 游侠手游 m.ali213.net/news/gl2612/1845541.html（12/23 11:29 更新，确认苹果联动兑换码 ABBYANDAPPLE）；⑥ 3DM 手游 shouyou.3dmgame.com/gl/647082.html（12/22 17:15，「苹果时刻」头像特别兑换码）。命中 12/22 4.0 上线 × iPhone 18 Pro 联动活动日 + 官方明确 expires + 国服官方渠道 → 高置信。注：3DM 标题误拼为 ABYANDAPPLE，正文及全部其余源一致为 ABBYANDAPPLE，以官方正文为准。',
      reliable: true,
    },
  ],
  endfield: [
{
    code: 'AKENDFIELDSUB',
    reward: 'Oroberyl×100（高级抽卡货币）—— 官方 WhatsApp / Messenger 订阅活动奖励',
    published: '2026-08-10',
    publishedAt: '2026-08-10 13:00（官方「WhatsApp & Messenger 订阅活动」开启）',
    location: '订阅官方 WhatsApp / Messenger 账号后自动下发兑换码（游戏内 协议同步器→设置→平台与账号→兑换码）',
    expires: '2026-09-09 23:59:59',
    source: '终末地官方公告 endfield.gg「WhatsApp & Messenger Subscription Event Now Live!」（FAQ 明示兑换码 2026/09/09 23:59 UTC+8 到期，活动期 8/10 13:00–9/9 23:59，奖励 Oroberyl×100）+ Game8(expires 9/9/2026) + MEmu(Expires 9/9/2026) + Nerd\'s Chalk + All Things How + Pocket Tactics 共 6 源交叉核验一致',
    reliable: true,
  },
    {
      code: 'ENDFIELDRENEW',
      reward: '折金票×71600 + 相机贴纸「工业安全帽」（1.4「向渊行」相伴庆典前瞻特别节目限时福利）',
      published: '2026-07-10',
      publishedAt: '2026-07-10（1.4「向渊行」相伴庆典前瞻特别节目）',
      location: '明日方舟：终末地 1.4 前瞻特别节目直播间（游戏内 设置→平台与账号→兑换码）',
      expires: '2026-08-30 23:59:59',
      source: '终末地官方前瞻公告 + TapTap 官方快讯(moment/824761872086469634) + 233乐园「向渊行」福利汇总 + Game8 1.4 Livestream Codes（官方公告注明 2026-08-30 23:59 UTC+8 失效）+ allthings.how / pockettactics 交叉核验',
      reliable: true,
    },
    {
      code: 'ENDFIELDSTEAM',
      reward: '折金票×8000 + 初级认知载体×2 + 武器检查套组×2 + 特殊纪念头像框×1（1.6「丹青渡」Steam 愿望单突破 30 万里程碑纪念兑换码）',
      published: '2026-10-10',
      publishedAt: '2026-10-10（随 1.6「丹青渡」版本前瞻特别节目 2026/10/6 19:30 UTC+8 播出 + Steam 愿望单突破 30 万里程碑放出；Asia 服兑换窗口自 10/6 19:30 起）',
      location: '游戏内主界面 → 右上角「三条线」菜单 → 设置 → 平台与账户 → 兑换码（须先推进主线解锁邮箱功能后领取，邮件有效期 14 天）',
      expires: '2026-11-25 23:59:59',
      source: '官方 endfield.gg 公告《Steam Wishlist Milestone Reached: 300,000 and Counting!》(Updated Oct 7, 2026) 明载兑换码 ENDFIELDSTEAM 及「Asia Server: Oct. 6, 2026 at 19:30 – Nov. 25, 2026 at 23:59 (UTC+8)」；巴哈姆特 home.gamer.com.tw 转载官方《明日方舟：终末地》「丹青渡」版本前瞻特别节目情报，同样列出该码与 Asia 伺服器 2026/10/6 19:30~2026/11/25 23:59 (UTC+8)；LootBar 明确「1.6 前瞻特别直播于 2026 年 10 月 6 日 19:30 (UTC+8) 播出」，命中已知前瞻日；earlygg、topuplive、43u 三源独立一致确认码与奖励。共 6 源交叉核验，UTC+8 为北京时间（国服时区）。注：此前电玩帮曾提示「锁国区」，经核系指 Steam 商店国区买不到游戏本体，非兑换码锁区，官方原文为「All Endministrators can now unlock」全服可兑。',
      reliable: true,
    },
    {
      code: 'ENDFIELDV2',
      reward: '折金票×107000 + 贴纸「一周年纪念透卡」',
      published: '2026-12-29',
      publishedAt: '2026-12-29 19:30（明日方舟：终末地 周年庆典 & 2.0「苍白的终结者」前瞻特别节目直播中公布）',
      location: '《明日方舟：终末地》游戏内【设置】→【平台与账户】→【兑换码】；官方 12/29 19:30 周年庆典 & 2.0 前瞻特别节目（B站/抖音/微博/小红书/快手/TapTap/微信视频号同步直播）',
      expires: '2027-01-07 06:00:00',
      source: '高置信·国服/全球同码周年前瞻限时码，≥3 独立源一致：① 官方 12/29 19:30「周年庆典 & 2.0 前瞻特别节目」直播画面（微信视频号直播转录及微信创作者前瞻长图截图均明载「兑换码 ENDFIELDV2」「折金票×107000 + 贴纸·一周年纪念透卡」「使用兑换码 endfieldvtwo 即可在游戏内领取」）；② GachaFans《Arknights: Endfield 2.0: The Pallid's End》专文及 Endfield Codes 页（明确 ENDFIELDV2 已可用，奖励 107,000 T-Creds + 1st Anniversary Transparent Card，Expires: until January 7 at 01:00 UTC+3 = 2027-01-07 06:00 UTC+8，即 2.0 版本更新维护开始前兑换，2.0 于 2027-01-07 上线）；③ 微信独立创作者 2.0 前瞻总结帖（同码同奖励 107000 折金票 + 一周年纪念透卡）。命中 12/29 周年庆 & 2.0 前瞻日 + 官方直播实锤 + 明确 expires → 高置信。',
      reliable: true,
    },
  ],
  yuhuan:   [
    {
      code: 'FOGDENGAME',
      reward: '1.3 前瞻限时码（三码合计 300 环石 + 限定抽卡道具 + 养成素材）',
      published: '2026-08-08',
      publishedAt: '2026-08-08（1.3「雾中朔望星回」前瞻特别节目）',
      location: '异环 1.3 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177，8/8 19:30）',
      expires: '2026-08-10 23:59:59',
      source: '五源交叉核验一致：百度贴吧「异环吧」原创帖 tieba.baidu.com/p/10928677020（08-08，注明国服/国际服码一致）+ 电玩帮 vgover.com/news/229184（08-08 前瞻速览）+ prydwen.gg NTE V1.3 直播总结（08-08）+ B站 BV19Tum6LE8g + 新浪「游域研习社」k.sina.com.cn（08-09，给出 expires 08-10 23:59）；有效期亦符合异环历史规律（1.2 前瞻码 SHINKU0702/IROI0723 同为「前瞻日+2天 23:59」失效）',
      reliable: true,
    },
    {
      code: 'EYEOFDELUSION',
      reward: '1.3 前瞻限时码（三码合计 300 环石 + 限定抽卡道具 + 养成素材）',
      published: '2026-08-08',
      publishedAt: '2026-08-08（1.3「雾中朔望星回」前瞻特别节目）',
      location: '异环 1.3 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177，8/8 19:30）',
      expires: '2026-08-10 23:59:59',
      source: '五源交叉核验一致：百度贴吧「异环吧」原创帖 tieba.baidu.com/p/10928677020（08-08，注明国服/国际服码一致）+ 电玩帮 vgover.com/news/229184（08-08 前瞻速览）+ prydwen.gg NTE V1.3 直播总结（08-08，码名对应残虹异能「Eye of Delusion」）+ B站 BV19Tum6LE8g + 新浪「游域研习社」k.sina.com.cn（08-09，给出 expires 08-10 23:59）',
      reliable: true,
    },
    {
      code: 'SUMMERTIME',
      reward: '1.3 前瞻限时码（三码合计 300 环石 + 限定抽卡道具 + 养成素材）',
      published: '2026-08-08',
      publishedAt: '2026-08-08（1.3「雾中朔望星回」前瞻特别节目）',
      location: '异环 1.3 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177，8/8 19:30）',
      expires: '2026-08-10 23:59:59',
      source: '五源交叉核验一致：百度贴吧「异环吧」原创帖 tieba.baidu.com/p/10928677020（08-08）+ 电玩帮 vgover.com/news/229184（08-08 前瞻速览）+ prydwen.gg NTE V1.3 直播总结（08-08）+ B站 BV19Tum6LE8g + 新浪「游域研习社」k.sina.com.cn（08-09，给出 expires 08-10 23:59）；对应 1.3 夏日海岸/泳装主题内容',
      reliable: true,
    },
    {
      code: 'WITCHHOUSE',
      reward: '异环石×100、初级猎人指南×5、浅色染料×5、甲虫币×4000（1.4「祷歌为谁而诵」前瞻直播限时福利，三主码合计 300 异环石）',
      published: '2026-09-16',
      publishedAt: '2026-09-16（1.4「祷歌为谁而诵」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.4 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177，9/16 19:30）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-09-20 23:59:59',
      source: '四源交叉核验一致：① Sportskeeda《NTE 1.4 livestream codes》专文（明列 WITCHHOUSE/THEWHOOTS/PUKALANDGOGO 三码及奖励，expires Sept 20 2026 23:59 UTC+8）；② 内容创作者「轩儿Zero」1.4 前瞻笔记（国服/国际服码一致，截止 2026/9/20 23:59 UTC+8）；③ B站官方 1.4 前瞻直播回顾（三码均标 09/20 23:59）；④ 社区聚合站。国服码，与国际服一致。',
      reliable: true,
    },
    {
      code: 'THEWHOOTS',
      reward: '异环石×100、高级猎人指南×5、无色染料×5、甲虫币×6000（1.4「祷歌为谁而诵」前瞻直播限时福利，三主码合计 300 异环石）',
      published: '2026-09-16',
      publishedAt: '2026-09-16（1.4「祷歌为谁而诵」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.4 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177，9/16 19:30）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-09-20 23:59:59',
      source: '四源交叉核验一致：① Sportskeeda《NTE 1.4 livestream codes》专文（明列三码及奖励，expires Sept 20 2026 23:59 UTC+8）；② 内容创作者「轩儿Zero」1.4 前瞻笔记（国服/国际服码一致，截止 2026/9/20 23:59）；③ B站官方 1.4 前瞻直播回顾（三码均标 09/20 23:59）；④ 社区聚合站。国服码，与国际服一致。',
      reliable: true,
    },
    {
      code: 'PUKALANDGOGO',
      reward: '异环石×100、精英猎人指南×2、混沌染料×2、甲虫币×12000（1.4「祷歌为谁而诵」前瞻直播限时福利，三主码合计 300 异环石）',
      published: '2026-09-16',
      publishedAt: '2026-09-16（1.4「祷歌为谁而诵」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.4 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177，9/16 19:30）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-09-20 23:59:59',
      source: '四源交叉核验一致：① Sportskeeda《NTE 1.4 livestream codes》专文（明列三码及奖励，expires Sept 20 2026 23:59 UTC+8）；② 内容创作者「轩儿Zero」1.4 前瞻笔记（国服/国际服码一致，截止 2026/9/20 23:59）；③ B站官方 1.4 前瞻直播回顾（三码均标 09/20 23:59）；④ 社区聚合站。国服码，与国际服一致。',
      reliable: true,
    },
    {
      code: 'YHDOUYIN0924',
      reward: '抖音侧限时福利码（1.4 前瞻直播「蚊子腿」奖励，具体奖励未在主流前瞻笔记逐条列出，属抖音渠道附加码）',
      published: '2026-09-16',
      publishedAt: '2026-09-16（1.4「祷歌为谁而诵」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.4 版本前瞻直播（抖音渠道衍生码）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-09-20 23:59:59',
      source: '两源一致：① 社区聚合站（列 WITCHHOUSE/THEWHOOTS/PUKALANDGOGO/YHDOUYIN0924 四码，截止 2026/09/20 23:59）；② 新浪 k.sina.com.cn 1.4 前瞻兑换码帖（确认 THEWHOOTS/WITCHHOUSE/YHDOUYIN0924 当前有效可领取）。属抖音侧衍生码，主三码已由 Sportskeeda/轩儿Zero/B站官方直播三重确认。',
      reliable: true,
    },
    {
      code: 'BLACKBIRDINNTE',
      reward: '方斯×10000 + 甲硬币×30000 + 异构单元×20（异环 1.4「祷歌为谁而诵」黑羽特别馈赠活动限时码）',
      published: '2026-10-12',
      publishedAt: '2026-09-24（1.4「祷歌为谁而诵」版本更新后随「海特洛之声丨黑羽的特别馈赠」活动放出）',
      location: '游戏内兑换码入口（设置 → 兑换码），或活动页「前往」入口输入',
      expires: '2026-10-15 05:59:59',
      source: '国服高置信，多源交叉核验一致：① 新浪新闻 sina.cn/news/detail/5346701900515309.html（转载异环官方超话「海特洛之声丨黑羽的特别馈赠」）明列兑换码 BLACKBIRDINNTE、奖励 方斯×10000/甲硬币×30000/异构单元×20、截止 2026年10月15日05:59；② TapTap 异环官方动态 taptap.cn/moment/852214788707582804（09/24）同款内容、同一截止时间；③ TapTap 用户攻略动态 taptap.cn/moment/852228943632138873 复核一致；④ 巴哈姆特 forum.gamer.com.tw（台港澳/国际服，官方X转载）确认同码同名奖励，国际服有效期至 2026/10/20 23:59；⑤ ntegame.net（最后人工检查 2026-10-07）列该码为「1.4 黑羽上线限时码」，玩家 48 小时反馈 4 可用/0 不可用。此前多轮判为「待确认」的 expires 冲突（10/15 vs 10/20）经本次核验实为区服差异：国服 2026-10-15 05:59 到期，国际服/台港澳 2026-10-20 23:59 到期，本站取国服较早窗口。命中已知活动日（1.4 版本 9/24 开启的黑羽特别馈赠活动）+ 明确 expires + ≥2 独立源一致 → 高置信。',
      reliable: true,
    },
    {
      code: 'INVALIDNUMBER',
      reward: '异环石×100 + 养成材料（1.5「致电，空想迷数」前瞻直播限时福利，三码合计 300 环石）',
      published: '2026-10-28',
      publishedAt: '2026-10-28（1.5「致电，空想迷数」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.5 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-11-01 23:59:59',
      source: '多源交叉核验一致：① 好游快爆 APP（2026-10-28 新浪微博「异环1.5版本前瞻直播兑换码出炉」）；② smzdm 多篇（a956wkre / ad7mg8xx / az8ogz0r 均列 INVALIDNUMBER/HIOLDFRIEND/EXENORESPONSE，截止 11/01 23:59）；③ 微信创作者「鉴定师频道」1.5 前瞻总结帖；④ B站「喵酱坠入星海」前瞻兑换码帖。命中 10/28 前瞻日 + 明确 expires + ≥3 独立源一致 → 高置信。国服/国际服通用同码。',
      reliable: true,
    },
    {
      code: 'HIOLDFRIEND',
      reward: '异环石×100 + 养成材料（1.5「致电，空想迷数」前瞻直播限时福利，三码合计 300 环石）',
      published: '2026-10-28',
      publishedAt: '2026-10-28（1.5「致电，空想迷数」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.5 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-11-01 23:59:59',
      source: '多源交叉核验一致：① 好游快爆 APP（2026-10-28 新浪微博「异环1.5版本前瞻直播兑换码出炉」）；② smzdm 多篇（a956wkre / ad7mg8xx / az8ogz0r 均列三码，截止 11/01 23:59）；③ 微信创作者「鉴定师频道」1.5 前瞻总结帖；④ B站「喵酱坠入星海」。命中 10/28 前瞻日 + 明确 expires + ≥3 独立源一致 → 高置信。国服/国际服通用同码。',
      reliable: true,
    },
    {
      code: 'EXENORESPONSE',
      reward: '异环石×100 + 养成材料（1.5「致电，空想迷数」前瞻直播限时福利，三码合计 300 环石）',
      published: '2026-10-28',
      publishedAt: '2026-10-28（1.5「致电，空想迷数」前瞻特别节目，19:30 UTC+8）',
      location: '异环 1.5 版本前瞻直播（B站官方直播间 live.bilibili.com/1890951177）+ 游戏内【菜单】→【…】→【兑换码】',
      expires: '2026-11-01 23:59:59',
      source: '多源交叉核验一致：① 好游快爆 APP（2026-10-28 新浪微博）；② smzdm 多篇（a956wkre / ad7mg8xx / az8ogz0r 均列 EXENORESPONSE，截止 11/01 23:59）；③ 微信创作者「鉴定师频道」1.5 前瞻总结；④ B站「喵酱坠入星海」。注：个别单源微信曾误写为 EXENORESPONES（多一字母 S），经 3 独立源校正为 EXENORESPONSE。命中 10/28 前瞻日 + 明确 expires + ≥3 独立源一致 → 高置信。国服/国际服通用同码。',
      reliable: true,
    },
    {
      code: 'LETTERSTOYOU',
      reward: '浮冰影券×2 + 环石×60（猫头音!!!! 幸运赠礼）',
      published: '2026-11-01',
      publishedAt: '2026-11-01T21:24:32+08:00',
      location: '国服',
      expires: '2026-11-11 23:59:59',
      source: '高置信·国服活动码，≥4 独立源一致：① 17173 新闻（news.17173.com 10/21「来自猫头音!!!!的幸运赠礼」明列 LETTERSTOYOU + 有效期至11月11日23:59 UTC+8，来源公众号）；② 微信创作者号 Mzk0ODY4ODk0MA== / MzkwOTcyMDI5OQ== / MzYzOTkyN3kyMQ== 多篇同列（浮冰影券×2 + 环石×60，11/11 23:59）；③ TapTap 轩儿Zero 1.5 笔记列 LETTERSTOYOU 为猫头音赠礼。命中猫头音演出活动日 + 明确 expires + 国服专属（国际服码不通用）→ 高置信。注：异环 1.5 三码（INVALIDNUMBER/HIOLDFRIEND/EXENORESPONSE）今日 11/01 23:59 到期，本码为下半版本新增活动码，窗口至 11/11。',
      reliable: true,
    },
    {
      code: 'CRAZYPUKALAND',
      reward: '环石×100 + 甲硬币×4000 + 资深猎人攻略×5 + 无彩染剂×5（1.6「绯愿的终幕曲」前瞻直播限时福利，三码合计 300 环石）',
      published: '2026-12-10',
      publishedAt: '2026-12-09（1.6「绯愿的终幕曲」前瞻特别节目，19:30 UTC+8 播出）',
      location: '《异环》1.6 前瞻特别节目直播间（B站/抖音同步）+ 游戏内主界面 → 右上角【菜单】→【…】→【兑换码】（需先解锁邮件功能）',
      expires: '2026-12-13 23:59:59',
      source: '高置信·国服前瞻码，≥5 独立源逐字一致：① 异环官方公众号「1.6版本前瞻特别节目回顾」回顾长图明列 CRAZYPUKALAND/RVRomance/FINALE1217 三码 + 有效期 12/13 23:59；② 游侠手游 ali213.net/gl/1837053.html（12/10 更新，明列三组国服限时码、有效期至 2026-12-13 23:59）；③ 微信「大异王朝」1.6 前瞻汇总（三码 + 12/13 23:59）；④ 微信「海洛特异象师」1.6 前瞻总结（三码 + 12/13 23:59）；⑤ 创作者「轩儿Zero」1.6 前瞻笔记（明分国服/国际服：国服三码 CRAZYPUKALAND/RVRomance/FINALE1217，国际服第三码为 FINALE1223，截止 2026/12/13 23:59 UTC+8）。命中 12/9 19:30 前瞻日 + 国服专属（非国际服 FINALE1223）+ 明确 expires → 高置信。第四码 YHDOUYIN1217 仅 1 个微信源列出、官方回顾页与其余 4 源均无，按单源纪律不收录。',
      reliable: true,
    },
    {
      code: 'RVRomance',
      reward: '环石×100 + 甲硬币×6000 + 资深猎人攻略×5 + 无彩染剂×5（1.6「绯愿的终幕曲」前瞻直播限时福利，三码合计 300 环石）',
      published: '2026-12-10',
      publishedAt: '2026-12-09（1.6「绯愿的终幕曲」前瞻特别节目，19:30 UTC+8 播出）',
      location: '《异环》1.6 前瞻特别节目直播间（B站/抖音同步）+ 游戏内主界面 → 右上角【菜单】→【…】→【兑换码】（需先解锁邮件功能）',
      expires: '2026-12-13 23:59:59',
      source: '高置信·国服前瞻码，≥5 独立源逐字一致：① 异环官方公众号「1.6版本前瞻特别节目回顾」回顾长图；② 游侠手游 ali213.net/gl/1837053.html；③ 微信「大异王朝」1.6 前瞻汇总；④ 微信「海洛特异象师」1.6 前瞻总结；⑤ 创作者「轩儿Zero」1.6 前瞻笔记（国服/国际服第二码均为 RVRomance，截止 12/13 23:59 UTC+8）。命中 12/9 19:30 前瞻日 + 国服专属 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: 'FINALE1217',
      reward: '环石×100 + 甲硬币×12000 + 资深猎人攻略×2 + 无彩染剂×2（1.6「绯愿的终幕曲」前瞻直播限时福利，三码合计 300 环石；国服第三码，国际服为 FINALE1223）',
      published: '2026-12-10',
      publishedAt: '2026-12-09（1.6「绯愿的终幕曲」前瞻特别节目，19:30 UTC+8 播出）',
      location: '《异环》1.6 前瞻特别节目直播间（B站/抖音同步）+ 游戏内主界面 → 右上角【菜单】→【…】→【兑换码】（需先解锁邮件功能）',
      expires: '2026-12-13 23:59:59',
      source: '高置信·国服前瞻码，≥5 独立源逐字一致：① 异环官方公众号「1.6版本前瞻特别节目回顾」回顾长图；② 游侠手游 ali213.net/gl/1837053.html；③ 微信「大异王朝」1.6 前瞻汇总；④ 微信「海洛特异象师」1.6 前瞻总结；⑤ 创作者「轩儿Zero」1.6 前瞻笔记（明确国服第三码 FINALE1217 vs 国际服 FINALE1223，截止 12/13 23:59 UTC+8）。特别注意国服码为 1217 非 1223，避免国际服串号。命中 12/9 19:30 前瞻日 + 国服专属 + 明确 expires → 高置信。',
      reliable: true,
    },
    {
      code: 'WINTERGIFTNTE',
      reward: '环石×30 + 方斯×50000 + 资深猎人攻略×3（「暖冬速递」圣诞限时福利）',
      published: '2026-12-24',
      publishedAt: '2026-12-24 20:00（异环「拾光切片｜星落之夜许个愿」圣诞「暖冬速递」福利；公布初期兑换异常，当日官方已修复）',
      location: '《异环》游戏内右上角【…】→【兑换码】；官方微信公众号「异环」（NEVERNESS TO EVERNESS）/ 官方微信视频号「拾光切片｜星落之夜许个愿」12/24 20:00 公布',
      expires: '2027-01-31 23:59:00',
      source: '高置信·国服限时活动码，≥4 独立源一致：① 异环官方微信公众号（NEVERNESS TO EVERNESS）12/24「拾光切片｜星落之夜许个愿」图文明载「🎁暖冬速递🎁 兑换码：WINTERGIFTNTE，兑换内容：环石*30 + 方斯*50000 + 资深猎人攻略*3，有效期至：2027.1.31 23:59(UTC+8)」；② 官方微信视频号同名贴片（12/24 20:00）及 B站「江小荣」国服实机兑换成功截图（游戏内提示 WINTERGIFTNTE 兑换成功、邮件《异环》运营团队发放 30 环石 + 50000 方斯）；③ 微信「异环 圣诞最新兑换码！暖冬福利来啦！」独立创作者帖（同码、同奖励、截至 2027/01/31 23:59，并注明官方已修复初期无法兑换问题）；④ Mobalytics NTE Redemption Codes（Updated December 24, 2026）将 WINTERGIFTNTE 列为 Active，奖励 Annulith x 30；Fons x 50000。命中 12/24 圣诞「暖冬速递」活动日 + 官方明确 expires + 国服官源实测 → 高置信。',
      reliable: true,
    },
    {
      code: 'MIRTH',
      reward: '环石×50 + 方斯×20000 + 资深猎人攻略×3',
      published: '2027-01-01',
      publishedAt: '2027-01-01 00:00（异环官方「海特洛之声丨岁启新程」元旦新程祝福）',
      location: '《异环》游戏内右上角手机菜单 → 头像旁三点 →【兑换码】；异环官方微博/微信公众号 2027-01-01 00:00「海特洛之声丨岁启新程」新程祝福',
      expires: '2027-01-31 00:00:00',
      source: '高置信·国服元旦限时码，≥5 独立源一致：① 异环官方微博 @异环 2027-01-01 00:00 发布「海特洛之声丨岁启新程」，明载「新程祝福」兑换码 MIRTH、环石×50 + 方斯×20000 + 资深猎人攻略×3、有效期至 2027.1.31 0:00(UTC+8)；② 异环官方微信公众号同文推送；③ Prydwen《Neverness to Everness Codes》列 MIRTH（Added 31 Dec 2026，Expires 31 Jan 2027 00:00 UTC+8，Annulith×50 / Fons×20,000 / Senior Hunter Guide×3）；④ GachaFans《Neverness to Everness codes》（2027-01-01 核验）列 MIRTH 为 2 枚有效码之一，标注 Official Discord/Official X、10 名玩家实测成功、29 天后到期；⑤ 多个独立微信创作者帖与微信视频号实机录屏展示游戏内输入 MIRTH 兑换成功并收到邮件附件。命中 2027 元旦官方活动日 + 官方明确 expires + 国服官源 → 高置信。',
      reliable: true,
    },
  ],
};

const BBS_API = 'https://bbs-api.miyoushe.com';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Referer': 'https://bbs-api.miyoushe.com/',
  'Accept': 'application/json, text/plain, */*',
};

// 通用的带超时 fetch
async function safeFetch(url, ms = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// 从米游社搜索官方联名/公告帖
// slug: 米游社区分（ys=原神 sr=星穹铁道 zzz=绝区零）
// keywords: 搜索关键词列表（依次尝试，第一个有结果即停）
// isOfficial: 是否只取官方认证帖
async function searchOfficialPosts(gids, slug, keywords, isOfficial = true) {
  for (const kw of keywords) {
    try {
      const url = `${BBS_API}/post/wapi/searchPosts?gids=${gids}&keyword=${encodeURIComponent(kw)}&page_size=15`;
      const json = await safeFetch(url);
      const posts = json?.data?.posts || [];
      if (!posts.length) continue;

      // 过滤官方认证帖（官方认证type=1 或 is_official=true）
      const filtered = isOfficial
        ? posts.filter((p) => p?.post?.post_status?.is_official || p?.user?.certification?.type === 1)
        : posts;

      return filtered.map((p) => {
        const post = p.post || p;
        const officialLabel = p.user?.certification?.label || '';
        // URL slug：优先跟随官方账号 label（跨版块发帖时），其次跟随版块
        const urlSlug = resolveOfficialGameSlug(officialLabel) || resolveForumSlug(p.forum) || slug;
        return {
          title: post.subject || '',
          publishedTs: (post.created_at || 0) * 1000,
          postUrl: `https://miyoushe.com/${urlSlug}/article/${post.post_id}`,
          postId: post.post_id,
          cover: post.cover || p.cover?.url || '',
          summary: (post.content || '').replace(/\{\"insert.*?\}\}/g, '').slice(0, 150),
          official: post.post_status?.is_official || false,
          officialLabel,
          stat: p.stat || {},
          forum: p.forum || {},
        };
      });
    } catch (e) {
      console.warn(`  [gids=${gids}] 关键词"${kw}" 搜索失败: ${e.message}`);
    }
  }
  return [];
}

// forum_id → slug 映射（经实测确认）
const FORUM_ID_MAP = {
  1:  'ys',   // 甲板 - 原神
  4:  'ys',   // 原神另一版块
  6:  'ys',   // 原神官方活动版（实测偶见崩坏3帖，按 slug 归原神）
  26: 'sr',   // 星穹铁道相关
  28: 'ys',   // 原神官方版（2026-07-18 实测：含原神祈愿/周边官方帖）
  29: 'sr',
  34: 'sr',   // 星穹铁道生活版
  53: 'sr',   // 星穹铁道官方版（2026-07-18 实测确认）
  58: 'zzz',  // 绝区零官方版（2026-07-18 实测确认；原映射 52/53 均非绝区零）
};

function resolveForumSlug(forum) {
  if (!forum) return 'ys';
  if (forum.id && FORUM_ID_MAP[forum.id]) return FORUM_ID_MAP[forum.id];
  if (forum.game_id) {
    const map = { 1: 'ys', 5: 'sr', 6: 'zzz' };
    return map[forum.game_id] || 'ys';
  }
  return 'ys';
}

// 从版块直接拉官方帖
async function fetchForumPosts(forumId, slug, pageSize = 10) {
  try {
    const url = `${BBS_API}/post/wapi/getForumPostList?forum_id=${forumId}&is_good=false&is_hot=false&page_size=${pageSize}&sort_type=1`;
    const json = await safeFetch(url);
    const posts = json?.data?.list || [];
    return posts
      .filter((p) => p?.post?.post_status?.is_official || ((p?.user?.certification?.type) === 1))
      .map((p) => {
        const post = p.post;
        const officialLabel = p.user?.certification?.label || '';
        const urlSlug = resolveOfficialGameSlug(officialLabel) || resolveForumSlug(p.forum) || slug;
        return {
          title: post.subject || '',
          publishedTs: (post.created_at || 0) * 1000,
          postUrl: `https://miyoushe.com/${urlSlug}/article/${post.post_id}`,
          postId: post.post_id,
          cover: post.cover || p.cover?.url || '',
          summary: (post.content || '').replace(/\{\"insert.*?\}\}/g, '').slice(0, 150),
          contentFull: (post.content || '').replace(/\{\"insert.*?\}\}/g, ''),
          official: true,
          officialLabel: p.user?.certification?.label || '',
          stat: p.stat || {},
          forum: p.forum || {},
        };
      });
  } catch (e) {
    console.warn(`  [forum=${forumId}] 版块抓取失败: ${e.message}`);
    return [];
  }
}

// 从帖子列表中筛选"联名/联动"相关（标题/摘要含关键词）且在两个月内
function pickCollabPosts(posts, now) {
  const TWO_MONTHS = 60 * 24 * 3600 * 1000;
  const KW = ['联名', '联动', '合作', '×', 'X ', '品牌', '跨界', '授权'];
  return posts
    .filter((p) => p.title && p.publishedTs)
    .filter((p) => now - p.publishedTs <= TWO_MONTHS)
    .filter((p) => KW.some((k) => (p.title + p.summary).includes(k)));
}

// 从帖子列表中筛选"线下活动"相关
function pickOfflinePosts(posts, now) {
  const TWO_MONTHS = 60 * 24 * 3600 * 1000;
  const KW = ['线下', '快闪', '展会', '漫展', '嘉年华', '展览', '展台', '打卡', 'FES', 'BW2026', 'BW2025', 'GAF', '参展', '主题店'];
  return posts
    .filter((p) => p.title && p.publishedTs)
    .filter((p) => now - p.publishedTs <= TWO_MONTHS)
    .filter((p) => KW.some((k) => (p.title + p.summary).includes(k)));
}

// 筛选"兑换码/前瞻"相关（两周内）
function pickCodePosts(posts, now) {
  const TWO_WEEKS = 14 * 24 * 3600 * 1000;
  // 不再用裸"码"做关键词（会误命中"邀请码/二维码/验证码"等），只保留明确的兑换码/前瞻/礼包码/口令。
  const KW = ['兑换码', '前瞻', '礼包码', 'cdk', 'CDK', '口令'];
  return posts
    .filter((p) => p.title && p.publishedTs)
    .filter((p) => now - p.publishedTs <= TWO_WEEKS)
    .filter((p) => KW.some((k) => (p.title + p.summary).includes(k)));
}

// 从 URL 中提取 post_id（如 https://miyoushe.com/sr/article/76461582）
function extractPostId(url) {
  const m = String(url || '').match(/article\/(\d+)/);
  return m ? m[1] : '';
}

// 尝试从文本中提取疑似兑换码
// 说明：中文口令/前瞻码实际只出现在官方回顾长图（图片）里，帖正文无明文；
// 文本层面的中文提取误报率极高（会抓出"本次兑换码将于"/"设置密码"/"邀请码"等），
// 所以只保留英文码自动提取作为尽力补充；中文口令统一走人工种子 SEED_CODES。
function extractCodes(text) {
  const en = (text.match(/[A-Z0-9]{6,18}/g) || [])
    .filter((m) => /[A-Z]/.test(m) && /[0-9]/.test(m));
  return [...new Set(en)];
}

// 统一输出格式（联名活动）
function formatCollab(p) {
  return {
    postId: p.postId || '',
    title: p.title,
    published: new Date(p.publishedTs).toISOString().slice(0, 10),
    url: p.postUrl,
    summary: p.summary,
    official: p.official,
    officialLabel: p.officialLabel,
    viewCount: p.stat?.view_num || 0,
    replyCount: p.stat?.reply_num || 0,
    likeCount: p.stat?.like_num || 0,
  };
}

// 统一输出格式（线下活动）
function formatOffline(p) {
  return {
    postId: p.postId || '',
    title: p.title,
    published: new Date(p.publishedTs).toISOString().slice(0, 10),
    url: p.postUrl,
    summary: p.summary,
    source: p.officialLabel || '米游社官方',
  };
}

// 官方认证账号 label → 游戏 slug 映射
// API 返回的 label 有多种变体（如"崩坏：星穹铁道" vs "崩坏：星铁..."）
// 所以优先用关键词模糊匹配而非精确匹配。
function resolveOfficialGameSlug(officialLabel, defaultSlug) {
  if (!officialLabel) return defaultSlug;
  // 模糊匹配（label 包含关键词，区分"原神"vs"崩坏"防止混淆）
  if (/^原神/.test(officialLabel)) return 'genshin';
  if (/崩坏.*星/.test(officialLabel)) return 'sr';   // 星穹铁道 / 星铁...
  if (/绝区零/.test(officialLabel)) return 'zzz';
  if (/(?<!星)崩坏3/.test(officialLabel)) return 'honkai3rd'; // 排除"崩坏：星铁"只匹配"崩坏3"
  if (/未定/.test(officialLabel)) return '未定';
  return defaultSlug;
}

// 是否为"星穹铁道官方账号"（含所有变体）
function isHSROfficial(officialLabel) {
  if (!officialLabel) return false;
  return /崩坏.*星/.test(officialLabel); // 匹配"崩坏：星穹铁道官方账号"等变体
}

// ---------- 更新流程（米游社三游戏：原神/星铁/绝区零） ----------
async function doUpdate() {
  const data = loadData() || { meta: {}, games: {} };
  const now = Date.now();
  let changed = false;
  let liveCount = 0;
  // 跨游戏归因池：在各游戏抓取后暂存，再写入对应游戏
  const crossCollabs = [];
  const crossEvents = [];

  // 已知有效版块（2026-07-18 实测确认）：
  //   genshin: forum_id=28 (原神官方版)  |  sr: forum_id=53 (星穹铁道官方版)  |  zzz: forum_id=58 (绝区零官方版)
  const FORUM_MAP = { genshin: 28, sr: 53, zzz: 58 };
  // 搜索关键词优先级
  const COLLAB_KWS = ['联名', '联动', '合作'];
  const CODE_KWS   = ['兑换码', '前瞻', '礼包'];

  for (const slug of ['genshin', 'sr', 'zzz']) {
    const meta = GAME_META[slug];
    if (!meta.gids) continue; // 非米游社游戏跳过

    const game = data.games?.[slug] || (data.games[slug] = {});

    try {
      console.log(`[${meta.name}] 开始抓取...`);

      let posts = [];

      // 策略1（genshin/zzz）：搜索 API（精准匹配本游戏官方内容，避免跨版块混入）
      // 策略1（sr）：官方版块（forum_id=53 直接获取）
      // 策略2（通用）：官方版块补充（兜底遗漏）
      if (slug === 'genshin' || slug === 'zzz') {
        // gids 搜索接口对原神/绝区零返回跨游戏污染内容（崩坏3 / 星铁），故改用
        // 已实测确认的官方版块（FORUM_MAP: 原神=28 / 绝区零=58）为主源。
        const forumId = FORUM_MAP[slug];
        const forumPosts = await fetchForumPosts(forumId, meta.slug, 20);
        if (forumPosts.length) {
          posts = forumPosts;
          console.log(`  官方版块(${forumId}): +${forumPosts.length} 条`);
        }
      } else {
        // sr：优先官方版块（forum_id=53）
        const forumId = FORUM_MAP[slug];
        const forumPosts = await fetchForumPosts(forumId, meta.slug, 20);
        if (forumPosts.length) { posts = forumPosts; console.log(`  官方版块: +${forumPosts.length} 条`); }
        // 搜索 API 补充
        const searchPosts = await searchOfficialPosts(meta.gids, meta.slug, [...COLLAB_KWS, ...CODE_KWS], true);
        if (searchPosts.length) {
          const seen = new Set(posts.map((p) => p.postId));
          const newPosts = searchPosts.filter((p) => !seen.has(p.postId));
          posts.push(...newPosts);
          if (newPosts.length) console.log(`  搜索补充: +${newPosts.length} 条`);
        }
      }

      if (!posts.length) {
        console.warn(`[${meta.name}] 无有效帖子，尝试补全...`);
        const retry = await searchOfficialPosts(meta.gids, meta.slug, ['公告', '活动', '福利'], false);
        if (retry.length) posts = retry;
      }

      if (!posts.length) {
        console.warn(`[${meta.name}] 抓取为空，保留历史数据`);
        continue;
      }

      liveCount++;

      // --- 联名活动（按官方账号 label 归因到正确游戏） ---
      // 关键：无论过滤后是 0 还是 N 条，都强制覆盖 game.collabs，
      // 否则旧数据（如 zzz 残留的 HSR 帖）会一直保留。
      const collabs = pickCollabPosts(posts, now);
      {
        const reAssigned = collabs.map((p) => ({
          ...p,
          _assignedSlug: resolveOfficialGameSlug(p.officialLabel, slug),
        }));

        // 对于 zzz：排除星穹铁道官方账号发的帖（HSR 联动，应归到 sr）
        // 对于 genshin：排除崩坏3资讯发布的帖（来自 honkai3rd 官方）
        const filtered = reAssigned.filter((p) => {
          if (slug === 'zzz' && isHSROfficial(p.officialLabel)) return false;
          if (slug === 'genshin' && /(?<!星)崩坏3/.test(p.officialLabel)) return false;
          return true;
        });

        const localCollabs = filtered
          .filter((p) => p._assignedSlug === slug)
          .map(formatCollab);
        if (localCollabs.length || (game.collabs && game.collabs.length)) {
          game.collabs = localCollabs.slice(0, 6);
          changed = true;
          if (localCollabs.length) console.log(`  联名(本游戏): +${localCollabs.length} 条`);
          else console.log(`  联名(本游戏): 0 条（已清空旧数据）`);
        }

        const crossPost = filtered.filter((p) => p._assignedSlug !== slug);
        if (crossPost.length) {
          crossCollabs.push(...crossPost.map((p) => ({ ...p, _fromSlug: slug })));
        }
      }

      // --- 线下活动（按官方账号 label 归因，zzz 排除 HSR 帖） ---
      const events = pickOfflinePosts(posts, now);
      {
        const reAssigned = events.map((p) => ({
          ...p,
          _assignedSlug: resolveOfficialGameSlug(p.officialLabel, slug),
        }));
        // zzz 排除星穹铁道官方账号的帖；genshin 排除崩坏3资讯发布的帖
        const filtered = reAssigned.filter((p) => {
          if (slug === 'zzz' && isHSROfficial(p.officialLabel)) return false;
          if (slug === 'genshin' && /(?<!星)崩坏3/.test(p.officialLabel)) return false;
          return true;
        });
        const localEvents = filtered
          .filter((p) => p._assignedSlug === slug)
          .map(formatOffline);
        if (localEvents.length || (game.events && game.events.length)) {
          game.events = localEvents.slice(0, 8);
          changed = true;
          if (localEvents.length) console.log(`  线下(本游戏): +${localEvents.length} 条`);
          else console.log(`  线下(本游戏): 0 条（已清空旧数据）`);
        }
        const crossEvent = filtered.filter((p) => p._assignedSlug !== slug);
        if (crossEvent.length) {
          crossEvents.push(...crossEvent.map((p) => ({ ...p, _fromSlug: slug })));
        }
      }

      // --- 兑换码（人工维护种子：米游社帖正文无明文码，自动提取不可行） ---
      // 自动提取仅作尽力补充；种子与自动皆空时保留已有数据，不强制清空。
      const codePosts = pickCodePosts(posts, now);
      const autoCodes = [];
      for (const cp of codePosts) {
        const found = extractCodes((cp.title || '') + ' ' + (cp.contentFull || cp.summary || ''));
        for (const c of found) {
          autoCodes.push({
            code: c,
            reward: cp.title,
            published: new Date(cp.publishedTs).toISOString().slice(0, 10),
            source: '米游社官方',
            reliable: cp.official,
          });
        }
      }
      const seed = (data.seedCodes && data.seedCodes[slug]) || SEED_CODES[slug] || [];
      const merged = [...seed];
      for (const c of autoCodes) {
        if (!merged.some((m) => m.code === c.code)) merged.push(c);
      }
      if (merged.length || (game.codes && game.codes.length)) {
        game.codes = merged.slice(0, 12);
        changed = true;
        if (merged.length) console.log(`  兑换码: +${merged.length} 条（种子${seed.length}/自动${autoCodes.length}）`);
      }
    } catch (e) {
      console.warn(`[${meta.name}] 抓取失败，保留上次数据: ${e.message}`);
    }
  }

  // ========== 跨游戏归因：将跨版块发的帖写入对应游戏 ==========
  const CROSS_GAMES = ['genshin', 'sr', 'zzz'];
  const seenPostIds = new Set();

  // 先收集所有本游戏 collabs 的 postId（去重用）
  for (const g of CROSS_GAMES) {
    const existing = data.games?.[g]?.collabs || [];
    for (const c of existing) seenPostIds.add(c.postId || extractPostId(c.url));
  }

  // 将跨游戏 collabs 写入对应游戏（去重，不覆盖已有）
  for (const cp of crossCollabs) {
    const targetSlug = cp._assignedSlug;
    if (!CROSS_GAMES.includes(targetSlug)) continue; // honkai3rd/未定等跳过
    if (seenPostIds.has(cp.postId)) continue;       // 已在目标游戏出现过则跳过
    seenPostIds.add(cp.postId);
    const targetGame = data.games[targetSlug] || (data.games[targetSlug] = {});
    if (!targetGame.collabs) targetGame.collabs = [];
    // 插入到前面（最新的优先）
    const formatted = formatCollab(cp);
    targetGame.collabs.unshift(formatted);
    if (targetGame.collabs.length > 6) targetGame.collabs = targetGame.collabs.slice(0, 6);
    changed = true;
    console.log(`  ↳ [${GAME_META[targetSlug]?.name || targetSlug}] 归因联名: "${cp.title.slice(0, 30)}"`);
  }

  // 跨游戏线下活动同理
  for (const ep of crossEvents) {
    const targetSlug = ep._assignedSlug;
    if (!CROSS_GAMES.includes(targetSlug)) continue;
    if (seenPostIds.has(ep.postId)) continue;
    seenPostIds.add(ep.postId);
    const targetGame = data.games[targetSlug] || (data.games[targetSlug] = {});
    if (!targetGame.events) targetGame.events = [];
    targetGame.events.unshift(formatOffline(ep));
    if (targetGame.events.length > 8) targetGame.events = targetGame.events.slice(0, 8);
    changed = true;
  }

  // 非米游社三游戏（wuwa/endfield/yuhuan）不自动抓取，用种子数据填充兑换码
  for (const slug of ['wuwa', 'endfield', 'yuhuan']) {
    const game = data.games?.[slug] || (data.games[slug] = {});
    const seed = SEED_CODES[slug] || [];
    if (seed.length) {
      game.codes = seed.slice(0, 12);
      changed = true;
      console.log(`  [${GAME_META[slug].name}] 种子兑换码: +${seed.length} 条`);
    }
  }

  // 非米游社三游戏（wuwa/endfield/yuhuan）不自动抓取，保持种子数据
  data.meta = data.meta || {};
  data.meta.updatedAt = new Date().toISOString();
  data.meta.mode = liveCount > 0 ? 'live' : 'fallback';
  data.meta.note = liveCount > 0
    ? `已从米游社抓取 ${liveCount} 款游戏（${['genshin','sr','zzz'].slice(0,liveCount).map(s=>GAME_META[s].name).join('、')}）的联名/活动/兑换码数据。`
    : '本次未能从米游社取得最新数据（接口受限或网络问题），已保留上一次有效内容。';

  if (changed || liveCount > 0) saveData(data);
  return data.meta;
}

// ---------- HTTP 服务 ----------
function sendFile(res, filePath) {
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    addCors(res);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(buf);
  });
}

const RAILWAY_URL = 'https://mihoyo-codes-production.up.railway.app';
const ALLOWED_ORIGINS = [
  RAILWAY_URL,
  'https://mihoyo.oldgao.com',
  'https://roseion.github.io',
  'http://localhost:' + PORT,
];

function addCors(res) {
  const origin = res.req.headers.origin || '';
  const allowed = ALLOWED_ORIGINS.some((o) => origin.includes(new URL(o).host));
  res.setHeader('Access-Control-Allow-Origin', allowed ? origin : ALLOWED_ORIGINS[0]);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function serveApi(res, status, obj) {
  addCors(res);
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(u.pathname);

  // CORS 预检
  if (req.method === 'OPTIONS') {
    addCors(res);
    res.writeHead(204);
    return res.end();
  }

  // 健康检查(Railway HTTP 代理需要快速响应)
  if (pathname === '/up' || pathname === '/health') {
    addCors(res);
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  // API: 取数据
  if (pathname === '/api/data' && req.method === 'GET') {
    const data = loadData();
    if (!data) return serveApi(res, 500, { error: '数据文件缺失' });
    return serveApi(res, 200, data);
  }

  // API: 手动更新（需密码，公网/本地均校验）
  if (pathname === '/api/update' && req.method === 'POST') {
    const provided = (new URL(req.url, 'http://localhost')).searchParams.get('key') || req.headers['x-refresh-key'] || '';
    if (provided !== REFRESH_KEY) {
      return serveApi(res, 401, { ok: false, error: '密码错误' });
    }
    try {
      const meta = await doUpdate();
      return serveApi(res, 200, { ok: true, meta });
    } catch (e) {
      return serveApi(res, 500, { ok: false, error: e.message });
    }
  }

  // 静态资源
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  // 防目录穿越
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (pathname === '/') filePath = path.join(PUBLIC_DIR, 'index.html');
  sendFile(res, filePath);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`米哈游活动/兑换码 H5 已启动: http://localhost:${PORT}`);
  // 启动即执行一次自动更新尝试
  doUpdate().then((m) =>
    console.log(`[自动更新] 模式=${m.mode} | ${m.note}`)
  );
});

// 定时自动更新：覆盖前瞻直播常见时段（本地时间）
// 每日 09:00 + 晚间 19:00~23:00 各跑一次，确保直播当晚放出的明文码能当天被抓到
function scheduleDaily() {
  const HOURS = [9, 19, 20, 21, 22, 23];
  const now = new Date();
  let next = null;
  for (const h of HOURS) {
    const c = new Date(now);
    c.setHours(h, 5, 0, 0);
    if (c > now) { next = c; break; }
  }
  if (!next) {
    next = new Date(now);
    next.setDate(next.getDate() + 1);
    next.setHours(HOURS[0], 5, 0, 0);
  }
  const delay = next - now;
  setTimeout(async () => {
    const m = await doUpdate();
    console.log(`[定时更新] 模式=${m.mode} | ${m.note}`);
    scheduleDaily();
  }, delay);
}
scheduleDaily();
