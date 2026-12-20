**简体中文** | [English](README.en.md)

# Prompt Refine · 提示词增强

给 DeepSeek Harness 的输入框加一个 ✨ 按钮：点一下，把**还没发送的草稿**交给当前 Session 选中的模型，改写成更清晰、更有结构的提示词，然后原地替换草稿——同一颗按钮**原地变成 ↺**，再点一下就把原文放回去。输入区不新增任何一行字，布局零位移。

写提示词的麻烦往往不在"想做什么"，而在"怎么把它说清楚"。这个插件把口头化的草稿整理成「目标 / 背景与约束 / 具体要求 / 期望输出」这类有层次的表述，同时**不改变你的任何要求**——它只整理表达，不做需求脑补。

![Prompt Refine 功能示意](docs/preview.svg)

> English: adds a ✨ button to the DSH composer. It rewrites the unsent draft into a clearer, structured prompt using the model the current Session has selected, replaces the draft in place, and **the button itself morphs into a ↺ undo button** — one press puts the original back. There is no notice line: every outcome, including failures, is told on the button's tooltip and screen-reader label. The original intent is preserved and the rewrite is kept within 1.5× the original length.

## 特点

- **只整理，不改写**：保留专有名词、路径、代码片段、数值和格式要求；不新增需求、不删减要求、不替你做决定。
- **上下文即模型**：默认使用当前 Session 已选的模型，不需要额外配 key、也不会另起一个"小模型"；需要时可在设置里固定 provider/model。
- **零痕迹**：走插件自己的 HTTP 路由，不产生 slash 命令，不在会话里留命令卡片，也不会把草稿写进会话记录。
- **按钮自变形，一步撤回**：增强成功后 ✨ 原地变成 ↺——强调色描边 + 12% 同色淡底 + 同色图标，三样同时变，一眼能认出是撤回；点它把草稿换回增强前的原文，按钮立刻变回 ✨。你一动草稿，↺ 也会自动变回 ✨。
- **失败只说在按钮上**：出错时按钮变红（红图标 + 红色描边），原因只进 tooltip 和读屏标签；再点一次就是重试。改动草稿中任意一个字符，红态立刻消失。
- **超限只标注**：超过 `maxGrowthRatio`（默认 1.5×）照常应用，只在 ↺ 的提示里标注实际倍数。
- **不抢你的编辑**：请求在途时你改了草稿，结果会被丢弃，绝不覆盖你后来输入的内容。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DeepSeek Harness | `^0.3.0-rc.2`（见 `package.json` 的 `engines.dsh`） |
| 运行形态 | Web 窗口或桌面壳均可（路由以 `document.baseURI` 为基准解析） |
| 模型 | 当前 Session 已选模型，或按设置固定一个 provider + model |

无需构建、无需 `node_modules`：插件是纯 ESM 的双半包，依赖由 Harness 运行时提供。

## 安装

把本包放到本机任意位置（克隆仓库或解压），然后从**本地目录**安装，两种方式任选其一：

1. **让 Agent 装**：用 `plugin_manager` 的 `install_bundle`，`target` 传入 `prompt-refine` 目录的绝对路径，例如：

   ```
   <你的路径>/prompt-refine
   ```

2. **在界面里装**：打开 **插件（Plugins）** 面板，用「添加插件」选择本地目录 `prompt-refine`（不同版本的入口文案可能略有差异，认「本地目录 / local directory」即可）。

安装后刷新页面（或新开一个会话），✨ 按钮出现在输入框工具行左侧。插件**只注册一块 UI**：

| 位置 | 插槽 | 内容 |
| --- | --- | --- |
| 输入框工具行左侧 | `conversation.input.left` | ✨ 按钮（28×28 圆形，与宿主 `+` 同档；排在 `+`、权限、计划之后）。增强成功后**同一颗按钮**变成 ↺ |

卸载：在插件页停用或用 `plugin_manager` 移除。停用后按钮消失，已增强的草稿保持原样。

## 用法

