// **订单列表页** 的验收 —— ticket #66 / spec #57 §1 + §6 + §14，ticket #83 起三分组，
// ticket #84 起待付行可结清（一次一笔、不开门、成功后掉回已结束组）。
//
// 本文件只驱动页面级行为 seam：`Component()` 定义 + 生命周期 + `wx.request` 响应。
// 断言的是：用户看到哪三组、顺序与卡片变体；三类流分页怎么发请求、怎么去重；
// 空 / 骨架 / 首屏失败 / 刷新失败 / 加载更多失败是否互不混淆；以及卡片事件
// 最终把用户带到哪里（详情 / 等待页 / 共享取件层）。
//
// ⚠️ 组件内部（订单卡字段矩阵）由 `test/components/order-card.test.ts` 负责；
// 本文件只验「用了哪个变体、收到事件后去了哪里」。
// ⚠️ 页面**不画支付界面**：已存入 / 已超时只打开 `pickup-sheet`；`13.11` 归组件。

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { installWxStub, jsonResponse, networkFailure } from '../helpers/wx'
import { requestsTo, respondInOrder, sentRequests, urlsOf } from '../helpers/http'
import { BASE_URL } from '../../miniprogram/request/config'
import {
  ARREARS_COPY,
  EMPTY_STATES,
  ORDER_LIST_COPY,
  ORDER_LIST_PATH,
  ORDER_STATUS_LABELS,
  PAGE_TITLES,
  SETTLE_COPY,
  SETTLE_MESSAGE_PROBE,
} from '../../miniprogram/startup/copy'
import { LOCKER_PATH, ORDER_DETAIL_PATH, WAITING_PATH } from '../../miniprogram/utils/routes'
import type { OrderSummary } from '../../miniprogram/types/orders'
import type { InstalledWxStub } from '../helpers/wx'

const mocks = vi.hoisted(() => ({
  showToast: vi.fn(),
}))

