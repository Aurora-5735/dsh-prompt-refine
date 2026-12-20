/**
 * Offline smoke test for the plugin's browser half.
 *
 * Loads client.js the way the host's module table does — a `require` shim that
 * only answers `react` — then drives the one registered entry with a fake slot
 * registry, a fake locale service and a fake React, so every code path that does
 * not need a real DOM still runs. Nothing here lays out or paints: the only
 * "document" is a six-line recorder that catches the single <style> the plugin
 * injects for the busy spinner, so its presence and its removal stay provable.
 *
 * What it proves, grouped along the plan's §12 test contract:
 *  1. exactly one slot entry, riding `conversation.input.left`, and no dock;
 *  2. the six states morph in the documented priority order
 *     (busy → undo → empty → too-long → error → ready), each with the right
 *     `disabled`, a complete `aria-label` equal to its `title`, and the glyph
 *     the state is supposed to show;
 *  3. a successful rewrite turns the same button into ↺, and pressing it puts
 *     the original draft back (text comparison, not the revision counter);
 *  4. editing the draft drops the ↺ without any request;
 *  5. a failure only recolours the button, bound to the revision it describes,
 *     and pressing the red button retries; a plain-text 401/403 from the
 *     host's own admission shows `error.unauthorized`, while any other
 *     non-JSON status (503 included) still shows `error.network`;
 *  6. a length rejection is remembered and refuses locally from then on;
 *  7. the button carries no visible text — one hidden `role=status` live
 *     region is the whole text content, and it speaks the same sentence as the
 *     label;
 *  8. zh/en carry identical, non-empty key sets with no `notice.*` leftovers,
 *     and the dictionaries the client registers match locale/*.json.
 *
 * Run from the package root:  node test/smoke-client.mjs
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.join(here, '..', 'client.js')
const localeDir = path.join(here, '..', 'locale')

/* ------------------------------------------------------------ React shim */

let hookCursor = 0
let hookState = []

function useSlot(initial) {
  const index = hookCursor++
  if (hookState.length <= index) hookState[index] = initial
  return [hookState[index], (next) => { hookState[index] = typeof next === 'function' ? next(hookState[index]) : next }]
}

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children: children.flat() }
  },
  useState(initial) { return useSlot(initial) },
  useRef(initial) { const index = hookCursor++; if (hookState.length <= index) hookState[index] = { current: initial }; return hookState[index] },
  useCallback(fn) { hookCursor++; return fn },
  useSyncExternalStore(subscribe, getSnapshot) { hookCursor++; return getSnapshot() },
}

/* -------------------------------------------------------- document stand-in */

/**
 * The plugin's only DOM write is the `@keyframes` style element it adds on
 * apply and removes on unload. Three properties are enough to observe that:
 * the tag it asks for, `head.appendChild`, and `remove`. This is a recorder,
 * not a DOM implementation — no layout, no CSS parsing, no querySelector.
 */
const styleNodes = []
let styleRemovals = 0

globalThis.document = {
  baseURI: 'https://test.invalid/app/',
  head: {
    appendChild(element) { styleNodes.push(element) },
  },
  createElement(tagName) {
    const element = {
      tagName: String(tagName).toUpperCase(),
      attributes: {},
      textContent: '',
      remove() { styleRemovals += 1 },
    }
    element.setAttribute = (name, value) => { element.attributes[name] = String(value) }
    return element
  },
}

/* --------------------------------------------------------------- harness */

const registrations = []
const localeRegistrations = []
const disposers = []

const ctx = {
  effect(factory, label) {
    const dispose = factory()
    const finaliser = typeof dispose === 'function' ? dispose : () => {}
    disposers.push(finaliser)
    return finaliser
  },
  locale: {
    register(ns, dicts) {
      localeRegistrations.push({ ns, dicts })
      return () => {}
    },
  },
  slots: {
    inject(name, callback) {
      if (typeof name !== 'string') throw new Error('slots.inject needs a slot name')
      const disposer = callback()
      return typeof disposer === 'function' ? disposer : () => {}
    },
    register(options, component) {
      if (typeof options?.name !== 'string') throw new Error('slots.register needs options.name')
      registrations.push({ options, component })
      return () => {}
    },
  },
}

