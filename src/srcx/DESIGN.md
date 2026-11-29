<!-- SEED: 由 /new-world 选定的世界；正式代码写好后运行 /impeccable document 刷新 -->
---
name: 双人成行计时器 · 白色飞船操作台
description: 「双人成行」的投影大屏计时器：一台白色载人飞船的乘员操作台，两位辩手是同舱的两名乘员，平时只亮读数，来票、过线、倒地、过关时对应的灯才亮。
colors:
  cabin: "#EEF0F1"
  outside: "#E3E6E8"
  panel: "#F6F7F7"
  seam: "#C9CED2"
  keycap: "#F8F9FA"
  keycap-well: "#C9CFD3"
  legend: "#1C2226"
  lens-off: "#1F2529"
  lens-legend: "#7F8990"
  ink: "#15191C"
  engrave: "#262D32"
  label: "#6B747B"
  sticker-white: "#FDFDFD"
  plaque: "#FFFFFF"
  pipe-groove: "#D2D7DB"
  pipe-inner: "#BCC3C8"
  bezel: "#0A0C0E"
  glass: "#121619"
  digit-lit: "#F3F6F8"
  digit-standby: "#737D84"
  topic-text: "#EEF2F4"
  lamp-blue: "#4D8CFA"
  lamp-amber: "#FFB13B"
  lamp-green: "#3FD68A"
  lamp-red: "#FF4A3D"
  guard-orange: "#F26A1B"
  sticker-yellow: "#F2CE3B"
  blue-ink: "#06214A"
  amber-ink: "#3B2300"
  green-ink: "#05361D"
  red-ink: "#3A0703"
  orange-ink: "#3A1100"
  vote-glow: "#94B8D8"
  fuse-glow: "#FFA21F"
typography:
  digits:
    fontFamily: "Martian Mono, monospace"
    fontSize: "236px"
    fontWeight: 500
    lineHeight: 1
  level:
    fontFamily: "Martian Mono, monospace"
    fontSize: "64px"
    fontWeight: 500
    lineHeight: 1
  side:
    fontFamily: "Noto Sans SC, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "28px"
    fontWeight: 500
    lineHeight: 1
  engrave:
    fontFamily: "Noto Sans SC, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.2em"
  legend-cn:
    fontFamily: "Noto Sans SC, PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "20px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.2em"
  label-latin:
    fontFamily: "B612, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.14em"
  legend-latin:
    fontFamily: "B612, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.1em"
  sticker:
    fontFamily: "B612, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.12em"
  topic:
    fontFamily: "PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.24
    letterSpacing: "0.04em"
  stance:
    fontFamily: "PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "92px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.08em"
  name:
    fontFamily: "PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "25px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.1em"
  judge-name:
    fontFamily: "PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.06em"
rounded:
  panel: "10px"
  bezel: "9px"
  bezel-sm: "8px"
  well: "7px"
  photo: "6px"
  keycap: "5px"
  judge-frame: "5px"
  glass: "4px"
  lens: "3px"
  sticker: "2px"
spacing:
  edge: "16px"
  seam: "8px"
  fastener-inset: "13px"
  digit-cell: "156px"
  colon-cell: "76px"
  vote-cell: "32px"
  vote-pitch: "36px"
  vote-height: "96px"
  judge-group: "146px"
  judge-slot-pitch: "40px"
components:
  panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.panel}"
  timer-screen:
    backgroundColor: "{colors.glass}"
    textColor: "{colors.digit-lit}"
    typography: "{typography.digits}"
    rounded: "{rounded.bezel}"
    width: "776px"
    height: "264px"
  timer-screen-down:
    backgroundColor: "{colors.glass}"
    textColor: "{colors.digit-standby}"
  topic-screen:
    backgroundColor: "{colors.glass}"
    textColor: "{colors.topic-text}"
    typography: "{typography.topic}"
    rounded: "{rounded.bezel-sm}"
    width: "900px"
    height: "88px"
  keycap:
    backgroundColor: "{colors.keycap}"
    textColor: "{colors.legend}"
    typography: "{typography.legend-cn}"
    rounded: "{rounded.keycap}"
  lens-off:
    backgroundColor: "{colors.lens-off}"
    textColor: "{colors.lens-legend}"
    rounded: "{rounded.lens}"
  lamp-white:
    backgroundColor: "#FFFFFF"
    textColor: "{colors.ink}"
  lamp-blue:
    backgroundColor: "{colors.lamp-blue}"
    textColor: "{colors.blue-ink}"
  lamp-amber:
    backgroundColor: "{colors.lamp-amber}"
    textColor: "{colors.amber-ink}"
  lamp-green:
    backgroundColor: "{colors.lamp-green}"
    textColor: "{colors.green-ink}"
  lamp-red:
    backgroundColor: "{colors.lamp-red}"
    textColor: "{colors.red-ink}"
  lamp-orange:
    backgroundColor: "{colors.guard-orange}"
    textColor: "{colors.orange-ink}"
  vote-cell:
    backgroundColor: "{colors.keycap}"
    rounded: "{rounded.well}"
    width: "32px"
    height: "96px"
  judge-slot:
    backgroundColor: "{colors.lens-off}"
    rounded: "{rounded.well}"
    width: "40px"
    height: "34px"
  guard-cover:
    backgroundColor: "rgba(242,106,27,.60)"
    rounded: "3px 3px 8px 8px"
  sticker:
    backgroundColor: "{colors.sticker-white}"
    textColor: "{colors.ink}"
    typography: "{typography.sticker}"
    rounded: "{rounded.sticker}"
    padding: "0 7px 0 0"
    height: "20px"
  sticker-number:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.panel}"
    typography: "{typography.sticker}"
    padding: "0 5px"
    height: "20px"
  sticker-yellow:
    backgroundColor: "{colors.sticker-yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.sticker}"
    rounded: "{rounded.sticker}"
    height: "20px"
  photo-window:
    backgroundColor: "{colors.plaque}"
    rounded: "{rounded.photo}"
    padding: "10px"
    width: "200px"
    height: "260px"
  stance-plaque:
    backgroundColor: "{colors.plaque}"
    textColor: "{colors.ink}"
    typography: "{typography.stance}"
    width: "180px"
    height: "240px"
  judge-frame:
    backgroundColor: "{colors.plaque}"
    rounded: "{rounded.judge-frame}"
    padding: "5px"
    width: "92px"
    height: "122px"
  judge-tag:
    backgroundColor: "{colors.sticker-white}"
    textColor: "{colors.ink}"
    typography: "{typography.judge-name}"
    rounded: "{rounded.sticker}"
    width: "92px"
    height: "26px"