1. 在输入框里写草稿（**不需要发送**）。
2. 点工具行左侧的 ✨。按钮立刻进入忙碌态：图标换成旋转弧，整体半透明、禁用，`aria-busy="true"`，tooltip 与读屏是 `正在增强提示词…`。
3. 成功：草稿被原地替换，按钮变成 ↺ 撤回态。它的 tooltip 与读屏标签写成一行数字：

   ```
   已增强 · 312 字 → 407 字（1.3×）· 点一下撤回
   ```

   超过 `maxGrowthRatio` 时同一位置换成另一句（`562 / 312 ≈ 1.8`），但**照样应用**：

   ```
   已增强 · 312 字 → 562 字（1.8×，超过 1.5×）· 点一下撤回
   ```

   两句都逐字取自 `locale/zh.json` 的 `button.undoHint` / `button.undoOverHint`；倍数与上限各四舍五入到两位小数再去掉多余的零（`formatRatio` / `formatLimit`），所以是 `1.3×`、`1.5×` 而不是 `1.30×`。
4. 点 ↺：草稿换回这一次增强之前的原文，按钮立刻变回 ✨。读屏会播报 `已撤回为原草稿`——视觉上不出现任何文字；这句话只在草稿仍等于刚还原的原文时可读，你一敲键它就退休。
5. 增强后手动改草稿：↺ 立刻变回 ✨（判断依据是**文本**，不是编辑次数）。把草稿改回一模一样的文本，↺ 会重新出现，这是有意行为，见「已知限制」。

### 按钮的六种状态

一次渲染只命中一个状态，从上到下取第一个匹配项：

| 优先级 | 状态 | 什么时候 | 外观 | 点击 |
| --- | --- | --- | --- | --- |
| 1 | `busy` 忙碌 | 请求在途 | 旋转弧（`ps-spin` 800ms；`prefers-reduced-motion` 下放慢到 2400ms），`opacity:.5`，禁用 | 无（禁用） |
| 2 | `undo` 撤回 | 有增强记录，且归一化后的当前草稿文本 == 记录里的改写文本 | ↺ + 强调色（`--dsw-alias-state-business-primary`）1.5px 内描边 + 12% 同色淡底（hover 加深到 18%）+ 同色图标 | 回滚到增强前原文 |
| 3 | `empty` 空 | 草稿 `trim()` 后为空 | ✨，禁用、半透明 | 无（禁用） |
| 4 | `too-long` 超长 | 已知上限，且草稿码点数 > 上限 | ✨，禁用、半透明 | 无（禁用） |
| 5 | `error` 错误 | 有失败记录，且该记录绑定的草稿版本 == 当前版本 | ✨ 红图标 + 红色 1.5px 内描边 | 重试增强 |
| 6 | `ready` 就绪 | 其余情况 | ✨，常规态（含 hover 底、键盘焦点环） | 增强 |

撤回态的三种视觉变化同时发生（底色、描边、图标色），都取同一个强调色 token；错误态只换图标色与描边色，不铺强调色底（它是可点的普通按钮，hover 时仍用与就绪态同一套宿主 hover 底色）；忙碌态**不加描边**，保持宿主的禁用观感。

### 按钮不可用 / 直接给提示的情况

| 情况 | 表现 |
| --- | --- |
| 草稿为空 | 按钮禁用，`title` 与读屏为 `请先输入内容再增强` |
| 正在请求 | 按钮禁用并显示忙碌态 |
| 草稿超过 `maxInputChars` | 首次点击由服务端返回 413，按钮学到上限后转为禁用（`too-long`），`title` 写明上限 |
| 任意失败（`error` 红态） | ✨ 转红：红图标 + 红色 1.5px 内描边；原因只进 tooltip 与读屏标签，不占一行可见文字。红态绑定出错那一刻的草稿版本——点红色按钮就是重试，改一下草稿红态立刻消失 |
| ↳ 当前 Session 还没选模型 | `title` 与读屏为 `当前会话还没有选择模型，无法增强`；选好模型后点红按钮重试 |
| ↳ 模型服务不可用 / 超时 | `title` 给出对应原因（`模型服务不可用` / `模型响应超时，请重试`），草稿不动 |
| ↳ 插件路由不可达（Host 半未装载） | `title` 为 `无法连接插件服务，请稍后重试` |
| ↳ 宿主准入拒绝（登录凭据缺失或失效等） | 宿主在路由之前直接回纯文本 401/403；按钮 `title` 为 `登录校验未通过，请刷新页面后重试`（`error.unauthorized`），草稿不动 |
| 等待期间你又改了草稿 | 结果被丢弃，草稿保持你改后的内容；**不报错、不转红**（红态只对出错那一刻的草稿有效，不能跟着人走） |

### 键盘与读屏