vi.mock('../../miniprogram/utils/feedback', () => ({
  showToast: mocks.showToast,
}))

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const listDir = join(repoRoot, 'miniprogram', 'pages', 'order-list')
const listSource = (): string =>
  readFileSync(join(listDir, 'order-list.ts'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
const listWxml = (): string =>
  readFileSync(join(listDir, 'order-list.wxml'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')

const LIST_URL = `${BASE_URL}/api/app/v1/orders`
const ACTIVE_2 = `${LIST_URL}?status=2&pageSize=20`
const ACTIVE_4 = `${LIST_URL}?status=4&pageSize=20`
const HISTORY_PAGE = (page: number): string => `${LIST_URL}?pageSize=10&page=${page}`
/** `13.25` 待付汇总 —— 顶层路径、无参数。 */
const ARREARS_URL = `${BASE_URL}/api/app/v1/arrears`

/** `13.24` 结清 —— `POST /orders/:id/settle`，无请求体。 */
const SETTLE_URL = (id: number): string => `${LIST_URL}/${id}/settle`

/**
 * 一份 `13.8` 行形状的订单；每个用例只覆盖它要测的字段。
 *
 * ⚠️ `unpaid` / `paid` 后端一直在下发（ADR-0004 背景 4），默认值与「没有欠费信息」一致。
 */
function order(overrides: Partial<OrderSummary> = {}): OrderSummary {
  return {
    id: 1001,
    orderNo: '20250401001',
    lockerId: 11,
    lockerNo: 'WD-01',
    siteName: '万达广场店',
    cellNo: 'S03',
    cellType: 2,
    startAt: null,
    endAt: null,
    status: 2,
    payAmount: null,
    estimatedAmount: null,
    unpaid: null,
    pickupCode: null,
    paid: null,
    ...overrides,
  }
}

function listBody(rows: OrderSummary[], total = rows.length): Record<string, unknown> {
  return { code: 0, message: 'ok', data: { list: rows, total } }
}

/** `13.25` 待付汇总的形状 —— `{orderCount, totalUnpaid}`，无欠费是 `0 / 0`。 */
function arrearsBody(orderCount: number, totalUnpaid: number): Record<string, unknown> {
  return { code: 0, message: 'ok', data: { orderCount, totalUnpaid } }
}

/**
 * `13.24` 结清成功 —— 与 `13.11` 同形的支付回执（`AppPayVO`），`openCommandIssued` 恒 `false`。
 *
 * ⚠️ 页面**一个字段都不读**：它只关心「钱有没有了掉」，而那件事由 `result.ok` 决定。
 */
function settleBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    code: 0,
    message: 'ok',
    data: {
      payNo: 'P-1',
      payAmount: 3600,
      channel: 1,
      paidAt: '2025-04-01T10:40:00+08:00',
      orderStatus: 3,
      paid: true,
      openCommandIssued: false,
      ...overrides,
    },
  }
}

/** 结清之后的那一行 —— 未收归零、`paid` 转 true，于是它不再是待付单。 */
function settledRow(id: number, payAmount = 3600): OrderSummary {
  return order({
    id,
    status: 3,
    startAt: '2025-04-01T09:00:00+08:00',
    endAt: '2025-04-01T10:30:00+08:00',
    payAmount,
    unpaid: 0,
    paid: true,
  })
}

/**
 * 结清成功后那次**静默刷新**的五条响应（三条原有流 + 汇总 + 待付页 1）。
 *
 * ⚠️ 顺序就是 `refreshAll` 的顺序：`status=2` → `status=4` → 历史页 1 →
 * 汇总 + 待付页 1（后两条同一 tick 发出，按调用顺序到达）。
 */
function refreshedAfterSettle(
  historyRows: OrderSummary[],
  arrearsRows: OrderSummary[],
  arrearsTotal = arrearsRows.length,
): ArrangedResponse[] {
  return [
    listBody([], 0),
    listBody([], 0),
    listBody(historyRows, historyRows.length),
    arrearsBody(arrearsTotal, arrearsTotal === 0 ? 0 : 3600),
    listBody(arrearsRows, arrearsTotal),
  ]
}

/**
 * 一张「已交付 ∧ 未收 > 0」的行 —— `13.8` 的欠费读模型由两个字段共同表达：
 * `unpaid` 有值（分），且 `paid === false`（后端口径 `paid = unpaid == null ? null : unpaid == 0`）。
 */
function arrearsRow(id: number, overrides: Partial<OrderSummary> = {}): OrderSummary {
  return order({
    id,
    status: 3,
    startAt: '2025-04-01T09:00:00+08:00',
    endAt: '2025-04-01T10:30:00+08:00',
    payAmount: null,
    unpaid: 3600,
    paid: false,
    ...overrides,
  })
}

/**
 * 「没有欠费」的唯一一条响应 —— `13.25` 汇总回 `0 / 0`。
 *
 * ⚠️ 它**只有一条**：`orderCount === 0` 时待付查询一条都不发（A2）。此前这里
 * 还多排一条空的列表页，那正是「不欠钱也全量扫历史」的旧行为的影子。
 * 要欠费数据的用例按「汇总 → 待付页 1 → 待付页 2 …」的顺序自己交代。
 */
function noArrears(): ArrangedResponse[] {
  return [arrearsBody(0, 0)]
}

type ArrangedResponse = Record<string, unknown> | { errMsg: string }

/**
 * 把响应编排成 `wx.request` 的桩 —— 末尾自动接上「无欠费」的两条。
 *
 * ⚠️ 待付流是**首查的一部分**（历史流跑完就轮到你），所以它的两条响应必须紧跟
 * 首查的那几条；`later` 是「首查之后由用户动作触发的那些请求」（加载更多 / 重试）。
 */
function arrange(
  responses: readonly ArrangedResponse[],
  later: readonly ArrangedResponse[] = [],
): ReturnType<typeof respondInOrder> {
  return respondInOrder(
    [...responses, ...noArrears(), ...later].map((response) =>
      typeof response['errMsg'] === 'string'
        ? { errMsg: response['errMsg'] }
        : jsonResponse(response),
    ),
  )
}

interface PageInstance {
  data: Record<string, unknown>
  setData: (patch: Record<string, unknown>) => void
  [key: string]: unknown
}

let definition: Record<string, unknown> | null = null

beforeEach(() => {
  definition = null
  mocks.showToast.mockReset()

  const host = globalThis as unknown as Record<string, unknown>
  host.Component = (def: Record<string, unknown>): void => {
    definition = def
  }
})

async function loadPage(): Promise<Record<string, unknown>> {
  vi.resetModules()
  await import('../../miniprogram/pages/order-list/order-list')
  if (definition === null) throw new Error('order-list.ts 没有调用 Component()')
  return definition
}

function instantiate(def: Record<string, unknown>): PageInstance {
  const instance = {
    data: { ...((def.data as Record<string, unknown>) ?? {}) },
    setData(patch: Record<string, unknown>): void {
      Object.assign(instance.data, patch)
    },
  } as PageInstance
  for (const [name, fn] of Object.entries((def.methods as Record<string, unknown>) ?? {})) {
    instance[name] = (fn as (...args: unknown[]) => unknown).bind(instance)
  }
  return instance
}

/** 让挂起的微任务链走完（api → request 是纯 Promise 链；历史流可能连翻多页）。 */
async function settle(): Promise<void> {
  for (let index = 0; index < 40; index += 1) await Promise.resolve()
}

/**
 * 装桩 → 加载页面 → `onShow()`（真实运行时 onShow 是首查入口）。
 *
 * 首查按 `status=2` → `status=4` → 历史页的顺序发请求；历史流为了凑够 10 条
 * 可能连翻数页（由响应编排里的页数决定），之后才是待付流（汇总 + 自己的分页循环）。
 */
async function enter(
  responses: readonly ArrangedResponse[],
  later: readonly ArrangedResponse[] = [],
  options: { intent?: 'arrears' } = {},
): Promise<{ wx: InstalledWxStub; page: PageInstance }> {
  const wx = installWxStub()
  wx.navigateTo.mockImplementation(() => {})
  wx.redirectTo.mockImplementation(() => {})
  wx.switchTab.mockImplementation(() => {})
  wx.scanCode.mockImplementation(() => {})
  wx.stopPullDownRefresh.mockImplementation(() => {})
  wx.pageScrollTo.mockImplementation(() => {})
  wx.request.mockImplementation(arrange(responses, later))

  const def = await loadPage()
  // ⚠️ 意图模块必须在 `loadPage()`（它 `vi.resetModules()`）**之后** import：
  // 否则测试里写的是一个模块实例，页面读的是另一个 —— 记忆里的意图看起来「丢了」。
  if (options.intent !== undefined) {
    const intent = await import('../../miniprogram/utils/order-list-intent')
    intent.requestOrderListTab(options.intent)
  }
  const page = instantiate(def)
  ;(page.onShow as () => void)()
  await settle()
  return { wx, page }
}

type GroupKey = 'activeOrders' | 'arrearsOrders' | 'historyOrders'

function idsOf(page: PageInstance, key: GroupKey): number[] {
  return (page.data[key] as OrderSummary[]).map((item) => item.id)
}

function renderedJson(page: PageInstance): string {
  return JSON.stringify(page.data)
}

// ---------------------------------------------------------------------------
// 分组 / 排序
// ---------------------------------------------------------------------------

describe('#66 订单列表 · 分组与排序', () => {
  const active2 = [
    order({ id: 10, status: 2, startAt: '2025-04-01T09:00:00+08:00' }),
    order({ id: 20, status: 2, startAt: null }),
    order({ id: 30, status: 2, startAt: '2025-04-01T08:00:00+08:00' }),
  ]
  const active4 = [
    order({ id: 40, status: 4, startAt: '2025-04-01T07:00:00+08:00', endAt: null }),
    // 已补缴取件（4 且 endAt 有值）→ 不进进行中。
    order({ id: 50, status: 4, startAt: '2025-04-01T07:00:00+08:00', endAt: '2025-04-01T08:00:00+08:00' }),
  ]
  // 服务端契约是 id 倒序，但这里刻意打乱：组内排序是本页的职责。
  const history = [
    order({ id: 70, status: 5, endAt: '2025-04-01T10:00:00+08:00' }),
    order({ id: 90, status: 7 }),
    order({ id: 50, status: 4, endAt: '2025-04-01T08:00:00+08:00' }),
    order({ id: 60, status: 3, endAt: '2025-04-01T10:00:00+08:00' }),
    order({ id: 80, status: 6, endAt: '2025-04-01T10:00:00+08:00' }),
    order({ id: 40, status: 4, startAt: '2025-04-01T07:00:00+08:00', endAt: null }),
    order({ id: 10, status: 2, startAt: '2025-04-01T09:00:00+08:00' }),
  ]

  it('⚠️ 进行中：已超时 → 待存入 → 已存入，同档 id 倒序；已补缴取件落已结束', async () => {
    const { page } = await enter([
      listBody(active2, 3),
      listBody(active4, 2),
      listBody(history, 7),
    ])

    // 40（已超时）→ 20（待存入）→ 30 / 10（已存入，id 倒序）
    expect(idsOf(page, 'activeOrders')).toEqual([40, 20, 30, 10])
    // 历史流按 id 倒序；已出现过的 10 / 40 被丢弃，50 是已结束单。
    expect(idsOf(page, 'historyOrders')).toEqual([90, 80, 70, 60, 50])
    expect(page.data.showActiveGroup).toBe(true)
    expect(page.data.showHistoryGroup).toBe(true)
    expect(page.data.isEmpty).toBe(false)
    expect(page.data.activeGroupTitle).toBe(ORDER_LIST_COPY.activeGroup)
    expect(page.data.historyGroupTitle).toBe(ORDER_LIST_COPY.historyGroup)
  })

  it('⚠️ 组标题只在组非空时出现；两组都空才整页空态', async () => {
    const { page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([], 0),
    ])

    expect(page.data.showActiveGroup).toBe(false)
    expect(page.data.showHistoryGroup).toBe(false)
    expect(page.data.isEmpty).toBe(true)
    expect(page.data.emptyTitle).toBe(EMPTY_STATES.orders.title)
    expect(page.data.emptyHint).toBe(EMPTY_STATES.orders.hint)
    expect(page.data.emptyActionLabel).toBe(EMPTY_STATES.orders.actionLabel)
  })

  it('⚠️ 标题来自文案层（页面标题 =「订单」）', async () => {
    const { page } = await enter([listBody([], 0), listBody([], 0), listBody([], 0)])
    expect(page.data.title).toBe(PAGE_TITLES['pages/order-list/order-list'])
    expect(page.data.title).toBe('订单')
  })
})

// ---------------------------------------------------------------------------
// tab / 路径常量
// ---------------------------------------------------------------------------

describe('#66 订单列表 · tab 与路径常量', () => {
  it('⚠️ 订单列表路径常量指向本页，且是 tabBar 的第二项（首页 / 订单 / 附近 / 我的）', () => {
    expect(ORDER_LIST_PATH).toBe('pages/order-list/order-list')
    const appJson = JSON.parse(
      readFileSync(join(repoRoot, 'miniprogram', 'app.json'), 'utf8'),
    ) as { pages: string[]; tabBar: { list: { pagePath: string; text: string }[] } }

    expect(appJson.pages).toContain(ORDER_LIST_PATH)
    expect(appJson.tabBar.list.map((item) => item.text)).toEqual(['首页', '订单', '附近', '我的'])
    expect(appJson.tabBar.list[1]?.pagePath).toBe(ORDER_LIST_PATH)
  })
})

// ---------------------------------------------------------------------------
// 两条流分页
// ---------------------------------------------------------------------------

describe('#66 订单列表 · 两条流分页（零后端改动）', () => {
  it('⚠️ 进行中两条查询各取一页，按契约的 URL 与顺序发出', async () => {
    const { wx } = await enter([listBody([], 0), listBody([], 0), listBody([], 0)])

    // 前三条是 #66 的既有序列（进行中两条 + 历史第 1 页），一条都不许变。
    // 之后是 `13.25` 汇总 —— 而**无欠费（`0/0`）时不发待付查询**（A2）：
    // 那一步是逐页串行扫描，不欠钱的用户不该在每次 onShow / 下拉时全量扫历史。
    expect(urlsOf(sentRequests(wx.request))).toEqual([
      ACTIVE_2,
      ACTIVE_4,
      HISTORY_PAGE(1),
      ARREARS_URL,
    ])
  })

  it('⚠️ 汇总说 `0/0` ⇒ 一条待付查询都不发；说 `N > 0` 才翻页（查询不带 status）', async () => {
    const noArrearsPage = await enter([listBody([], 0), listBody([], 0), listBody([], 0)])
    expect(urlsOf(sentRequests(noArrearsPage.wx.request))).not.toContain(HISTORY_PAGE(2))
    expect(
      urlsOf(sentRequests(noArrearsPage.wx.request)).filter((url) => url === HISTORY_PAGE(1)),
    ).toHaveLength(1)

    const owed = arrearsRow(60)
    const withArrears = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([], 0),
      arrearsBody(1, 3600),
      listBody([owed], 1),
    ])
    // 待付查询不带 `status` ⇒ 与历史流是同一种 URL 形状，所以第 1 页会出现两次。
    expect(
      urlsOf(sentRequests(withArrears.wx.request)).filter((url) => url === HISTORY_PAGE(1)),
    ).toHaveLength(2)
    expect(idsOf(withArrears.page, 'arrearsOrders')).toEqual([60])
  })

  it('⚠️ 任一进行中流 total > 20 时出现「还有更多进行中订单」，点击翻该状态的下一页', async () => {
    const page2 = [order({ id: 101, status: 2, startAt: null })]
    const { wx, page } = await enter(
      [
        listBody([order({ id: 100, status: 2, startAt: null })], 21),
        listBody([], 0),
        listBody([], 0),
      ],
      // 首查之后的动作响应：进行中流翻第 2 页。
      [listBody(page2, 21)],
    )

    expect(page.data.showMoreActive).toBe(true)
    expect(page.data.moreActiveLabel).toBe(ORDER_LIST_COPY.moreActive)

    ;(page.onMoreActive as () => void)()
    await settle()

    const urls = urlsOf(sentRequests(wx.request))
    expect(urls).toContain(`${ACTIVE_2}&page=2`)
    expect(page.data.showMoreActive).toBe(false)
    expect(idsOf(page, 'activeOrders')).toEqual([101, 100])
  })

  it('⚠️ 两条进行中流都还有更多时，一次点击各翻下一页（不丢另一条流）', async () => {
    const { wx, page } = await enter(
      [listBody([], 21), listBody([], 21), listBody([], 0)],
      [
        listBody([order({ id: 201, status: 2, startAt: null })], 21),
        listBody(
          [order({ id: 202, status: 4, startAt: '2025-04-01T09:00:00+08:00', endAt: null })],
          21,
        ),
      ],
    )

    ;(page.onMoreActive as () => void)()
    await settle()

    const urls = urlsOf(sentRequests(wx.request))
    expect(urls).toContain(`${ACTIVE_2}&page=2`)
    expect(urls).toContain(`${ACTIVE_4}&page=2`)
    expect(idsOf(page, 'activeOrders')).toEqual([202, 201])
  })

  it('⚠️ 历史流跳过已出现在进行中的 id，并可连续翻页凑够 10 条', async () => {
    const active = [
      order({ id: 1, status: 2, startAt: '2025-04-01T09:00:00+08:00' }),
      order({ id: 2, status: 2, startAt: null }),
    ]
    const history1 = Array.from({ length: 10 }, (_, index) =>
      order({ id: 100 - index, status: 3, endAt: '2025-04-01T10:00:00+08:00' }),
    )
    // 第一页里混入两个进行中 id：去掉后只剩 8 条。
    history1[0] = order({ id: 1, status: 2, startAt: '2025-04-01T09:00:00+08:00' })
    history1[1] = order({ id: 2, status: 2, startAt: null })
    const history2 = [
      order({ id: 50, status: 3, endAt: '2025-04-01T10:00:00+08:00' }),
      order({ id: 49, status: 3, endAt: '2025-04-01T10:00:00+08:00' }),
    ]

    const { wx, page } = await enter([
      listBody(active, 2),
      listBody([], 0),
      listBody(history1, 12),
      listBody(history2, 12),
    ])

    const urls = urlsOf(sentRequests(wx.request))
    expect(urls).toContain(HISTORY_PAGE(1))
    expect(urls).toContain(HISTORY_PAGE(2))
    expect(idsOf(page, 'historyOrders')).toEqual([98, 97, 96, 95, 94, 93, 92, 91, 50, 49])
    expect(renderedJson(page)).not.toContain('"total"')
  })

  it('⚠️ 触底只翻历史流，不碰进行中分页', async () => {
    const first = Array.from({ length: 10 }, (_, index) =>
      order({ id: 100 - index, status: 3, endAt: '2025-04-01T10:00:00+08:00' }),
    )
    const second = [order({ id: 80, status: 3, endAt: '2025-04-01T10:00:00+08:00' })]
    const { wx, page } = await enter(
      [
        listBody([order({ id: 1, status: 2, startAt: null })], 21),
        listBody([], 0),
        listBody(first, 20),
      ],
      [listBody(second, 20)],
    )

    ;(page.onReachBottom as () => void)()
    await settle()

    const urls = urlsOf(sentRequests(wx.request))
    expect(urls).toContain(HISTORY_PAGE(2))
    expect(urls.some((url) => url.includes('page=2') && url.includes('status='))).toBe(false)
    expect(idsOf(page, 'historyOrders')).toEqual([...first.map((row) => row.id), 80])
  })
})

