// 可复用的 `wx.*` 全局桩 —— issue #16 的核心交付物。
//
// 它替代真机 / 微信开发者工具：测试不启动模拟器，就能拿到一个「每次调用返回什么由测试说了算」
// 的 `wx` 全局。
//
// ⚠️ 四条设计约束，都是被后续票的用法逼出来的：
//
// 1. **逐次编排，不是静态返回值。** `wx.login` 第二次调用必须能返回失败（「重登一次，
//    失败则丢弃原动作」）。所以每个方法都按「调用序」取下一个编排值，
//    而不是一个可改的属性。
//
// 2. **未编排的调用 = 立刻失败，不是静默成功。** 桩的默认行为是抛一个说人话的错误。
//    否则「忘了编排 `wx.login`」会变成一条假通过的断言 —— 而本票要防的正是这种情况。
//
// 3. ⚠️ **`wx.request` / `wx.login` 是回调式的 —— 不要用 `mockResolvedValueOnce`。**
//    它们**不返回 Promise**：请求层等的是 `options.success(...)`，一个被 resolve 的
//    Promise 永远不会去调它。写了 `login.mockResolvedValueOnce(...)` 既不报错、也不生效，
//    只会让测试在超时或「未编排」错误里绕远路。
//    **回话要用 `reply()`（或整组用的 `respondInOrder()`）配合 `mockImplementationOnce`。**
//
// 4. **每个 stub 都是标准 vitest mock。** 因此 `toHaveBeenCalledTimes()` / `mock.calls`
//    直接可用 —— 请求层硬约束「单一飞行」的核心断言就是「`13.2` 只被调用一次」。
//
// 用法：
//   const wxStub = installWxStub()
//   wxStub.login.mockImplementationOnce(reply({ code: 'CODE-1', errMsg: 'login:ok' }))
//   wxStub.login.mockImplementationOnce(reply({ errMsg: 'login:fail' }, false))   // 第 2 次失败
//   wxStub.request.mockImplementationOnce(reply(jsonResponse({ code: 0, data: {...} })))
//
//   // 整组一次编排好、并断言到达顺序 —— 见 test/helpers/http.ts：
//   wxStub.request.mockImplementation(respondInOrder([jsonResponse(...), networkFailure()]))
//
// 本文件提供 `reply()`（单次回话）；`http.ts` 提供 `respondInOrder()`
// （按序整组回话）与 `sentRequests()` / `urlsOf()` / `requestsTo()`（读调用记录）。

import { vi } from 'vitest'
import type { Mock } from 'vitest'

/** `wx.request` 的 success 回调参数形状（只列本仓库会用到的字段）。 */
export interface WxRequestSuccessResult {
  /** HTTP 状态码。⚠️ 业务错误走 `200 + code ≠ 0`，认证错误才用真 `401/403`。 */
  statusCode: number
  /** ⚠️ 故意标成 `unknown`：契约说「非 JSON 响应」也是一条真实分支（`network` 分类），
   *  所以测试必须能编排一个**不是对象**的 `data`（如 `'<html>502</html>'`）。
   *  请求层负责把它归一化成 `kind: 'network'`。 */
  data: unknown
  /** 响应头。`13.2` 之类的端点用不到，留给将来需要读头的用例。 */
  header?: Record<string, string>
  /** 微信侧的错误描述（`request:ok` / `request:fail timeout`……）。 */
  errMsg?: string
}

/** `wx.request` 的 fail 回调参数形状。 */
export interface WxRequestFailResult {
  errMsg: string
}