- 按钮内**没有可见文字**，`aria-label` 始终是一句完整的话（`title` 与它同源，原生 tooltip 和读屏不会打架）。就绪态与撤回态另带一句 `aria-description`：就绪态补副作用说明（`用当前模型重写草稿（会覆盖草稿，可撤回）`），撤回态补一个短动作名（`撤回增强`）——撤回态的 label 已经是一整句数字（`已增强 · 312 字 → 407 字（1.3×）· 点一下撤回`），再往里塞一个动作名只会让这句话更难读。`aria-description` 不参与可访问名计算，也不会产生可见文字。
- 键盘 Tab 到按钮时画焦点环（`2px` 宿主焦点色 + 2px offset），鼠标点击不留环。
- 每次状态切换都会经一个视觉隐藏的 `role="status" aria-live="polite"` 区域播报该状态的整句文案，所以「忙碌 → 撤回」「忙碌 → 错误」这类转变不只是视觉变化。

## 设置项

设置位置：**设置（Settings）→ 插件（Plugins）→ prompt-refine**，改完即时生效。

| 设置项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `provider` | string | `''` | 路由的 provider id。留空 = 跟随当前 Session 选中的模型 |
| `model` | string | `''` | 该 provider 下的模型 id。留空 = 跟随当前 Session 选中的模型 |
| `reasoningEffort` | string | `''` | 推理强度。留空 = 用 provider 自己的默认值 |
| `maxGrowthRatio` | number | `1.5` | 超过这个倍数只在 ↺ 的提示里标注，**不拦截**替换 |
| `timeoutMs` | number | `60000` | 单次请求超时（毫秒，实际下限 1000） |
| `maxInputChars` | number | `20000` | 接受的最长草稿，按 Unicode 码点计（一个汉字 / emoji 记 1） |
| `temperature` | number | `0.3` | 改写温度；值越低越贴近原文措辞，`0` 表示确定性输出 |
| `systemPrompt` | string | `''` | 非空时整体替换内置的中文改写指令 |

补充说明：

- `provider` / `model` / `reasoningEffort` 是 **volatile** 字段：设置页写入后立即生效，不会为改配置重启插件。三项都留空时，插件按「Session 当前模型 → 默认模型」的顺序取路由，两者都取不到就返回 `NO_MODEL_SELECTED`。
- 其余字段在**下一次请求**时生效。
- 服务端另有 64 KiB 的请求体硬上限，超过直接 413，与 `maxInputChars` 无关。
- `maxGrowthRatio` 与内置指令里的「1.5 倍」是两件事：内置 `DEFAULT_SYSTEM_PROMPT` 把 1.5 写死在指令文本里，改 `maxGrowthRatio` 只改按钮提示里的标注与 `overLimit` 标记，不会改变模型被要求写多长。想让模型按别的比例写，得用 `systemPrompt` 覆盖指令。

## 工作原理

插件是一个 bundle 里的两半，装一次、两半各自生效：

```
prompt-refine/
├── index.js     Host 半：POST /prompt-refine/refine
└── client.js    Client 半：按钮（六态自变形，浏览器，无需构建）
```

**Client 半**通过 `window.__ModuleLoader__.load()` 注册，只 `require('react')`，向**一个**插槽注入按钮组件，并把草稿 `POST` 给 Host。路由地址以 `document.baseURI` 的目录形式为基准解析成相对路径，因此同一份代码在 Web 窗口（`http://…`）和桌面壳（`dsh-app://app/`）里都能用——宿主自己的插件路由不发 CORS 头，只有页面同源基址能同时满足两者。请求本身有 90 秒兜底（高于 Host 默认的 60 秒），只在 Host 完全不响应时触发。

每个 Session 在内存里维护四张表：`records`（本轮增强快照）、`busy`、`errors`（最近一次失败，含它绑定的草稿版本）、`limits`（从拒绝里学到的字数上限）。渲染函数只**读**这些表，任何写入都只发生在点击回调及其发起的请求链里。

**Host 半**只依赖 `webServer`：

1. 路由以 `auth: 'required'` 注册到 `webServer`：Host/Origin 栅栏与浏览器凭据准入都由 `webServer` 在路由之前完成，并把通过准入的 owner `peer` 作为第三个参数传给 handler；handler 只再校验 principal（`peer?.principal?.kind === 'owner'`），否则回 JSON 403 `{ ok: false, code: 'FORBIDDEN', message: 'owner access required' }`。插件自己不再调用已移除的 `connection.requestRejection`。
2. 校验 `content-type: application/json`，限长读入请求体。
3. 校验草稿非空、不超过 `maxInputChars`（超限时把 `limit` 一起回给浏览器，按钮据此学会上限）。
4. 解析路由：`provider`+`model` 都在就用配置，否则取 `agent.model.current()`，再兜底 `agentDefaultModel.currentSelection()`。
5. 调用 `llm.prepareCall()` + `call.stream()`，用 `BlockAssembler` 取文本块；`maxTokens = min(4096, ceil(字符数 / 2) + 256)`；`purpose: 'prompt-refine'` 只作为适配器透传的元数据。
6. 剥掉模型可能自带的代码围栏与「重写结果：」之类前缀，按 Unicode 码点算长度和倍数，返回文本。