// ---------------------------------------------------------------------------
// 空 / 载 / 错
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// #83 待付组
// ---------------------------------------------------------------------------

describe('#83 订单列表 · 待付组（三分组）', () => {
  it('⚠️ 三组顺序：进行中 / 待付 / 已结束；待付单**只**出现在待付组', async () => {
    const owed = arrearsRow(60)
    const settled = order({
      id: 70,
      status: 3,
      startAt: '2025-04-01T09:00:00+08:00',
      endAt: '2025-04-01T10:00:00+08:00',
      payAmount: 1500,
      unpaid: 0,
      paid: true,
    })
    const { page } = await enter([
      listBody([order({ id: 10, status: 2, startAt: '2025-04-01T09:00:00+08:00' })], 1),
      listBody([], 0),
      // 历史流第 1 页：一张待付单 + 一张已结清的超时结束单。
      listBody([owed, settled], 2),
      arrearsBody(1, 3600),
      // 待付查询第 1 页：同一批行，由它筛出待付那一张。
      listBody([owed, settled], 2),
    ])

    expect(idsOf(page, 'activeOrders')).toEqual([10])
    expect(idsOf(page, 'arrearsOrders')).toEqual([60])
    // 卡片拿到的子集里带着待付金额 —— 「待付 ¥X」就是从这里画出来的。
    expect((page.data.arrearsOrders as OrderSummary[])[0]).toMatchObject({ id: 60, unpaid: 3600 })
    // ⚠️ 待付单不进「已结束」组（GLOSSARY「已结束订单」：不含待付订单）。
    expect(idsOf(page, 'historyOrders')).toEqual([70])
    expect(page.data.showArrearsGroup).toBe(true)
    expect(page.data.arrearsGroupTitle).toBe(ARREARS_COPY.term)
    expect(page.data.isEmpty).toBe(false)
  })

  it('⚠️ 待付口径 = 已交付 ∧ 未收 > 0：未取件的超时单 / 已结清 / 无欠费信息都不进待付组', async () => {
    const notPicked = order({
      id: 40,
      status: 4,
      startAt: '2025-04-01T09:00:00+08:00',
      endAt: null,
      unpaid: 2400,
      paid: false,
    })
    const settled = order({ id: 41, status: 3, endAt: '2025-04-01T10:00:00+08:00', unpaid: 0, paid: true })
    const unknown = order({ id: 42, status: 3, endAt: '2025-04-01T10:00:00+08:00' })
    // 取件后、关门落定前 `status` 可能仍是 2（#82）：物已在用户手上，
    // 它属于待付组，**不再算进行中** —— 否则同一张单会同时出现在两组里。
    const pickedStillOpen = order({
      id: 43,
      status: 2,
      startAt: '2025-04-01T08:00:00+08:00',
      endAt: '2025-04-01T09:30:00+08:00',
      unpaid: 1200,
      paid: false,
    })
    const { page } = await enter([
      listBody([pickedStillOpen], 1),
      listBody([notPicked], 1),
      listBody([settled, unknown], 2),
      arrearsBody(1, 1200),
      listBody([pickedStillOpen, notPicked, settled, unknown], 4),
    ])

    // 未取件的超时单进「进行中」（已超时），不进待付。
    expect(idsOf(page, 'activeOrders')).toEqual([40])
    expect(idsOf(page, 'arrearsOrders')).toEqual([43])
    expect(idsOf(page, 'historyOrders')).toEqual([42, 41])
    expect(page.data.showArrearsGroup).toBe(true)
  })

  it('⚠️ 汇总条「待付 2 笔 · ¥36.00」来自 13.25；0 笔时整组与汇总条都不渲染', async () => {
    const owed = arrearsRow(60)
    const withArrears = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      // N 与总额是服务端的事实（它比已加载的行更全）—— 不按渲染条数自己数。
      arrearsBody(2, 3600),
      listBody([owed], 1),
    ])

    expect(withArrears.page.data.showArrearsSummary).toBe(true)
    // 逐字：N 与总额都来自 `13.25`（2 笔 / 3600 分），不是按已加载的那一行自己数。
    expect(withArrears.page.data.arrearsSummaryText).toBe('待付 2 笔 · ¥36.00')

    const noArrearsPage = await enter([listBody([], 0), listBody([], 0), listBody([], 0)])
    expect(noArrearsPage.page.data.showArrearsGroup).toBe(false)
    expect(noArrearsPage.page.data.showArrearsSummary).toBe(false)
    expect(noArrearsPage.page.data.arrearsSummaryText).toBe('')
  })

  it('⚠️ 待付组有自己的查询循环：一页筛不满就继续翻，能翻到第 3 页之后的欠费单', async () => {
    const historyPage = Array.from({ length: 10 }, (_, index) =>
      order({ id: 100 - index, status: 3, endAt: '2025-04-01T10:00:00+08:00', payAmount: 1500 }),
    )
    const owed = arrearsRow(31)
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      // 历史流第 1 页就凑够 10 条，因此**它**不会再翻页。
      listBody(historyPage, 40),
      arrearsBody(1, 3600),
      listBody([], 40),
      listBody([], 40),
      listBody([], 40),
      // 第 4 页才凑出第一张待付单。
      listBody([owed], 40),
    ])

    expect(idsOf(page, 'arrearsOrders')).toEqual([31])
    expect(urlsOf(sentRequests(wx.request)).slice(-4)).toEqual([
      HISTORY_PAGE(1),
      HISTORY_PAGE(2),
      HISTORY_PAGE(3),
      HISTORY_PAGE(4),
    ])
  })

  it('⚠️ 待付组还有下一页时给「还有更多待付订单」，点击继续翻**它自己的**下一页', async () => {
    const settled10 = Array.from({ length: 10 }, (_, index) =>
      order({
        id: 200 - index,
        status: 3,
        endAt: '2025-04-01T10:00:00+08:00',
        payAmount: 1500,
        unpaid: 0,
        paid: true,
      }),
    )
    const owedFirst = Array.from({ length: 10 }, (_, index) => arrearsRow(100 - index))
    const owedSecond = Array.from({ length: 10 }, (_, index) => arrearsRow(90 - index))
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody(settled10, 10),
      arrearsBody(20, 72000),
      listBody(owedFirst, 20),
      // 首查之后的动作响应：待付组翻第 2 页。
      listBody(owedSecond, 20),
    ])

    expect(page.data.showMoreArrears).toBe(true)
    expect(page.data.moreArrearsLabel).toBe(ORDER_LIST_COPY.moreArrears)

    ;(page.onMoreArrears as () => void)()
    await settle()

    expect(urlsOf(sentRequests(wx.request)).slice(-1)).toEqual([HISTORY_PAGE(2)])
    expect(idsOf(page, 'arrearsOrders')).toEqual([
      ...owedFirst.map((row) => row.id),
      ...owedSecond.map((row) => row.id),
    ])
    expect(page.data.showMoreArrears).toBe(false)
  })

  it('⚠️ 待付卡的主行动位是「结清」，**不是**「取件」—— 词由宿主给（#84）', async () => {
    const owed = arrearsRow(60)
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      arrearsBody(1, 3600),
      listBody([owed], 1),
      // 点下去走的是结清（不是取件），所以这里编排一次结清 + 它的静默刷新。
      settleBody(),
      ...refreshedAfterSettle([settledRow(60)], []),
    ])

    // 物已交付：`/pickup` 只会 3002，所以待付行**不得**打开取件层。
    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 60 } })
    await settle()
    expect(wx.navigateTo).not.toHaveBeenCalled()
    expect(page.data.pickupOrder).toBe(null)

    const wxml = listWxml()
    const arrearsCard = wxml.match(/<order-card[^>]*variant="arrears"[^>]*>/)?.[0] ?? ''
    expect(arrearsCard).not.toBe('')
    // 行动位存在、绑在 action 事件上、词来自 `SETTLE_COPY`（宿主传，卡片不推断）。
    expect(arrearsCard).toContain('bind:action="onCardAction"')
    expect(arrearsCard).toContain('primary-action="{{ settleActionLabel }}"')
    expect(page.data.settleActionLabel).toBe(SETTLE_COPY.action)
  })

  it('⚠️ 汇总端点失败时列表照常：进行中与已结束仍在，只是没有汇总条', async () => {
    const owed = arrearsRow(60)
    const { wx, page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([owed], 1),
      networkFailure(),
      listBody([owed], 1),
    ])

    expect(page.data.phase).toBe('ready')
    expect(idsOf(page, 'activeOrders')).toEqual([1])
    expect(idsOf(page, 'arrearsOrders')).toEqual([60])
    expect(page.data.showArrearsGroup).toBe(true)
    expect(page.data.showArrearsSummary).toBe(false)
    // ⚠️ 汇总挂了 ⇒ **退回按页扫描**：拿不到 N 不等于没有欠费，
    // 不能因为汇总失败就让待付组隐身。历史第 1 页 + 待付扫描第 1 页共两次。
    expect(
      urlsOf(sentRequests(wx.request)).filter((url) => url === HISTORY_PAGE(1)),
    ).toHaveLength(2)
  })

  it('⚠️ 跨页「去待付组」：意图在 onShow 被消费，读后即清，并滚到待付组', async () => {
    const owed = arrearsRow(60)
    const { wx, page } = await enter(
      [listBody([], 0), listBody([], 0), listBody([owed], 1), arrearsBody(1, 3600), listBody([owed], 1)],
      [],
      { intent: 'arrears' },
    )

    expect(idsOf(page, 'arrearsOrders')).toEqual([60])
    expect(wx.pageScrollTo).toHaveBeenCalledWith({ selector: '#order-list-arrears', duration: 0 })
    // 意图是**一次性**的：列表页自己进来时不该被莫名其妙地滚动。
    const intent = await import('../../miniprogram/utils/order-list-intent')
    expect(intent.takeOrderListTab()).toBe(null)
  })
})