---

# Design System: 双人成行计时器 · 白色飞船操作台

## Overview

**Creative North Star: "双人乘员舱"**

**取材来源：** 航天器 · 2010s–2020s 载人航天器的乘员舱操作台和空间站舱段内壁

整个大屏是一台白色载人飞船的操作台。「双人成行」不比胜负、合作闯关，所以两位辩手是同一个舱里的两名乘员（CREW A 正方、CREW B 反方），评委坐在操作台最下面一排，每人三个票位。白色复合材料面板一块块拼起来，四角是自锁紧固件；双方的剩余时间显示在嵌进白面板的两块深色玻璃屏上；所有状态都是实体按键和告示灯。平时灯是暗的，只看得见刻字；事件发生时对应的灯才亮，亮完熄掉。站主要的是「影视剧和动画里高科技公司那种白」：有符号、有流动的光线和特效，但克制、成熟、不花哨。

观众在 5–20 米外看投影或 LED 屏，所以这台操作台首先是一块仪表：双方剩余时间和票数条永远最大、最清楚、不被任何东西盖住。其余零件（光导、保护罩、告示灯、扶手、魔术贴）负责让人看懂事件是谁触发的、流向哪里，但不抢读数。

版式和事件编排沿用样张 07 暗舱顶板（民航驾驶舱顶板），13 把它整台换成白色载人航天舱的皮。定稿样张是 `设计世界/定稿/srcx/13-feichuan.html`：`?t=秒` 定格，空格暂停，←/→ 前后拖，1–6 跳到演示的各步。规则和系统行为看 `docs/shuangrenchengxing-spec.md`，长相以这份文件为准。这份文件管 `src/srcx/`。它是小镇辩论楼里的一扇门，和小镇、其他子站都不像（见 Do's and Don'ts）。

**从来源借来的三条特征：**
1. 实物上载人飞船操作台是白色复合材料面板，中间嵌着大块深色玻璃显示屏，屏下一排实体按键 → 整台是圆角白面板（面板缝、四角六角凹槽自锁紧固件）；双方时间显示在上沿两块嵌进白面板的深色玻璃屏上（白字，底下淡淡一层 88:88）；票数条是一排 30 个半透明白键帽：上段白键帽亮琥珀（FUSE），下段烟色透镜亮蓝光（VOTE）。
2. 实物上关键指令按键外面罩着一个橙色翻盖保护罩，要先掀开才能按 → 评委的 3 个票位用完时，橙色保护罩扣下来罩住 3 个键帽，旁边「已用」亮；「过关」是整台最重要的指令，平时罩着保护罩放在中控条上，过关时保护罩掀开、按键亮橙，接着全部灯测试。
3. 实物上空间站舱壁的面板之间嵌着指示灯带，面板上贴着编号标签 → 嵌在白面板里的光导（浅灰槽、烟色芯）：一票的白光沿光导从评委跑到票数条，回血的绿光沿中控条从正方屏流向反方屏，过线时上下两区之间横梁里的灯带从中间亮开；计时屏、乘员照片、评委名字都贴着黑底编号的标签。

**版式骨架：**
- 信息排法：左右对称的分区操作台。上沿左右两块计时屏（正方左、反方右），正中一条窄的告警板；一道横梁；整宽的中控条；中段三栏：正方身份板 | 辩题板和票数板 | 反方身份板；底部整宽的评委板。中轴 x = 960 上串着告警板、交输阀和评委总线。
- 主视觉占比：两块计时屏的玻璃约占画面 20%，连同所在面板近 30%；票数条约 5%。
- 网格：没有网页式的等分栅格，网格就是面板分区（外边 16px、面板缝 8px）。上沿 844 | 136 | 844，中段 360 | 1152 | 360，中控条和评委板整宽 1888。票数条按格等距（36px 一格），评委按人数等分。

**Key Characteristics:**
- 白面板、深色玻璃、灯，三样东西组成整个画面。
- 平时安静：大部分灯不亮，只露刻字；颜色只在事件发生时出现。
- 有实体的深度：面板、键帽、玻璃、紧固件都有真实的阴影和高光，每一道都对应一个零件。
- 每种灯色只有一种意思。
- 数字和票数条永远不被盖住。
- 运行时文字（辩题、人名、立场字、比赛名）用 Noto Sans SC（和面板刻字同一套，按需加载，见下面的 Runtime Text）；个性字体只给数字和固定刻字。

## Colors

白色舱壁和面板做底，深色玻璃放读数，颜色只出现在灯里。

