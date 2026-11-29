/**
 * Offline smoke test for the plugin's browser half.
 *
 * Loads client.js the way the host's module table does — a `require` shim that
 * only answers `react` — then drives the registered entries with a fake slot
 * registry, a fake locale service and a fake React so every code path that does
 * not need a real DOM still runs. It proves: the factory registers under the
 * right id, `apply` installs the expected slots, and the notice/button render
 * functions produce elements without throwing.
 *
 * Run from the package root:  node test/smoke-client.mjs
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const clientPath = path.join(here, '..', 'client.js')

/* ------------------------------------------------------------------ React */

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

/* --------------------------------------------------------------- harness */

const registrations = []
const localeRegistrations = []

const ctx = {
  effect(factory, label) {
    const dispose = factory()
    return typeof dispose === 'function' ? dispose : () => {}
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

check('factory id equals the package name', loaded?.id === 'dsh-prompt-strengthen', loaded?.id)
check('factory is a function', typeof loaded?.factory === 'function')

const module = loaded.factory((name) => {
  if (name === 'react') return React
  throw new Error(`factory required an unexpected module: ${name}`)
})

check('module injects slots and locale', Array.isArray(module.inject)
  && module.inject.includes('slots') && module.inject.includes('locale'), JSON.stringify(module.inject))

module.apply(ctx)

const byName = new Map(registrations.map(r => [r.options.name, r]))
check('registers exactly two entries', registrations.length === 2, String(registrations.length))
check('button rides conversation.input.left', byName.has('conversation.input.left'))
check('notice rides conversation.input.dock', byName.has('conversation.input.dock'))
check('no composer.dock registration survives', !byName.has('conversation.composer.dock'))
check('both entries declare the locale namespace',
  registrations.every(r => r.options.locale === 'prompt-strengthen'))

const localeEntry = localeRegistrations.find(r => r.ns === 'prompt-strengthen')
check('dictionaries registered under the namespace', localeEntry !== undefined)
check('dictionaries carry zh and en', Boolean(localeEntry?.dicts?.zh) && Boolean(localeEntry?.dicts?.en))
const zhKeys = Object.keys(localeEntry?.dicts?.zh ?? {}).sort()
const enKeys = Object.keys(localeEntry?.dicts?.en ?? {}).sort()
check('zh and en expose the same keys', JSON.stringify(zhKeys) === JSON.stringify(enKeys),
  `${zhKeys.length} vs ${enKeys.length}`)
check('every dictionary value is a non-empty string',
  Object.values(localeEntry?.dicts?.zh ?? {}).every(v => typeof v === 'string' && v !== ''))

/* ------------------------------------------------- render without a DOM */

/**
 * Expand function components the way React would, so the tree the test inspects
 * is the host elements (button/span/div) rather than unresolved components.
 * Each component gets its own hook slots, matching React's per-instance state.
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

function render(entryName, overrides = {}) {
  const entry = byName.get(entryName)
  if (entry === undefined) throw new Error(`no registration for ${entryName}`)
  const draft = overrides.draft ?? 'make this better'
  const props = {
    sessionId: 'session-test',
    t: (key, params) => `${key}${params === undefined ? '' : JSON.stringify(params)}`,
    useInput: (selector) => selector({ draft, draftRev: overrides.draftRev ?? 1, attachmentIds: [], phase: 'plain' }),
    inputActions: overrides.inputActions ?? {
      setDraft() {},
      persistDraft() {},
    },
    ...(entry.options.inject?.(overrides.sessionId ?? 'session-test') ?? {}),
    ...overrides.props,
  }
  return expand(entry.component(props))
}

function walk(node, visit) {
  if (node === null || node === undefined || typeof node !== 'object') return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}

const button = render('conversation.input.left')
check('button renders an element', button?.type === 'button')
check('button carries the data hook', button?.props?.['data-prompt-strengthen'] === 'button')
check('button is 28px wide like the host attach circle', button?.props?.style?.width === '28px')
check('button ready state is labelled', button?.props?.['data-prompt-strengthen-state'] === 'ready')

const emptyButton = render('conversation.input.left', { draft: '   ' })
check('empty draft disables the button', emptyButton?.props?.disabled === true)
check('empty draft explains itself', typeof emptyButton?.props?.title === 'string'
  && emptyButton.props.title.startsWith('button.empty'), emptyButton?.props?.title)

const notice = render('conversation.input.dock')
check('notice renders nothing before any rewrite', notice === null)

/* ------------------------------------------- drive a full rewrite + undo */

const drafts = []
const actionLog = []
let currentDraft = 'make this better'
const inputActions = {
  setDraft(next) { drafts.push(next); currentDraft = next },
  persistDraft() { actionLog.push('persist') },
}

const fetchCalls = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url, init })
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        ok: true,
        text: 'Rewrite this request so it is clearer and better structured.',
        ratio: 1.31,
        originalLength: 16,
        strengthenedLength: 21,
        maxGrowthRatio: 1.5,
        overLimit: false,
        model: { provider: 'test', model: 'test-model' },
      }
    },
  }
}