// ---------------------------------------------------------------------------
// #84 结清一笔
// ---------------------------------------------------------------------------

describe('#84 订单列表 · 待付行结清', () => {
  it('⚠️ 行内「结清」→ POST /orders/:id/settle；成功：一句「已结清」+ 静默刷新，该单掉回已结束组', async () => {
    const owed = arrearsRow(60)
    const settled = settledRow(60)
    const { wx, page } = await enter([
      // 首查：两条进行中流 + 历史页 1 + 汇总 + 待付页 1
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      arrearsBody(1, 3600),
      listBody([owed], 1),
      // 点「结清」之后：结清响应 + 那次静默刷新的五条
      settleBody(),
      ...refreshedAfterSettle([settled], []),
    ])

    expect(idsOf(page, 'arrearsOrders')).toEqual([60])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 60 } })
    await settle()

    // 一次只结一笔：恰好一条 POST，且**无请求体**（金额永远服务端算）。
    const posts = requestsTo(sentRequests(wx.request), SETTLE_URL(60))
    expect(posts).toHaveLength(1)
    expect(posts[0]?.method).toBe('POST')
    expect(posts[0]?.data).toBeUndefined()

    expect(mocks.showToast).toHaveBeenCalledWith(SETTLE_COPY.success)
    // 静默刷新把这一单画到该去的地方：待付组空了，它回到已结束组。
    expect(idsOf(page, 'arrearsOrders')).toEqual([])
    expect(idsOf(page, 'historyOrders')).toEqual([60])
    expect(page.data.showArrearsGroup).toBe(false)

    // 结清**不开门**：零开门请求、不跳等待页、不打开取件层。
    expect(urlsOf(sentRequests(wx.request)).some((url) => url.includes('/pickup'))).toBe(false)
    expect(wx.navigateTo).not.toHaveBeenCalled()
    expect(wx.redirectTo).not.toHaveBeenCalled()
    expect(page.data.pickupOrder).toBe(null)
  })

  it('⚠️ 重复提交：3002「已结清，无待付金额」按**成功**处理 —— 一句「已结清」+ 静默刷新，不报错、不重试', async () => {
    const owed = arrearsRow(60)
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      arrearsBody(1, 3600),
      listBody([owed], 1),
      // 服务端逐字：钱一分没多扣，只是响应不幂等。
      { code: 3002, message: '已结清，无待付金额', data: null },
      ...refreshedAfterSettle([settledRow(60)], []),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 60 } })
    await settle()

    // 用户想做的事已经达成 —— 只说一句成功，没有第二种提示。
    expect(mocks.showToast).toHaveBeenCalledTimes(1)
    expect(mocks.showToast).toHaveBeenCalledWith(SETTLE_COPY.success)
    // ⚠️ 识别这条 3002 的锚点是**探针**（服务端那句话），不是 toast 文案：
    // 两者拆成两个常量之后，改一句「已结清」不会再把重复结清归类成失败。
    expect(SETTLE_MESSAGE_PROBE).toBe('已结清，无待付金额')
    expect(SETTLE_COPY.success).toBe('已结清')
    // 不重试：恰好一条 POST。
    expect(requestsTo(sentRequests(wx.request), SETTLE_URL(60))).toHaveLength(1)
    // 该刷的还是要刷：这一单同样掉回已结束组。
    expect(idsOf(page, 'arrearsOrders')).toEqual([])
    expect(idsOf(page, 'historyOrders')).toEqual([60])
  })

  it('⚠️ 其它 3002（非交付型闭合 / 欠费不可计算）按**失败**归因呈现：服务端那句，不刷新', async () => {
    const owed = arrearsRow(60)
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      arrearsBody(1, 3600),
      listBody([owed], 1),
      { code: 3002, message: '订单尚未闭合', data: null },
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 60 } })
    await settle()

    // 同码不同因：这一种是**真的没办成**，说服务端那句，不说「已结清」。
    expect(mocks.showToast).toHaveBeenCalledTimes(1)
    expect(mocks.showToast).toHaveBeenCalledWith('订单尚未闭合')
    // 失败不刷新：这一单还留在待付组（用户可再点一次）。
    expect(idsOf(page, 'arrearsOrders')).toEqual([60])
    expect(sentRequests(wx.request)).toHaveLength(6)
  })

  it('⚠️ 探针不是文案：只含「已结清」三个字的 3002 不再算成功（B7）', async () => {
    // 从前判据是 `message.includes(SETTLE_COPY.success)` —— 于是**界面文案成了协议**：
    // 给 toast 润个色，就会把「重复结清」重新归类成失败。
    // 现在认的是服务端那句完整的话（`SETTLE_MESSAGE_PROBE`）；
    // 只命中 toast 文案三个字的 3002 属于「同码不同因」，按失败归因。
    const owed = arrearsRow(60)
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      arrearsBody(1, 3600),
      listBody([owed], 1),
      { code: 3002, message: SETTLE_COPY.success, data: null },
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 60 } })
    await settle()

    // 失败态：不刷新，这一单还在待付组（只有 6 条请求 = 首查 + 那一次结清）。
    expect(sentRequests(wx.request)).toHaveLength(6)
    expect(idsOf(page, 'arrearsOrders')).toEqual([60])
  })

  it('⚠️ 网络失败：一句「没收到结果」+ **不自动重试**（结清不是资金幂等响应）', async () => {
    const owed = arrearsRow(60)
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody([owed], 1),
      arrearsBody(1, 3600),
      listBody([owed], 1),
      networkFailure(),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 60 } })
    await settle()

    expect(mocks.showToast).toHaveBeenCalledWith(SETTLE_COPY.failed)
    // 不重试：用户要再点一次；重入时服务端会说「已结清」，那才走成功态。
    expect(requestsTo(sentRequests(wx.request), SETTLE_URL(60))).toHaveLength(1)
    expect(idsOf(page, 'arrearsOrders')).toEqual([60])
  })
})