接口契约：

```
POST /prompt-refine/refine
  body: { sessionId: string, draft: string }

  200: { ok: true, text, ratio, originalLength, refinedLength,
         maxGrowthRatio, overLimit, model: { provider, model } }
  4xx/5xx: { ok: false, code, message, ... }
```

失败码：`NO_MODEL_SELECTED`(409)、`EMPTY_DRAFT`(400)、`INPUT_TOO_LONG`(413)、`PAYLOAD_TOO_LARGE`(413)、`INVALID_JSON`(400)、`UNSUPPORTED_MEDIA_TYPE`(415)、`PROMPT_REFINE_TIMEOUT`(504)、`LLM_UNAVAILABLE`(503)、`MODEL_ERROR`(502)，以及路由内 owner 校验失败时的 `FORBIDDEN`(403)。

宿主自己的准入发生在路由之前：未通过时由 `webServer` 直接回**纯文本** 401 / 403 / 503（例如登录凭据缺失或失效、来源或身份不被允许、WebServer 尚未就绪），不会进入插件的 handler，也不是上面的 JSON 结构。客户端因此按「响应体解析失败 + 状态码」区分：401 / 403 映射为 `error.unauthorized`（`登录校验未通过，请刷新页面后重试`），503 与其他非 JSON 响应仍映射为 `error.network`（`无法连接插件服务，请稍后重试`）。handler 内的 `FORBIDDEN` 是 JSON，按未识别失败码落到通用的 `error.unknown`。

两种「太长」不是一回事，别混：

| 失败码 | 计量单位 | 载荷字段 | 按钮怎么处理 |
| --- | --- | --- | --- |
| `INPUT_TOO_LONG` | **字符**（Unicode 码点） | `limit` | 记住这个上限，之后超限的草稿直接禁用（`too-long`），不再发请求 |
| `PAYLOAD_TOO_LARGE` | **字节**（请求体 64 KiB 硬上限） | `maxBytes` | 只报错、**不**记上限；显式说明是字节 |

`PAYLOAD_TOO_LARGE` 故意**不**复用 `limit`：64 KiB 字节和「草稿字数」不是一个量纲，把它当成字数上限会让按钮一直禁用，直到草稿涨到 65536 个字符——而 Host 根本不是按这个规则拒的。若 Host 较旧、没带 `maxBytes`，按钮回退成不插值的完整句子，不会显示空洞的占位符。

**为什么走 HTTP 路由而不是 slash 命令**：DSH 的 `ctx.remote.*` 是编译期白名单，第三方插件加不了命名空间；而 slash 命令会在会话里留下 `command/run` 卡片，并把整段重写结果写进 JSONL。插件自己的路由零痕迹，是官方 `dsh-host-open-in-app` 用的同一套做法。

### 内置改写指令

`systemPrompt` 留空时使用 `index.js` 里的 `DEFAULT_SYSTEM_PROMPT`，要点是四条硬约束：

1. 完整保留原始意图与全部具体要求——不新增、不删减、不改语义、不替用户做决定。
2. 长度不超过原文的 1.5 倍。
3. 使用与原文相同的语言。
4. 只输出重写后的提示词本身，不要解释、前后缀或代码围栏。

改写手法按需取舍：把隐含目标说清楚、把散落要求归类成「目标 / 背景与约束 / 具体要求 / 期望输出」、保留专有名词与代码片段、原文已清晰时只做轻微整理而不硬套模板。

想换成自己的风格（例如公司内部提示词规范、英文输出、特定模板），把整套指令写进 `systemPrompt` 即可，它会**整体替换**内置指令；此时上面四条约束不再自动生效，需要自己在指令里保留。

### 两个值得记下的设计取舍

