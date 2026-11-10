// 请求层的**配置** —— 免鉴权端点名单与 baseUrl 解析。
//
// ⚠️ **登录 / 刷新两条**豁免是**源码核实过的事实**，不是推断：
// `java/smart-locker/src/main/java/com/zhichu/common/config/WebMvcConfig.java:46-47`：
//
//     registry.addInterceptor(appAuthInterceptor)
//             .addPathPatterns("/api/app/v1/**")
//             .excludePathPatterns("/api/app/v1/auth/login", "/api/app/v1/auth/refresh")
//
// 用户端路径下**只有这两个**被排除在 `AppAuthInterceptor` 之外。
// （管理端那两行另有 `/api/v1/auth/logout`，与本端无关 —— 别把 `13.3` 抄进来：
//  本端一期不接 `13.3`，且它**不在**用户端豁免名单里。）
//
// ⚠️ **内容端点**（`GET /contents/{key}`）是 spec #57 §13 新定义的**免鉴权**端点
// （后端待建）。免鉴权是硬要求：登录链失败时 `failure-exit` 必须还能打开计费 / FAQ。
// 它不能塞进 `AUTH_EXEMPT_PATHS`：路径带 `{key}`，不是固定串；因此单独维护一个**前缀**名单。

/** 用户端 API 前缀。`WebMvcConfig` 的拦截范围是 `/api/app/v1/**`。 */
export const API_PREFIX = '/api/app/v1'

/**
 * `13.1` 登录的路径 —— **豁免名单里那两个**。
 *
 * ⚠️ 之所以单独导出常量（而不只是塞在 `AUTH_EXEMPT_PATHS` 数组里）：`api/auth.ts`
 * 要用同一个字符串去发请求，两边各写一遍字面量就有漂移空间 —— 而**豁免名单错了就是
 * 鉴权缺口**。路径只有一个家，`api/` 从这里 import。
 */
export const LOGIN_PATH = `${API_PREFIX}/auth/login`

/** `13.2` 刷新的路径。见 `LOGIN_PATH` 的注释。 */
export const REFRESH_PATH = `${API_PREFIX}/auth/refresh`

/**
 * 用户端文件端点基路径 —— `POST /api/app/v1/files`（上传）与
 * `GET /api/app/v1/files/{id}`（读）共用同一个前缀。
 *
 * ⚠️ 与登录路径同一条纪律：路径只有一个家。`api/files.ts` 从这里拼请求，
 * `utils/avatar-cache.ts` 从这里派生「头像地址」的判别正则 —— 两处各写一遍
 * `/api/app/v1/files` 就有「缓存判据认得出、请求打偏」的漂移空间。
 *
 * ⚠️ 它**不在**免鉴权名单里：读端点只认 app 令牌，且只能读本人上传。
 */
export const FILES_PATH = `${API_PREFIX}/files`

/**
 * 内容端点的基路径 —— **免鉴权新端点**（spec #57 §13，后端待建）。
 *
 * ⚠️ 单独导出常量而不是在 `api/contents.ts` 里写一遍：路径只有一个家，
 * 豁免前缀由它派生；两处各写一遍字面量就有「名单放行、请求打偏」的漂移空间。
 *
 * ⚠️ 它**不属于** `AUTH_EXEMPT_PATHS` 那条源码核实过的登录豁免 —— 那条名单的每一项
 * 都必须能在后端 `WebMvcConfig` 里逐字找到。内容端点的免鉴权依据是 spec 的契约硬要求，
 * 后端落地时也必须保持免鉴权；这条注释就是给后端实现者的对照点。
 */
export const CONTENTS_PATH = `${API_PREFIX}/contents`

/**
 * 内容端点的**免鉴权前缀** —— 末尾的 `/` 是刻意的。
 *
 * ⚠️ `isAuthExempt` 用 `startsWith` 判定，若前缀写成 `/contents`，
 * `/contents-evil` 也会被放行。加上 `/` 之后只匹配 `/contents/<key>`。
 */
export const CONTENTS_PATH_PREFIX = `${CONTENTS_PATH}/`

/**
 * ⚠️ **登录 / 刷新**免鉴权端点 —— 硬编码，不是配置项。
 *
 * 把它做成可配置的，等于给「后来者顺手把某个端点加进豁免」留了一个不需要改代码的入口；
 * 而这条名单的正确性完全依赖后端 `WebMvcConfig` 那一行，多一个就是鉴权缺口。
 * 改动它必须同时改后端源码 —— 这个成本是**刻意保留**的。
 *
 * ⚠️ 内容端点**不在**这里：它的路径是动态的，见 `CONTENTS_PATH_PREFIX`。
 */
export const AUTH_EXEMPT_PATHS: readonly string[] = [LOGIN_PATH, REFRESH_PATH]

/**
 * 免鉴权**前缀**名单 —— 那些路径带变量的端点。
 *
 * ⚠️ 目前只有内容端点。新增一项等于给一整棵路径树免鉴权，
 * 必须同时确认后端 `WebMvcConfig` 的 `excludePathPatterns` 覆盖同一批路径。
 */
export const AUTH_EXEMPT_PREFIXES: readonly string[] = [CONTENTS_PATH_PREFIX]

/** 路径是否属于免鉴权豁免（登录 / 刷新 / 内容端点）。 */
export function isAuthExempt(path: string): boolean {
  return (
    AUTH_EXEMPT_PATHS.includes(path) ||
    AUTH_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix))
  )
}

/**
 * 后端基地址 —— 线上后端。
 *
 * ⚠️ 一期**没有环境切换机制**：地址先落成常量，等真有测试环境时再引入开关。
 * 不预先编造 `env` 参数或取值函数 —— 那会造出一个「看起来能配、其实没人配」
 * 的旋钮（ADR-0002 的克制取向）。
 *
 * ⚠️ 取值必须是**备案过的 `https` 域名**：正式版小程序里明文 `http` 与非备案域名
 * 一律被拦。`localhost` 只在开发者工具里成立（真机上它指向手机自己）；改成本机
 * 局域网 IP 可以给同网真机联调，但这两种写法都**只属于本地调试，不提交**。
 */
export const BASE_URL = 'https://admin.fantasywy.xyz'