let loaded = undefined
globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      if (typeof definition?.id !== 'string') throw new Error('ModuleLoader.load needs an id')
      loaded = definition
    },
  },
}

const source = await readFile(clientPath, 'utf8')
// The file calls window.__ModuleLoader__.load({...}) at top level; evaluating it
// as a function body keeps its scope local while still running that call.
new Function('window', 'require', source)(globalThis.window, (name) => {
  if (name === 'react') return React
  throw new Error(`client.js required an unexpected module: ${name}`)
})

/* -------------------------------------------------------------- assertions */

const failures = []
function check(label, condition, detail) {
  if (!condition) failures.push(`${label}${detail === undefined ? '' : ` — ${detail}`}`)
}

check('factory id equals the package name', loaded?.id === 'dsh-prompt-refine', loaded?.id)
check('factory is a function', typeof loaded?.factory === 'function')

const module = loaded.factory((name) => {
  if (name === 'react') return React
  throw new Error(`factory required an unexpected module: ${name}`)
})

check('module injects slots and locale', Array.isArray(module.inject)
  && module.inject.includes('slots') && module.inject.includes('locale'), JSON.stringify(module.inject))

module.apply(ctx)

/* ------------------------------------------------------- slot registrations */

const byName = new Map(registrations.map(r => [r.options.name, r]))
check('registers exactly one entry', registrations.length === 1,
  registrations.map(r => r.options.name).join(', '))
check('the button rides conversation.input.left', byName.has('conversation.input.left'))
check('no notice line is registered on conversation.input.dock', !byName.has('conversation.input.dock'))
check('no composer.dock registration survives', !byName.has('conversation.composer.dock'))
check('the entry declares the locale namespace',
  byName.get('conversation.input.left')?.options?.locale === 'prompt-refine',
  byName.get('conversation.input.left')?.options?.locale)

/* ----------------------------------------------------------- injected style */

check('the plugin injects exactly one style element', styleNodes.length === 1, String(styleNodes.length))
const style = styleNodes[0]
check('the injected style is tagged for removal',
  style?.attributes?.['data-prompt-refine'] === 'style', JSON.stringify(style?.attributes))
check('the style declares the busy keyframes',
  typeof style?.textContent === 'string' && style.textContent.includes('@keyframes ps-spin')
  && style.textContent.includes('animation:ps-spin 800ms linear infinite'))
check('the style only targets the busy button',
  typeof style?.textContent === 'string'
  && style.textContent.includes('[data-prompt-refine="button"][data-prompt-refine-state="busy"] svg'))
check('the style respects reduced motion',
  typeof style?.textContent === 'string'
  && style.textContent.includes('prefers-reduced-motion') && style.textContent.includes('2400ms'))

/* -------------------------------------------------------------- dictionaries */

const localeEntry = localeRegistrations.find(r => r.ns === 'prompt-refine')
check('dictionaries registered under the namespace', localeEntry !== undefined)
check('dictionaries carry zh and en', Boolean(localeEntry?.dicts?.zh) && Boolean(localeEntry?.dicts?.en))

const zhDict = localeEntry?.dicts?.zh ?? {}
const enDict = localeEntry?.dicts?.en ?? {}
const zhKeys = Object.keys(zhDict).sort()
const enKeys = Object.keys(enDict).sort()

check('zh and en expose the same keys', JSON.stringify(zhKeys) === JSON.stringify(enKeys),
  `${zhKeys.length} vs ${enKeys.length}`)
check('every dictionary value is a non-empty string',
  [...Object.values(zhDict), ...Object.values(enDict)].every(v => typeof v === 'string' && v !== ''))
check('no notice.* key survives in either language',
  zhKeys.every(k => !k.startsWith('notice.')) && enKeys.every(k => !k.startsWith('notice.')))

const placeholders = text => [...String(text).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
// Only the keys both languages carry: a key missing on one side is already
// reported by the key-set check above, and comparing it here would only throw.
const sharedKeys = zhKeys.filter(key => Object.prototype.hasOwnProperty.call(enDict, key))
check('zh and en interpolate the same placeholders for every key',
  sharedKeys.every(k => JSON.stringify(placeholders(zhDict[k])) === JSON.stringify(placeholders(enDict[k]))),
  sharedKeys.filter(k => JSON.stringify(placeholders(zhDict[k])) !== JSON.stringify(placeholders(enDict[k]))).join(', '))

/** Flatten a locale JSON file into the dotted key set the client uses. */
function flatten(tree, prefix = '', out = {}) {
  for (const [key, value] of Object.entries(tree)) {
    const dotted = prefix === '' ? key : `${prefix}.${key}`
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) flatten(value, dotted, out)
    else out[dotted] = value
  }
  return out
}