- **判"还能不能撤回"用文本比对，不用草稿版本号**：插件自己调用 `setDraft` 也会抬高版本号，所以版本号分不清"这次改写是我写的"和"这是你后来改的"。改成比较归一化后的文本（`\r\n` 视为 `\n`、忽略末尾空白）就精确得多：`setDraft` 刚写完的草稿天然相等，你只要真的动了内容，↺ 立刻消失。代价就是你**把文本改回一模一样时 ↺ 会回来**——这被当作特性保留下来，因为此时撤回确实是无害且正确的。反过来，「错误」必须绑定版本号：红按钮只能待在该次失败对应的那段草稿上。
- **不留提示条，一切写在按钮上**：撤回入口做成输入卡片上方的一行文字，等于每次增强都给输入区加一块新高度——而「第一次写草稿」的场景恰恰最经不起布局跳动。改成按钮自变形后，收回入口的那颗按钮本来就是常驻控件，布局零位移；代价是状态必须靠形状与颜色区分，所以撤回态同时换图标、换描边、换底色，错误态同时换图标色与描边色，任一单独变化都不足以被一眼认出。

## 隐私

- 草稿从页面发到本机插件路由（同源 `POST`），再由 Host 转给你当前选中的 provider；如果那个 provider 是云端 API，草稿按该 provider 的原有条款被处理，插件不加任何额外的转发或留存。
- 插件自身不落盘、不打日志、不记录草稿内容，也不向任何其他端点发送数据。
- 这次请求**不写入会话记录**，不会出现在消息历史里。

## 已知限制

- **改回一模一样的文本，↺ 会回来**：撤回有效性按归一化文本比对（见「两个值得记下的设计取舍」）。所以「增强 → 改草稿 → ↺ 消失 → 又改回与改写结果完全相同 → ↺ 重新出现」是有意行为，不是状态没刷新。
- **等待期间改动草稿，结果被静默丢弃**：草稿以你后来输入的内容为准，按钮既不变红、也不会说「结果已丢弃」——忙态结束后它只是回到就绪态的 ✨，读屏重新读出的是就绪态那句话（红态只绑定出错那一刻的草稿版本，`error.stale` 这句文案在字典里保留但走不到可见路径）。想知道有没有生效，看按钮有没有变成 ↺ 即可。
- **撤回态的强调色是主题色，不是固定蓝**：实现用的是 `--dsw-alias-state-business-primary`（而不是 `--dsw-alias-brand-primary`——后者在已安装主题里解析成墨色，和就绪态图标色几乎相同）。副作用是：在 endfield 这套黄黑主题下它是黄系色（浅色 `#6b6a00` / 深色 `#f2f013`），与按钮底色同色系，所以撤回态的识别主要靠 ↺ 图标形状本身，描边只做加强。换成别的主题会自动跟随该主题的品牌色。
- **忙碌时原生 tooltip 可能不弹**：忙碌态按钮是 `disabled` 的，部分平台对禁用元素不触发 hover tooltip；读屏仍能从 `aria-label` / `aria-busy` 读到「正在增强提示词…」。这是宿主的禁用观感与本插件的一致选择。
- **会丢掉引用 chip**：`setDraft` 是纯文本替换，草稿里原有的 `@文件`、引用消息等 chip 在增强（以及撤回）之后会丢失。这是 DSH 该 API 的既定语义，插件不改内核，也无法还原。
- **撤回只保留最近一次，且只在本页面内**：快照只存在浏览器内存里，刷新页面、切走或重开会话后就没了；连续增强多次时只能回滚到最后一次。
- **超过 `maxGrowthRatio` 只标注不拦截**：它只影响 ↺ 提示里的倍数与 `overLimit` 标记（见上文「设置项」）。
- **草稿上限按码点算**，与界面里"字数"的直觉一致（一个汉字 / emoji 记 1），但与 UTF-8 字节数无关。
- **只处理文本**：草稿里的附件、图片、结构化引用不会进入改写，也不会被还原。
- **按钮只在会话里出现**：`conversation.input.left` 是 session 作用域，尚未进入会话的空白页不渲染它。

## 故障排查