### Primary（读数）
- **玻璃黑** (#121619)：计时屏、辩题屏、关卡窗的玻璃。玻璃是径向渐变 #181D21 → #121619 → #0D1013，外面一圈边框 (#0A0C0E)，玻璃上一道极淡的斜向反光。
- **读数白** (#F3F6F8)：计时屏的数字。同一位置底下垫一层纯白、4.5% 不透明度的「88:88」，像没亮的笔段。辩题字用 #EEF2F4。
- **待机灰** (#737D84)：倒地后屏上剩下的 00:00（上面再叠 12% 的读数白）；也是光导的芯。

### Secondary（灯色）
- **票蓝** (#4D8CFA)：票。票数条下段 VOTE、评委的票位。灯里的字和横条用 #06214A。
- **引信琥珀** (#FFB13B)：引信和奖励时间。票数条上段 FUSE、引信光导（光晕 #FFA21F）、「奖励时间」灯、CAUTION 注意。灯里的字用 #3B2300。
- **复活绿** (#3FD68A)：复活、可用。「复活」「AVAIL」「OPEN」。灯里的字用 #05361D。（原来也给回血用；2026-11-29 站主把「回血」改叫「剩余时间回复」，颜色改成下面的回复橙。）
- **回复橙** (#FFA634，光 #FF9F2E，虚线 #F08A1C)：剩余时间回复。奖励时间里不在发言的一方，计时屏数字变成橙色、不压暗，每回一秒屏边亮一圈橙；交输光导里流的光也是橙。站主 2026-11-29 要求「回复的过程中倒计时更显眼，改成橙色」。
- **倒数红**（数字 #FF5446，屏边 #FF4A3D）：发言方最后 5 秒倒数。数字变红，每过一秒放大 7% 再落回（0.18 秒），屏边一圈红，告警灯 WARNING 每秒闪一下。
- **告警红** (#FF4A3D)：倒地和最后一格。「倒地」「FAULT」「最后一格」、WARNING 告警、正在烧的引信格转红、倒地时屏上闪一下红。灯里的字用 #3A0703。

红、绿、橙和大辩题库、大国小国的颜色接近，站主确认不用改（2026-11-28）：它们是信号色，不是哪个世界的标志色。区分靠用法：这里的灯色只亮在白面板上的键帽和透镜里。
- **白光**：发言中、已用、一票在光导里跑（芯 #FFFFFF，光晕 #94B8D8）。白灯亮在烟色透镜窗里，所以看得出亮没亮。

### Tertiary（零件色）
- **保护罩橙** (#F26A1B)：只给翻盖保护罩和它下面的「过关」键。罩子是半透明的，从左上浅橙到右下深橙渐变，外面一圈 1px 半透明橙线。「过关」灯里的字用 #3A1100。
- **标签黄** (#F2CE3B)：黄底编号标签，只有「XF 剩余时间回复」一张。

### Neutral
- **舱壁** (#EEF0F1)：最底下的舱壁，竖向 #F2F3F4 → #EAEDEE，叠一层哑光复合材料的细颗粒（SVG 噪点）。舞台外面露出的舱外浅灰是 #E3E6E8。
- **面板白** (#F6F7F7)：所有面板，#FBFBFB → #F1F3F3，同样的细颗粒；外缘 1px 面板缝 (#C9CED2)。
- **键帽白** (#F8F9FA)：半透明白键帽，#FFFFFF → #EBEEF0；坐在 #C9CFD3 → #DADFE2 的凹槽里。没亮时键帽上的字是 #1C2226。
- **烟色透镜** (#1F2529)：没亮的透镜窗（#30373C → #191D20），里面的刻字是 #7F8990。
- **刻字黑** (#15191C)、**刻字深灰** (#262D32)：面板上的大字和中文刻字；英文刻字和说明小字用 **标签灰** (#6B747B)。
- **光导槽** (#D2D7DB 外槽、#BCC3C8 内槽)：嵌在面板里的光导，芯是待机灰。
- **标签白** (#FDFDFD)：编号标签和评委名牌；编号块是刻字黑底、面板白字。立场牌和照片框用纯白 (#FFFFFF)。

**The Light Lives In Lamps Rule.** 灯色只出现在灯里：亮起的键帽和透镜、光导里流的光、灯打在白面板上的那片光。不拿灯色做字色、面板底、背景或大色块。没有事件时，整台只有白、灰、黑。

**The One Color One Job Rule.** 一种颜色只当一份差事：蓝是票；琥珀是引信、奖励时间和「注意」；绿是复活和可用；回复橙是剩余时间回复；红是倒地、最后一格和告警；橙是保护罩和过关。新事件要用颜色时，先看它属于哪一类，不属于任何一类就用白光。

**The Blue Vote Rule.** 票灯用蓝，不用白。白光照在白键帽上，远处和缩到 1/4 大小时分不出亮没亮，票数要一眼数得出。

## Typography

**Display Font:** Martian Mono 500（只用于数字：双方时间、关卡数字）
**Label Font:** B612 700（英文刻字、灯钮上的英文、编号标签）
**Engraving Font:** Noto Sans SC 500（面板上的中文刻字和灯钮上的中文）
**Runtime Text:** `'SRCX CN', 'Noto Sans SC Variable'`，后面接系统字体栈（PingFang SC, Hiragino Sans GB, Microsoft YaHei, Noto Sans CJK SC, sans-serif）。子集里有的字用子集，没有的按需加载 `@fontsource-variable/noto-sans-sc` 的分片（跟站点一起托管，不走 CDN，只下载用到的几片）。站主 2026-11-29 觉得系统字体（Windows 上是微软雅黑）「没有设计、不好看」，改成和刻字同一套 Noto Sans SC。

**Character:** B612 是为空客驾驶舱显示器设计的字，Martian Mono 是宽身等宽数字，在玻璃屏上像仪表读数；中文刻字用中等字重的黑体，像丝印在面板上。辩题和人名用系统黑体，和刻字分开。

### Hierarchy
- **Digits**（Martian Mono 500，236px，行高 1）：双方剩余时间。按 1920 × 1080 舞台算，数字高 189px。每一位放在固定宽度的格子里（数字 156px、冒号 76px），跳秒时不左右晃。显示要能放下 99:59。
- **Level**（Martian Mono 500，64px）：「第 [4] /8 关」里的关卡数字，在一扇 58 × 84 的小玻璃窗里。
- **Side**（Noto Sans SC 500，28px）：计时面板角上的「正方」「反方」。
- **Engrave**（Noto Sans SC 500，14–25px，字距 0.06–0.2em）：「第 / 关」25px、「票」19px、「评委」「跳题」15px、「倒地 / 复活」「过线」14px。
- **Legend CN**（Noto Sans SC 500，13–22px，字距 0.14–0.24em）：灯钮上的中文。发言中 / 倒地 / 复活 20px，最后一格 / 奖励时间 16px，过关 22px，告警 / 注意 18px，已用 15px（评委的 13px）。
- **Label Latin**（B612 700，9–13px，字距 0.14em，全大写）：PRO / CON 13px，MIN / SEC 11px，JUDGES / LAMP TEST 10px，C&W / X-FEED 9px；票数刻度数字 12px、字距 0；「/8」30px、字距 0.04em。
- **Legend Latin**（B612 700，8–15px）：FUSE / VOTE 8px，SKIP 13px，WARNING / CAUTION 13px，FAULT / AVAIL 14px，OPEN 15px。
- **Sticker**（B612 700，10px，字距 0.12em；中文用 Noto Sans SC 500，12px，字距 0.1em）：编号标签。
- **Topic**（Noto Sans SC 600，34px，行高 1.24，字距 0.04em）：辩题。放不下先一像素一像素缩到 27px；还放不下就折成均衡的两行，30px。
- **Stance**（Noto Sans SC 700，竖排直立，最大 92px，字距 0.08em）：立场字。字号按字数算：min(92, floor(208 ÷ 字数) − 6)。
- **Name**（Noto Sans SC 600，25px，字距 0.1em）：辩手名字。
- **Judge Name**（Noto Sans SC 600，18px，字距 0.06em）：评委名牌。

**The Runtime Text Rule.** 辩题、辩手名、评委名、立场字、比赛名都是运行时才有的字（主控台贴进来、服务器下发），不扫进子集；用上面 Runtime Text 的字体栈（Noto Sans SC 分片按需加载）。大屏在分片到了以后重新量一次辩题的字号。

**The Digits Only Rule.** Martian Mono 只给数字和冒号，不给任何文字。

小镇的正文也用 Noto Sans SC（Variable 版）。站主确认（2026-11-28）可以用：Noto Sans SC 是中性黑体，不算哪个子站的标志性字体。这里它只做面板刻字和灯钮上的中文（500 一个字重、固定短词），子集单独生成在 `src/srcx/fonts/`，不引用小镇的字体文件。

### 字体托管
正式页面不从任何 CDN 加载字体，按用字子集化后和站点一起托管。样张从 jsDelivr 加载，只限样张。
1. 完整的字体源文件放在不进仓库的 `字体源/` 里。样张实际用到的是 B612 700（样张预加载了 400，但没有地方用它）、Martian Mono 500、Noto Sans SC 500。下载前先把要下的文件列给站主：文件名、来源、大小、许可证（这三套字体在 Google Fonts / Fontsource 上标的都是 OFL-1.1，以源文件附带的许可证为准）。站主同意了再下。
2. 在 `src/srcx/fonts.json` 里写清楚要扫哪些文件、输出到 `src/srcx/fonts/`。Martian Mono 只用到数字和冒号；Noto Sans SC 只需要面板刻字和灯钮文案里的字。演示数据里的示例辩题和示例人名不扫，它们走系统字体。
3. 运行 `python -I scripts/subset-fonts.py src/srcx/fonts.json`，生成的 woff2 和 `fonts.lock.json` 都要提交。字体如果声明了保留字体名，就在 fonts.json 里给它配 `rename`。
4. CSS 里用 `@font-face` 引用这些文件，`font-display: swap`（样张用的是 block，正式页面不用），并写好后备字体栈：数字 `"Martian Mono", ui-monospace, monospace`；英文刻字 `"B612", sans-serif`；中文刻字 `"SRCX CN"`（Noto Sans SC 的子集，原字体声明了保留字体名 'Source'，子集改了名）后面接上面的系统字体栈。
   已完成（2026-11-29）：`src/srcx/fonts.css`。Martian Mono 是可变字体，在本机固定成 宽度 100 / 字重 500 再做子集，和样张一致；`fonts.json` 开了 `exclude`（演示数据）和 `strip_comments`（代码注释不进子集）。
5. 运行时的字（辩题、人名、立场字）不在子集里，按需加载 Noto Sans SC 的分片（见上面的 Runtime Text）。以后服务器下发的固定文案（比如状态提示）写进 fonts.json 的 `extra`。
6. 答案类文本不要扫进子集。题库是主控台在运行时贴进来的，不进仓库；以后仓库里如果放了示例题库，也不扫。
7. 改了文案后运行 `python -I scripts/subset-fonts.py src/srcx/fonts.json --check`，有缺的字就重新生成。

## Layout

- **只做 16:9 大屏。** 舞台固定 1920 × 1080，整块等比缩放进窗口、居中，多出来的地方露出舱外浅灰 (#E3E6E8)。不做响应式重排。
- **分区**（y 坐标按 1080 高）：
  - **上沿** 16–364：正方计时面板 844 × 348（x 40）、正中告警板 136 宽（x 892）、反方计时面板（x 1036）。计时屏玻璃 762 × 250，数字顶在玻璃上沿下 7px。面板上沿一排：「正方 PRO」、告示键「发言中」、「D1 剩余时间」标签、「倒地」「复活」（反方镜像）。屏下刻 MIN / SEC。
  - **横梁** 367–389（22px）：一道白色横梁，里面嵌着整宽的灯带（y 378）。
  - **中控条** 392–468：整宽 1888。两头是扶手，扶手里侧各一块魔术贴（左边粘着一支笔）；中间从左到右：「最后一格」「奖励时间」、交输阀（x 960）、「XF 回血」标签、「OPEN」、罩着保护罩的「过关」。交输光导从正方屏底下（x 462）下来，沿中控条走到反方屏底下（x 1458）再上去。
  - **中段** 476–836：左右身份板各 360 × 360；中间 1152 宽，上面辩题板 120 高（关卡窗 + 900 宽的辩题屏），下面票数板 232 高。
  - **评委板** 844–1068：整宽 1888，每位评委一组 146 宽，按 1808 ÷ 人数等分。
- **节奏：** 外边 16px，面板之间 8px 缝，面板四角距边 13px 各一颗紧固件。
- **镜像：** 正方在左、反方在右。屏上告示键的顺序、身份板里灯钮和照片的位置左右镜像。中轴 x = 960 上串着告警板、交输阀和票数板通向评委总线的竖光导。
- **票数条：** 样张按默认 `maxCells = 30` 画 30 格，每格 32 × 96，间距 36px（4px 缝），从 x 422 起。下面一根带刻度的光导（y 772）：每格一根短刻度，1、5、10 … 30 是长刻度并标数字；第 11 格右边一根竖光导是「过线」标记。
- **评委位：** 照片框 92 × 122 在左，3 个票位 40 × 34 竖排（40px 一个）在右；名牌 92 × 26 在照片下面，「已用」52 × 26 在票位下面。每位评委的竖光导接到评委板上的一根横总线，总线在中轴接上票数条。样张在 7–10 人下排过（`?judges=8..10`）。

## Elevation & Depth

这是一台有实体的操作台，不是平面界面。深度来自真实零件的叠法：舱壁在最底，面板盖在上面，键帽坐进面板上的凹槽，玻璃屏嵌进面板、外面一圈多层边框，紧固件坐在浅沉孔里。光也是深度的一部分：亮起的键帽边缘有一圈 1.2px 模糊的灯色柔光；灯还会在键帽后面的白面板上打出一片 9px 模糊的光，票偏冷（rgba(140,182,220,.62)），引信偏暖（rgba(255,170,52,.42)）。

### Shadow Vocabulary
- **面板** (`box-shadow: 0 0 0 1px #C9CED2, 0 2px 3px rgba(40,52,60,.12), 0 7px 16px rgba(40,52,60,.07), inset 0 1px 0 #fff, inset 0 -1.5px 0 rgba(60,72,80,.07)`)：所有白面板。
- **键帽凹槽** (`box-shadow: inset 0 1.5px 2.5px rgba(24,32,38,.30), inset 0 -1px 0 rgba(255,255,255,.75), 0 1px 0 rgba(255,255,255,.95)`)：按键坐的坑。
- **键帽** (`box-shadow: inset 0 1px 0 #fff, inset 0 -2px 0 rgba(44,56,64,.09), 0 1.5px 2px rgba(24,32,38,.26), 0 0 0 .5px rgba(24,32,38,.22)`)：凹槽里的白键帽。
- **透镜窗** (`box-shadow: inset 0 1px 2px rgba(0,0,0,.65), 0 0 0 1px rgba(24,32,38,.42), 0 1px 0 .5px rgba(255,255,255,.9)`)：键帽中间的烟色窗。
- **玻璃屏边框** (`box-shadow: 0 0 0 1.5px #9AA3A9, 0 0 0 4.5px #E2E6E8, 0 0 0 5.5px #BCC3C8, 0 2px 0 5px rgba(255,255,255,.8), inset 0 0 0 1px #262C30`)：计时屏；辩题屏和关卡窗同款，外圈 4px / 5px。
- **横梁** (`box-shadow: 0 -1px 0 rgba(255,255,255,.9), 0 2px 3px rgba(40,52,60,.10)`)。

**The Real Part Rule.** 每一道阴影和高光都要对应一个真实的零件（面板、键帽、玻璃、紧固件、扶手、标签）。不给文字、图标或「卡片」加阴影，不加浮起来的层。

**The Glow Is Lamp Light Rule.** 光晕只来自亮着的灯和光导，灯熄了光晕跟着熄。不加常亮的装饰光、霓虹描边或毛玻璃。

## Shapes

圆角都小，跟着零件走：面板 10px，计时屏边框 9px（辩题屏 8px），键帽凹槽 7px，照片窗 6px，键帽和评委照片框 5px，计时屏玻璃 4px，透镜窗和辩题玻璃 3px，编号标签 2px（几乎是直角的贴纸）。保护罩上沿 3px、下沿 8px，下沿正中一个小拉手，上沿一根白色铰链。紧固件是圆头、六角凹槽，每颗随机转一个角度；照片窗四角是小一号的一字螺钉。光导是圆头的线，转角带小圆角，围着照片窗是 12px 圆角的一圈。扶手是 14px 高的胶囊形管子，两头有支座。

## Components

### 计时屏 Timer Screen
上沿两块，嵌在白面板里的深色玻璃（见 Primary）。读数白的 Martian Mono 数字，底下垫一层 4.5% 的「88:88」。
- **跳秒：** 变了的那一位从 40% 亮度在 0.1 秒内爬回全亮，像屏幕的响应；不滚动、不位移。走字时冒号每秒闪一下（后半秒 50% 亮度）。
- **倒地：** 屏幕掉电式闪两下，然后数字落到待机灰，00:00 仍然看得清；玻璃上闪一下红，WARNING 告警闪 1.5 秒，身份位照片压暗 55%。
- **复活：** 开机：屏幕正中先亮一道白线，0.24 秒内上下展开把数字露出来；「复活」绿灯亮 2.6 秒，AVAIL 亮。
- **剩余时间回复：** 回复中的一方数字变成橙色、不压暗；每回一秒，屏边缘亮一圈橙（0.16 秒衰减）。
- **过线：** 两块玻璃上各扫过一道斜光（0.6 秒），整块玻璃闪一下白。
- **平时：** 玻璃上那道斜向反光极慢地来回移动（40 秒一个来回），只是让玻璃像玻璃。

### 灯钮键帽 Lamp Keycap
所有状态都靠它。两种做法：
- **键帽本身被染色**（白键帽）：亮起时灯色从键帽里透出来，字变成同色系的深色。用在票数条上段 FUSE、跳题 SKIP。
- **键帽中间一块烟色透镜窗**：不亮时是暗的，只露灰色刻字；亮起时整窗透光，外面一圈光从白键帽里渗出来。用在发言中、倒地、复活、告警、注意、最后一格、奖励时间、OPEN、过关、已用、票数条下段 VOTE、评委票位。
- **两段式**：一个键帽上下两段，各亮各的（票数条 FUSE / VOTE，身份板里的 FAULT / AVAIL）。
- **亮法：** LED 先微亮（0.03 秒到 26%），冲到过亮（普通 112%，来票 140–185%），停一下，再在 0.14 秒内落回；过亮时键帽泛白。熄灭有 0.16 秒的余辉。
- **按下：** 被按下的键帽下沉 2–2.8px；锁住的票位保持下沉 2px。

### 票数条 / 引信 Vote Bar & Fuse
票数板上一排键帽，同一个元素的两种状态。
- **闯关：** 来一票，那一格下段 VOTE 亮蓝。过线前只有前 11 格（到过线标记）是可用的，后面的格子是灰掉的备用键帽，刻字隐去。
- **一票到达：** 白光从评委的票位沿光导跑到那一格（0.11 秒），到达时那一格过亮、后面的白面板闪一片冷光，画面顿 0.06 秒。
- **过线：** 第 11 票到达时顿 0.1 秒；整排从蓝色 VOTE 逐格换成琥珀 FUSE（每格隔 0.055 秒）；横梁里的灯带从中间向两边亮开；过线标记的竖光导亮白；「奖励时间」灯亮，交输阀转通，「OPEN」亮。
- **烧：** 引信从第 1 格往右烧。正在烧的那一格从左往右被吃掉，颜色从琥珀渐渐转红、微微闪，烧到的地方有一道亮的火头；下面的光导是一根琥珀光，跟着火头缩短，白面板上的暖光也跟着缩。烧完一格，键帽弹起一下，琥珀在 0.62 秒内褪掉，整排亮着的引信一沉。
- **续格：** 奖励时间里来一票，末尾下一格先被按下（光还在路上），光到了亮琥珀、弹回。
- **最后一格：** 只剩一格时，那一格整格红色一明一暗，CAUTION 注意同步闪（0.55 秒一次），「最后一格」红灯亮；再来票就解除。

### 橙色保护罩 Guard Cover
半透明橙色翻盖，铰链在上沿。
- **评委用完 3 票：** 罩子猛地扣下来（0.1 秒）、弹一下，罩住 3 个票位，旁边「已用」亮。下一关罩子掀开。
- **跳题：** 每方身份板上一个 SKIP 键。还有跳题权时罩子掀开、露出白键；用过了罩子扣上，下面「已用」亮。
- **过关：** 「过关」键平时罩着。过关时顿 0.08 秒，罩子掀开（0.14 秒，过冲回弹），键被按下、亮橙，接着全部灯测试 0.6 秒：整台所有灯一起亮，LAMP TEST 拨杆拨到 TEST，然后一起褪掉。

### 光导 Light Pipe
嵌在白面板里的浅灰槽，中间一根烟色芯（外槽 7px、内槽 4.4px、芯 1.8px）；穿过面板缝的地方有接头，转折处有小圆节点，旁边印着流向小箭头。平时只是一根线，事件时光从里面流过：
- **一票：** 白光（芯白、光晕冷蓝）从评委走到总线、到中轴、再到那一格。
- **剩余时间回复：** 橙色虚线从发言方的屏流向另一方；每回一秒，一节亮橙光沿管子跑过去（0.7 秒），到达时反方屏边一闪。交输阀是一扇圆形小窗，里面一根白色流向条，转通时转 90°（0.22 秒，带回弹）。
- **发言中：** 发言方照片窗外面那一圈光导亮白，一颗很淡的光点 10 秒绕一圈。下一关立场字揭开时，光沿那一圈跑一遍。
- **过线：** 横梁里的灯带从中间向两边亮开（0.42 秒），1 秒内褪掉。

### 身份位 Identity Slot
左右各一块身份板。
- **照片窗：** 200 × 260 的白框，四角小螺钉，里面 180 × 240 的玻璃放辩手照片。照片统一过一道冷色单色滤镜（去色后映射到冷灰），不和灯色打架。玻璃上有一道斜反光。
- **立场牌：** 下一关换题时，一块白色盖板从上往下滑下来盖住窗口（0.16 秒，碰底弹一下），再收上去，露出印在白标签上的立场字（Noto Sans SC 700，竖排直立），右下角刻「CREW A / CREW B」。
- **名字和标签：** 窗下 Noto Sans SC 的名字，再下面一张编号标签「A 正方 · CREW A」。
- **灯钮：** 「倒地 / 复活」两段式 FAULT / AVAIL，「跳题」SKIP（带保护罩），「已用」。

### 编号标签 Sticker
贴在面板上的小标签：左边黑底编号块（D1、D2、A、B、XF），右边白底（或黄底）字。2px 圆角，1px 灰边，一点点投影。计时屏、乘员照片、评委名牌、回血都用它。

### 辩题屏与关卡窗 Topic & Level
辩题板上，「第 [4] /8 关」：中文刻字、小玻璃窗里的 Martian Mono 数字、B612 的「/8」。右边 900 × 88 的辩题屏，Noto Sans SC 白字居中。过关后灯测试时关卡窗整窗亮白；换题时辩题字熄掉再亮起。

### 告警板 C&W Panel
上沿正中的窄面板：WARNING 告警（红）、CAUTION 注意（琥珀）两个透镜灯，下面一个 LAMP TEST 拨杆（TEST / BRT / DIM 三挡）。告警只在倒地时闪，注意只在最后一格时闪。

### 评委位 Judge Slot
每位评委：照片框（照片同样过冷色滤镜）、编号名牌（黑底两位编号 + Noto Sans SC 名字）、3 个票位（蓝色透镜，里面一根横条）、「已用」灯、一只保护罩。投票时那位评委的照片闪一下白，票位按下并锁住，白光从这里出发。下一关票位全部复位。

### 舱内小件
扶手、魔术贴（绒面噪点纹理）、粘在魔术贴上的笔、紧固件、横梁。它们不承载信息，只让这是一个有人待的舱。不要再加更多。

### 选区
选区是保护罩橙（90% 不透明）底、白字。

### 样张还没画的（以后再设计，现在不要自己补）
站主确认（2026-11-28）：下面这些都在 13 的世界里补，不开新方向。
- **事件：** 完美过关、时间告急、跳题、读秒、通关（挑战成功）、失败。
- **画面 / 状态：** 等待入场、抽题展示、暂停、过关过场（含完美过关）、通关、失败。**大屏不显示评委入座码**（spec v0.2 §10.2：座位码只在主控台上，私下发给评委）。
- **谁在发言的可辨认度：** 画一个「双方都有时间、反方发言中」的画面，确认十几米外一眼分得清是哪一方在发言（样张里发言方的提示只有面板上沿一个小灯钮）。
- **评委 3–9 人的排法：** 样张只在 7–10 人下排过。
- **评委回票进度：** spec v0.2 §10.3 已定：票位只表达「有票 / 无票 / 回充中」三种状态，回充用票位渐亮表示，不显示读数。还要画评委面板的三种模式（`judgePanel`）：`named` 头像 + 姓名 + 票位，`anonymous` 只有票位，`hidden` 不显示。
- **低配模式：** 关掉高耗动效、保留全部信息的样子。
- 评委端（手机）和主控台的长相也不在样张里。

## Do's and Don'ts

### Do:
- **Do** 让双方剩余时间和票数条永远露在外面：任何特效、过场、光晕、盖板、提示都不能压住它们。
- **Do** 让数字高度至少 180px（按 1920 × 1080 舞台算；样张 Martian Mono 500 字号 236px，数字高 189px）。
- **Do** 让读数和底的对比度至少 7:1（样张读数白对玻璃黑约 16:1）。
- **Do** 让倒地的 00:00 仍然读得出：压成待机灰，但不熄灭（样张是待机灰加 12% 读数白，约 5:1）。站主确认这个对比度可以：倒地本来就该是熄灭的样子，7:1 只要求亮着的读数。
- **Do** 跳秒只让变了的那一位重新亮起来，不滚动、不位移。
- **Do** 平时安静：没有事件时只亮「发言中」和读数；颜色、光和动效只在事件发生时出现，事件过后熄掉。
- **Do** 新事件先想「飞船操作台上这是哪个灯、哪个开关、哪个罩子、哪根光导」，先从现有零件里找（告示灯、灯钮、保护罩、光导、盖板、灯测试），找不到再加新零件。
- **Do** 关键时刻顿一下帧（来票 0.06 秒、过线 0.1 秒、过关 0.08 秒、倒地 0.06 秒），让全场看见「就是这一下」。
- **Do** 每个改动都在 1920 × 1080 下看一遍，再缩到 1/4 大小看一遍：票数、谁在发言、谁倒地都要一眼看得出。
- **Do** 辩题、人名、立场字用 Runtime Text 的字体栈（Noto Sans SC）；照片一律过冷色单色滤镜。

### Don't:
- **Don't** 让数字整轴滚动（老虎机式、翻牌式），也不要让数字跳动、缩放或位移。
- **Don't** 把灯色当装饰：不做彩色字、彩色面板、渐变背景或大色块。面板永远是白的，玻璃永远是黑的。
- **Don't** 用白光当票灯。
- **Don't** 加不属于实物的东西：浮起来的卡片、毛玻璃、紫蓝渐变、霓虹描边、常亮的光晕。
- **Don't** 做得花哨：不用 emoji、卡通图标、综艺花字；站主要的是克制、成熟的白。
- **Don't** 把辩题、人名、立场字写进个性字体的 font-family。
- **Don't** 沿用小镇和其他子站的配色、标志性字体和组件（Noto Sans SC 这类中性黑体不算标志性字体，可以用）：
  - 小镇：西柚红、李子色、奶油色；Anton、Oswald、EB Garamond、Great Vibes；票根、登机牌、拍立得。乘员照片窗也不能做成拍立得（下边厚白边、歪着放）。
  - 大辩题库：黑底 LED 点阵屏和它红绿黄白的排法；Doto、DBTK Round（寒蝉全圆体）；快讯条、行情表、深蓝液晶分屏。这里的灯色只在白面板上的键帽和透镜里亮，不在黑底上排彩色字。
  - 解码与三国：朱红、纸色；Noto Serif SC、Space Mono；刻本版框、挂轴、封缄信札、印章。
  - 大国小国：地图底纹、海色、图名框；Noto Serif SC、Oswald、Space Mono。光导是嵌在面板里的浅灰槽，平时不带颜色，不要画成彩色的线路图。


## 大时刻的动效（2026-11-29 加，`src/srcx/screen/fx.ts`）

站主：「过关等等有情绪的地方，动效本身做得不够，希望更能吸引注意力」。在原有的灯测试、辩题屏换字之上，加一层：

- **横幅**：一条深色玻璃带（#0B0E10 → #161B1F），上下两道发光边，横贯操作台中部（y 458–612，正好是辩题那一排，不挡双方时间和票数条）。从一根亮线「啪」地张开（0.18 秒，带一点回弹），大字（SRCX CN 700，74px，字距 0.26em）+ 英文小字（B612 700，17px，字距 0.42em），一道光从左扫到右；两头的斜条纹导轨一直往中间走。停一会儿再收起（0.28 秒）。
- **冲击环**：从横幅中心扩散的光环（0.95 秒），每道晚 0.16 秒。
- **闪光**：整块操作台白光一闪（0.4 秒）。
- **火花**：44 粒光点从横幅里迸出，往外飞、慢下来、熄掉（0.9–1.6 秒）。
- **失败红光**：四周一圈红光脉动两下。

| 时刻 | 颜色 | 大字 / 小字 | 停留 | 环 | 火花 | 闪光 |
|---|---|---|---|---|---|---|
| 过线 | 琥珀 #FFB13B | 过线 / 奖励时间 · BONUS TIME | 0.9 秒 | 1 | — | 0.16 |
| 过关 | 橙 #F26A1B | 第 N 关 · 过关 / STAGE CLEAR | 1.8 秒 | 1 | — | 0.3 |
| 完美过关 | 金 #FFD27A | 完美过关 / 第 N 关 · PERFECT CLEAR | 2.4 秒 | 2 | 有 | 0.42 |
| 通关 | 金 #FFC24A | 挑战成功 / 全部 N 关 · MISSION COMPLETE | 3.6 秒（中途再扫一次光） | 3 | 有（带蓝） | 0.5 |
| 失败 | 红 #FF4A3D | 挑战失败 / 已过关 a / N · MISSION FAILED | 3 秒 | 1 | — | 红光脉动 |

只动 transform 和 opacity，会动的元素各自一层；不在大时刻时整层 display:none。低配模式没有火花、红光和扫光，只有一道环。
类名不能叫 `.on`：灯的「亮层」也叫 `.on`（默认透明）。

## 抽题滚轮（2026-11-29 加，`src/srcx/screen/reel.ts`）

站主要「抽取辩题的滚动小动画」。辩题屏像老虎机的滚轮：从屏上原来的字开始，往上滚过 13 张「封着的题卡」，1.3 秒里先快后慢，停在新抽到的题上（最后一点点越过再落回），0.16 秒交回平常的辩题屏。
- 封着的题卡只有 3–6 条长短不一的横杠（rgba(238,242,244,.2)，16px 高，3px 圆角），不写字：大屏拿不到题库，也不该让全场瞥见还没抽到的题。
- 上下两头淡出（mask），像透过一扇窄窗看滚轮；滚轮单独一层，只动 transform。
- 开赛、下一题、重抽都会滚；跳题先显示「正方跳题」1.5 秒再滚。页面刚打开（或定格截图）时不滚。

## 观众投票（2026-11-29 加，方案第 11 节）

站主定了观众也能投：每道题开始前按「准备投票」，题目开始后每人投 1 次，准备的人里投了的到一定比例就得一张「观众票」。只在开了观众投票的联网房间里出现；没开时以下全都不画。

**一个比喻贯穿三端：保护罩。** 观众的键平时罩着橙色保护罩（和「过关」「完美」灯钮、评委票位的罩子同一种橙）。按「准备投票」= 掀开罩子，报名这道题；题目开始后底下的蓝键亮（观众票也是票，所以是票的蓝），按一下投出。下一道题罩子再合上。
- **灯色不新增：** 蓝 = 观众票，计入了的亮蓝；给出了但引信满了没计入的亮白（和评委满格时一样，算「用掉了」）。琥珀 = 准备中 / 注意，绿 = 已准备（手机上），橙 = 保护罩。

**大屏（`src/srcx/screen/audience.ts` / `audience.css`）**
- **观众模块：** 评委板最右边一块 300px 宽的白色子面板，评委往左挤（评委 3–9 人都排得下）。
  - 竖光导落在模块左列的正上方，接在评委总线上，观众票的光从这里沿总线跑到票数条，和评委的票同一条路。模块的名字「观众 AUDIENCE」刻在竖光导右边，不压在总线上。
  - 左列：题与题之间是二维码（白底小卡），本题进行中换成观众票的灯（3 张以内一列，多了排成 3 列；灯上印第几张和比例）。
  - 右列：一行刻字、一组 Martian Mono 读数（「12 人已准备」/「9 / 20」）、一道刻度槽（蓝色是投了的人占准备人数的比例，每张的门槛一道刻线，到了就亮），一行状态（「第 3 张还差 3 人」）。本题没开观众票时读数变灰。
- **二维码牌：** 入场和抽题时（票数条空着），票数板右半边夹一张白卡：188px 二维码、「观众投票 AUDIENCE VOTE」、两行说明、已准备人数的读数窗。题目一开始就收起（opacity + 一点位移）。
- **过线标记：** 开了观众票、观众票能帮过线的题，过线票数在开始本题时变高（默认 11 → 13），过线标记和光导跟着挪（整台按新的票数重建一次）。
- **声音：** 观众票是台下一阵很轻的软音（五六个几乎同时的软槌音，最高 E5，不送回声）+ 和评委来票同一级的小琶音；奖励时间里接续引信的琶音。最高不超过 B5。
- 动的只有 opacity / transform（灯的亮层、刻度槽的填充、二维码牌），其余只在数变了时改字。

**观众手机（`src/srcx/audience/`）**
- 竖屏 360–430px，最宽 480px 居中。三块面板：顶上（AUD 观众标签、比赛名、第几关、辩题玻璃屏、阶段灯）；中间（状态灯 + 一句大字 + 一句说明 + 带保护罩的大键）；下面（观众票：几张亮了几张、刻度槽、每张的比例灯、这场观众票算在哪里）。
- 大键 168px 高。罩着时整块是半透明橙罩（斜纹、上沿一道铰链），掀开时罩子绕上沿往后翻（0.42s，回弹一点）。蓝键能按时整块透出蓝光，投过以后锁在按下的位置、留一点蓝光。不能按的状态罩子或键帽变灰。
- 按下生效时外圈扩散一圈蓝光，手机轻震一下（支持的话）。系统开了「减少动态效果」时不翻罩子、不扩散。
- 断线时键先灰着；连不上、链接不对、房间没开观众投票各有一屏说明。

**主控台（`src/srcx/control/audience.tsx`）**
- 参数表里「观众投票」一块，开了以后整块罩一层很浅的保护罩橙。比例一张一格（百分数）。
- 入场页「房间」下面一块「观众投票」：观众二维码（点开放大）、复制观众链接、实况灯（准备中 / 投票中 / 本题没开）、连着的观众手机数。
- 比赛中评委那一排最右边一个观众模块：和评委模块同一套票位（观众票），已投 / 准备，下一张还差几人。外框浅浅的保护罩橙，和评委分得开。