describe('#66 订单列表 · 空 / 载 / 错互不混淆', () => {
  it('⚠️ 首屏失败是页内「订单加载失败 / 重试」，不是整页失败出口', async () => {
    const { page } = await enter([
      networkFailure(),
      listBody([], 0),
    ])

    expect(page.data.phase).toBe('loadFailed')
    expect(page.data.loadFailedTitle).toBe(ORDER_LIST_COPY.loadFailed)
    expect(page.data.retryLabel).toBe(ORDER_LIST_COPY.retry)
    expect(listWxml()).not.toContain('failure-exit')
  })

  it('⚠️ 首屏失败后点重试真的重新请求，成功后恢复列表', async () => {
    const { wx, page } = await enter([networkFailure(), listBody([], 0)])
    expect(page.data.phase).toBe('loadFailed')

    wx.request.mockImplementation(arrange([listBody([], 0), listBody([], 0), listBody([], 0)]))
    ;(page.onRetry as () => void)()
    await settle()

    expect(page.data.phase).toBe('ready')
    expect(page.data.isEmpty).toBe(true)
  })

  it('⚠️ 下拉刷新失败：toast 一句、保留旧数据、转圈结束', async () => {
    const { wx, page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([], 0),
    ])
    expect(idsOf(page, 'activeOrders')).toEqual([1])

    wx.request.mockImplementation(arrange([networkFailure(), networkFailure()]))
    ;(page.onPullDownRefresh as () => void)()
    await settle()

    expect(mocks.showToast).toHaveBeenCalledWith(ORDER_LIST_COPY.refreshFailed)
    expect(idsOf(page, 'activeOrders')).toEqual([1])
    expect(wx.stopPullDownRefresh).toHaveBeenCalled()
  })

  it('⚠️ onShow 静默刷新失败不打断旧列表、不弹提示', async () => {
    const { wx, page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([], 0),
    ])

    wx.request.mockImplementation(arrange([networkFailure(), networkFailure()]))
    ;(page.onShow as () => void)()
    await settle()

    expect(mocks.showToast).not.toHaveBeenCalled()
    expect(idsOf(page, 'activeOrders')).toEqual([1])
    expect(page.data.phase).toBe('ready')
  })

  it('⚠️ 加载更多失败：底部「加载失败，点击重试」，已加载项保留；点击重试成功', async () => {
    const first = Array.from({ length: 10 }, (_, index) =>
      order({ id: 100 - index, status: 3, endAt: '2025-04-01T10:00:00+08:00' }),
    )
    const { wx, page } = await enter([
      listBody([], 0),
      listBody([], 0),
      listBody(first, 20),
    ])

    wx.request.mockImplementation(arrange([networkFailure()]))
    ;(page.onReachBottom as () => void)()
    await settle()

    expect(page.data.showLoadMoreFailed).toBe(true)
    expect(page.data.loadMoreFailedLabel).toBe(ORDER_LIST_COPY.loadMoreFailed)
    expect(idsOf(page, 'historyOrders')).toEqual(first.map((row) => row.id))

    wx.request.mockImplementation(
      arrange([listBody([order({ id: 80, status: 3, endAt: '2025-04-01T10:00:00+08:00' })], 20)]),
    )
    ;(page.onLoadMoreRetry as () => void)()
    await settle()

    expect(page.data.showLoadMoreFailed).toBe(false)
    expect(idsOf(page, 'historyOrders')).toEqual([...first.map((row) => row.id), 80])
  })

  it('⚠️ 空态的主行动跑与首页相同的扫码链路', async () => {
    const { wx, page } = await enter([listBody([], 0), listBody([], 0), listBody([], 0)])
    expect(page.data.showEmptyAction).toBe(true)

    wx.scanCode.mockImplementation((options) => {
      options.success?.({ result: 'https://example.com/l/WD-01' })
    })
    ;(page.onEmptyAction as () => void)()

    expect(wx.navigateTo).toHaveBeenCalledWith({ url: `/${LOCKER_PATH}?code=WD-01` })
  })

  it('⚠️ 非空列表不放常驻扫码入口', async () => {
    const { page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([], 0),
    ])

    expect(page.data.showEmptyAction).toBe(false)
    expect(listWxml()).not.toContain('order-list__scan')
  })
})