| 现象 | 可能原因 / 处理 |
| --- | --- |
| 按钮不出现 | Host 或 Client 半未装载：确认插件已启用，然后刷新页面或新开会话 |
| 按钮变红，tooltip 是"无法连接插件服务" | Host 半没起来（插件被停用、装载失败）、WebServer 尚未就绪（纯文本 503）或路由被代理拦截；看 DSH 日志里 `prompt-refine` 的装载记录 |
| 按钮变红，tooltip 是"登录校验未通过" | 宿主在路由前拒绝了请求（纯文本 401/403：登录凭据缺失或失效、当前身份不是 owner 等）；刷新页面重新完成登录校验，仍不行时确认当前连接由 owner 登录 |
| 按钮变红，tooltip 是"模型响应超时" | 模型服务慢或不可达；先确认该 Session 里能正常对话，再按需调大 `timeoutMs` |
| 按钮变红，tooltip 是"当前会话还没有选择模型" | 在该会话里先选一个模型，或在插件设置里固定 `provider` + `model` |
| 增强成功但按钮变红而不是 ↺ | 编辑器拒绝了写入（草稿被锁定或组件已卸载）：快照会被丢弃，红态里写明原因。这样就不会留下一个指向你从未收到的文本的撤回入口 |
| 控制台报 `loaded without registering <id>` | Client bundle 的 `__ModuleLoader__.load({ id })` 与包名不一致，通常是改包名时漏改 |

## 开发与验证

插件本身不需要构建，改动后刷新页面（或重开会话）即可。提交前建议至少跑一次语法自检；本包**没有任何第三方依赖**，不需要 `npm install`：

```bash
# Host 半（CommonJS 语法检查即可）
node --check index.js

# Client 半是浏览器 bundle：按 ESM 复制一份再检查
#   Windows (PowerShell)
   copy client.js "$env:TEMP\client.mjs"; node --check "$env:TEMP\client.mjs"
#   macOS / Linux
   cp client.js /tmp/client.mjs && node --check /tmp/client.mjs
```

`test/smoke-client.mjs` 是一个零依赖的离线冒烟测试：它用只答 `react` 的 `require` 垫片加载 `client.js`，配假插槽表、假 locale、假 React，验证「注册 id 正确 → **只装了一个插槽**（`conversation.input.left`，且没有 `conversation.input.dock`）→ 六态逐个渲染不抛错 → 一次完整的增强 → ↺ → 撤回 → 回到 ✨」，并用假的 `fetch` 断言请求体与路由、用 `data-prompt-refine-state` 钩子断言当前状态。它还用非 JSON 的 401/403 响应驱动按钮，断言错误态显示 `error.unauthorized` 文案、草稿不被改动，而其它非 JSON 状态码仍落到 `error.network`。它另外对内联字典和 `locale/*.json` 做键集与逐值比对（22 个键），并断言那条注入的 `@keyframes` style「装的时候有、卸载时移除」。需要 DOM 的地方只有这一处，用一个六行式的 `document` 记录器顶替，所以仍然不需要浏览器、不需要 DSH 在跑：

```bash
node test/smoke-client.mjs
# 或
npm test
# 期望输出：smoke: 1 slot, 22 locale keys, morph+undo OK
```

它覆盖的是纯逻辑与渲染路径，不覆盖真实 DOM 布局与视觉——按钮尺寸、间距、焦点环、撤回态的描边与淡底这类问题仍需在界面上目视确认。

改配置字段时注意：`.volatile()` 字段在插件里拿到的是「引用」而不是值，必须经 `config[field].get()` 读取——直接 `String(config.provider)` 会得到 `'[object Object]'`。`index.js` 里所有读取都走 `readField()` / `readText()` / `readNumber()` 三个辅助函数。

## 文件

| 路径 | 作用 |
| --- | --- |
| `index.js` | Host 半：路由、选路、拼指令、调模型、计长度 |
| `client.js` | Client 半：按钮（六态：增强 / 撤回 / 错误 / 忙碌 / 空 / 超长）、`fetch`、`setDraft`、撤回 |
| `cordis.patch.yml` | 安装时插入的插件条目 |
| `package.json` | 包元数据、`dsh.bundle` / `dsh.client` 声明、`engines.dsh` |
| `locale/en.json`、`locale/zh.json` | 英文 / 中文界面文案与插件详情描述 |
| `docs/DETAIL.md`、`docs/DETAIL.zh.md` | 插件详情页的功能图文档（一行图片引用） |
| `docs/preview.svg` | 功能图：左「原草稿」→ 右「结构化改写」+ 同一位置上变形的 ↺ 按钮 |
| `icon.svg` | 插件图标（36×36，自绘） |
| `test/smoke-client.mjs` | 离线冒烟测试（见上节） |

## AI 使用说明

本仓库代码及相关文档在开发过程中，使用了 **DeepSeek Harness** 框架及 **DeepSeek-V4-Flash** 模型进行辅助生成。作者对最终生成内容进行了审核、测试与整理。

## 许可

[MIT](LICENSE) © Aurora-5735
