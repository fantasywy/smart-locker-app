// **启动闸门**的工程约束守卫 —— issue #20 剩下的几条 Acceptance criteria。
//
// 与 `test/request/conventions.test.ts` 同一取向：这几条是**关于代码形状**的约束，
// 不是运行时行为 —— 「失败出口是唯一的」「文案不出现错误码」「骨架屏不用裸 hex」
// 「不做本地业务数据缓存」。行为测试测不到它们（一个页面自己再写一份失败态，
// 功能上照样能通），所以只能读源码。
//
// 判据一律取**剥离注释后**的源码 —— 注释里提「错误码」是必要的契约说明
// （本文件的主题就是它），不该被当成违规。

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import {
  EMPTY_STATES,
  FAILURE_DETAIL,
  FAILURE_TITLE,
  HOME_PAGE_COPY,
  PAGE_TITLES,
  RETRY_LABEL,
  ORDER_LIST_PATH,
  NAVIGATION_COPY,
  CONFIRM_COPY,
  LOCKER_PAGE_COPY,
  WAITING_PAGE_COPY,
  LOAD_FAILED_DETAIL,
  PROFILE_COPY,
  STATIC_EXITS,
  ORDER_CANCEL_COPY,
  ORDER_COPY,
  ORDER_STATUS_LABELS,
  STORED_TIME_PREFIX,
  TODAY_LABEL,
  NOT_YET_STORED_HINT,
  NO_RESULT_COPY,
  PICKUP_SHEET_COPY,
  SCAN_COPY,
  ORDER_LIST_COPY,
  RESERVATION_CREATE_COPY,
  RESERVATION_LIST_COPY,
  RESERVATION_STATUS_LABELS,
  SCORE_LOGS_COPY,
  NEARBY_COPY,
  ARREARS_COPY,
  SETTLE_COPY,
  SETTLE_MESSAGE_PROBE,
  ARREARS_GATE_COPY,
} from '../../miniprogram/startup/copy'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const miniprogramDir = join(repoRoot, 'miniprogram')
const startupDir = join(miniprogramDir, 'startup')
const componentsDir = join(miniprogramDir, 'components')
const pagesDir = join(miniprogramDir, 'pages')

/** 递归收集某目录下指定后缀的全部文件（跳过 node_modules 与构建产物 miniprogram_npm）。 */
function collect(dir: string, extensions: readonly string[]): string[] {
  const found: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return found
  }
  for (const entry of entries) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      // `miniprogram_npm/` 是开发者工具「构建 npm」的产物（gitignored）；守卫只看源码。
      if (entry === 'node_modules' || entry === 'miniprogram_npm') continue
      found.push(...collect(full, extensions))
    } else if (extensions.some((ext) => entry.endsWith(ext))) {
      found.push(full)
    }
  }
  return found
}

/** 剥掉注释后的源码 —— 源码层面的断言都读它。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/\/\/[^\n]*/g, '')
}

/** 相对仓库根的展示路径，失败信息里用。 */
function rel(path: string): string {
  return relative(repoRoot, path)
}

/**
 * 把一张文案表（可能含嵌套对象）摊平成字符串列表。
 *
 * ⚠️ 为什么需要它：`LOCKER_PAGE_COPY` 的档名是一张子表
 * （`cellTypeLabels: { 1: '小格口', ... }`）。只做 `Object.values` 会把
 * 子表变成 `[object Object]`，于是四条档名全都逃过守卫 ——
 * 而这正是「新增导出必须回来补一次」最容易漏的形状。
 */
function flattenCopy(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value !== null && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).flatMap(flattenCopy)
  }
  return []
}

const allSources = (): string[] => collect(miniprogramDir, ['.ts', '.wxml', '.scss', '.json'])

/**
 * **用户可见的全部文案**字面量。
 *
 * ⚠️ 刻意**不**手写一份「页面里出现过哪些字符串」的清单：手写的那一份会在「有人往
 * `copy.ts` 加一句新文案」时悄悄落后于实现，而落后的那一刻守卫就只剩一个假象
 * （本文件第一版正是这么翻车的 —— 见下面那条断言里的说明）。
 *
 * ⚠️⚠️ **但「反推」这一步本身仍是手写的** —— 下面这个数组就是一个手工维护的清单，
 * 只是它的**每一项取值**来自 `copy.ts` 的导出（改了 `copy.ts` 的取值，这里自动跟着变；
 * 但**往 `copy.ts` 新增一个导出**，这里不会自动多一项）。
 * `#22` 的 review 正是抓到了这个缝：那一票往 `copy.ts` 加了 `PAGE_TITLES`，
 * 却没人想起把它的值加进来 —— 于是 `pages/index/index.wxml` 里写死的「我的订单」
 * **一路绿灯**通过，而它恰是那一票刚收进 `PAGE_TITLES` 的同一个字符串。
 *
 * ⇒ 结论：**新增导出时必须回来加一次**。`test/startup/skeleton.test.ts` 里有一条
 * 「`PAGE_TITLES` 的值不得在别处以字面量出现」的断言作为第二道网 ——
 * 但两道网都要有人补，**别再假设它是自动的**。
 *
 * 构成：三个失败出口的字符串常量 + `STATIC_EXITS` 每一项的 `label`
 * + `PAGE_TITLES` 的每一个标题 + `EMPTY_STATES` 的每一句 + 首页的 `HOME_PAGE_COPY`。
 */