function compareDictionary(label, fileDict, inlineDict) {
  const fileKeys = Object.keys(fileDict).sort()
  const inlineKeys = Object.keys(inlineDict).sort()
  check(`${label}: locale file and client dictionary list the same keys`,
    JSON.stringify(fileKeys) === JSON.stringify(inlineKeys), `${fileKeys.length} vs ${inlineKeys.length}`)
  const differing = fileKeys.filter(key => fileDict[key] !== inlineDict[key])
  check(`${label}: locale file and client dictionary agree on every value`,
    differing.length === 0, differing.slice(0, 3).join(', '))
}

compareDictionary('zh', flatten(JSON.parse(await readFile(path.join(localeDir, 'zh.json'), 'utf8'))), zhDict)
compareDictionary('en', flatten(JSON.parse(await readFile(path.join(localeDir, 'en.json'), 'utf8'))), enDict)

/* -------------------------------------------------------------- translator */

const missingKeys = []

/** Interpolate the zh dictionary the way the host's `t` seat does. */
function translate(key, params) {
  const template = zhDict[key]
  if (template === undefined) {
    if (!missingKeys.includes(key)) missingKeys.push(key)
    return key
  }
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (
    params[name] === undefined ? match : String(params[name])
  ))
}

/* ------------------------------------------------------- render machinery */

/**
 * Expand function components the way React would, so the tree the test inspects
 * is the host elements (button/span/svg) rather than unresolved components.
 * Each component gets its own hook slots, matching React's per-instance state,
 * so every render below starts from a clean component (the plugin's truth lives
 * in its module-level state tables, not in a component).
 */
function expand(node) {
  if (node === null || node === undefined || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node.type === 'function') {
    const savedCursor = hookCursor
    const savedState = hookState
    hookCursor = 0
    hookState = []
    let rendered
    try {
      rendered = node.type({ ...node.props, children: node.children })
    } finally {
      hookCursor = savedCursor
      hookState = savedState
    }
    return expand(rendered)
  }
  return { ...node, children: (node.children ?? []).map(expand) }
}

/**
 * The composer the button reads through `useInput`, per Session. `setDraft`
 * behaves like the host's: the draft changes AND the revision climbs, which is
 * exactly what makes a revision counter useless for judging an undo.
 */
const sessions = new Map()

function sessionState(sessionId, initialDraft = 'make this better') {
  if (!sessions.has(sessionId)) sessions.set(sessionId, { draft: initialDraft, draftRev: 1 })
  return sessions.get(sessionId)
}

function actionsFor(sessionId) {
  const calls = { setDraft: [], persist: 0 }
  const inputActions = {
    setDraft(next) {
      calls.setDraft.push(next)
      const current = sessionState(sessionId)
      sessions.set(sessionId, { draft: next, draftRev: current.draftRev + 1 })
    },
    persistDraft() { calls.persist += 1 },
  }
  return { calls, inputActions }
}

const entry = byName.get('conversation.input.left')
if (entry === undefined) throw new Error('the button slot was never registered')

function renderButton(options = {}) {
  const sessionId = options.sessionId ?? 'session-ready'
  const stored = sessionState(sessionId, options.initialDraft)
  const snapshot = {
    draft: options.draft ?? stored.draft,
    draftRev: options.draftRev ?? stored.draftRev,
    attachmentIds: [],
    phase: 'plain',
  }
  const props = {
    ...(entry.options.inject?.(sessionId) ?? {}),
    sessionId,
    t: translate,
    useInput: (selector) => selector(snapshot),
    inputActions: options.inputActions ?? actionsFor(sessionId).inputActions,
    ...options.props,
  }
  return expand(entry.component(props))
}

function childrenOf(node) {
  return Array.isArray(node?.children) ? node.children : []
}

