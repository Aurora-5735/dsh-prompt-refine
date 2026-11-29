/**
 * Prompt Strengthen — browser half.
 *
 * Adds a ✨ button to the composer tool row and a small outcome line above the
 * composer card. Pressing the button POSTs the unsent draft to this plugin's own
 * Host route, which asks the Session's selected model for a clearer rewrite and
 * answers with the text and its length ratio. The rewrite replaces the draft in
 * place; the line offers Undo, which puts the original draft back.
 *
 * Nothing here touches the Session log: the draft is a composer-local value, so
 * no command card and no transcript entry appear.
 *
 * Contract notes that matter for review:
 *  - The only dependency is `react`; no host client package is imported (a
 *    host-package import would blank the whole slot entry).
 *  - Styling is inline and reads `--dsw-alias-*` custom properties only, so the
 *    plugin never ships CSS the host has to load.
 *  - `document.baseURI` (directory form) is the base for the relative route, so
 *    the same bundle works in the web window and in the desktop shell.
 *  - No path throws: a failed request, a non-JSON body, a rejected
 *    `setDraft` and a stale draft all resolve to a notice line instead.
 *
 * @module dsh-prompt-strengthen/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-prompt-strengthen',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace; also the settings/entry id the Host declares. */
    const NS = 'prompt-strengthen'
    /** Route the Host half registers, relative to the page base. */
    const ROUTE = 'prompt-strengthen/strengthen'
    /**
     * Client-side ceiling. The Host's own default model timeout is 60 s, so this
     * only fires when the Host itself never answers (dead server, dropped
     * connection) — it must stay above the Host's timeout to avoid racing it.
     */
    const CLIENT_TIMEOUT_MS = 90000

    const zh = {
      'button.label': '增强提示词',
      'button.hint': '用当前模型重写草稿（会覆盖草稿内容，可撤回）',
      'button.busy': '正在增强提示词…',
      'button.empty': '请先输入内容再增强',
      'button.tooLong': '草稿太长了，超过 {limit} 字上限',
      'notice.done': '已增强 · {from} 字 → {to} 字（{ratio}×）',
      'notice.over': '已增强 · {from} 字 → {to} 字（{ratio}×，超过 {limit}× 上限）',
      'notice.undo': '撤回',
      'notice.dismiss': '关闭提示（保留撤回）',
      'notice.undone': '已撤回为原草稿',
      'error.noModel': '当前会话还没有选择模型，无法增强',
      'error.noLlm': '模型服务不可用',
      'error.timeout': '模型响应超时，请重试',
      'error.empty': '草稿是空的',
      'error.tooLong': '草稿超过 {limit} 字，请先精简',
      'error.stale': '草稿已变化，已放弃本次结果，可重新点击增强',
      'error.network': '无法连接插件服务，请稍后重试',
      'error.unknown': '增强失败：{message}',
    }

    const en = {
      'button.label': 'Strengthen prompt',
      'button.hint': 'Rewrite the draft with the current model (replaces the draft; undo is available)',
      'button.busy': 'Strengthening the prompt…',
      'button.empty': 'Type something before strengthening',
      'button.tooLong': 'Draft is too long; the limit is {limit} characters',
      'notice.done': 'Strengthened · {from} → {to} chars ({ratio}×)',
      'notice.over': 'Strengthened · {from} → {to} chars ({ratio}×, over the {limit}× limit)',
      'notice.undo': 'Undo',
      'notice.dismiss': 'Dismiss the message (undo stays available)',
      'notice.undone': 'Reverted to the original draft',
      'error.noModel': 'This Session has no model selected yet',
      'error.noLlm': 'The model service is unavailable',
      'error.timeout': 'The model took too long; try again',
      'error.empty': 'The draft is empty',
      'error.tooLong': 'The draft exceeds {limit} characters; shorten it first',
      'error.stale': 'The draft changed; the result was discarded — press strengthen again',
      'error.network': 'Cannot reach the plugin service; try again in a moment',
      'error.unknown': 'Strengthening failed: {message}',
    }

    /**
     * Per-Session view state. A plain observable keeps the button and the notice
     * in sync without either one owning the other; entries vanish with the page,
     * which is what "undo lives until you reload" means.
     */
    const state = {
      /** @type {Map<string, {original: string, text: string, ratio: number, overLimit: boolean, maxGrowthRatio: number, from: number, to: number}>} */
      records: new Map(),
      /** @type {Set<string>} */
      busy: new Set(),
      /** @type {Map<string, {key: string, message: string, limit?: number, tone: 'error' | 'info'}>} */
      notices: new Map(),
      /**
       * Character ceiling per Session, learned from a rejection. Lets the button
       * warn before the next round trip instead of failing the same way twice.
       * @type {Map<string, number>}
       */
      limits: new Map(),
      /**
       * Sessions whose outcome line the user closed while the record still
       * stands. The text goes away; the Undo chip stays, because dismissing a
       * message must never destroy the only way back to the original draft.
       * @type {Set<string>}
       */
      hidden: new Set(),
      /** @type {Set<() => void>} */
      listeners: new Set(),
    }

    /** Publish one change to every mounted seat. */
    function emit() {
      for (const listener of [...state.listeners]) {
        try {
          listener()
        } catch (cause) {
          console.error('prompt-strengthen: a view subscriber crashed', cause)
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

    /** Read a stable slice keyed by Session id. */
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

    /** Read the last notice for one Session. */
    function useNotice(sessionId) {
      return React.useSyncExternalStore(
        subscribe,
        () => state.notices.get(sessionId),
        () => state.notices.get(sessionId),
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

    /** Read whether the user closed this Session's outcome line. */
    function useHidden(sessionId) {
      return React.useSyncExternalStore(
        subscribe,
        () => state.hidden.has(sessionId),
        () => state.hidden.has(sessionId),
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
     * Format a ratio as a short multiplier: `1.3`, `1.45`, `1`. Two decimals at
     * most, with trailing zeros dropped so the line matches the docs' `1.3×`.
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
     * never reached) all surface as `error.network` or `error.unknown`; the
     * draft-shaped codes get their own copy.
     */
    function errorKey(code) {
      switch (code) {
        case 'NO_MODEL_SELECTED': return 'error.noModel'
        case 'LLM_UNAVAILABLE': return 'error.noLlm'
        case 'CONNECTION_UNAVAILABLE': return 'error.noLlm'
        case 'PROMPT_STRENGTHEN_TIMEOUT': return 'error.timeout'
        case 'EMPTY_DRAFT': return 'error.empty'
        case 'INPUT_TOO_LONG': return 'error.tooLong'
        case 'PAYLOAD_TOO_LARGE': return 'error.tooLong'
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
     * @param {string} draft - the text to strengthen.
     * @returns {Promise<Record<string, unknown>>} the Host payload, or a
     *   synthetic `{ok:false, code, message}`.
     */
    async function requestStrengthen(sessionId, draft) {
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
          // The Host always answers JSON; anything else means the request never
          // reached the route (proxy error page, restart in progress, …).
          return failure('NETWORK', `HTTP ${String(status)}`)
        }
        if (payload === null || typeof payload !== 'object') {
          return failure('NETWORK', `HTTP ${String(status)}`)
        }
        return payload
      } catch (cause) {
        const aborted = controller !== undefined && controller.signal.aborted
        return failure(aborted ? 'PROMPT_STRENGTHEN_TIMEOUT' : 'NETWORK', describe(cause))
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
    }

    /**
     * Shared button chrome, matching the host's own attach circle (28×28, round,
     * selector fill) so the ✨ sits in the tool row as a peer rather than a
     * smaller oddity. Disabled keeps the host's `.add:disabled` recipe — same
     * fill and glyph colour, half opacity — instead of recolouring the glyph,
     * which is what makes it read as a neighbour of `+` in both themes.
     * `focus` draws the host's focus ring, since an inline style cannot express
     * `:focus-visible`.
     */
    function chrome(active, disabled, focus) {
      return {
        display: 'grid',
        placeItems: 'center',
        flex: 'none',
        width: '28px',
        height: '28px',
        padding: '0',
        margin: '0',
        border: 'none',
        borderRadius: '999px',
        background: active && !disabled
          ? 'var(--dsw-alias-interactive-bg-hover-solid)'
          : 'var(--dsw-specific-selector)',
        color: 'var(--dsw-alias-label-primary)',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? '0.5' : '1',
        lineHeight: '0',
        outline: focus
          ? '2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary))'
          : 'none',
        outlineOffset: '2px',
        transition: 'background 120ms ease, opacity 120ms ease',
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

    /** Focus-ring style for the small text links inside the notice. */
    function linkFocus(focus) {
      return focus
        ? {
          outline: '2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary))',
          outlineOffset: '1px',
          borderRadius: '2px',
        }
        : { outline: 'none' }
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

    /** The button body; separated so hooks only run once the props are proven. */
    function ButtonBody(props) {
      const { useInput, inputActions } = props
      const t = translator(props)
      const sessionId = props.sessionId ?? ''
      const draft = useInput((snapshot) => snapshot.draft)
      const draftRev = useInput((snapshot) => snapshot.draftRev)
      const busy = useBusy(sessionId)
      const limit = useLimit(sessionId)
      const [hover, setHover] = React.useState(false)
      const [focus, setFocus] = React.useState(false)

      const latest = React.useRef({ draft, draftRev })
      latest.current = { draft, draftRev }

      const empty = typeof draft !== 'string' || draft.trim() === ''
      const tooLong = typeof limit === 'number' && !empty && codePoints(draft) > limit
      const disabled = busy || empty || tooLong
      // The tooltip is the only affordance that can say "this overwrites the
      // draft", so the ready state says it; the disabled states say why instead.
      const title = busy
        ? t('button.busy')
        : empty
          ? t('button.empty')
          : tooLong
            ? t('button.tooLong', { limit: formatLimit(limit) })
            : t('button.hint')
      const label = busy || disabled ? title : t('button.label')
      const stateName = busy ? 'busy' : empty ? 'empty' : tooLong ? 'too-long' : 'ready'

      const run = React.useCallback(() => {
        const started = latest.current
        if (typeof started.draft !== 'string' || started.draft.trim() === '') return
        if (state.busy.has(sessionId)) return
        state.busy.add(sessionId)
        state.notices.delete(sessionId)
        state.hidden.delete(sessionId)
        emit()
        void (async () => {
          let payload
          try {
            payload = await requestStrengthen(sessionId, started.draft)
          } catch (cause) {
            // requestStrengthen is total by construction; this is belt and braces
            // so a surprise can never leave the button stuck on "busy".
            payload = failure('NETWORK', describe(cause))
          }
          state.busy.delete(sessionId)
          try {
            if (payload.ok !== true || typeof payload.text !== 'string') {
              const limit = typeof payload.limit === 'number' && Number.isFinite(payload.limit)
                ? payload.limit
                : undefined
              if (limit !== undefined) state.limits.set(sessionId, limit)
              let key = errorKey(payload.code)
              // `error.tooLong` interpolates a limit; without one the line would
              // read "exceeds {limit}", so fall back to the Host's own message.
              if (key === 'error.tooLong' && limit === undefined) key = 'error.unknown'
              state.notices.set(sessionId, {
                key,
                message: typeof payload.message === 'string' ? payload.message : '',
                limit,
                tone: 'error',
              })
              return
            }
            // The draft is user-owned: never clobber an edit made while waiting.
            if (latest.current.draftRev !== started.draftRev) {
              state.notices.set(sessionId, { key: 'error.stale', message: '', tone: 'error' })
              return
            }
            state.notices.delete(sessionId)
            state.hidden.delete(sessionId)
            const text = payload.text
            state.records.set(sessionId, {
              original: started.draft,
              text,
              ratio: typeof payload.ratio === 'number'
                ? payload.ratio
                : codePoints(text) / Math.max(1, codePoints(started.draft)),
              overLimit: payload.overLimit === true,
              maxGrowthRatio: typeof payload.maxGrowthRatio === 'number' ? payload.maxGrowthRatio : 1.5,
              from: typeof payload.originalLength === 'number' ? payload.originalLength : codePoints(started.draft),
              to: typeof payload.strengthenedLength === 'number' ? payload.strengthenedLength : codePoints(text),
            })
            try {
              inputActions.setDraft(text)
              if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
            } catch (cause) {
              // The editor refused the replacement (it was locked or unmounted):
              // report it instead of leaving a notice that points at a draft the
              // user never received.
              state.records.delete(sessionId)
              state.notices.set(sessionId, { key: 'error.stale', message: describe(cause), tone: 'error' })
            }
          } catch (cause) {
            state.notices.set(sessionId, { key: 'error.unknown', message: describe(cause), tone: 'error' })
          } finally {
            emit()
          }
        })()
      }, [inputActions, sessionId, t])

      return h('button', {
        type: 'button',
        'aria-label': label,
        title,
        'aria-busy': busy ? 'true' : 'false',
        disabled,
        onClick: run,
        onPointerEnter: () => { setHover(true) },
        onPointerLeave: () => { setHover(false) },
        // `:focus-visible`, not `:focus`: a mouse click must not leave a ring
        // behind. The host's PermissionSelect does the same.
        onFocus: (event) => { setFocus(focusVisible(event)) },
        onBlur: () => { setFocus(false) },
        style: chrome(hover, disabled, focus),
        'data-prompt-strengthen': 'button',
        'data-prompt-strengthen-state': stateName,
      }, h(SparkGlyph, { size: 14 }))
    }

    /** Composer tool-row entry point. */
    function StrengthenButton(props) {
      if (typeof props.useInput !== 'function') return null
      if (props.inputActions === undefined || typeof props.inputActions.setDraft !== 'function') return null
      return h(ButtonBody, props)
    }

    /**
     * One compact line above the composer card: what happened, plus Undo.
     *
     * Undo is the only route back to the original draft, so it is owned by the
     * record, not by the notice: dismissing a transient message never removes
     * it. The line itself disappears once the record is undone or a newer
     * rewrite replaces it.
     */
    function NoticeBody(props) {
      const { inputActions } = props
      const t = translator(props)
      const sessionId = props.sessionId ?? ''
      const entry = useEntry(sessionId)
      const notice = useNotice(sessionId)
      const busy = useBusy(sessionId)
      const hidden = useHidden(sessionId)
      const [hoverUndo, setHoverUndo] = React.useState(false)
      const [hoverClose, setHoverClose] = React.useState(false)
      const [focusUndo, setFocusUndo] = React.useState(false)
      const [focusClose, setFocusClose] = React.useState(false)

      const undo = React.useCallback(() => {
        if (entry === undefined) return
        try {
          inputActions.setDraft(entry.original)
          if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
          state.records.delete(sessionId)
          state.hidden.delete(sessionId)
          state.notices.set(sessionId, { key: 'notice.undone', message: '', tone: 'info' })
        } catch (cause) {
          state.notices.set(sessionId, { key: 'error.unknown', message: describe(cause), tone: 'error' })
        }
        emit()
      }, [entry, inputActions, sessionId])

      // Dismissing drops the TEXT only: the record and its Undo chip survive, so
      // closing a line can never destroy the one way back to the original.
      const dismiss = React.useCallback(() => {
        state.notices.delete(sessionId)
        state.hidden.add(sessionId)
        emit()
      }, [sessionId])

      if (entry === undefined && notice === undefined && !busy) return null

      // What is left once the text is closed: just the Undo chip, still reachable.
      const bare = entry !== undefined && !busy && notice === undefined && hidden

      // Host dock geometry: the line spans the composer card minus its inset, so
      // it lines up with TodoPanel/QueueDock above the input instead of floating.
      // `bare` shrinks it to the Undo chip alone once the user closed the text.
      const row = {
        boxSizing: 'border-box',
        flex: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: bare ? 'flex-end' : 'flex-start',
        gap: '8px',
        // Card cap minus FOUR insets, exactly like TodoPanel and GoalBar
        // (`GoalBar.module.css:7-15,27`): two insets of side clearance plus the
        // dock's own pair. Subtracting only the pair leaves this line 8px wider
        // per side than the cards it stacks between, so the edges stop lining up.
        width: 'calc(100% - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-side-clearance, 0px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px))',
        maxWidth: 'calc(var(--dsh-composer-card-max-width, 100%) - 4 * var(--dsh-composer-dock-inset, 8px))',
        margin: '0 auto',
        minHeight: '26px',
        padding: bare ? '0' : '4px 8px',
        borderRadius: 'var(--dsw-radius-md)',
        background: bare ? 'transparent' : 'var(--dsw-alias-interactive-bg-hover)',
        color: 'var(--dsw-alias-label-secondary)',
        font: 'inherit',
        fontSize: '12px',
        lineHeight: '18px',
        // No `overflow: hidden` here: it would clip the focus rings the two text
        // buttons draw outside their own box. The label span clips itself.
      }
      const text = {
        flex: '1 1 auto',
        minWidth: '0',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
      }
      const link = (active, focus) => ({
        border: 'none',
        background: 'transparent',
        padding: '2px 6px',
        margin: '0',
        borderRadius: 'var(--dsw-radius-sm)',
        font: 'inherit',
        fontSize: '12px',
        lineHeight: '18px',
        color: active ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)',
        textDecoration: active ? 'underline' : 'none',
        cursor: 'pointer',
        flex: '0 0 auto',
        ...linkFocus(focus),
      })

      const children = []
      if (busy) {
        // A request can take up to the Host's own timeout, so the line says so
        // instead of leaving the user with a dimmed button and no progress.
        children.push(h('span', {
          key: 'busy',
          role: 'status',
          'aria-live': 'polite',
          style: { ...text, color: 'var(--dsw-alias-label-secondary)' },
        }, t('button.busy')))
      } else if (notice !== undefined) {
        children.push(h('span', {
          key: 'notice',
          role: 'status',
          'aria-live': 'polite',
          style: {
            ...text,
            color: notice.tone === 'info'
              ? 'var(--dsw-alias-label-secondary)'
              : 'var(--dsw-alias-state-error-primary)',
          },
        }, t(notice.key, { limit: notice.limit ?? '', message: notice.message })))
      } else if (entry !== undefined && !hidden) {
        children.push(h('span', {
          key: 'text',
          role: 'status',
          'aria-live': 'polite',
          style: {
            ...text,
            color: entry.overLimit ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-label-secondary)',
          },
        }, t(entry.overLimit ? 'notice.over' : 'notice.done', {
          from: entry.from,
          to: entry.to,
          ratio: formatRatio(entry.ratio),
          limit: formatLimit(entry.maxGrowthRatio),
        })))
      }
      if (entry !== undefined) {
        children.push(h('button', {
          key: 'undo',
          type: 'button',
          title: t('notice.undo'),
          onClick: undo,
          onPointerEnter: () => { setHoverUndo(true) },
          onPointerLeave: () => { setHoverUndo(false) },
          onFocus: (event) => { setFocusUndo(focusVisible(event)) },
          onBlur: () => { setFocusUndo(false) },
          style: bare
            ? { ...link(hoverUndo, focusUndo), color: 'var(--dsw-alias-brand-primary)' }
            : link(hoverUndo, focusUndo),
          'data-prompt-strengthen': 'undo',
        }, t('notice.undo')))
      }
      if (notice !== undefined || (entry !== undefined && !hidden)) {
        children.push(h('button', {
          key: 'close',
          type: 'button',
          'aria-label': t('notice.dismiss'),
          title: t('notice.dismiss'),
          onClick: dismiss,
          onPointerEnter: () => { setHoverClose(true) },
          onPointerLeave: () => { setHoverClose(false) },
          onFocus: (event) => { setFocusClose(focusVisible(event)) },
          onBlur: () => { setFocusClose(false) },
          style: { ...link(hoverClose, focusClose), fontSize: '14px', padding: '0 4px' },
          'data-prompt-strengthen': 'dismiss',
        }, '×'))
      }

      return h('div', {
        style: row,
        'data-prompt-strengthen': 'notice',
      }, children)
    }

    /** Composer dock entry point; hides itself until there is something to say. */
    function StrengthenNotice(props) {
      if (typeof props.useInput !== 'function') return null
      if (props.inputActions === undefined || typeof props.inputActions.setDraft !== 'function') return null
      return h(NoticeBody, props)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        // Dictionaries first: both seats translate through this namespace, and a
        // duplicate (ns, locale) registration throws, so it rides ctx.effect.
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'prompt-strengthen: dictionaries')

        // The button sits where the host keeps its own compact composer tools.
        // `inject` is session-scoped, so the framework passes binding.key (the
        // Session id) as the first argument; the seat hands it to the component.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'prompt-strengthen.button',
          order: 10,
          locale: NS,
          inject: (sessionId) => ({ sessionId }),
        }, StrengthenButton))

        // The outcome line rides `conversation.input.dock`: the one dock the
        // Conversation renders in EVERY phase, including the blank hero Session
        // where `conversation.composer.dock` is skipped (it is composer-variant
        // only). Without this the result — and Undo with it — never appeared for
        // a first prompt typed into a brand-new Session.
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'prompt-strengthen.notice',
          order: 10,
          locale: NS,
          inject: (sessionId) => ({ sessionId }),
        }, StrengthenNotice))
      },
    }
  },
})