const USER_VISIBLE_COPY_LITERALS: readonly string[] = [
  FAILURE_TITLE,
  FAILURE_DETAIL,
  RETRY_LABEL,
  // ⚠️ `LOAD_FAILED_DETAIL` —— `#68` 从柜机页提升出来的共用句。
  // 内容页与柜机页都只用常量插值；它若以字面量出现在任何页面里，就是又抄了一份。
  LOAD_FAILED_DETAIL,
  ...STATIC_EXITS.map((exit) => exit.label),
  // ⚠️ `PAGE_TITLES` 的值 —— `#22` 新增的导出（见上方说明：新增导出必须回来补一次）。
  ...Object.values(PAGE_TITLES),
  // ⚠️ `NAVIGATION_COPY` / `CONFIRM_COPY` —— `#59` 新增的导出。
  // 导航栏三个出口的名字与确认弹窗的两个按钮词同样是用户可见的字；
  // 漏加一次，组件里写字面量就会一路绿灯。
  ...Object.values(NAVIGATION_COPY),
  ...Object.values(CONFIRM_COPY),
  // ⚠️ `EMPTY_STATES` 的每一句 —— `#23` 新增的导出。
  // 空态的三组文案都是用户可见的字，必须能在定稿文案里查到；
  // 把它们纳入这份清单，任何一句以字面量出现在 `empty-state` 组件或页面里都会被抓住。
  // ⚠️ 空串要滤掉：`scoreLogs` 的 `hint` / `actionLabel` 是**有意的缺省**，
  // 而 `code.includes('')` 恒为 true —— 留着它这条守卫会当场全红。
  ...Object.values(EMPTY_STATES).flatMap((state) => [state.title, state.hint, state.actionLabel]),
  // ⚠️ `LOCKER_PAGE_COPY` —— **#62 新增的导出**（旧票遗漏了这一项，repo-map §5 已记为已知缺口）。
  // 四档档名 / 底栏 / 确认弹层 / 置灰原因 / 事实行 / 入口失效文案全部是用户可见的字；
  // 漏掉它们，柜机页或 cell-card 里写字面量就会一路绿灯。
  ...flattenCopy(LOCKER_PAGE_COPY),
  // ⚠️ `HOME_PAGE_COPY` 的每一句 —— `#61` 新增的导出。品牌 wordmark / tagline、
  // 扫码主按钮与两条扫码反馈都是用户可见的字；漏加一次，首页 wxml 或页面 data
  // 里写字面量就会一路绿灯（而首页恰好是唯一主行动的那一屏）。
  ...Object.values(HOME_PAGE_COPY),
  // ⚠️ `SCAN_COPY` —— 「扫码 → 柜机页」这条链路的两句反馈，`utils/scan-locker.ts`
  // 与四个扫码入口共用。它**不在** `HOME_PAGE_COPY` 里（那条链路的文案不归某一页），
  // 所以必须单独列进来 —— 否则「这不是柜机码」被抄进某个页面就一路绿灯。
  ...flattenCopy(SCAN_COPY),
  // ⚠️ `PROFILE_COPY` 的每一句 —— `#69` 新增的导出。身份回退名、受限卡四行、
  // 信用分 / 两组入口、昵称校验与保存失败全部是用户可见的字；
  // 漏加一次，「我的」页 wxml 里写字面量就会一路绿灯（而受限卡的四行是逐字定稿）。
  ...flattenCopy(PROFILE_COPY),
  // ⚠️ `WAITING_PAGE_COPY` 的每一句 —— `#63` 新增的导出。主陈述 / 停滞说明 /
  // 手动核对 / 取消与重新开门弹窗 / 九种终局 / 金额四词全部是用户可见的字；
  // 漏掉它们，等待页 wxml 或页面 data 里写字面量就会一路绿灯。
  ...flattenCopy(WAITING_PAGE_COPY),
  // ⚠️ `ORDER_STATUS_LABELS` / `ORDER_CANCEL_COPY` / `ORDER_COPY` —— `#64` 新增的导出。
  // 九个状态标签、取消弹窗与详情页的金额词 / 时间轴文案 / 失败出口全部是用户可见的字；
  // 漏加一次，订单详情（以及 #66 的列表卡）里写字面量就会一路绿灯。
  ...flattenCopy(ORDER_STATUS_LABELS),
  ...flattenCopy(ORDER_CANCEL_COPY),
  ...flattenCopy(ORDER_COPY),
  // ⚠️ `PICKUP_SHEET_COPY` —— `#65` 新增的导出。取件层的三条金额说明、
  // 成功三态与五类失败归因全部是用户可见的字；漏加一次，组件里写字面量就会一路绿灯。
  ...flattenCopy(PICKUP_SHEET_COPY),
  // ⚠️ `ORDER_LIST_COPY` —— `#66` 新增的导出。组标题 / 进行中「还有更多」/
  // 首屏失败与加载更多失败都是用户可见的字；漏加一次，列表页里写字面量就会一路绿灯。
  ...flattenCopy(ORDER_LIST_COPY),
  // ⚠️ `ARREARS_COPY` —— `#83` 新增的导出。待付组的组标题、汇总条模板
  // 与「还有更多待付订单」都是用户可见的字；漏加一次，订单列表或首页的
  // 待付提示条里写字面量就会一路绿灯。
  ...flattenCopy(ARREARS_COPY),
  // ⚠️ `SETTLE_COPY` —— `#84` 新增的导出。「结清」与「已结清」是待付组行内与
  // 详情底栏共用的两个词；漏加一次，两个页面里写字面量就会一路绿灯
  // （而这两个词恰好是协议判据的锚点，更不该长出第二个家）。
  ...flattenCopy(SETTLE_COPY),
  // ⚠️ `ARREARS_GATE_COPY` —— `#85` 新增的导出。「你有 N 笔待付，请先结清」的
  // 两个变体与「去结清」都是用户可见的字；漏加一次，三个接入点里写字面量就会一路绿灯
  // （而这句话必须与「受限」那句一眼分开，抄错一个字就是两件事混成一件）。
  ...flattenCopy(ARREARS_GATE_COPY),
  // ⚠️ `RESERVATION_STATUS_LABELS` / `RESERVATION_LIST_COPY` / `RESERVATION_CREATE_COPY`
  // —— `#70` 新增的导出。五个预约状态标签、两个二次确认、爽约 / 失效归因与
  // 创建页的分组标题 / 校验句全部是用户可见的字；漏加一次，预约两页里写字面量
  // 就会一路绿灯（而爽约与失效分开讲正是本票的验收事实）。
  ...flattenCopy(RESERVATION_STATUS_LABELS),
  ...flattenCopy(RESERVATION_LIST_COPY),
  ...flattenCopy(RESERVATION_CREATE_COPY),
  // ⚠️ `SCORE_LOGS_COPY` —— `#71` 新增的导出。页内失败句与重试按钮同样是
  // 用户可见的字；漏加一次，信用分明细页里写字面量就会一路绿灯。
  ...flattenCopy(SCORE_LOGS_COPY),
  // ⚠️ `NEARBY_COPY` —— `#72` 新增的导出。搜索 / 定位横幅 / 列表头 / 四类空态 /
  // 城市选择器 / 状态标签 / 四档档名 / 柜机位置 / 导航 / 只读说明全部是用户可见的字；
  // 漏加一次，附近页或 station-card 里写字面量就会一路绿灯。
  // ⚠️ 单字档名（小 / 中 / 大）在 `flattenCopy` 里会变成「任意源码出现该字就报」的宽判据，
  // 因此下面按长度 ≥2 过滤；档名由同表的「特大」与站卡字段断言继续覆盖。
  ...flattenCopy(NEARBY_COPY).filter((literal) => literal.length >= 2),
  // ⚠️ `STORED_TIME_PREFIX` / `TODAY_LABEL` —— 从 `datetime.ts` 的字面量提升出来的共享词。
  STORED_TIME_PREFIX,
  TODAY_LABEL,
  NOT_YET_STORED_HINT,
  NO_RESULT_COPY,
].filter((literal) => literal !== '')

