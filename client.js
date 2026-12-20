/**
 * Prompt Refine — browser half.
 *
 * Adds one ✨ button to the composer tool row. Pressing it POSTs the unsent
 * draft to this plugin's own Host route, which asks the Session's selected
 * model for a clearer rewrite and answers with the text and its length ratio.
 * The rewrite replaces the draft in place, and the button itself turns into a
 * ↺ undo button; pressing that puts the original draft back and the button
 * returns to ✨.
 *
 * Every outcome is told on the button itself, which morphs between six states —
 * busy, undo, empty, too-long, error and ready — so a failure only recolours the
 * glyph and puts its reason in the tooltip and the screen-reader label, and the
 * composer never gains a row.
 *
 * Nothing here touches the Session log: the draft is a composer-local value, so
 * no command card and no transcript entry appear.
 *
 * Contract notes that matter for review:
 *  - The only dependency is `react`; no host client package is imported (a
 *    host-package import would blank the whole slot entry).
 *  - Styling is inline and reads `--dsw-alias-*` custom properties only. The one
 *    injected <style> exists solely because an inline style cannot declare the
 *    busy spinner's `@keyframes`; it is removed when the plugin unloads.
 *  - `document.baseURI` (directory form) is the base for the relative route, so
 *    the same bundle works in the web window and in the desktop shell.
 *  - No path throws: a failed request, a non-JSON body, a rejected `setDraft`
 *    and a stale draft all resolve to a button state instead.
 *
 * @module dsh-prompt-refine/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-prompt-refine',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace; also the settings/entry id the Host declares. */
    const NS = 'prompt-refine'
    /** Route the Host half registers, relative to the page base. */
    const ROUTE = 'prompt-refine/refine'
    /**
     * Client-side ceiling. The Host's own default model timeout is 60 s, so this
     * only fires when the Host itself never answers (dead server, dropped
     * connection) — it must stay above the Host's timeout to avoid racing it.
     */
    const CLIENT_TIMEOUT_MS = 90000

    /**
     * Dictionaries. The key set is the contract in the plan's locale section:
     * zh and en are identical, every value is a non-empty string, and there is
     * no `notice.*` key — outcomes live on the button now, not on a line.
     */
    const zh = {
      'meta.title': '提示词增强',
      'meta.description': '在输入框工具行左侧新增一个 ✨ 按钮（增强提示词）。点击后调用当前会话所选模型，把输入框里还没发送的草稿重写成更清晰、结构化的提示词并原地覆盖；改完后按钮本身变成 ↺ 撤回按钮（品牌色描边），点一下即可还原原文，手动编辑草稿后自动变回 ✨。重写完整保留原始意图，长度不超过原文的 1.5 倍；超限仍会覆盖，只在按钮提示里标注比例。草稿只在本机发送给当前模型，不写入会话记录；插件关闭后按钮消失，已增强的草稿保持原样。',
      'meta.detail': 'docs/DETAIL.zh.md',
      'button.label': '增强提示词',
      'button.hint': '用当前模型重写草稿（会覆盖草稿，可撤回）',
      'button.busy': '正在增强提示词…',
      'button.empty': '请先输入内容再增强',
      'button.tooLong': '草稿太长了，超过 {limit} 字上限',
      'button.undo': '撤回增强',
      'button.undoHint': '已增强 · {from} 字 → {to} 字（{ratio}×）· 点一下撤回',
      'button.undoOverHint': '已增强 · {from} 字 → {to} 字（{ratio}×，超过 {limit}×）· 点一下撤回',
      'button.undone': '已撤回为原草稿',
      'error.noModel': '当前会话还没有选择模型，无法增强',
      'error.noLlm': '模型服务不可用',
      'error.timeout': '模型响应超时，请重试',
      'error.empty': '草稿是空的',
      'error.tooLong': '草稿超过 {limit} 字，请先精简',
      'error.payloadTooLarge': '草稿太大了，单次请求上限 {maxBytes} 字节（约 6.4 万），请精简后重试',
      'error.stale': '草稿已变化，已放弃本次结果，可重新点击增强',
      'error.network': '无法连接插件服务，请稍后重试',
      'error.unauthorized': '登录校验未通过，请刷新页面后重试',
      'error.unknown': '增强失败：{message}',
    }

    const en = {
      'meta.title': 'Prompt Refine',
      'meta.description': 'Adds a ✨ button (Refine prompt) at the left of the composer tool row. Pressing it rewrites the unsent draft in the composer with the model the current Session has selected, making it clearer and better structured, then replaces the draft in place; the button itself then turns into a ↺ undo button (brand-coloured outline) — press it once to put the original text back, and editing the draft turns it back into ✨. The rewrite keeps the original intent and stays within 1.5× the original length; going over still applies the rewrite and only flags the ratio in the button hint. The draft is sent to the selected model on this machine only and never written to the Session record; disabling the plugin removes the button, and any refined draft stays as it is. There is no notice line: every outcome, including undo, lives on this one button.',
      'meta.detail': 'docs/DETAIL.md',
      'button.label': 'Refine prompt',
      'button.hint': 'Rewrite the draft with the current model (replaces the draft; undo is available)',
      'button.busy': 'Refining the prompt…',
      'button.empty': 'Type something before refining',
      'button.tooLong': 'Draft is too long; the limit is {limit} characters',
      'button.undo': 'Undo refine',
      'button.undoHint': 'Refined · {from} → {to} chars ({ratio}×) · click to undo',
      'button.undoOverHint': 'Refined · {from} → {to} chars ({ratio}×, over the {limit}× limit) · click to undo',
      'button.undone': 'Reverted to the original draft',
      'error.noModel': 'This Session has no model selected yet',
      'error.noLlm': 'The model service is unavailable',
      'error.timeout': 'The model took too long; try again',
      'error.empty': 'The draft is empty',
      'error.tooLong': 'The draft exceeds {limit} characters; shorten it first',
      'error.payloadTooLarge': 'The draft is too large; one request may carry {maxBytes} bytes. Shorten it and try again',
      'error.stale': 'The draft changed; the result was discarded — press refine again',
      'error.network': 'Cannot reach the plugin service; try again in a moment',
      'error.unauthorized': 'Sign-in check failed; refresh the page and try again',
      'error.unknown': 'Refining failed: {message}',
    }

    /**
     * Per-Session view state. A plain observable keeps the button in sync
     * without a component owning the data; entries vanish with the page, which
     * is what "undo lives until you reload" means.
     *
     * Rendering only READS these tables. Every write happens inside a click
     * handler or in the request chain that handler started, so a render can
     * never change what the next render sees.
     */
    const state = {
      /** @type {Map<string, {original: string, text: string, ratio: number, overLimit: boolean, maxGrowthRatio: number, from: number, to: number}>} */
      records: new Map(),
      /** @type {Set<string>} */
      busy: new Set(),
      /**
       * Latest failure per Session, keyed by a locale key. `draftRev` is the
       * revision the failure belongs to, so an edit drops the red glyph instead
       * of carrying the reason onto text it does not describe.
       *
       * `limit` and `maxBytes` are both optional and never both meaningful:
       * `limit` is a CHARACTER ceiling (past which the button refuses locally),
       * `maxBytes` is the transport byte ceiling, which no draft length can
       * reach on its own and which therefore teaches nothing.
       * @type {Map<string, {key: string, message: string, limit?: number, maxBytes?: number, draftRev: number}>}
       */
      errors: new Map(),
      /**
       * Character ceiling per Session, learned from a rejection. Lets the button
       * refuse locally before the next round trip instead of failing the same
       * way twice.
       * @type {Map<string, number>}
       */
      limits: new Map(),
      /** @type {Set<() => void>} */
      listeners: new Set(),
    }

    /** Publish one change to every mounted seat. */
    function emit() {
      for (const listener of [...state.listeners]) {
        try {
          listener()
        } catch (cause) {
          console.error('prompt-refine: a view subscriber crashed', cause)
        }
      }
    }

    /** Subscribe to view-state changes (stable reference for useSyncExternalStore). */
    function subscribe(listener) {
      state.listeners.add(listener)
      return () => {
        state.listeners.delete(listener)
      }
    }

    /** Read the rewrite record for one Session, if any. */
    function useEntry(sessionId) {
      return React.useSyncExternalStore(
        subscribe,
        () => state.records.get(sessionId),
        () => state.records.get(sessionId),
      )
    }

    /** Read the busy flag for one Session. */
    function useBusy(sessionId) {
      return React.useSyncExternalStore(
        subscribe,
        () => state.busy.has(sessionId),
        () => state.busy.has(sessionId),
      )
    }

    /** Read the last failure for one Session, if any. */
    function useError(sessionId) {
      return React.useSyncExternalStore(
        subscribe,
        () => state.errors.get(sessionId),
        () => state.errors.get(sessionId),
      )
    }

    /** Read the character ceiling learned for one Session, if any. */
    function useLimit(sessionId) {
      return React.useSyncExternalStore(
        subscribe,
        () => state.limits.get(sessionId),
        () => state.limits.get(sessionId),
      )
    }

    /** Translate through the injected seat, degrading to the key when absent. */
    function translator(props) {
      return typeof props.t === 'function' ? props.t : (key) => key
    }

    /**
     * Directory form of a page base, so a relative route resolves under it.
     *
     * `baseURI` already ends in `/` for the shell's own document; the last
     * segment is still dropped so a base that names a file (`…/index.html`)
     * resolves the route beside that file rather than under it.
     */
    function directoryBase(base) {
      try {
        const url = new URL(base)
        url.search = ''
        url.hash = ''
        url.pathname = url.pathname.replace(/[^/]*$/, '')
        return url.href
      } catch {
        return ''
      }
    }

    /**
     * Absolute URL of the Host route, resolved against the PAGE base.
     *
     * The desktop shell serves the app from `dsh-app://app/` and forwards every
     * non-static path to the Host same-origin, while the Host's own plugin routes
     * send no CORS headers — so the page base is the only base that works for
     * both the web and the desktop window. `document.baseURI` is already the
     * directory the shell was served from, so the route is joined to it as a
     * relative path rather than to an absolute origin.
     */
    function routeUrl() {
      const base = typeof document !== 'undefined' && typeof document.baseURI === 'string'
        ? directoryBase(document.baseURI)
        : ''
      if (base === '') return `/${ROUTE}`
      try {
        return new URL(ROUTE, base).href
      } catch {
        return `/${ROUTE}`
      }
    }

    /** Count Unicode code points, matching the Host's own length arithmetic. */
    function codePoints(text) {
      return [...text].length
    }

    /**
     * Compare two drafts the way "is this still what we wrote" needs.
     *
     * Undo validity is decided on TEXT, never on the revision counter: our own
     * `setDraft` bumps that counter too, so it cannot tell our write from the
     * user's. Line-ending style and trailing whitespace are ignored, because the
     * composer tends to keep a trailing newline of its own and a stray trailing
     * space must not silently destroy the way back to the original.
     */
    function normalize(text) {
      return text.replace(/\r\n/g, '\n').trimEnd()
    }

    /**
     * Format a ratio as a short multiplier: `1.3`, `1.45`, `1`. Two decimals at
     * most, with trailing zeros dropped so the hint matches the docs' `1.3×`.
     */
    function formatRatio(ratio) {
      const value = typeof ratio === 'number' && Number.isFinite(ratio) ? ratio : 1
      return String(Math.round(value * 100) / 100)
    }

    /**
     * Round a configured ceiling for display. `1.5` stays `1.5`; a value that
     * arrived as `1.4999999` renders as `1.5` instead of the raw float.
     */
    function formatLimit(limit) {
      const value = typeof limit === 'number' && Number.isFinite(limit) ? limit : 1.5
      return String(Math.round(value * 100) / 100)
    }

    /** One-line description of a thrown value, for the `{message}` placeholder. */
    function describe(cause) {
      if (cause instanceof Error) return cause.message
      if (typeof cause === 'string') return cause
      return String(cause)
    }

    /** A failure the caller can render without knowing anything about HTTP. */
    function failure(code, message) {
      return { ok: false, code, message }
    }

    /**
     * Map a Host error code onto a locale key.
     *
     * The Host's transport-level codes (a body it refused to parse, a route it
     * never reached) all surface as `error.network` or `error.unknown`; a
     * refusal from the WebServer's own admission (a plain-text 401/403 before
     * the route runs) arrives as `UNAUTHORIZED`, and the draft-shaped codes get
     * their own copy.
     */
    function errorKey(code) {
      switch (code) {
        case 'NO_MODEL_SELECTED': return 'error.noModel'
        case 'LLM_UNAVAILABLE': return 'error.noLlm'
        case 'PROMPT_REFINE_TIMEOUT': return 'error.timeout'
        case 'EMPTY_DRAFT': return 'error.empty'
        case 'INPUT_TOO_LONG': return 'error.tooLong'
        // Its own key, not `error.tooLong`: this ceiling is BYTES, and the copy
        // has to say so. Sharing the character copy would print a byte count as
        // if it were a character count.
        case 'PAYLOAD_TOO_LARGE': return 'error.payloadTooLarge'
        case 'UNAUTHORIZED': return 'error.unauthorized'
        case 'NETWORK': return 'error.network'
        default: return 'error.unknown'
      }
    }

    /**
     * Ask the Host half for a rewrite.
     *
     * Never throws and never rejects: every outcome is a payload object, so the
     * caller has exactly one shape to handle.
     *
     * @param {string} sessionId - owning Session, forwarded so the Host can read
     *   that Session's selected model.
     * @param {string} draft - the text to refine.
     * @returns {Promise<Record<string, unknown>>} the Host payload, or a
     *   synthetic `{ok:false, code, message}`.
     */
    async function requestRefine(sessionId, draft) {
      if (typeof fetch !== 'function') return failure('NETWORK', 'fetch is unavailable')
      const url = routeUrl()
      if (url === '') return failure('NETWORK', 'the page base is not a usable URL')

      const controller = typeof AbortController === 'function' ? new AbortController() : undefined
      const timer = controller === undefined
        ? undefined
        : setTimeout(() => { controller.abort() }, CLIENT_TIMEOUT_MS)
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ sessionId, draft }),
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller === undefined ? undefined : controller.signal,
        })
        const status = response !== null && typeof response.status === 'number' ? response.status : 0
        let payload
        try {
          payload = await response.json()
        } catch {
          // The route always answers JSON. A non-JSON body was produced before
          // the handler ran: on DSH 0.3 the WebServer's own admission refusal
          // is plain text (401/403, or 503 when it is not ready), so a 401/403
          // here is a sign-in failure rather than an unreachable service.
          // Anything else (proxy error page, restart in progress, …) stays a
          // network error.
          return status === 401 || status === 403
            ? failure('UNAUTHORIZED', `HTTP ${String(status)}`)
            : failure('NETWORK', `HTTP ${String(status)}`)
        }
        if (payload === null || typeof payload !== 'object') {
          return status === 401 || status === 403
            ? failure('UNAUTHORIZED', `HTTP ${String(status)}`)
            : failure('NETWORK', `HTTP ${String(status)}`)
        }
        return payload
      } catch (cause) {
        const aborted = controller !== undefined && controller.signal.aborted
        return failure(aborted ? 'PROMPT_REFINE_TIMEOUT' : 'NETWORK', describe(cause))
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
    }

    /**
     * The accent the undo state is drawn in.
     *
     * NOT `--dsw-alias-brand-primary`: in both shipped themes that token
     * resolves to INK (`rgb(15,17,21)` light, `rgb(249,250,251)` dark), which is
     * the very colour the ready glyph already uses — the undo icon would then
     * not change at all. The host's own InputBar says as much in its sheet
     * ("Business blue, not brand-primary: that token resolves to ink here") and
     * draws its blue chrome with `--dsw-alias-state-business-primary`, which is
     * the brand blue: `rgb(65,118,230)` light / `rgb(122,170,255)` dark.
     */
    const ACCENT = 'var(--dsw-alias-state-business-primary)'

    /**
     * Shared button chrome, matching the host's own attach circle (28×28, round,
     * selector fill) so the button sits in the tool row as a peer rather than a
     * smaller oddity. Disabled keeps the host's `.add:disabled` recipe — same
     * fill and glyph colour, half opacity.
     *
     * Two states change more than the fill, because fill alone is not enough to
     * read them at a glance:
     *  - undo: accent-tinted background plus an inset 1.5px accent ring and an
     *    accent glyph. It is still an ordinary enabled button, so hover deepens
     *    the tint instead of falling back to the neutral hover fill.
     *  - error: error glyph plus an inset 1.5px error ring.
     * Both use `box-shadow: inset`, never `outline`: an outline would fight the
     * `:focus-visible` ring this button draws for the keyboard.
     * `focus` draws that ring, since an inline style cannot express
     * `:focus-visible`.
     */
    function chrome(parts) {
      const { hover, focus, disabled, stateName } = parts
      const undoing = stateName === 'undo'
      const failing = stateName === 'error'
      return {
        // Anchor for the visually hidden live region the button carries.
        position: 'relative',
        display: 'grid',
        placeItems: 'center',
        flex: 'none',
        width: '28px',
        height: '28px',
        padding: '0',
        margin: '0',
        border: 'none',
        borderRadius: '999px',
        background: undoing
          ? (hover
            ? `color-mix(in srgb, ${ACCENT} 18%, var(--dsw-specific-selector))`
            : `color-mix(in srgb, ${ACCENT} 12%, var(--dsw-specific-selector))`)
          : hover && !disabled
            ? 'var(--dsw-alias-interactive-bg-hover-solid)'
            : 'var(--dsw-specific-selector)',
        color: undoing
          ? ACCENT
          : failing
            ? 'var(--dsw-alias-state-error-primary)'
            : 'var(--dsw-alias-label-primary)',
        boxShadow: undoing
          ? `inset 0 0 0 1.5px ${ACCENT}`
          : failing
            ? 'inset 0 0 0 1.5px var(--dsw-alias-state-error-primary)'
            : 'none',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? '0.5' : '1',
        lineHeight: '0',
        outline: focus
          ? '2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary))'
          : 'none',
        outlineOffset: '2px',
        transition: 'background 120ms ease, color 120ms ease, box-shadow 120ms ease, opacity 120ms ease',
      }
    }

    /**
     * Whether a focus event came from keyboard navigation rather than a click.
     *
     * The host draws its focus rings from `:focus-visible`; matching that keeps a
     * mouse click from leaving a ring behind, while Tab still shows one. Engines
     * without `:focus-visible` (or a synthetic event with no target) fall back to
     * showing the ring, which is the safe direction for accessibility.
     */
    function focusVisible(event) {
      const target = event?.currentTarget
      if (target === null || target === undefined || typeof target.matches !== 'function') return true
      try {
        return target.matches(':focus-visible')
      } catch {
        return true
      }
    }

    /**
     * Screen-reader-only style for the live region.
     *
     * Visually gone (1px, clipped) but still in the accessibility tree, so a
     * state change is announced even though the button shows no visible text at
     * all. It does not fight the label: `aria-label` names the control, and the
     * polite live region speaks only when its content actually changes.
     */
    const visuallyHidden = {
      position: 'absolute',
      width: '1px',
      height: '1px',
      padding: '0',
      margin: '-1px',
      border: '0',
      overflow: 'hidden',
      clipPath: 'inset(50%)',
      whiteSpace: 'nowrap',
    }

    /** The ✨ glyph: a four-point spark with a small companion, drawn inline. */
    function SparkGlyph(props) {
      const size = props.size ?? 14
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' },
      },
      h('path', {
        d: 'M6.4 1.6c.36 2.2 1.4 3.24 3.6 3.6-2.2.36-3.24 1.4-3.6 3.6-.36-2.2-1.4-3.24-3.6-3.6 2.2-.36 3.24-1.4 3.6-3.6Z',
        fill: 'currentColor',
      }),
      h('path', {
        d: 'M11.6 7.4c.26 1.58 1 2.32 2.58 2.58-1.58.26-2.32 1-2.58 2.58-.26-1.58-1-2.32-2.58-2.58 1.58-.26 2.32-1 2.58-2.58Z',
        fill: 'currentColor',
        opacity: '0.55',
      }))
    }

    /**
     * The ↺ glyph: the same undo mark the plugin's own preview draws, so the
     * button and the documentation show one symbol. Stroked, not filled, so the
     * accent colour comes from `currentColor` in both themes.
     */
    function UndoGlyph(props) {
      const size = props.size ?? 14
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: '2.4',
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' },
      },
      h('path', { d: 'M9 14 4 9l5-5' }),
      h('path', { d: 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11' }))
    }

    /**
     * The busy arc: the host's own sending spinner (a faint full circle with one
     * quarter turning), drawn here instead of shipped as CSS so the seat needs
     * no stylesheet. The turn itself comes from the injected `ps-spin` keyframes,
     * which can only be declared in a real style element.
     */
    function BusySpinner() {
      return h('svg', {
        width: 14,
        height: 14,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' },
      },
      h('circle', {
        cx: 8,
        cy: 8,
        r: 6,
        fill: 'none',
        stroke: 'currentColor',
        strokeOpacity: '0.35',
        strokeWidth: '2',
      }),
      h('path', {
        d: 'M8 2a6 6 0 0 1 6 6',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: '2',
        strokeLinecap: 'round',
      }))
    }

    /** The button body; separated so hooks only run once the props are proven. */
    function ButtonBody(props) {
      const { useInput, inputActions } = props
      const t = translator(props)
      const sessionId = props.sessionId ?? ''
      const draft = useInput((snapshot) => snapshot.draft)
      const draftRev = useInput((snapshot) => snapshot.draftRev)
      const entry = useEntry(sessionId)
      const busy = useBusy(sessionId)
      const error = useError(sessionId)
      const limit = useLimit(sessionId)
      const [hover, setHover] = React.useState(false)
      const [focus, setFocus] = React.useState(false)
      // One-shot outcome text for the live region, paired with the draft it
      // describes. A revert leaves no state behind to announce, so the handler
      // parks the sentence here; it is shown only while the draft still matches
      // that snapshot, and goes quiet on its own when the user types — decided by
      // reading, never by writing, during render.
      const [announcement, setAnnouncement] = React.useState(null)

      // The seat's React surface here is `useState`/`useRef`/`useCallback`/
      // `useSyncExternalStore` only, so the "latest values" mirror is refreshed
      // during render: nothing but a click handler or the request chain it
      // started ever reads it, and both run after render. It carries no view
      // state — `state.*` stays untouched by rendering — it only lets an async
      // continuation compare the revision it started from with the one that is
      // current when the answer arrives.
      const latest = React.useRef({ draft, draftRev })
      latest.current = { draft, draftRev }

      const text = typeof draft === 'string' ? draft : ''
      const empty = text.trim() === ''
      const tooLong = !empty && typeof limit === 'number' && codePoints(text) > limit
      // Undo is valid on TEXT, not on the revision counter (see `normalize`).
      // Editing the draft therefore drops the ↺, and typing the same text back
      // deliberately brings it back — an intentional, documented behaviour.
      const undoing = !busy && entry !== undefined && normalize(text) === normalize(entry.text)
      // A failure is bound to the revision it was raised for: the red glyph can
      // never sit on a draft it does not describe, and one edit clears it.
      const failing = !busy && !undoing && !empty && !tooLong
        && error !== undefined && error.draftRev === draftRev

      const undoHint = entry === undefined
        ? ''
        : t(entry.overLimit ? 'button.undoOverHint' : 'button.undoHint', {
          from: entry.from,
          to: entry.to,
          ratio: formatRatio(entry.ratio),
          limit: formatLimit(entry.maxGrowthRatio),
        })
      const errorHint = error === undefined
        ? ''
        : t(error.key, {
          limit: error.limit === undefined ? '' : formatLimit(error.limit),
          maxBytes: error.maxBytes === undefined ? '' : String(error.maxBytes),
          message: error.message,
        })

      // One label for the tooltip AND the screen reader, so the two never
      // disagree. Priority: busy, undo, empty, too-long, error, ready.
      let stateName = 'ready'
      let hint = t('button.label')
      let disabled = false
      if (busy) {
        stateName = 'busy'
        hint = t('button.busy')
        disabled = true
      } else if (undoing) {
        stateName = 'undo'
        hint = undoHint
      } else if (empty) {
        stateName = 'empty'
        hint = t('button.empty')
        disabled = true
      } else if (tooLong) {
        stateName = 'too-long'
        hint = t('button.tooLong', { limit: formatLimit(limit) })
        disabled = true
      } else if (failing) {
        stateName = 'error'
        hint = errorHint
      }

      const run = React.useCallback(() => {
        // A request already in flight wins: a second click must not start a
        // second round trip while the first one is still unanswered.
        if (state.busy.has(sessionId)) return
        // Snapshot the draft this request is for: that revision is what a later
        // failure is bound to, and comparing it on arrival is what keeps a slow
        // answer from overwriting something the user typed meanwhile.
        const started = latest.current
        if (typeof started.draft !== 'string' || started.draft.trim() === '') return
        // A known ceiling refuses locally. The button is already disabled in the
        // too-long state, so this only matters for a synthetic click — but the
        // point of remembering the limit is that the same request never goes out
        // twice, and that must not depend on the DOM honouring `disabled`.
        const knownLimit = state.limits.get(sessionId)
        if (typeof knownLimit === 'number' && codePoints(started.draft) > knownLimit) return
        state.busy.add(sessionId)
        state.errors.delete(sessionId)
        setAnnouncement(null)
        emit()
        void (async () => {
          let payload
          try {
            payload = await requestRefine(sessionId, started.draft)
          } catch (cause) {
            // requestRefine is total by construction; this is belt and
            // braces so a surprise can never leave the button stuck on busy.
            payload = failure('NETWORK', describe(cause))
          }
          state.busy.delete(sessionId)
          try {
            if (payload.ok !== true || typeof payload.text !== 'string') {
              const learned = typeof payload.limit === 'number' && Number.isFinite(payload.limit)
                ? payload.limit
                : undefined
              // A length rejection teaches the button the ceiling: from here on
              // the over-long draft is refused locally (the too-long state wins
              // the priority order), so the same request never goes out twice.
              // Only the CHARACTER ceiling teaches anything: `limit` counts code
              // points, while `PAYLOAD_TOO_LARGE` reports `maxBytes` in bytes and
              // deliberately carries no `limit` — learning a byte count as a
              // character ceiling would disable the button until the draft
              // reached 65536 characters, which is not the rule the Host applies.
              if (learned !== undefined) state.limits.set(sessionId, learned)
              let key = errorKey(payload.code)
              // `error.tooLong` interpolates a limit; without one the hint would
              // read "exceeds {limit}", so fall back to the Host's own message.
              if (key === 'error.tooLong' && learned === undefined) key = 'error.unknown'
              const maxBytes = typeof payload.maxBytes === 'number' && Number.isFinite(payload.maxBytes)
                ? payload.maxBytes
                : undefined
              // Same reasoning one field over: the byte copy interpolates a byte
              // count, and a Host that predates this field would leave it blank.
              if (key === 'error.payloadTooLarge' && maxBytes === undefined) key = 'error.unknown'
              state.errors.set(sessionId, {
                key,
                message: typeof payload.message === 'string' ? payload.message : '',
                ...learned === undefined ? {} : { limit: learned },
                ...maxBytes === undefined ? {} : { maxBytes },
                draftRev: started.draftRev,
              })
              return
            }
            // The draft is user-owned: a result for text that is no longer there
            // is dropped rather than written over the newer draft. Nothing is
            // flagged — the button must not turn red for an edit the user made,
            // and an error bound to this old revision could never be shown
            // anyway (the error state requires a matching `draftRev`). The
            // `error.stale` copy stays in both dictionaries so the key set still
            // matches the locale contract, even though this path stays silent.
            if (latest.current.draftRev !== started.draftRev) return
            state.errors.delete(sessionId)
            const rewritten = payload.text
            state.records.set(sessionId, {
              original: started.draft,
              text: rewritten,
              ratio: typeof payload.ratio === 'number'
                ? payload.ratio
                : codePoints(rewritten) / Math.max(1, codePoints(started.draft)),
              overLimit: payload.overLimit === true,
              maxGrowthRatio: typeof payload.maxGrowthRatio === 'number' ? payload.maxGrowthRatio : 1.5,
              from: typeof payload.originalLength === 'number' ? payload.originalLength : codePoints(started.draft),
              to: typeof payload.refinedLength === 'number' ? payload.refinedLength : codePoints(rewritten),
            })
            try {
              inputActions.setDraft(rewritten)
              if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
            } catch (cause) {
              // The editor refused the replacement (locked or unmounted): drop
              // the snapshot, so the button does not offer to undo text the user
              // never received.
              state.records.delete(sessionId)
              state.errors.set(sessionId, {
                key: 'error.unknown',
                message: describe(cause),
                draftRev: started.draftRev,
              })
            }
          } catch (cause) {
            state.errors.set(sessionId, {
              key: 'error.unknown',
              message: describe(cause),
              draftRev: started.draftRev,
            })
          } finally {
            emit()
          }
        })()
      }, [inputActions, sessionId])

      /**
       * Roll the draft back to the text this record replaced.
       *
       * The record is dropped only after `setDraft` succeeded: if the editor
       * refuses the write, the way back must survive.
       */
      const undo = React.useCallback(() => {
        const record = state.records.get(sessionId)
        if (record === undefined) return
        try {
          inputActions.setDraft(record.original)
          if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
          state.records.delete(sessionId)
          state.errors.delete(sessionId)
          // Remember WHICH draft this sentence is about: it stays readable only
          // while the draft still equals the original we just restored.
          setAnnouncement({ text: t('button.undone'), draft: record.original })
        } catch (cause) {
          state.errors.set(sessionId, {
            key: 'error.unknown',
            message: describe(cause),
            draftRev: latest.current.draftRev,
          })
        }
        emit()
      }, [inputActions, sessionId, t])

      // The node's whole behaviour comes from the state it is already in, so a
      // click needs no branch at the element level: undo rolls back, error
      // retries, ready refines, and the disabled states never fire.
      const onClick = undoing ? undo : run
      // The live region always carries the state's full sentence — the same one
      // the tooltip and the label show — so a transition (busy → undo, → error)
      // is announced instead of only changing the visual. After a revert the
      // one-shot sentence wins, but only while the draft is still the original
      // it restored: one keystroke retires it, and the state speaks again.
      const stillRestored = announcement !== null && normalize(text) === normalize(announcement.draft)
      const live = stillRestored ? announcement.text : hint

      const glyph = stateName === 'busy'
        ? h(BusySpinner, null)
        : stateName === 'undo'
          ? h(UndoGlyph, { size: 14 })
          : h(SparkGlyph, { size: 14 })

      // The label is one sentence and cannot also explain the side effect
      // (pressing overwrites the draft, undo brings it back) or name the plain
      // action while carrying the numbers. `aria-description` carries that
      // second, quieter sentence exactly on the states where it helps — without
      // competing with the label and without a second visible string.
      // `button.undo` lives here so the label can stay the numeric hint.
      const description = stateName === 'ready'
        ? t('button.hint')
        : stateName === 'undo'
          ? t('button.undo')
          : undefined

      return h('button', {
        type: 'button',
        // Always a complete sentence, never a bare word: the label names the
        // action AND its outcome (or why it cannot run right now).
        'aria-label': hint,
        title: hint,
        ...description === undefined ? {} : { 'aria-description': description },
        'aria-busy': busy ? 'true' : 'false',
        disabled,
        onClick,
        onPointerEnter: () => { setHover(true) },
        onPointerLeave: () => { setHover(false) },
        // `:focus-visible`, not `:focus`: a mouse click must not leave a ring
        // behind. The host's PermissionSelect does the same.
        onFocus: (event) => { setFocus(focusVisible(event)) },
        onBlur: () => { setFocus(false) },
        style: chrome({ hover, focus, disabled, stateName }),
        'data-prompt-refine': 'button',
        'data-prompt-refine-state': stateName,
      }, glyph, h('span', {
        role: 'status',
        'aria-live': 'polite',
        style: visuallyHidden,
      }, live))
    }

    /** Composer tool-row entry point. */
    function RefineButton(props) {
      if (typeof props.useInput !== 'function') return null
      if (props.inputActions === undefined || typeof props.inputActions.setDraft !== 'function') return null
      return h(ButtonBody, props)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        // Dictionaries first: the seat translates through this namespace, and a
        // duplicate (ns, locale) registration throws, so it rides ctx.effect.
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'prompt-refine: dictionaries')

        // The only DOM the plugin adds: `@keyframes` cannot be expressed in an
        // inline style, and the busy state needs one to turn its arc. Scoped by
        // the button's own data attributes so nothing else in the app matches,
        // and removed again when the plugin unloads.
        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const el = document.createElement('style')
          el.setAttribute('data-prompt-refine', 'style')
          el.textContent = '@keyframes ps-spin{to{transform:rotate(360deg)}}'
            + '[data-prompt-refine="button"][data-prompt-refine-state="busy"] svg{'
            + 'animation:ps-spin 800ms linear infinite}'
            + '@media (prefers-reduced-motion: reduce){'
            + '[data-prompt-refine="button"][data-prompt-refine-state="busy"] svg{animation-duration:2400ms}}'
          document.head.appendChild(el)
          return () => { el.remove() }
        }, 'prompt-refine: animation')

        // One slot only: the button sits where the host keeps its own compact
        // composer tools. `inject` is session-scoped, so the framework passes
        // binding.key (the Session id) as the first argument; the seat hands it
        // to the component.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'prompt-refine.button',
          order: 10,
          locale: NS,
          inject: (sessionId) => ({ sessionId }),
        }, RefineButton))
      },
    }
  },
})