/** `wx.request` 的 options —— 测试**断言**的就是它（发出了什么请求）。 */
export interface WxRequestOptions {
  url: string
  method?: string
  data?: unknown
  header?: Record<string, string>
  timeout?: number
  success?: (res: WxRequestSuccessResult) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

export interface WxLoginSuccessResult {
  code: string
  errMsg?: string
}

export interface WxLoginOptions {
  timeout?: number
  success?: (res: WxLoginSuccessResult) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.switchTab` 的 options —— 柜机页的「我的订单」出口用它。 */
export interface WxSwitchTabOptions {
  /** ⚠️ 必须以 `/` 开头的页面路径，且**必须**是 `app.json` 的 `tabBar.list[].pagePath` 之一。 */
  url: string
  success?: (res: { errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.navigateTo` / `wx.redirectTo` 的 options —— 形状相同，一个类型够用。 */
export interface WxNavigateToOptions {
  /**
   * ⚠️ **不能是 tabBar 页**（`wx.navigateTo` 对 tabBar 页**静默失败**）——
   * 这也正是 `wx.switchTab` 存在的原因（见 `WxSwitchTabOptions`）。
   */
  url: string
  success?: (res: { errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.stopPullDownRefresh` 的 options —— 列表页下拉刷新结束。 */
export interface WxStopPullDownRefreshOptions {
  success?: (res: { errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/**
 * `wx.pageScrollTo` 的 options —— 附近页点 marker 后把对应站点卡滚进视野。
 *
 * ⚠️ 用 `selector`（2.7.3 起）而不是先 `createSelectorQuery` 量位置：后者要多一个
 * 未编排即抛错的桩，且测量与滚动之间还隔着一次异步；`selector` 让「滚到哪张卡」
 * 直接成为一次可断言的平台调用。
 */
export interface WxPageScrollToOptions {
  selector?: string
  scrollTop?: number
  duration?: number
  success?: (res: { errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.navigateBack` 的 options —— 导航栏 `back()` 的缺省行为。 */
export interface WxNavigateBackOptions {
  delta?: number
  success?: (res: { errMsg: string }) => void
  fail?: (res: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.getMenuButtonBoundingClientRect()` 的返回 —— 导航栏胶囊避让的几何来源。 */
export interface WxMenuButtonRect {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

/** `wx.getWindowInfo()` —— 只列导航栏用到的字段。 */
export interface WxWindowInfo {
  windowWidth: number
}

/** `wx.getDeviceInfo()` —— 只列 Vant 系统信息合成用到的字段。 */
export interface WxDeviceInfo {
  platform: string
}

/** `wx.getAppBaseInfo()` —— 只列 Vant 系统信息合成用到的字段。 */
export interface WxAppBaseInfo {
  SDKVersion: string
}

/** `wx.scanCode` 的 options —— 通道 B。 */
export interface WxScanCodeOptions {
  onlyFromCamera?: boolean
  scanType?: string[]
  success?: (res: { result: string; scanType?: string; errMsg?: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.getLocation` 的成功结果 —— 只需本仓库用到的字段。 */
export interface WxGetLocationSuccessResult {
  latitude: number
  longitude: number
  speed?: number
  accuracy?: number
  altitude?: number
  verticalAccuracy?: number
  horizontalAccuracy?: number
  errMsg?: string
}

/**
 * `wx.getLocation` 的 options。
 *
 * ⚠️ `type` 必须是 `gcj02` 才与 `<map>` / `wx.openLocation` 同一坐标基准；
 * 测试通过断言它来钉住这一点。
 */
export interface WxGetLocationOptions {
  type?: 'wgs84' | 'gcj02'
  altitude?: boolean
  isHighAccuracy?: boolean
  highAccuracyExpireTime?: number
  success?: (res: WxGetLocationSuccessResult) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.openLocation` 的 options —— 站点导航；无定位授权也可用。 */
export interface WxOpenLocationOptions {
  latitude: number
  longitude: number
  scale?: number
  name?: string
  address?: string
  success?: (res: { errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.getSetting` / `wx.openSetting` 的授权快照。 */
export interface WxAuthSetting {
  authSetting: Record<string, boolean | undefined>
  errMsg?: string
}

/** `wx.openSetting` / `wx.getSetting` 的 options。 */
export interface WxSettingOptions {
  success?: (res: WxAuthSetting) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/**
 * `wx.showModal` / `wx.showToast` 的 options。
 *
 * ⚠️ 它们出现在桩里的**唯一**理由是让「**不该弹窗**」这条断言写得出来 ——
 * 契约把 `online = false` 与余位 0 定为**正常响应**，而「做成错误弹窗」
 * 恰恰是最像「功能正常」的那种退化（弹窗真的弹出来了，手测不会觉得有问题）。
 * 有了这两个桩，「一次都没弹过」就是一条可执行的事实。
 */
export interface WxShowModalOptions {
  title?: string
  content?: string
  showCancel?: boolean
  success?: (res: { confirm: boolean; cancel: boolean }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

export interface WxShowToastOptions {
  title?: string
  icon?: string
  duration?: number
  success?: (res: { errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

// ─────────────────────────────────────────────────────────────────────────────
// #74 传输层 / 头像缓存需要的新 API —— 与既有桩同一条纪律：**未编排即抛错**。
// ─────────────────────────────────────────────────────────────────────────────

/** `wx.uploadFile` 的 success 回调参数形状（`data` 是**字符串**，不是对象）。 */
export interface WxUploadFileSuccessResult {
  data: string
  statusCode: number
  errMsg: string
}

/** `wx.uploadFile` 的 options —— 测试断言「只带 file part、无 formData、无 timeout」。 */
export interface WxUploadFileOptions {
  url: string
  filePath: string
  name: string
  header?: Record<string, string>
  formData?: Record<string, unknown>
  timeout?: number
  success?: (res: WxUploadFileSuccessResult) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.uploadFile` 的返回 —— 只列调用方真正会用的 `abort()`。 */
export interface WxUploadTask {
  abort: () => void
}

/** `wx.downloadFile` 的 success 回调参数形状。 */
export interface WxDownloadFileSuccessResult {
  filePath: string
  tempFilePath: string
  statusCode: number
  errMsg: string
}

/** `wx.downloadFile` 的 options。 */
export interface WxDownloadFileOptions {
  url: string
  filePath?: string
  header?: Record<string, string>
  timeout?: number
  success?: (res: WxDownloadFileSuccessResult) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.downloadFile` 的返回 —— 只列调用方真正会用的 `abort()`。 */
export interface WxDownloadTask {
  abort: () => void
}

/** `wx.compressImage` 的 options —— 含 2.26.0 起的 `compressedWidth/Height`。 */
export interface WxCompressImageOptions {
  src: string
  quality?: number
  compressedWidth?: number
  compressedHeight?: number
  success?: (res: { tempFilePath: string; errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `wx.getImageInfo` 的 success 结果 —— 只列本仓库用到的字段。 */
export interface WxGetImageInfoSuccessResult {
  width: number
  height: number
  path?: string
  type?: string
  orientation?: string
  errMsg?: string
}

/** `wx.getImageInfo` 的 options。 */
export interface WxGetImageInfoOptions {
  src: string
  success?: (res: WxGetImageInfoSuccessResult) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/** `FileSystemManager.stat` 的 Stats —— 只列字节数。 */
export interface WxStats {
  size: number
}

interface WxFsCallbackOptions {
  success?: () => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

export interface WxFsAccessOptions extends WxFsCallbackOptions {
  path: string
}

export interface WxFsRenameOptions extends WxFsCallbackOptions {
  oldPath: string
  newPath: string
}

export interface WxFsCopyFileOptions extends WxFsCallbackOptions {
  srcPath: string
  destPath: string
}

export interface WxFsMkdirOptions extends WxFsCallbackOptions {
  dirPath: string
  recursive?: boolean
}

export interface WxFsUnlinkOptions extends WxFsCallbackOptions {
  filePath: string
}

export interface WxFsReaddirOptions {
  dirPath: string
  success?: (res: { files: string[]; errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

export interface WxFsStatOptions {
  path: string
  recursive?: boolean
  success?: (res: { stats: WxStats; errMsg: string }) => void
  fail?: (err: WxRequestFailResult) => void
  complete?: () => void
}

/**
 * `FileSystemManager` —— 只列本仓库 #74 用到的成员。
 *
 * ⚠️ 同步 / 异步两套都列：缓存命中要**同步**判存在（命中必须同步返回本地路径，
 * 否则头像位会先闪一下默认图），而落盘 / 清理走异步。
 */
export interface WxFileSystemManager {
  access: Mock<(options: WxFsAccessOptions) => void>
  accessSync: Mock<(path: string) => void>
  rename: Mock<(options: WxFsRenameOptions) => void>
  renameSync: Mock<(oldPath: string, newPath: string) => void>
  copyFile: Mock<(options: WxFsCopyFileOptions) => void>
  mkdir: Mock<(options: WxFsMkdirOptions) => void>
  unlink: Mock<(options: WxFsUnlinkOptions) => void>
  readdir: Mock<(options: WxFsReaddirOptions) => void>
  stat: Mock<(options: WxFsStatOptions) => void>
  statSync: Mock<(path: string, recursive?: boolean) => WxStats>
}

/** `wx.*` 全局的形状。刻意只列本仓库会碰到的成员 —— 用不到的 API 不预先编造。 */
/** `installWxStub()` 的返回：桩本身，外加一个手动卸载口。 */
export interface InstalledWxStub extends WxStub {
  /** 手动卸载。正常不需要 —— `test/support/setup.ts` 会逐测试自动卸载。 */
  uninstall: () => void
}

export interface WxStub {
  /** 本地用户目录 —— 缓存 / pending 路径的根（`wx.env.USER_DATA_PATH`）。 */
  env: { USER_DATA_PATH: string }
  login: Mock<(options: WxLoginOptions) => void>
  getStorageSync: Mock<(key: string) => unknown>
  setStorageSync: Mock<(key: string, value: unknown) => void>
  removeStorageSync: Mock<(key: string) => void>
  request: Mock<(options: WxRequestOptions) => void>
  uploadFile: Mock<(options: WxUploadFileOptions) => WxUploadTask>
  downloadFile: Mock<(options: WxDownloadFileOptions) => WxDownloadTask>
  compressImage: Mock<(options: WxCompressImageOptions) => void>
  getImageInfo: Mock<(options: WxGetImageInfoOptions) => void>
  getFileSystemManager: Mock<() => WxFileSystemManager>
  switchTab: Mock<(options: WxSwitchTabOptions) => void>
  navigateTo: Mock<(options: WxNavigateToOptions) => void>
  redirectTo: Mock<(options: WxNavigateToOptions) => void>
  navigateBack: Mock<(options?: WxNavigateBackOptions) => void>
  stopPullDownRefresh: Mock<(options?: WxStopPullDownRefreshOptions) => void>
  pageScrollTo: Mock<(options: WxPageScrollToOptions) => void>
  scanCode: Mock<(options: WxScanCodeOptions) => void>
  getLocation: Mock<(options: WxGetLocationOptions) => void>
  openLocation: Mock<(options: WxOpenLocationOptions) => void>
  getSetting: Mock<(options?: WxSettingOptions) => void>
  openSetting: Mock<(options?: WxSettingOptions) => void>
  getWindowInfo: Mock<() => WxWindowInfo>
  getDeviceInfo: Mock<() => WxDeviceInfo>
  getAppBaseInfo: Mock<() => WxAppBaseInfo>
  getMenuButtonBoundingClientRect: Mock<() => WxMenuButtonRect>
  showModal: Mock<(options: WxShowModalOptions) => void>
  showToast: Mock<(options: WxShowToastOptions) => void>
}

/** 未编排调用时的兜底错误 —— 让「忘了编排」在测试输出里一眼可辨。 */
class UnstubbedWxCall extends Error {
  constructor(method: string) {
    super(
      `wx.${method} 被调用了，但这个测试没有编排它的返回值。\n` +
        `    → 用 wxStub.${method}.mockResolvedValueOnce(...) 逐次编排，` +
        `或在断言里显式承认它不该被调用（expect(wxStub.${method}).not.toHaveBeenCalled()）。`,
    )
    this.name = 'UnstubbedWxCall'
  }
}

/** 构造一个「未编排即失败」的 mock：调用它只会抛出 UnstubbedWxCall。 */
function unstubbed<TArgs extends unknown[]>(method: string): Mock<(...args: TArgs) => void> {
  return vi.fn((..._args: TArgs) => {
    throw new UnstubbedWxCall(method)
  })
}

/** 同上，但返回一个**有值**的 API（如 `uploadFile` 的 `UploadTask`）。 */
function unstubbedResult<TArgs extends unknown[], TResult>(
  method: string,
): Mock<(...args: TArgs) => TResult> {
  return vi.fn((..._args: TArgs): TResult => {
    throw new UnstubbedWxCall(method)
  })
}

/** 造一份 `wx.request` 的成功响应。默认 `200` —— 业务错误也走 200。 */
export function jsonResponse(
  body: unknown,
  statusCode = 200,
  header: Record<string, string> = { 'content-type': 'application/json' },
): WxRequestSuccessResult {
  return { statusCode, data: body, header, errMsg: 'request:ok' }
}

/** 造一份 `wx.request` 的失败结果（网络不通 / 超时 —— 两者在微信侧都是 `fail`）。 */
export function networkFailure(errMsg = 'request:fail timeout'): WxRequestFailResult {
  return { errMsg }
}

/**
 * 把一个「回话结果」包成回调式 API 要的函数。
 *
 * 为什么需要它：`wx.login` / `wx.request` **不返回 Promise** —— 它们把结果交给
 * `options.success` / `options.fail`。所以 `mockResolvedValueOnce(...)` 对它们毫无作用
 * （见文件头约束 3）。`reply()` 把结果转成「拿到 options 就回调」的实现，
 * 这才是这两个 API 的编排方式。
 *
 * @param result 成功回调的入参（`wx.login` 得 `{ code }`，`wx.request` 得 `{ statusCode, data }`）
 * @param ok `false` 时改走 `options.fail`（网络不通 / 超时）
 * @param delayMs 可选延迟：给「刷新还在飞」这类时序断言用；不传则下一个微任务就回话
 */
export function reply<T>(result: T, ok = true, delayMs?: number): (options: {
  success?: (r: T) => void
  fail?: (r: T) => void
  complete?: () => void
}) => void {
  return (options) => {
    const fire = (): void => {
      if (ok) options.success?.(result)
      else options.fail?.(result)
      options.complete?.()
    }
    if (delayMs === undefined) queueMicrotask(fire)
    else setTimeout(fire, delayMs)
  }
}

/**
 * 把 `wx` 全局装进 `globalThis`，返回可直接编排与断言的桩。
 *
 * ⚠️ **调用方不必自己清理。** 每个测试结束后由 `test/support/setup.ts` 卸载（`afterEach`），
 * 因此单个测试改的桩状态不会泄漏到下一个测试 —— 这是 issue #16 的一条验收标准。
 * 需要手动卸载时用返回的 `uninstall`。
 */
export function installWxStub(): InstalledWxStub {
  const host = globalThis as unknown as Record<string, unknown>

  // storage 的默认实现：一个真的会读写的内存表。
  // 为什么默认不是「未编排即失败」：storage 的语义就是读回自己写过的东西，
  // 让每个用例都手写一遍 getStorageSync 的返回值只会把真实验为噪音。
  //
  // ⚠️ 需要「storage 里本来就有 token」时用下面导出的 `seedStorage()`，**不要**
  // `getStorageSync.mockImplementation(...)` —— 那会整个替换掉内存表的读取实现，
  // 于是 `setStorageSync` 再写什么都读不回来。「重放必须带刷新后的新 access」
  // 这类断言会因此假失败（第一次请求的旧令牌被读了一辈子）。
  const memory = new Map<string, unknown>()

  const stub: WxStub = {
    // 本地用户目录用固定值 —— 让「文件落在哪个路径」在断言里可读且稳定。
    env: { USER_DATA_PATH: '/USER_DATA' },
    login: unstubbed<[WxLoginOptions]>('login'),
    getStorageSync: vi.fn((key: string) => memory.get(key)) as Mock<(key: string) => unknown>,
    setStorageSync: vi.fn((key: string, value: unknown) => {
      memory.set(key, value)
    }),
    removeStorageSync: vi.fn((key: string) => {
      memory.delete(key)
    }),
    request: unstubbed<[WxRequestOptions]>('request'),
    // #74 三条通道里的另外两条 —— 同样未编排即抛错；返回 Task 供 abort 语义测试。
    uploadFile: unstubbedResult<[WxUploadFileOptions], WxUploadTask>('uploadFile'),
    downloadFile: unstubbedResult<[WxDownloadFileOptions], WxDownloadTask>('downloadFile'),
    // 图片流水线的两个平台 API。未编排即抛错，让「没压缩 / 没量尺寸」当场现形。
    compressImage: unstubbed<[WxCompressImageOptions]>('compressImage'),
    getImageInfo: unstubbed<[WxGetImageInfoOptions]>('getImageInfo'),
    // 文件系统管理器本身也是未编排即抛错 —— 测试必须显式给出一个内存盘。
    getFileSystemManager: unstubbedResult<[], WxFileSystemManager>('getFileSystemManager'),
    // ⚠️ 未编排即失败（与 `login` / `request` 同一条纪律）：柜机页的「我的订单」出口
    // 若改回死按钮，这里会**抛错**而不是静默什么都不发生 —— 静默正是那个缺陷的症状。
    switchTab: unstubbed<[WxSwitchTabOptions]>('switchTab'),
    // ⚠️ 三个跳转 API **同一条纪律**，理由在柜机页上尤其硬：
    //   • `navigateTo` / `redirectTo` —— 等待态的移交**必须**是 `redirectTo`。
    //     一个静默返回的桩会让「用了 navigateTo」与「用了 redirectTo」都绿，
    //     而那个差别是「返回键能不能退回柜机页再开一次门」。
    //   • `scanCode` —— 入口失效页的「重新扫码」是用户唯一的出路；静默成功等于死按钮。
    navigateTo: unstubbed<[WxNavigateToOptions]>('navigateTo'),
    redirectTo: unstubbed<[WxNavigateToOptions]>('redirectTo'),
    // 导航栏的「返回」是缺省行为：未编排即抛错，避免把「没实现」伪装成「调了但无栈可退」。
    navigateBack: unstubbed<[WxNavigateBackOptions | undefined]>('navigateBack'),
    // 列表页下拉刷新结束 —— 与其它 API 同一条纪律：未编排即抛错，
    // 免得「没实现」被一个静默空调用伪装成「转圈已结束」。
    stopPullDownRefresh: unstubbed<[WxStopPullDownRefreshOptions | undefined]>('stopPullDownRefresh'),
    // 点 marker 后滚到对应站点卡 —— 未编排即抛错，避免「选中了但列表没动」被静默放过。
    pageScrollTo: unstubbed<[WxPageScrollToOptions]>('pageScrollTo'),
    scanCode: unstubbed<[WxScanCodeOptions]>('scanCode'),
    // 定位只由用户点击触发 —— 未编排即抛错，让「页面自动请求定位」当场暴露。
    getLocation: unstubbed<[WxGetLocationOptions]>('getLocation'),
    // 导航与定位授权是两条独立路径：导航不需要位置授权。
    openLocation: unstubbed<[WxOpenLocationOptions]>('openLocation'),
    // 设置页只在用户点击「开启定位」时打开；未编排即抛错同样防自动调用。
    getSetting: unstubbed<[WxSettingOptions | undefined]>('getSetting'),
    openSetting: unstubbed<[WxSettingOptions | undefined]>('openSetting'),
    // 导航栏 attached 的胶囊几何来源 —— 与其它 API 一样「未编排即失败」，
    // 免得几何算成 0 还静默通过（标题会压到胶囊底下）。
    //
    // ⚠️ 这里**故意不提供** `wx.getSystemInfoSync`：它自基础库 2.20.1 起已废弃，
    // 仓库里任何一处再调用它都应该在测试里直接现形（未定义而抛错），
    // 而不是靠一条「别用」的注释。
    getWindowInfo: unstubbed<[]>('getWindowInfo'),
    getDeviceInfo: unstubbed<[]>('getDeviceInfo'),
    getAppBaseInfo: unstubbed<[]>('getAppBaseInfo'),
    getMenuButtonBoundingClientRect: unstubbed<[]>('getMenuButtonBoundingClientRect'),
    // ⚠️ 这两个是**故意**未编排即失败的，与上面几个的方向相反：
    // 它们的正确用量是**零次**（柜机不可用与余位 0 是**正常响应**，
    // 而通用错误弹窗正是最像「功能正常」的退化）。未编排即抛错让
    // 「一次都不该弹」这件事在**任何**用例里都自动成立 —— 而不必每个用例都写一遍断言。
    showModal: unstubbed<[WxShowModalOptions]>('showModal'),
    showToast: unstubbed<[WxShowToastOptions]>('showToast'),
  }

  // ⚠️ 预置值走**内存表**而不是覆盖 mock：读写仍然是一张表，语义完整。
  seedStorageInto = (key: string, value: unknown): void => {
    memory.set(key, value)
  }

  host.wx = stub
  // ⚠️ 用**身份**登记归属，而不是鸭子类型判别。见 installedStub 的注释。
  owned = stub

  return Object.assign(stub, { uninstall: uninstallWxStub }) as InstalledWxStub
}

/**
 * 往**当前**已安装的桩的 storage 内存表里预置一个值（如「冷启动时 token 已经在」）。
 *
 * ⚠️ 它是**函数**而不是 `installWxStub()` 的返回成员：`memory` 是每次安装新造的闭包，
 * 而「预置」这件事只在装完之后才有意义。写成返回成员会诱导出
 * `installWxStub().seed(...)` 这种丢掉其他成员的链式写法。
 *
 * @throws 还没装桩就调用时 —— 静默无效会让用例变成一条假通过的断言。
 */
export function seedStorage(key: string, value: unknown): void {
  if (seedStorageInto === undefined) {
    throw new Error('seedStorage() 必须在 installWxStub() 之后调用。')
  }
  seedStorageInto(key, value)
}

/** 当前桩的内存表写入口 —— `installWxStub()` 逐次装填；`uninstallWxStub()` 清空。 */
let seedStorageInto: ((key: string, value: unknown) => void) | undefined

/**
 * 当前由本模块装在 `globalThis` 上的桩 —— 靠**引用相等**判断归属。
 *
 * ⚠️ 曾经这里用鸭子类型（「有这 5 个 key 就算我们的」），后果是 `uninstallWxStub()` 会
 * 删掉**测试自己 set 的任何**同形状对象 —— 而注释恰恰写着「不覆盖测试自己 set 的对象」。
 * 引用相等没有这个问题：只有本模块亲手装进去的那个对象才会被卸载。
 */
let owned: WxStub | undefined

/** 当前装在 `globalThis` 上的桩；没装、或装的是别人 set 的对象时为 `undefined`。 */
export function currentWxStub(): WxStub | undefined {
  return owned
}

/** 卸载 `globalThis` 上的桩（由 setup 文件逐测试调用）。只卸载本模块装的。 */
export function uninstallWxStub(): void {
  const host = globalThis as unknown as Record<string, unknown>
  if (owned !== undefined && host.wx === owned) delete host.wx
  owned = undefined
  // ⚠️ 一起清掉预置入口：留着会让**下一个**用例的 `seedStorage()` 悄悄写进
  // 上一个用例已经废弃的内存表，然后读不到 —— 症状是「预置了 token 却像没预置」。
  seedStorageInto = undefined
}