/** Every string that would be rendered as text inside `node`, in order. */
function textLeaves(node, out = []) {
  if (typeof node === 'string') { out.push(node); return out }
  if (node === null || node === undefined || typeof node !== 'object') return out
  for (const child of childrenOf(node)) textLeaves(child, out)
  return out
}

const stateOf = button => button?.props?.['data-prompt-refine-state']

/** The six buttons, one per state, kept for the cross-state assertions. */
const seen = new Map()
function remember(button, expected) {
  const state = stateOf(button)
  check(`render reaches the ${expected} state`, state === expected, state)
  if (typeof state === 'string' && !seen.has(state)) seen.set(state, button)
  return button
}

/* --------------------------------------------------------------- Host stub */

const REWRITE = 'Rewrite this request so it is clearer and better structured.'

const rewritePayload = () => ({
  ok: true,
  text: REWRITE,
  ratio: 1.31,
  originalLength: 16,
  refinedLength: 21,
  maxGrowthRatio: 1.5,
  overLimit: false,
  model: { provider: 'test', model: 'test-model' },
})

const failurePayload = (code, extra = {}) => ({ ok: false, code, message: `${code} from the Host`, ...extra })

const fetchCalls = []
let respond = rewritePayload
let responseStatus = 200
let nonJsonBody = false

/**
 * Aim the fetch stand-in at a plain-text response with an explicit status:
 * exactly what DSH 0.3's WebServer sends when it refuses a request before the
 * route handler ever runs. `json()` then rejects, as `Response.json()` does on
 * a non-JSON body.
 */
function respondPlainText(status) {
  responseStatus = status
  nonJsonBody = true
  respond = () => `HTTP ${status} from the WebServer`
}

/** Back to a JSON response with status 200 for the regular `respond` payloads. */
function respondJson() {
  responseStatus = 200
  nonJsonBody = false
}

globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url, init })
  const status = responseStatus
  const nonJson = nonJsonBody
  const payload = respond()
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      if (nonJson) throw new SyntaxError('Unexpected token in JSON')
      return payload
    },
  }
}

/** Let the click handler's async chain run to completion. */
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

/* =========================================================== 1. ready state */

const ready = remember(renderButton(), 'ready')
check('button renders an element', ready?.type === 'button')
check('button carries the data hook', ready?.props?.['data-prompt-refine'] === 'button')
check('button is 28px wide like the host attach circle', ready?.props?.style?.width === '28px')
check('ready is an enabled button', ready?.props?.disabled === false)
check('ready is labelled with the action', ready?.props?.['aria-label'] === zhDict['button.label'],
  ready?.props?.['aria-label'])
check('ready keeps the ✨ spark glyph', childrenOf(ready)[0]?.props?.viewBox === '0 0 16 16'
  && childrenOf(childrenOf(ready)[0]).length === 2)
check('ready needs no accent ring', ready?.props?.style?.boxShadow === 'none', ready?.props?.style?.boxShadow)

/* =========================================================== 2. empty state */

const empty = remember(renderButton({ draft: '   ' }), 'empty')
check('empty draft disables the button', empty?.props?.disabled === true)
check('empty draft explains itself', empty?.props?.['aria-label'] === zhDict['button.empty'],
  empty?.props?.['aria-label'])

/* ================================== 3. busy → undo → undo click → ready */

const mainId = 'session-main'
const main = actionsFor(mainId)
const before = renderButton({ sessionId: mainId, inputActions: main.inputActions })
remember(before, 'ready')

// Fire the click and render again WITHOUT awaiting: the very next paint is busy.
const afterClick = before.props.onClick()
remember(renderButton({ sessionId: mainId, inputActions: main.inputActions }), 'busy')
void afterClick

if (seen.has('busy')) {
  const busy = seen.get('busy')
  check('busy disables the button', busy?.props?.disabled === true)
  check('busy says it is working', busy?.props?.['aria-label'] === zhDict['button.busy'],
    busy?.props?.['aria-label'])
  check('busy spins the host-shaped arc', childrenOf(busy)[0]?.props?.viewBox === '0 0 16 16'
    && childrenOf(childrenOf(busy)[0])[0]?.type === 'circle'
    && childrenOf(childrenOf(busy)[0])[1]?.props?.d === 'M8 2a6 6 0 0 1 6 6')
  check('busy adds no accent ring', busy?.props?.style?.boxShadow === 'none', busy?.props?.style?.boxShadow)
  check('busy is half transparent', busy?.props?.style?.opacity === '0.5')

  // A second click while the first request is in flight must not send another.
  // The guard is synchronous, so the call count can be read straight after.
  busy.props.onClick()
  check('a click during busy is ignored', fetchCalls.length === 1, String(fetchCalls.length))
}

