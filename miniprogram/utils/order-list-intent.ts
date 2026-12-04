// **订单列表的分组意图** —— 跨页面「把用户送到某一组」的唯一通道（#83 裁定 ⑤）。
//
// ## 为什么是一次性的内存记号，而不是 storage / query
//
// `wx.switchTab` **不能带参数**：首页的待付提示条（#83）与 `5005` 弹窗的「去结清」（#85）
// 都要「跳进订单列表的待付组」，而目标页是 tabBar 页。两条看起来顺手的做法都是错的：
//
//   • **拼 query** —— `switchTab` 会把它丢掉，意图静默消失（与「写错路径」同一类症状）；
//   • **写 storage** —— 首页有「零 storage」守卫（`test/pages/index.test.ts`），
//     而且一次性意图进了持久层，下次冷启动会莫名其妙地滚到待付组。
//
// ⇒ 内存里一个变量：调用方**先** `requestOrderListTab()` **再** `switchTab()`；
// 目标页在 `onShow` 里 `takeOrderListTab()`，**读后即清**（意图只生效一次）。
//
// ## 为什么单独一个模块
//
// 意图有两个写入口（首页 / #85 的三处页面）和一个读入口（订单列表）。写在各页里，
// 「先设意图还是先切 tab」这个顺序就会各写一遍 —— 而那正是本模块存在的那一行。
//
// ⚠️ 本模块**不缓存业务数据**，也不发请求：它只是「下一屏该从哪一组开始」的记号。
// ⚠️ `#84` / `#85` 复用本模块，不另造通道（`plan.md` 裁定 ⑤）。

/** 订单列表里可以被「指过去」的分组 —— 目前只有待付组有一个跨页入口。 */
export type OrderListTab = 'arrears'

/** 待消费的意图 —— 没有就是 `null`。 */
let pendingTab: OrderListTab | null = null

/**
 * 写下「进订单列表后切到哪一组」。
 *
 * ⚠️ **必须先写意图、再 `switchTab`**：反过来的话目标页 `onShow` 已经跑完，
 * 意图会留到下一次进入列表时才被消费（用户看到的是「上一条指令延迟生效」）。
 */
export function requestOrderListTab(tab: OrderListTab): void {
  pendingTab = tab
}

/**
 * 取走意图（**读后即清**）—— 没有意图时返回 `null`。
 *
 * ⚠️ 一次性是刻意的：列表页每次 `onShow` 都会读它，若不清空，
 * 用户之后每次切回订单 tab 都会被莫名滚到待付组。
 */
export function takeOrderListTab(): OrderListTab | null {
  const tab = pendingTab
  pendingTab = null
  return tab
}