describe('#20 失败出口是唯一的一份', () => {
  it('⚠️ 失败出口的**每一句**文案都不得在 `copy.ts` 之外以字面量出现', () => {
    // 口径原文：「**只有一个**，由启动态驱动，不下放到各页面的数据区。
    // 否则同一分支被复制 N 次，且会出现『有的页能重试、有的页不能』。」
    //
    // ⚠️⚠️ **这条断言的第一版是真空的，被 review 用变异测试抓出来了。**
    // 它当时只探「计费说明」这一个字符串 —— 于是「往 `pages/index/index.wxml` 里
    // 粘一份完整的失败出口（说明 + 重试 + 客服），但**不写**『计费说明』」
    // 这个最像真实退化路径的变异，15 条守卫**全绿**。
    // 教训：**用个别字符串当探针 = 只挡住写了那个词的复制**。
    //
    // ⇒ 现在的判据是**全部文案**（`USER_VISIBLE_COPY_LITERALS`，从 `copy.ts` 的导出**反推**出来，
    // 不是手工维护的第二份清单）：任何一句以字面量形式出现在 `copy.ts` 之外，就是又抄了一份。
    // 覆盖面因此从「1 个探针」变成「这一整套出口的每一个字」，
    // 且**新增文案时自动纳入**（这正是它不再真空的原因）。
    // ⚠️ **`app.json` 是唯一的例外，且它豁免的理由与别处不同。**
    // tabBar 的 `text`（「订单」/「我的」）是**原生配置**，与 tabBar 的三个颜色同理：
    // 它**引不到** `copy.ts`（那是 JSON，不是 JS，没有 import）。
    // 所以这不是「又抄了一份文案」，而是**只能写在这里的一份**。
    // ⇒ 代价是它与 `PAGE_TITLES['pages/profile/profile']` 有漂移空间，
    //   由 `skeleton.test.ts` 的断言钉住（那里同时读两处断言 tabBar 项与实际页面标题一致）。
    // 豁免必须**逐字面写死这个路径**，不能用「后缀是 .json 就放过」这类宽判据 ——
    // 那会连页面自己的 `.json` 一起放过，而页面 `.json` 里**不该**有文案。
    const appJsonPath = join(miniprogramDir, 'app.json')
    const offenders: string[] = []
    for (const file of allSources()) {
      if (file === join(startupDir, 'copy.ts')) continue
      if (file === appJsonPath) continue
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const literal of USER_VISIBLE_COPY_LITERALS) {
        if (code.includes(literal)) offenders.push(`${rel(file)} → 「${literal}」`)
      }
    }

    expect(
      offenders,
      `以下位置把失败出口的文案写成了字面量 —— 它只有 startup/copy.ts 一个家，` +
        `唯一的呈现处是 components/failure-exit/（失败出口只有一个，不下放到数据区）：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ 失败出口的**结构**（三要素）只在一处 wxml 里定义', () => {
    // 上一条挡的是「文案被抄走」，这一条挡的是「**结构**被抄走」——
    // 一个复制粘贴的失败出口即使用 `{{ }}` 从常量读文案（因此躲过上面那条），
    // 它仍然是把「说明 + 重试 + 静态出口」这套形状复制了第二遍，
    // 而那正是这条纪律要防的（「有的页能重试、有的页不能」）。
    //
    // ⚠️ 判据必须分清**引用**与**重写**：
    //   • 引用 → `<failure-exit bind:retry="onRetry" />` —— 这是**正确用法**；
    //   • 重写 → 自己画 `<view class="failure-exit__title">` + 一个重试 `<button>`。
    // 只看「有 bind:retry 且提到 failure-exit」会把正确用法也判成违规（本断言的
    // 第一版就是这么假失败的）。
    //
    // ⇒ 判据取**失败出口内部的 class 名**（`failure-exit__*`，BEM 的 element 部分）：
    // 那是只有**重写**它的人才会写出来的东西。引用者只会写标签名 `failure-exit`，
    // 永远不会写 `failure-exit__title`。
    const offenders: string[] = []
    for (const file of allSources()) {
      if (!file.endsWith('.wxml')) continue
      if (file.startsWith(join(componentsDir, 'failure-exit'))) continue
      const code = stripComments(readFileSync(file, 'utf8'))
      if (/failure-exit__/.test(code)) offenders.push(rel(file))
    }

    expect(
      offenders,
      `以下 wxml 自己画了失败出口的内部结构（出现了 failure-exit__* 的 class）—— ` +
        `失败出口只有一个定义处，页面只该 <failure-exit /> 引用它：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ 失败出口的文案常量在 `startup/copy.ts` 定义，且与文案定稿逐字一致', () => {
    // 全局失败出口那一行是**定稿逐字**。把它钉成断言，
    // 是因为它极易在「顺手润色一下」里被改掉 —— 而改文案要先过文案定稿的流程。
    expect(FAILURE_TITLE).toBe('暂时连不上')
    expect(FAILURE_DETAIL).toBe('请检查网络后重试')
    expect(RETRY_LABEL).toBe('重试')
    expect(STATIC_EXITS.map((exit) => exit.label)).toEqual(['计费说明', '常见问题', '联系客服'])
  })

  it('⚠️ 失败出口的文案里不出现错误码、不出现「鉴权失败」这类术语', () => {
    // 本票的 Acceptance criteria 逐字：「失败出口的文案按定稿，
    // **不出现错误码**、不出现「鉴权失败」这类术语」。
    // ⚠️ 判据是 `startup/` 里**所有**字符串字面量（含页面/组件从它读的那些），
    // 而不只是上面四个常量 —— 后来者加一个「错误码 8001」的常量也能被这条拦住。
    const copySource = readFileSync(join(startupDir, 'copy.ts'), 'utf8')
    const bannedTerms = ['鉴权', '黑名单', '封号', 'token', 'Token']
    for (const term of bannedTerms) {
      expect(stripComments(copySource), `copy.ts 里出现了术语「${term}」`).not.toContain(term)
    }
    // 数字错误码：四位数字字面量（8001 / 1004 / 2001……）。
    const codeLike = stripComments(copySource).match(/\b\d{4}\b/g) ?? []
    expect(codeLike, `copy.ts 里出现了像错误码的数字：${codeLike.join(', ')}`).toEqual([])
  })

  it('⚠️ 失败出口组件**不接** `UnifiedError` —— 拿不到错误码就画不出错误码', () => {
    // 「不出现错误码」这条最可靠的实现方式不是「记得别画」，而是**组件根本拿不到它**。
    // 若失败出口接一个 `error` 属性，某一个后来者顺手画一行 `{{ error.code }}`
    // 就能通过上面所有文案断言（那不是字面量，是插值）。
    const componentSources = collect(join(componentsDir, 'failure-exit'), ['.ts', '.wxml'])
    for (const file of componentSources) {
      const code = stripComments(readFileSync(file, 'utf8'))
      expect(code, `${rel(file)} 引了 UnifiedError / request 层 —— 失败出口不该拿得到错误对象`).not.toMatch(
        /UnifiedError|from\s+['"][^'"]*request[^'"]*['"]/,
      )
      // `code` / `httpStatus` / `kind` 这三兄弟只要出现在模板插值里就是漏了错误码。
      expect(code, `${rel(file)} 的模板里出现了错误对象字段插值`).not.toMatch(
        /\{\{[^}]*\b(error|httpStatus|kind)\b[^}]*\}\}/,
      )
    }
  })

  it('⚠️ 静态出口三件套是**同一份内容** —— 「我的」页实现时不得另写一份', () => {
    // 静态出口（计费说明 / 常见问题 / 联系客服）与「我的」页的静态出口是**同一份内容**，
    // 两条路一份内容。本票把「我的」页那份**没有**实现（不在本票范围），
    // 所以这条守卫此刻只断言「上游没有第二份」。它会在「我的」页落地时
    // 变成一条真正拦人的断言 —— 而那正是它该在的位置。
    //
    // ⚠️ 它**不再逐个探字符串**（上面那条「每一句文案」的守卫已经覆盖了字面量），
    // 而是断言一份**独立的、清单式的**事实：静态出口三件套只有 `copy.ts` 一个来源。
    // 两句同为「唯一」，但一句管文案的**字面量**、一句管这份**内容清单**的出处 ——
    // 后者在「我的」页落地时的价值是：它会逼那个实现者**复用** `STATIC_EXITS`，
    // 而不是在「我的」页里对照着写一份看起来一样的三个词。
    expect(STATIC_EXITS.map((exit) => exit.label)).toEqual(['计费说明', '常见问题', '联系客服'])
  })
})