await settle()

check('exactly one Host request went out', fetchCalls.length === 1, String(fetchCalls.length))
check('the request is a POST', fetchCalls[0]?.init?.method === 'POST')
check('the request resolves against the page base',
  String(fetchCalls[0]?.url) === 'https://test.invalid/app/prompt-refine/refine', String(fetchCalls[0]?.url))
const requestBody = JSON.parse(fetchCalls[0]?.init?.body ?? '{}')
check('the request carries the draft', requestBody.draft === 'make this better', JSON.stringify(requestBody))
check('the request carries the Session id', requestBody.sessionId === mainId, JSON.stringify(requestBody))
check('the rewrite was written into the draft', main.calls.setDraft.length === 1
  && main.calls.setDraft[0] === REWRITE, JSON.stringify(main.calls.setDraft))
check('the draft was persisted', main.calls.persist === 1, String(main.calls.persist))

// The composer now holds the rewrite, so the same button is an undo button.
const undo = remember(renderButton({ sessionId: mainId, inputActions: main.inputActions }), 'undo')
check('undo stays clickable', undo?.props?.disabled === false)
const undoGlyph = childrenOf(undo)[0]
const undoPaths = childrenOf(undoGlyph).map(path => path?.props?.d)
check('undo shows the ↺ glyph drawn like the preview',
  undoGlyph?.props?.viewBox === '0 0 24 24'
  && undoGlyph?.props?.stroke === 'currentColor'
  && undoGlyph?.props?.fill === 'none'
  && undoPaths[0] === 'M9 14 4 9l5-5'
  && undoPaths[1] === 'M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  JSON.stringify({ viewBox: undoGlyph?.props?.viewBox, stroke: undoGlyph?.props?.stroke, d: undoPaths }))
check('undo is named by the accent colour', undo?.props?.style?.color === 'var(--dsw-alias-state-business-primary)',
  undo?.props?.style?.color)
check('undo wears the accent ring', undo?.props?.style?.boxShadow
  === 'inset 0 0 0 1.5px var(--dsw-alias-state-business-primary)', undo?.props?.style?.boxShadow)
check('undo tints its fill with the accent', String(undo?.props?.style?.background).includes('color-mix')
  && String(undo?.props?.style?.background).includes('12%'), String(undo?.props?.style?.background))
check('undo names the action in a second sentence',
  undo?.props?.['aria-description'] === zhDict['button.undo'], undo?.props?.['aria-description'])
check('undo label carries the counts and the ratio', ['16', '21', '1.31', '撤回']
  .every(part => String(undo?.props?.['aria-label']).includes(part)), undo?.props?.['aria-label'])

const draftsBeforeUndo = main.calls.setDraft.length
undo?.props?.onClick()
check('undo restores the original draft',
  main.calls.setDraft.length === draftsBeforeUndo + 1 && main.calls.setDraft.at(-1) === 'make this better',
  JSON.stringify(main.calls.setDraft.at(-1)))
check('undo persists the restored draft', main.calls.persist === 2, String(main.calls.persist))

const backToReady = remember(renderButton({ sessionId: mainId, inputActions: main.inputActions }), 'ready')
check('after the rollback the same button is ✨ again', backToReady?.props?.disabled === false)

/* ================================= 4. editing the draft drops the ↺ */

const morphId = 'session-morph'
const morph = actionsFor(morphId)
const morphReady = renderButton({ sessionId: morphId, inputActions: morph.inputActions })
morphReady.props.onClick()
await settle()
check('the morph Session got its rewrite', morph.calls.setDraft[0] === REWRITE, JSON.stringify(morph.calls.setDraft))

remember(renderButton({ sessionId: morphId, inputActions: morph.inputActions }), 'undo')
remember(renderButton({
  sessionId: morphId,
  inputActions: morph.inputActions,
  draft: `${REWRITE} and a little more`,
}), 'ready')
remember(renderButton({ sessionId: morphId, inputActions: morph.inputActions }), 'undo')

/* ============================================ 5. error state + retry */

const errorId = 'session-error'
const errored = actionsFor(errorId)
respond = () => failurePayload('NO_MODEL_SELECTED')
const errorReady = renderButton({ sessionId: errorId, inputActions: errored.inputActions })
remember(errorReady, 'ready')
errorReady.props.onClick()
await settle()

const error = remember(renderButton({ sessionId: errorId, inputActions: errored.inputActions }), 'error')
check('a failed request writes no draft', errored.calls.setDraft.length === 0, JSON.stringify(errored.calls.setDraft))
check('the failure leaves the button clickable', error?.props?.disabled === false)
check('the error reason is the no-model copy',
  error?.props?.['aria-label'] === zhDict['error.noModel'], error?.props?.['aria-label'])
check('the error state paints the error colour',
  error?.props?.style?.color === 'var(--dsw-alias-state-error-primary)', error?.props?.style?.color)
check('the error state wears an error ring', error?.props?.style?.boxShadow
  === 'inset 0 0 0 1.5px var(--dsw-alias-state-error-primary)', error?.props?.style?.boxShadow)
check('the error state keeps the ✨ glyph', childrenOf(error)[0]?.props?.viewBox === '0 0 16 16')

const callsBeforeRetry = fetchCalls.length
error?.props?.onClick()
remember(renderButton({ sessionId: errorId, inputActions: errored.inputActions }), 'busy')
await settle()
check('pressing the red button retries the Host request',
  fetchCalls.length === callsBeforeRetry + 1, `${callsBeforeRetry} -> ${fetchCalls.length}`)
remember(renderButton({ sessionId: errorId, inputActions: errored.inputActions }), 'error')

// An edit retires the red glyph: the failure is bound to the revision it came
// from, so it can never sit on a draft it does not describe.
const errorStored = sessionState(errorId)
remember(renderButton({
  sessionId: errorId,
  inputActions: errored.inputActions,
  draftRev: errorStored.draftRev + 1,
}), 'ready')

/* ====================================== 6. too-long, learned from the Host */

const limitId = 'session-limit'
const limited = actionsFor(limitId)
const longDraft = 'a'.repeat(30)
respond = () => failurePayload('INPUT_TOO_LONG', { limit: 20 })
const longReady = renderButton({ sessionId: limitId, inputActions: limited.inputActions, initialDraft: longDraft })
longReady.props.onClick()
await settle()

const tooLong = remember(renderButton({ sessionId: limitId, inputActions: limited.inputActions }), 'too-long')
check('too-long disables the button', tooLong?.props?.disabled === true)
check('too-long explains the ceiling', String(tooLong?.props?.['aria-label']).includes('20'),
  tooLong?.props?.['aria-label'])

const callsAtCeiling = fetchCalls.length
tooLong?.props?.onClick()
await settle()
check('a known ceiling never sends a second request',
  fetchCalls.length === callsAtCeiling, `${callsAtCeiling} -> ${fetchCalls.length}`)

/* ================================ 6b. the byte ceiling is not a char ceiling */

// `PAYLOAD_TOO_LARGE` reports a BYTE ceiling. Learning it as the draft's
// character ceiling would disable the button until the draft reached 65536
// characters, so this case must warn in bytes and must NOT teach `limits`.
const byteId = 'session-bytes'
const byteActions = actionsFor(byteId)
respond = () => failurePayload('PAYLOAD_TOO_LARGE', { maxBytes: 65536 })
renderButton({ sessionId: byteId, inputActions: byteActions.inputActions, initialDraft: 'short draft' })
  .props.onClick()
await settle()

const byteError = remember(renderButton({
  sessionId: byteId,
  inputActions: byteActions.inputActions,
  initialDraft: 'short draft',
}), 'error')
check('a byte rejection lands in the error state', byteError !== undefined)
check('the byte rejection stays clickable so it can retry', byteError?.props?.disabled === false)
check('the byte copy names the byte ceiling',
  String(byteError?.props?.['aria-label']).includes('65536'), byteError?.props?.['aria-label'])
check('the byte copy does not pretend to be a character ceiling',
  !String(byteError?.props?.['aria-label']).includes('缺'), byteError?.props?.['aria-label'])
// The observable proof that no character ceiling was learned. If the byte
// ceiling (65536) were wrongly remembered as a CHARACTER ceiling, a draft of
// 70000 characters would come back as `too-long` and disabled. Two things make
// this check honest: the draft must be LONGER than the byte ceiling, and it
// needs its own session id, because `sessionState` keeps the first draft it was
// given for an id — reusing `byteId` would silently measure 'short draft'.
const longByteId = 'session-bytes-long'
const longByteActions = actionsFor(longByteId)
respond = () => failurePayload('PAYLOAD_TOO_LARGE', { maxBytes: 65536 })
renderButton({ sessionId: longByteId, inputActions: longByteActions.inputActions, initialDraft: 'short draft' })
  .props.onClick()
await settle()
const afterByte = renderButton({
  sessionId: longByteId,
  inputActions: longByteActions.inputActions,
  // `draft`, not `initialDraft`: the session already exists, so `initialDraft`
  // would be ignored and this would keep measuring 'short draft'.
  draft: 'a'.repeat(70000),
})
check('the byte rejection never teaches a character ceiling',
  afterByte?.props?.['data-prompt-refine-state'] !== 'too-long',
  afterByte?.props?.['data-prompt-refine-state'])

// A Host that predates `maxBytes` must not render a blank interpolation.
const legacyId = 'session-legacy-bytes'
const legacyActions = actionsFor(legacyId)
respond = () => failurePayload('PAYLOAD_TOO_LARGE')
renderButton({ sessionId: legacyId, inputActions: legacyActions.inputActions, initialDraft: 'short draft' })
  .props.onClick()
await settle()
const legacyError = remember(renderButton({
  sessionId: legacyId,
  inputActions: legacyActions.inputActions,
  initialDraft: 'short draft',
}), 'error')
check('a byte rejection without maxBytes falls back to a complete sentence',
  legacyError !== undefined
  && !String(legacyError?.props?.['aria-label']).includes('{'), legacyError?.props?.['aria-label'])

/* ============= 6c. host admission refused: non-JSON 401/403 → unauthorized */

// On DSH 0.3 the WebServer's own admission answers plain text before the route
// runs. A 401/403 there means the sign-in check failed, not that the plugin
// service is unreachable: the button must say so (error.unauthorized) and stay
// clickable. The Host never saw these requests, so no draft may be written.
for (const status of [401, 403]) {
  respondJson()
  respondPlainText(status)
  const deniedId = `session-admission-${String(status)}`
  const denied = actionsFor(deniedId)
  const deniedReady = renderButton({ sessionId: deniedId, inputActions: denied.inputActions })
  remember(deniedReady, 'ready')
  deniedReady.props.onClick()
  await settle()

  const deniedError = remember(renderButton({ sessionId: deniedId, inputActions: denied.inputActions }), 'error')
  check(`a plain-text ${status} admission refusal shows the unauthorized copy`,
    deniedError?.props?.['aria-label'] === zhDict['error.unauthorized'], deniedError?.props?.['aria-label'])
  check(`a plain-text ${status} admission refusal is not reported as a network failure`,
    deniedError?.props?.['aria-label'] !== zhDict['error.network'], deniedError?.props?.['aria-label'])
  check(`a plain-text ${status} admission refusal stays clickable so it can retry`,
    deniedError?.props?.disabled === false)
  check(`a plain-text ${status} admission refusal writes no draft`,
    denied.calls.setDraft.length === 0, JSON.stringify(denied.calls.setDraft))
  check(`a plain-text ${status} admission refusal persists no draft`,
    denied.calls.persist === 0, String(denied.calls.persist))
  const deniedStatus = childrenOf(deniedError)[1]
  check(`a plain-text ${status} admission refusal announces the same sentence to the screen reader`,
    textLeaves(deniedStatus)[0] === zhDict['error.unauthorized'], JSON.stringify(textLeaves(deniedStatus)))
  check(`a plain-text ${status} admission refusal paints the error state`,
    deniedError?.props?.style?.color === 'var(--dsw-alias-state-error-primary)'
    && deniedError?.props?.style?.boxShadow === 'inset 0 0 0 1.5px var(--dsw-alias-state-error-primary)',
    JSON.stringify({ color: deniedError?.props?.style?.color, boxShadow: deniedError?.props?.style?.boxShadow }))
}

// Everything else that is not JSON — a 503 from a WebServer that is not ready,
// a proxy error page, a restart — must keep the network copy. The status is
// what decides: 503 here is plain text, exactly like the admission refusals.
{
  respondJson()
  respondPlainText(503)
  const downId = 'session-admission-503'
  const down = actionsFor(downId)
  const downReady = renderButton({ sessionId: downId, inputActions: down.inputActions })
  remember(downReady, 'ready')
  downReady.props.onClick()
  await settle()

  const downError = remember(renderButton({ sessionId: downId, inputActions: down.inputActions }), 'error')
  check('a plain-text 503 still shows the network copy',
    downError?.props?.['aria-label'] === zhDict['error.network'], downError?.props?.['aria-label'])
  check('a plain-text 503 is not mistaken for a sign-in failure',
    downError?.props?.['aria-label'] !== zhDict['error.unauthorized'], downError?.props?.['aria-label'])
  check('a plain-text 503 writes no draft', down.calls.setDraft.length === 0, JSON.stringify(down.calls.setDraft))
}
respondJson()

/* ================================= 7. one label for tooltip and screen reader */

for (const [state, button] of seen) {
  check(`${state}: aria-label and title are one sentence`,
    button?.props?.['aria-label'] === button?.props?.title, button?.props?.title)
  check(`${state}: the label is a complete sentence, not a bare key`,
    typeof button?.props?.['aria-label'] === 'string'
    && button.props['aria-label'].length > 3
    && !zhKeys.includes(button.props['aria-label']), button?.props?.['aria-label'])
}

check('the error state carries no second sentence',
  ['busy', 'empty', 'too-long', 'error'].every(state => seen.get(state)?.props?.['aria-description'] === undefined),
  JSON.stringify(['busy', 'empty', 'too-long', 'error'].map(s => seen.get(s)?.props?.['aria-description'])))
check('ready explains the side effect in aria-description',
  seen.get('ready')?.props?.['aria-description'] === zhDict['button.hint'],
  seen.get('ready')?.props?.['aria-description'])

/* ============================ 8. no visible text, one polite live region */

for (const [state, button] of seen) {
  const children = childrenOf(button)
  check(`${state}: the button holds one glyph and one status span`,
    children.length === 2 && children[0]?.type === 'svg' && children[1]?.type === 'span',
    children.map(child => child?.type).join(', '))
  const status = children[1]
  check(`${state}: the span is a polite live region`,
    status?.props?.role === 'status' && status?.props?.['aria-live'] === 'polite',
    JSON.stringify({ role: status?.props?.role, live: status?.props?.['aria-live'] }))
  check(`${state}: the live region is visually gone`,
    status?.props?.style?.position === 'absolute'
    && status?.props?.style?.clipPath === 'inset(50%)'
    && status?.props?.style?.width === '1px'
    && status?.props?.style?.overflow === 'hidden',
    JSON.stringify(status?.props?.style))
  const leaves = textLeaves(button)
  const spoken = textLeaves(status)
  check(`${state}: the live region is the only text in the button`,
    leaves.length === 1 && spoken.length === 1, JSON.stringify(leaves))
  check(`${state}: the screen reader hears the same sentence as the tooltip`,
    spoken[0] === button?.props?.title, `${spoken[0]} !== ${button?.props?.title}`)
  check(`${state}: the glyph is hidden from the screen reader`,
    children[0]?.props?.['aria-hidden'] === 'true', String(children[0]?.props?.['aria-hidden']))
}

check('all six states were exercised', seen.size === 6,
  [...seen.keys()].sort().join(', '))

/* ================================= 9. every t() call resolved */

check('every locale key the button asks for exists', missingKeys.length === 0, missingKeys.join(', '))

/* ============================================ 10. unload cleans up */

for (const dispose of disposers.reverse()) dispose()
check('unloading removes the injected style', styleRemovals === 1, String(styleRemovals))

/* -------------------------------------------------------------- verdict */

if (failures.length > 0) {
  console.error(`FAILED ${failures.length} check(s):`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exitCode = 1
} else {
  console.log(`smoke: ${registrations.length} slot, ${zhKeys.length} locale keys, morph+undo OK`)
}