// ---------------------------------------------------------------------------
// 卡片接线
// ---------------------------------------------------------------------------

describe('#66 订单列表 · 卡片接线', () => {
  it('⚠️ 整卡点击 → 订单详情（navigateTo，带 id）', async () => {
    const { wx, page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([], 0),
    ])

    ;(page.onCardTap as (event: unknown) => void)({ detail: { id: 1 } })

    expect(wx.navigateTo).toHaveBeenCalledWith({ url: `/${ORDER_DETAIL_PATH}?id=1` })
  })

  it('⚠️ 待存入主行动 → 等待页（navigateTo，mode=drop）', async () => {
    const { wx, page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([], 0),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 1 } })

    expect(wx.navigateTo).toHaveBeenCalledWith({
      url: `/${WAITING_PATH}?orderId=1&mode=drop`,
    })
  })

  it('⚠️ 未定价的超时单（取件死路）：宿主也不开取件层 —— 页面不是第二个入口', async () => {
    // 卡片层已经不给行动位（`order-card` 的 `showHint`，见组件测试）；这一条挡的是
    // **宿主**这一侧：即使有人把 `action` 事件递进来，列表页也不该打开取件层 ——
    // 那一层对这类单只会拿到 `3002`。判词仍只来自 `utils/order-pricing.ts`。
    const deadEnd = order({
      id: 61,
      status: 4,
      startAt: '2025-04-01T09:00:00+08:00',
      endAt: null,
      // 服务端仍在按 now() 现算的参考值 —— 未知 ≠ 零。
      estimatedAmount: 9900,
      unpaid: null,
    })
    // 已超时未取件的单走 `status=4` 那条进行中流（别塞进 `status=2` 的响应里 ——
    // 那会被 `activeStreamOf` 按状态过滤掉，测的就不是死路了）。
    const { wx, page } = await enter([listBody([], 0), listBody([deadEnd], 1), listBody([], 0)])

    expect(idsOf(page, 'activeOrders')).toEqual([61])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 61 } })
    await settle()

    expect(page.data.pickupOrder).toBe(null)
    expect(wx.navigateTo).not.toHaveBeenCalled()
    // 零取件请求：页面只是没开层，组件也没被叫起来。
    expect(urlsOf(sentRequests(wx.request)).some((url) => url.includes('/pickup'))).toBe(false)
  })

  it('⚠️ 已存入主行动 → 打开共享取件层，不自己跳转、不画支付界面', async () => {
    const { wx, page } = await enter([
      listBody(
        [
          order({
            id: 1,
            status: 2,
            startAt: '2025-04-01T09:00:00+08:00',
            estimatedAmount: 1800,
            pickupCode: '385214',
          }),
        ],
        1,
      ),
      listBody([], 0),
      listBody([], 0),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 1 } })

    expect(wx.navigateTo).not.toHaveBeenCalled()
    expect(page.data.pickupOrder).toMatchObject({
      id: 1,
      status: 2,
      startAt: '2025-04-01T09:00:00+08:00',
      endAt: null,
      payAmount: null,
      estimatedAmount: 1800,
      siteName: '万达广场店',
      lockerNo: 'WD-01',
      cellNo: 'S03',
    })
    expect(listSource()).not.toMatch(/payOrder|PICKUP_SHEET_COPY/)
    expect(listWxml()).toContain('<pickup-sheet')
  })

  it('⚠️ 已超时主行动也打开同一个取件层，并把行上的定格未收（unpaid）交给取件层', async () => {
    const { page } = await enter([
      listBody([], 0),
      listBody(
        [
          order({
            id: 2,
            status: 4,
            startAt: '2025-04-01T09:00:00+08:00',
            endAt: null,
            estimatedAmount: 2600,
            unpaid: 2400,
            pickupCode: '385214',
          }),
        ],
        1,
      ),
      listBody([], 0),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 2 } })
    // 2600 是那一刻的现算预估，2400 才是行上定格的未收 —— 取件层要后者。
    expect(page.data.pickupOrder).toMatchObject({ id: 2, status: 4, unpaid: 2400 })
  })

  it('⚠️ 取件成功后从列表进等待页（navigateTo，mode=pickup）；dismiss 清空', async () => {
    const { wx, page } = await enter([
      listBody(
        [order({ id: 1, status: 2, startAt: '2025-04-01T09:00:00+08:00', pickupCode: '385214' })],
        1,
      ),
      listBody([], 0),
      listBody([], 0),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 1 } })
    ;(page.onPickupSuccess as (event: unknown) => void)({ detail: { orderId: 1 } })

    expect(page.data.pickupOrder).toBe(null)
    expect(wx.navigateTo).toHaveBeenCalledWith({
      url: `/${WAITING_PATH}?orderId=1&mode=pickup`,
    })

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 1 } })
    ;(page.onPickupDismiss as () => void)()
    expect(page.data.pickupOrder).toBe(null)
  })

  it('⚠️ 取件层 refresh → 收起并重新加载列表', async () => {
    const { wx, page } = await enter([
      listBody(
        [order({ id: 1, status: 2, startAt: '2025-04-01T09:00:00+08:00', pickupCode: '385214' })],
        1,
      ),
      listBody([], 0),
      listBody([], 0),
    ])

    ;(page.onCardAction as (event: unknown) => void)({ detail: { id: 1 } })
    wx.request.mockImplementation(arrange([listBody([], 0), listBody([], 0), listBody([], 0)]))
    ;(page.onPickupRefresh as (event: unknown) => void)({ detail: { missing: false } })
    await settle()

    expect(page.data.pickupOrder).toBe(null)
    expect(page.data.isEmpty).toBe(true)
  })

  it('⚠️ 卡片只由列表页声明 active / history 两个变体', () => {
    const wxml = listWxml()
    expect(wxml).toContain('order-card')
    expect(wxml).toContain('variant="active"')
    expect(wxml).toContain('variant="history"')
  })
})