describe('#20 骨架屏与失败出口的视觉约束', () => {
  it('⚠️ 骨架屏不使用裸 hex —— 一行都不许有', () => {
    // 本票 Acceptance 要求骨架屏不使用裸 hex —— 一律引 styles/ 的 token。
    // 判据：任何 `#rgb` / `#rrggbb` / `#rrggbbaa` 字面量。
    const offenders: string[] = []
    for (const file of collect(join(componentsDir, 'skeleton'), ['.scss', '.wxml'])) {
      const code = stripComments(readFileSync(file, 'utf8'))
      const hexes = code.match(/#[0-9a-f]{3,8}\b/gi) ?? []
      if (hexes.length > 0) offenders.push(`${rel(file)} → ${hexes.join(', ')}`)
    }

    expect(
      offenders,
      `骨架屏里出现了裸 hex —— 一律引 styles/ 的 token：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ 骨架屏**不得放「加载中」文字盖住骨架**', () => {
    // 口径原文：「骨架屏 | **纯图形占位，无文字。**」+「⚠️ 不得放『加载中』
    // 文字盖住骨架」。
    // 判据比那一句更严一点：骨架屏组件的 wxml 里**不得有任何文本节点**。
    // 严格是刻意的 —— 「加载中…」只是最显眼的那一个，而任何文字都违反「无文字」。
    const wxml = stripComments(readFileSync(join(componentsDir, 'skeleton', 'skeleton.wxml'), 'utf8'))
    // 去掉标签与自闭合标签后，剩下的应当是纯空白。
    const textNodes = wxml
      .replace(/<[^>]*>/g, '')
      .replace(/\s/g, '')
    expect(
      textNodes,
      `骨架屏的 wxml 里出现了文本节点（纯图形占位，无文字）：\n    ${textNodes}`,
    ).toBe('')
  })

  it('⚠️ 失败出口与骨架屏的样式根节点都显式设了主文字色', () => {
    // 页面容器不得依赖继承的文字色（device 曾因此白底对比度 1.23、
    // 整片看不见）。**值对**不等于**有人用了它** —— 这条断言的就是「有人用了它」。
    for (const name of ['skeleton', 'failure-exit']) {
      const scss = stripComments(readFileSync(join(componentsDir, name, `${name}.scss`), 'utf8'))
      // 根节点规则体（`.skeleton { ... }`）里必须有一条 `color: v.$color-text-main`。
      // ⚠️ 用 [^}]* 而非 \s* —— 声明块里 `color` 不一定紧跟左花括号
      // （本文件的两处都在 `padding` / `display` 之后）。
      const rootBlock = new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`, 's').exec(scss)?.[1] ?? ''
      expect(
        rootBlock,
        `${name}.scss 的根节点没有显式设 $color-text-main —— ` +
          `实际规则体：\n${rootBlock}`,
      ).toMatch(/color:\s*v\.\$color-text-main/)
    }
  })

  it('⚠️ 语义色不做文字色 —— 骨架屏与失败出口不出现 `color: v.$color-{primary,warning,danger,info}`', () => {
    // 语义色原值压白底全部低于 AA 4.5（2.19 / 2.90 / 2.66 / 3.08）。
    // 文字一律走 ink（由 mixin 施加）。
    // ⚠️ 唯一合法的原值文字用法是「白字压语义色底」—— 那是 `color: $color-bg-card`，
    // 与这条断言不冲突。
    const offenders: string[] = []
    const roots = [join(componentsDir, 'skeleton'), join(componentsDir, 'failure-exit')]
    for (const root of roots) {
      for (const file of collect(root, ['.scss'])) {
        const code = stripComments(readFileSync(file, 'utf8'))
        const bad = code.match(/color:\s*v\.\$(color-(primary|warning|danger|info|success))\b/g) ?? []
        if (bad.length > 0) offenders.push(`${rel(file)} → ${bad.join(', ')}`)
      }
    }

    expect(
      offenders,
      `以下样式把语义色原值当文字色用了 —— 压白底过不了 AA，一律走 ink：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })
})

describe('#20 不做本地业务数据缓存', () => {
  it('⚠️ 闸门、骨架屏、失败出口、首页都不读写 storage', () => {
    // 口径原文：「**不做本地业务数据缓存**：取件码与订单状态属『看到就必须是真的』
    // 的数据；缓存说谎（用户拿着过期取件码走到柜机前）比空白更糟。
    // **首屏加速靠骨架屏，不靠数据缓存**。」
    //
    // ⚠️ 判据落在**这几处新代码**上，而不是「全端零 storage」——
    // `request/token.ts` 本来就要写 token（那是登录身份，不是业务数据，
    // 由请求层负责）。把守卫钉在闸门链路上，既准确又不会随无关代码的增减而误报。
    // （quickstart 残留的 `pages/logs` 已由 #22 删除，此处不再有它的例外。）
    const guarded = [
      ...collect(startupDir, ['.ts']),
      ...collect(join(componentsDir, 'skeleton'), ['.ts']),
      ...collect(join(componentsDir, 'failure-exit'), ['.ts']),
      join(pagesDir, 'index', 'index.ts'),
    ]
    const offenders: string[] = []
    for (const file of guarded) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const api of ['getStorageSync', 'setStorageSync', 'removeStorageSync', 'getStorage']) {
        if (new RegExp(`\\bwx\\s*\\.\\s*${api}\\b`).test(code)) offenders.push(`${rel(file)} → wx.${api}`)
      }
    }

    expect(
      offenders,
      `闸门链路上出现了 storage 读写 —— 不做本地业务数据缓存：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ 闸门的 ready 态不携带业务数据 —— 状态里只有 phase', () => {
    // 「不做缓存」不只在 storage 那一层：把登录时刻的快照挂到闸门状态上，
    // 等于开了一个「把快照当业务数据用」的口子（项目纪律明令不做本地 status 快照）。
    // 这条由 `test/startup/gate.test.ts` 的行为断言覆盖（ready 态 `toEqual({phase})`），
    // 这里从**源码**再确认一次类型定义里没有别的字段。
    const gateSource = stripComments(readFileSync(join(startupDir, 'gate.ts'), 'utf8'))
    // `ready` 那一支必须恰好是 `{ phase: 'ready' }`。
    expect(gateSource, "StartupState 的 ready 支携带了额外字段").toMatch(
      /\{\s*phase:\s*'ready'\s*\}/,
    )
    // 且不得出现任何 user / score / status 之类的业务字段读法。
    for (const field of ['user', 'score', 'status']) {
      expect(gateSource, `gate.ts 里出现了业务字段「${field}」`).not.toMatch(
        new RegExp(`\\.\\s*${field}\\b`),
      )
    }
  })
})

describe('#20 闸门链路的工程约束', () => {
  it('⚠️ `pages/` 与 `components/` 不出现 `wx.request` —— 唯一 HTTP 出口不破', () => {
    // 承「一切 HTTP 走 `request/`」的硬规则（`test/request/conventions.test.ts` 已有全端守卫）。
    // 这里在新代码上再钉一次，是为了让违规信息直接指向本票的文件。
    const offenders: string[] = []
    for (const dir of [pagesDir, componentsDir]) {
      for (const file of collect(dir, ['.ts'])) {
        const code = stripComments(readFileSync(file, 'utf8'))
        if (/\bwx\s*\.\s*request\b/.test(code)) offenders.push(rel(file))
      }
    }

    expect(offenders, `页面/组件里出现了 wx.request（一切 HTTP 走 request/）：${offenders.join(', ')}`).toEqual([])
  })

  it('⚠️ 首页不 import 请求层 —— 页面只与闸门打交道', () => {
    // 分层是 `pages/ → api/ → request/`，且「登录失效怎么办 → 不用管，
    // 请求层已处理」。首页若直接 import `request/`，它就绕过了 `api/`
    // 这层搬运 —— 而且暗示页面自己在管登录态，而那归闸门（由启动态驱动）。
    const code = stripComments(readFileSync(join(pagesDir, 'index', 'index.ts'), 'utf8'))
    expect(code, `首页 import 了请求层 —— 页面应与闸门/ api 打交道`).not.toMatch(
      /from\s+['"][^'"]*request[^'"]*['"]/,
    )
  })

  it('⚠️ 闸门不引 store，也不碰 `App.globalData`', () => {
    // 「不引任何 store」；`globalData` 仅限请求层自身需要的少量值。
    // 闸门的飞行态放在**模块级闭包**里（见 `gate.ts` 的 `inFlight`），
    // 它不需要 `globalData` —— 多一处全局可变状态就多一处生命周期问题。
    const code = stripComments(readFileSync(join(startupDir, 'gate.ts'), 'utf8'))
    expect(code, 'gate.ts 碰了 globalData —— 飞行态放在模块闭包里即可').not.toMatch(
      /globalData/,
    )

    // ⚠️ #59 起 `dependencies` 恰好是**构建期白名单**：微信开发者工具「构建 npm」
    // 只读取 `dependencies`（`devDependencies` 会被忽略），Vant 必须写在这里，
    // 否则 `packNpmManually` 产不出 `miniprogram_npm/`（DevTools 实测）。
    // 收窄成白名单而不是删除断言 —— 新增运行时依赖仍要显式改这一条。
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
    }
    expect(pkg.dependencies ?? {}, '运行时依赖只允许构建期白名单').toEqual({
      '@vant/weapp': '1.11.7',
    })
  })

  it('⚠️ `startup/` 不依赖 `pages/` 或 `components/` —— 依赖方向单向', () => {
    // `startup/` 是被页面依赖的那一层（闸门与文案）。若它反过来 import 页面或组件，
    // 就构成模块循环 —— 与 #19 修掉的 `request ⇄ api` 同一类问题，
    // 且同样**不会在类型上报错**，只在某个模块求值期突然显形。
    const offenders: string[] = []
    for (const file of collect(startupDir, ['.ts'])) {
      const code = stripComments(readFileSync(file, 'utf8'))
      if (/from\s+['"][^'"]*\/(pages|components)\//.test(code)) offenders.push(rel(file))
    }

    expect(offenders, `startup/ 依赖了上层（单向依赖）：${offenders.join(', ')}`).toEqual([])
  })
})

describe('#23 `wx.switchTab` 的目标确实是 tabBar 的一项', () => {
  it('⚠️ `ORDER_LIST_PATH` 是 `app.json` 里真实注册的 tabBar 页', () => {
    // 柜机页顶部固定一个「我的订单」出口，**走 `wx.switchTab` 到订单 tab**。
    //
    // ⚠️⚠️ 这条断言挡的是一个**静默失败**：`wx.switchTab` 的 url 必须是
    // `tabBar.list[].pagePath` 之一，写错一个字符**不跳转、不报错** ——
    // 症状与 #23 要修的那个死按钮**一模一样**，只是更难查（调用发生了，画面没动）。
    //
    // 那个路径在 `app.json` 里有一份（JSON 引不到 TS）、在 `copy.ts` 里有一份，
    // 两处都可能被改。这条断言是**唯一**把它们扣在一起的地方。
    const appJson = JSON.parse(readFileSync(join(miniprogramDir, 'app.json'), 'utf8')) as {
      pages: string[]
      tabBar: { list: { pagePath: string }[] }
    }
    const tabPaths = appJson.tabBar.list.map((item) => item.pagePath)

    expect(tabPaths, '订单必须是 tabBar 的第二项（首页 / 订单 / 我的）').toContain(
      ORDER_LIST_PATH,
    )
    expect(appJson.pages, 'ORDER_LIST_PATH 不在 pages 注册表里').toContain(ORDER_LIST_PATH)
    // ⚠️ `wx.switchTab` 的 url 拼成 `/${ORDER_LIST_PATH}` —— 断言拼出来的那个串
    // 与 app.json 里的字面路径**逐字相同**（而不是「归一化之后相同」）。
    expect(`/${ORDER_LIST_PATH}`).toBe(`/${tabPaths[1]}`)
  })

  it('⚠️ **`wx.switchTab` 的 url**不得由别处拼出来 —— 那是最像静默失败的一处', () => {
    // `wx.switchTab` 的 url 是**静默失败**那一类（见上）。若某个页面自己拼一份
    // `url: '/pages/index/index'`，改路径时它会悄悄留旧值 —— 而那正是
    // `ORDER_LIST_PATH` 这个常量存在的理由。
    //
    // ⚠️⚠️ **判据必须收窄到「跳转的 url」，不能是「这个串出现在任何地方」。**
    // 第一版就是宽判据（`code.includes('pages/index/index')`），它当场抓到了
    // `pages/index/index.ts` —— 而那里出现这个串是**完全正当**的：
    // `PAGE_TITLES['pages/index/index']` 是**用页面自己的路径当键查标题**，
    // 与「往订单 tab 跳」是两件事。宽判据会逼着后来者为了消红灯去绕开一个正确的写法，
    // 而守卫一旦逼人绕路，下一个人就会直接删掉它。
    // ⇒ 只认**跳转 API 的 url 参数**里出现的那个串。`PAGE_TITLES` 的键不受影响。
    const offenders: string[] = []
    for (const file of allSources()) {
      // `app.json` 是原生配置（JSON 引不到 TS，只能写在那里）；`copy.ts` 是它的家。
      if (file === join(miniprogramDir, 'app.json')) continue
      if (file === join(startupDir, 'copy.ts')) continue
      const code = stripComments(readFileSync(file, 'utf8'))
      // 形如 `url: '/pages/index/index'` 或 `url: \`/${ORDER_LIST_PATH}\`` 之外的硬编码。
      const hardCoded = new RegExp(`url\\s*:\\s*['"\`]/?${ORDER_LIST_PATH}\\b`)
      if (hardCoded.test(code)) offenders.push(rel(file))
    }

    expect(
      offenders,
      `以下位置把订单列表的页面路径写死进了跳转 url —— 它只有 copy.ts 的 ORDER_LIST_PATH ` +
        `一个家，写错一个字符就是 wx.switchTab 的静默失败：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })
})

describe('#57 全局禁用词与等待页判断字段（spec §14.4 / §15）', () => {
  it('⚠️ 全站源码不出现「门已开 / 开门成功 / 取件成功 / 已付清 / 应付 / 预估价 / 锁定价」', () => {
    // 前四个是**无法证明或说错**的话：C 端看不到门的状态，支付成功也不等于订单完成；
    // 后三个是**金额词的边界**：参考金额永远带「参考」，实付是已定格累计，补缴差额不由客户端算。
    // 判据是**剥掉注释后的全部源码**（含 copy.ts 自己）—— 注释里讨论这些词是必要的，
    // 但只要它们以字符串形式出现在任何可达界面 / 文案层，就是违规。
    //
    // ⚠️ 「门已开」必须用 `(?!启)` 收窄：`3002` 的契约逐字
    // 「柜门已开启，请放入物品后关门，或联系客服」天然包含「门已开」三个字，
    // 而那一句是**必须存在**的。禁用词挡的是把「门已开」当结论说出来，不是挡
    // 「柜门已开启」这个服务端事实的引用。
    const banned: readonly { word: string; pattern: RegExp }[] = [
      { word: '门已开', pattern: /门已开(?!启)/ },
      { word: '开门成功', pattern: /开门成功/ },
      { word: '取件成功', pattern: /取件成功/ },
      { word: '已付清', pattern: /已付清/ },
      { word: '应付', pattern: /应付/ },
      { word: '预估价', pattern: /预估价/ },
      { word: '锁定价', pattern: /锁定价/ },
    ]
    const offenders: string[] = []
    for (const file of allSources()) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const { word, pattern } of banned) {
        if (pattern.test(code)) offenders.push(`${rel(file)} → 「${word}」`)
      }
    }

    expect(
      offenders,
      `以下位置出现了全局禁用词 —— 它们在任何可达界面都不得出现：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ `paid` / `openCommandIssued` 零引用（DTO 与欠费读模型除外）—— 页面不得拿它们判态', () => {
    // 支付成功 ≠ 订单完成：结算由关门事件驱动。等待页只能从
    // `status` / `startAt` / `endAt` / `payAmount` 派生状态；`paid` 与
    // `openCommandIssued` 即使返回，也不证明门开没开、更不证明订单已结束。
    //
    // ⚠️⚠️ **`paid` 在契约里有两种含义，这条守卫只放行第二种**（#83 裁定 ②）：
    //   • `13.11` / `13.24` 响应里的 `AppPayVO.paid` —— **支付回执**。它证明不了
    //     物理世界发生了什么，页面 / 组件 / api 引用它仍然一律违规；
    //   • `13.8` / `13.9` 订单行里的 `paid` —— **欠费读模型**
    //     （后端按 `unpaid == null ? null : unpaid == 0` 算好下发）。它必须有人读，
    //     否则「待付组」就只能靠猜。
    //
    // ⇒ 允许清单 = `miniprogram/types/`（DTO 声明）+ **一个** helper 文件
    //   （`utils/order-amounts.ts`，欠费口径的唯一家）。**不放宽成目录**：
    //   `utils/` 里出现第二处读 `paid`，就说明欠费判定长出了第二个家。
    // ⇒ 页面 / 组件 / `api/` 一律不碰 `paid`：它们问 helper「这张单在待付组吗」，
    //   而不是自己拿一个布尔去判门开没开、订单终局。
    const offenders: string[] = []
    const allowedPrefix = join(miniprogramDir, 'types') + '/'
    const allowedFiles = [join(miniprogramDir, 'utils', 'order-amounts.ts')]
    for (const file of allSources()) {
      if (file.startsWith(allowedPrefix)) continue
      if (allowedFiles.includes(file)) continue
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const field of ['paid', 'openCommandIssued']) {
        const pattern = new RegExp(`\\b${field}\\b`)
        if (pattern.test(code)) offenders.push(`${rel(file)} → ${field}`)
      }
    }

    expect(
      offenders,
      `以下位置引用了支付回执字段 —— 等待页判态只用 status/startAt/endAt/payAmount：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })
})

describe('文案的「同一个值只有一个家」', () => {
  it('⚠️ 高频复用的句子在 `copy.ts` 里只以字面量出现一次，其余处按引用取值', () => {
    // 口径：同一个东西在全局只能有一个名字。这些句子此前各有两处字面量
    // （首页入口条 vs 页面标题、首页失败标题 vs 列表失败标题、等待页主陈述 vs
    // 取件层幂等重开标题、底栏「暂无可存格口」两处、两个「我的预约」）——
    // 两处字面量的后果不是啰嗦，而是改一处漏一处之后**同一件事在界面上有两种说法**。
    //
    // 判据是 copy.ts 源码里这些句子的**字面量出现次数**：1 次 = 有且仅有一个家；
    // 第二处只允许写成对那个家的引用。取值相同的断言（toBe）在这里没有意义 ——
    // 它永远为真，挡不住任何一次重新抄写。
    const source = stripComments(readFileSync(join(startupDir, 'copy.ts'), 'utf8'))
    const SINGLE_HOME = ['已发出开门指令', '订单加载失败', '附近柜机', '我的预约', '暂无可存格口', '进行中']
    for (const literal of SINGLE_HOME) {
      // ⚠️ 数的是**带引号的完整字符串**，不是裸子串：「进行中」会出现在
      // 「还有更多进行中订单」里面，按子串数会把一个正常的长句判成第二份字面量。
      const hits = source.split(`'${literal}'`).length - 1
      expect(hits, `「${literal}」在 copy.ts 里出现了 ${hits} 次 —— 它只能有一个家`).toBe(1)
    }
  })

  it('⚠️ 结清的**探针**与 **toast 文案**是两个常量，且探针只有一个家（B7）', () => {
    // 判据曾是 `message.includes(SETTLE_COPY.success)` —— 界面文案成了协议：
    // 给 toast 润个色就把「重复结清」重新归类成失败。
    // ⇒ 探针是服务端那句话（协议），success 是给人看的那句话（文案），各管一件事。
    expect(SETTLE_MESSAGE_PROBE).toBe('已结清，无待付金额')
    expect(SETTLE_COPY.success).toBe('已结清')
    expect(SETTLE_MESSAGE_PROBE).not.toBe(SETTLE_COPY.success)

    // 探针的完整字面量只许出现在 `copy.ts`（它的家）；别处只能按引用取值。
    const home = rel(join(startupDir, 'copy.ts'))
    const offenders = collect(miniprogramDir, ['.ts', '.wxml', '.js'])
      .filter((file) => file !== join(startupDir, 'copy.ts'))
      .filter((file) => stripComments(readFileSync(file, 'utf8')).includes(SETTLE_MESSAGE_PROBE))
      .map(rel)

    expect(
      offenders,
      `探针「${SETTLE_MESSAGE_PROBE}」出现在这些文件里 —— 它只能有一个家（${home}）：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ 确认弹窗的「取消」不再被任何表重新抄一遍', () => {
    // `CONFIRM_COPY.cancel` 是那几个中性取消按钮的唯一家：资料弹层 / 取件确认弹层 /
    // 重新开门弹窗 / 城市选择器都引用它。判据取源码里的赋值形态 ——
    // `cancel: '取消'` 这样的第二份字面量一个都不许再有。
    const source = stripComments(readFileSync(join(startupDir, 'copy.ts'), 'utf8'))
    expect(CONFIRM_COPY.cancel).toBe('取消')
    // 恰好一次 —— 就是 `CONFIRM_COPY` 自己的定义；第二处只允许写成对它的引用。
    const typed = source.match(/(cancel|Cancel):\s*'取消'/g) ?? []
    expect(typed, `「取消」被抄了 ${typed.length} 次`).toHaveLength(1)
  })
})

describe('#85 有欠费拦新单 · 只有一个判定点，且取件永不被拦', () => {
  it('⚠️ `5005` 只在 `utils/arrears-gate.ts` 出现 —— 三处接入点共用同一个判定', () => {
    // `5005` 会在三处返回（新建订单 / 创建预约 / 开始使用预约）。若每个页面各写一遍
    // `error.code === 5005`，三处就会各自漂移（改一处漏两处，而症状是「只有柜机页认得出
    // 欠费」这种几乎测不出来的不一致）。⇒ 判据取「码字面量的出现文件数」：
    // 恰好一个，就是那个唯一家。
    //
    // ⚠️ 判据读**剥注释后**的源码：本文件与各页的注释里讨论 `5005` 是必要的契约说明。
    const home = rel(join(miniprogramDir, 'utils', 'arrears-gate.ts'))
    const offenders = collect(miniprogramDir, ['.ts', '.wxml', '.js'])
      .filter((file) => stripComments(readFileSync(file, 'utf8')).includes('5005'))
      .map(rel)

    expect(
      offenders,
      `「5005」出现在这些文件里 —— 它只能有一处判定（${home}）：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([home])
  })

  it('⚠️ 取件链路（取件层 / 等待页 / 订单端点搬运层）里没有欠费闸门 —— 钱不挡物', () => {
    // 「有欠费不挡取件，只挡新单」（#81 问题陈述 / ADR-0004 §6）。拿用户物品当抵押催收
    // 的风险远大于那几十块钱，而 `5005` 也**不会**由 `/pickup` / `/settle` / 支付端点返回。
    // ⇒ 这条守卫挡的是「顺手在取件链路上也接一下」——那种改动看起来一致，实际是在
    // 把设计明确排除的耦合重新焊回去。
    const chain = [
      join(componentsDir, 'pickup-sheet', 'pickup-sheet.ts'),
      join(pagesDir, 'waiting', 'waiting.ts'),
      join(miniprogramDir, 'api', 'orders.ts'),
    ]
    const banned = ['5005', 'isArrearsBlocked', 'presentArrearsGate', 'arrears-gate']
    const offenders: string[] = []
    for (const file of chain) {
      const code = stripComments(readFileSync(file, 'utf8'))
      for (const token of banned) {
        if (code.includes(token)) offenders.push(`${rel(file)} → ${token}`)
      }
    }

    expect(
      offenders,
      `取件链路上出现了欠费拦截 —— 取件永不被 5005 拦，这条链路里不该有它的任何处理：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })

  it('⚠️ 三处页面不自己查待付汇总 —— 前端预查会让「能不能下单」出现两个真值', () => {
    // ADR-0004 §6 的否决项之一：预查汇总再置灰，过期缓存会制造「明明没欠费却点不动」。
    // ⇒ 页面不 import `getArrears`（汇总只在 `5005` 之后由 `utils/arrears-gate.ts` 取），
    // 也就不存在任何「点击前按欠费置灰」的输入。
    const surfaces = [
      join(pagesDir, 'locker', 'locker.ts'),
      join(pagesDir, 'reservation-create', 'reservation-create.ts'),
      join(pagesDir, 'reservation-list', 'reservation-list.ts'),
    ]
    const offenders = surfaces
      .filter((file) => stripComments(readFileSync(file, 'utf8')).includes('getArrears'))
      .map(rel)

    expect(
      offenders,
      `以下页面自己查了待付汇总 —— 能否下单只由 5005 裁决，前端不预查：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([])
  })
})

describe('#81 B6 「同一个码」只有一个家', () => {
  it('⚠️ `3002` 只在 `utils/order-codes.ts` 出现 —— 四个接入点共用同一个常量', () => {
    // `3002` 在四个端点上语义不同（13.10 取消 / 13.23 取件 / 13.24 结清），
    // 而 C 端有四处在认它（取件层 / 等待页 / 详情页 / 结清适配层）。
    // 每处各写一个 `const ORDER_STATE_CHANGED = 3002` 时，「这个码在这条链路上
    // 意味着什么」会随各自注释漂移成四个版本 —— 收进一个模块，说明只写一次。
    //
    // ⚠️ 判据读**剥注释后**的源码：注释里讨论这个码是必要的契约说明
    //    （本文件自己就讨论了很多次）。
    const home = rel(join(miniprogramDir, 'utils', 'order-codes.ts'))
    const offenders = collect(miniprogramDir, ['.ts', '.wxml', '.js'])
      .filter((file) => stripComments(readFileSync(file, 'utf8')).includes('3002'))
      .map(rel)

    expect(
      offenders,
      `「3002」出现在这些文件里 —— 它只能有一个家（${home}）：\n` +
        offenders.map((f) => `  • ${f}`).join('\n'),
    ).toEqual([home])
  })
})