const liveButton = render('conversation.input.left', { inputActions })
await liveButton.props.onClick()
// The handler kicks off an async chain; let the microtasks drain.
await new Promise(resolve => setTimeout(resolve, 20))

check('exactly one Host request went out', fetchCalls.length === 1, String(fetchCalls.length))
check('the request is a POST', fetchCalls[0]?.init?.method === 'POST')
check('the request carries the draft', JSON.parse(fetchCalls[0]?.init?.body ?? '{}').draft === 'make this better')
check('the request targets the plugin route', String(fetchCalls[0]?.url).includes('prompt-strengthen/strengthen'),
  fetchCalls[0]?.url)
check('the rewrite was written into the draft', drafts.length === 1
  && drafts[0].startsWith('Rewrite this request'), JSON.stringify(drafts))
check('the draft was persisted', actionLog.includes('persist'))

const afterNotice = render('conversation.input.dock', { inputActions })
check('outcome line renders after a rewrite', afterNotice !== null)
const hooks = new Set()
walk(afterNotice, (node) => { if (node?.props?.['data-prompt-strengthen']) hooks.add(node.props['data-prompt-strengthen']) })
check('outcome line exposes undo', hooks.has('undo'), JSON.stringify([...hooks]))
check('outcome line exposes dismiss', hooks.has('dismiss'), JSON.stringify([...hooks]))

// Dismiss must NOT remove the undo affordance (review blocker 2).
let dismissButton
walk(afterNotice, (node) => {
  if (node?.props?.['data-prompt-strengthen'] === 'dismiss') dismissButton = node
})
dismissButton.props.onClick()
const afterDismiss = render('conversation.input.dock', { inputActions })
check('undo survives dismissing the message', afterDismiss !== null)
const hooksAfter = new Set()
walk(afterDismiss, (node) => { if (node?.props?.['data-prompt-strengthen']) hooksAfter.add(node.props['data-prompt-strengthen']) })
check('undo chip still rendered after dismiss', hooksAfter.has('undo'), JSON.stringify([...hooksAfter]))
check('message text is gone after dismiss', !hooksAfter.has('dismiss'), JSON.stringify([...hooksAfter]))

let undoButton
walk(afterDismiss, (node) => {
  if (node?.props?.['data-prompt-strengthen'] === 'undo') undoButton = node
})
undoButton.props.onClick()
check('undo restores the original draft', drafts[drafts.length - 1] === 'make this better',
  drafts[drafts.length - 1])

/* -------------------------------------------------------------- verdict */

if (failures.length > 0) {
  console.error(`FAILED ${failures.length} check(s):`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exitCode = 1
} else {
  console.log(`smoke: ${registrations.length} slots, ${zhKeys.length} locale keys, rewrite+undo OK`)
}