// ---------------------------------------------------------------------------
// 源码守卫
// ---------------------------------------------------------------------------

describe('#66 订单列表 · 源码守卫', () => {
  it('⚠️ 不写跳转路径字面量、不碰 storage、不发 wx.request', () => {
    const source = listSource()
    expect(source).not.toMatch(/url\s*:\s*['"`]\/?pages\//)
    expect(source).not.toMatch(/wx\.(getStorageSync|setStorageSync|removeStorageSync|getStorage)\b/)
    expect(source).not.toMatch(/wx\.request\b/)
  })

  it('⚠️ 不展示订单号 / 支付单号 / 渠道 / 手机号', async () => {
    const { page } = await enter([
      listBody([order({ id: 1, status: 2, startAt: null })], 1),
      listBody([], 0),
      listBody([], 0),
    ])
    const wxml = listWxml()
    expect(wxml).not.toContain('orderNo')
    expect(wxml).not.toContain('payNo')
    expect(wxml).not.toContain('channel')
    expect(wxml).not.toContain('phone')
    // 页面只把卡片需要的子集交给组件，订单号不进入任何渲染模型。
    expect(renderedJson(page)).not.toContain('20250401001')
  })

  it('⚠️ 状态标签仍只有共享表一份', () => {
    expect(Object.values(ORDER_STATUS_LABELS)).toContain('已超时')
  })
})
