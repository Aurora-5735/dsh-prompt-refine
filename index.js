/**
 * Prompt Refine — Host half.
 *
 * Owns one HTTP route the browser half calls when the composer's "refine"
 * button is pressed: it rewrites a draft into a clearer, structured prompt with
 * the model the Session already has selected, and answers with the rewritten
 * text plus the length ratio. Nothing is written to the Session log — the draft
 * never leaves the composer, so no command card and no JSONL record appear.
 *
 * The route rides the composition's own `webServer` and asks the `connection`
 * service for its rejection first, exactly like the shipped `open-in-app`
 * feature: that keeps the Host/Origin fence and the browser authentication in
 * front of every call.
 *
 * @module dsh-prompt-refine
 */

import z from '@deepseek-ai/schemastery'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'

/** Plugin name shown in diagnostics. */
export const name = 'prompt-refine'

/** The route is the only seam this half needs; `connection` is probed structurally. */
export const inject = ['webServer']

/** Route the browser half POSTs to. Relative on the page, exact on the Host. */
const REFINE_PATH = '/prompt-refine/refine'

/** Request bodies above this are refused before any model call. */
const MAX_BODY_BYTES = 64 * 1024

/** Failure codes the browser half maps to localized copy. */
const CODE = {
  noModel: 'NO_MODEL_SELECTED',
  emptyDraft: 'EMPTY_DRAFT',
  tooLong: 'INPUT_TOO_LONG',
  timeout: 'PROMPT_REFINE_TIMEOUT',
  model: 'MODEL_ERROR',
  noLlm: 'LLM_UNAVAILABLE',
}

/** Built-in rewrite instruction; `systemPrompt` in the settings replaces it. */
const DEFAULT_SYSTEM_PROMPT = [
  '你是一名提示词工程师。请把用户给出的草稿重写成一条更清晰、结构化、便于模型执行的提示词。',
  '',
  '硬约束（任何一条都不能违反）：',
  '1. 完整保留原始意图与全部具体要求：不新增需求、不删减要求、不改变语义，也不替用户做决定。',
  '2. 长度不得超过原文的 1.5 倍。',
  '3. 使用与原文相同的语言。',
  '4. 只输出重写后的提示词本身：不要解释、不要前后缀、不要「重写结果：」之类的引导语、不要代码围栏。',
  '',
  '改写手法（按需取舍，不要为了套模板而套模板）：',
  '- 把隐含的目标说清楚，把模糊的表述换成可执行的表述。',
  '- 把散落的要求归类成有层次的条目：目标 / 背景与约束 / 具体要求 / 期望的输出形式。',
  '- 保留原文里的专有名词、路径、代码片段、数值与格式要求，不要改写它们。',
  '- 原文已经很清晰时，只做轻微整理，不要为了「看起来结构化」而堆砌小标题。',
].join('\n')

/**
 * Plugin configuration. The first three fields are volatile so the settings
 * page writes them without restarting the plugin; the rest take effect on the
 * next request and may restart it when edited.
 */
export const Config = z.object({
  /** Registered provider route; empty follows the Session's selected model. */
  provider: z.string().default('').volatile(),
  /** Provider-owned model id; empty follows the Session's selected model. */
  model: z.string().default('').volatile(),
  /** Adapter-owned reasoning effort; empty uses the provider default. */
  reasoningEffort: z.string().default('').volatile(),
  /** Growth the UI flags as over the limit. Never blocks the overwrite. */
  maxGrowthRatio: z.number().default(1.5),
  /** Per-request deadline in milliseconds. */
  timeoutMs: z.number().default(60000),
  /** Longest draft accepted, in Unicode code points. */
  maxInputChars: z.number().default(20000),
  /** Rewrite temperature: low keeps the draft's own wording. */
  temperature: z.number().default(0.3),
  /** Replaces the built-in rewrite instruction when non-empty. */
  systemPrompt: z.string().default(''),
})

/** Count Unicode code points, so an emoji or a CJK glyph counts once. */
function codePoints(text) {
  return [...text].length
}

/**
 * Read one configuration field.
 *
 * A field declared `.volatile()` is not stored as its value: the parser hands
 * the plugin a stable reference whose current value is only reachable through
 * `get()`. Every other field is plain data. Stringifying a reference yields
 * `'[object Object]'` rather than a provider id, so every field this plugin
 * reads goes through here.
 * @param config - the live plugin configuration.
 * @param field - the field name.
 * @returns the current value, or undefined when the field is absent.
 */
function readField(config, field) {
  const value = config?.[field]
  if (typeof value === 'object' && value !== null && typeof value.get === 'function') return value.get()
  return value
}

/**
 * Read one numeric field.
 *
 * Zero is a real setting here (`temperature: 0` means deterministic), so the
 * fallback applies only to a missing or non-finite value — never to a falsy one.
 * @param config - the live plugin configuration.
 * @param field - the field name.
 * @param fallback - the value used when the field is not a usable number.
 * @returns the configured number, or the fallback.
 */
function readNumber(config, field, fallback) {
  const value = Number(readField(config, field))
  return Number.isFinite(value) ? value : fallback
}

/**
 * Read one string field, trimmed.
 * @returns the trimmed text; absent values become the empty string.
 */
function readText(config, field) {
  const value = readField(config, field)
  if (value === undefined || value === null) return ''
  return String(value).trim()
}

/** Send one JSON answer with no caching. */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', String(Buffer.byteLength(body)))
  res.end(body)
}

/** Refuse a method the route does not implement. */
function sendMethodNotAllowed(res, allow) {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.end()
}

/**
 * Refuse an oversized body, telling the browser HOW large is allowed.
 *
 * `maxBytes` is the byte ceiling, not a character ceiling: the two only coincide
 * for pure ASCII. It is reported in its own field rather than as `limit`, because
 * `limit` means "characters of draft" everywhere else in this contract (and the
 * browser half remembers it as the draft ceiling), so reusing it here would make
 * the button disable itself on a number that no character count could reach.
 * @param res - the response to answer on.
 */
function sendPayloadTooLarge(res) {
  sendJson(res, 413, {
    ok: false,
    code: 'PAYLOAD_TOO_LARGE',
    message: `body must stay under ${String(MAX_BODY_BYTES)} bytes`,
    maxBytes: MAX_BODY_BYTES,
  })
}

/**
 * Read a bounded JSON body.
 * @returns the parsed value, or undefined after answering with an error status.
 */
async function readJsonBody(req, res) {
  const type = String(req.headers['content-type'] ?? '').split(';', 1)[0]?.trim().toLowerCase()
  if (type !== 'application/json') {
    sendJson(res, 415, { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', message: 'content-type must be application/json' })
    return undefined
  }
  const declared = Number(req.headers['content-length'] ?? '0')
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    req.resume()
    sendPayloadTooLarge(res)
    return undefined
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      sendPayloadTooLarge(res)
      return undefined
    }
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    sendJson(res, 400, { ok: false, code: 'INVALID_JSON', message: 'body is not valid JSON' })
    return undefined
  }
}

/**
 * Ask the composition's connection service whether this request may proceed.
 * @returns true when the request was answered with a rejection.
 */
function rejectIfUnauthorized(ctx, req, res) {
  // `ctx.get` is the sanctioned probe: it resolves the service or answers
  // undefined, where the context proxy would throw for an uninjected name.
  const connection = ctx.get('connection')
  if (connection === undefined || typeof connection.requestRejection !== 'function') {
    // Fail closed: without the fence we cannot tell a local page from a cross-site caller.
    sendJson(res, 503, { ok: false, code: 'CONNECTION_UNAVAILABLE', message: 'the connection service is not composed' })
    return true
  }
  const rejection = connection.requestRejection(req)
  if (rejection === undefined) return false
  res.statusCode = rejection
  res.end()
  return true
}

/**
 * Resolve the model this request should use.
 * @returns the selection, or undefined when nothing is configured anywhere.
 */
function resolveRoute(ctx, agent, config) {
  const provider = readText(config, 'provider')
  const model = readText(config, 'model')
  const effort = readText(config, 'reasoningEffort')
  if (provider !== '' && model !== '') {
    return { provider, model, ...effort === '' ? {} : { reasoningEffort: effort } }
  }
  const selected = agent?.model?.current?.()
  if (selected !== undefined && selected.provider !== undefined && selected.model !== undefined) {
    return effort === '' ? selected : { ...selected, reasoningEffort: effort }
  }
  const fallback = ctx.get?.('agentDefaultModel')?.currentSelection?.()
  if (fallback !== undefined && fallback.provider !== undefined && fallback.model !== undefined) {
    return effort === '' ? fallback : { ...fallback, reasoningEffort: effort }
  }
  return undefined
}

/** Strip a wrapping code fence and a leading "rewrite:" label the model may add anyway. */
function cleanRewrite(text) {
  let out = text.trim()
  const fence = /^```[^\n]*\n([\s\S]*?)\n?```$/u.exec(out)
  if (fence !== null && fence[1] !== undefined) out = fence[1].trim()
  out = out.replace(/^(?:重写后(?:的)?提示词|重写结果|增强后(?:的)?提示词|rewritten prompt)\s*[:：]\s*/iu, '')
  return out.trim()
}

/**
 * Run one rewrite through the LLM seam.
 * @returns the rewritten text, or throws an Error carrying a `code`.
 */
async function rewrite(ctx, config, route, draft, sessionId) {
  const llm = ctx.get?.('llm')
  if (llm === undefined) {
    const error = new Error('the llm service is not composed')
    error.code = CODE.noLlm
    throw error
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => {
    controller.abort()
  }, Math.max(1000, readNumber(config, 'timeoutMs', 60000)))
  timeout.unref?.()

  try {
    const maxTokens = Math.min(4096, Math.ceil(codePoints(draft) / 2) + 256)
    const customSystemPrompt = readText(config, 'systemPrompt')
    const system = customSystemPrompt === '' ? DEFAULT_SYSTEM_PROMPT : customSystemPrompt
    const call = await llm.prepareCall({
      provider: route.provider,
      model: route.model,
      maxTokens,
      temperature: readNumber(config, 'temperature', 0.3),
      ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort },
    }, controller.signal)

    const messages = [
      createUserMessage({ content: [{ type: 'text', text: draft }], source: { kind: 'prompt-refine' } }),
    ]
    const assembler = new BlockAssembler()
    // `call.stream` re-checks `callConfigEquals` against the frozen config that
    // `prepareCall` resolved, so the route and controls must be the resolved
    // ones, not the proposal: spreading `call.config` forwards exactly
    // provider/model/reasoningEffort/temperature/maxTokens/stop (including the
    // adapter-supplied defaults this call never named) and nothing else.
    // `purpose` is a merge-extension key of `LlmRequestPurposeMap`, declared by
    // the package that owns it; no runtime lookup validates it — adapters only
    // forward it as model-hidden metadata.
    for await (const chunk of call.stream({
      ...call.config,
      messages,
      system,
      sessionId,
      purpose: 'prompt-refine',
      signal: controller.signal,
    })) {
      assembler.push(chunk)
    }

    const finish = assembler.finish
    if (finish.kind === 'error' || finish.kind === 'aborted') {
      const error = new Error(finish.failure?.message ?? 'the model request failed')
      error.code = controller.signal.aborted ? CODE.timeout : (finish.failure?.code ?? CODE.model)
      throw error
    }

    const text = assembler.blocks()
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('')
    return cleanRewrite(text)
  } finally {
    clearTimeout(timeout)
  }
}

/**
 * Answer one refine request.
 * @param ctx - the plugin context.
 * @param config - the live plugin configuration.
 * @param req - the incoming request.
 * @param res - the response to answer on.
 */
async function handleRefine(ctx, config, req, res) {
  if (req.method !== 'POST') {
    sendMethodNotAllowed(res, 'POST')
    return
  }
  if (rejectIfUnauthorized(ctx, req, res)) return

  const body = await readJsonBody(req, res)
  if (body === undefined) return

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
  const draft = typeof body.draft === 'string' ? body.draft : ''
  if (draft.trim() === '') {
    sendJson(res, 400, { ok: false, code: CODE.emptyDraft, message: 'the draft is empty' })
    return
  }
  const originalLength = codePoints(draft)
  const maxInputChars = Math.max(1, readNumber(config, 'maxInputChars', 20000))
  if (originalLength > maxInputChars) {
    sendJson(res, 413, {
      ok: false,
      code: CODE.tooLong,
      message: `the draft is ${String(originalLength)} characters; the limit is ${String(maxInputChars)}`,
      length: originalLength,
      limit: maxInputChars,
    })
    return
  }

  const agent = sessionId === '' ? undefined : ctx.get?.('agents')?.get?.(sessionId)
  const route = resolveRoute(ctx, agent, config)
  if (route === undefined) {
    sendJson(res, 409, {
      ok: false,
      code: CODE.noModel,
      message: 'no model is selected for this Session and the plugin sets no override',
    })
    return
  }

  let text
  try {
    text = await rewrite(ctx, config, route, draft, sessionId === '' ? undefined : sessionId)
  } catch (cause) {
    const code = typeof cause?.code === 'string' ? cause.code : CODE.model
    const status = code === CODE.timeout ? 504 : code === CODE.noLlm ? 503 : 502
    sendJson(res, status, { ok: false, code, message: cause?.message ?? String(cause) })
    return
  }

  if (text === '') {
    sendJson(res, 502, { ok: false, code: CODE.model, message: 'the model returned no text' })
    return
  }

  const refinedLength = codePoints(text)
  const ratio = refinedLength / originalLength
  const maxGrowthRatio = readNumber(config, 'maxGrowthRatio', 1.5)
  sendJson(res, 200, {
    ok: true,
    text,
    ratio,
    originalLength,
    refinedLength,
    maxGrowthRatio,
    overLimit: ratio > maxGrowthRatio,
    model: { provider: route.provider, model: route.model },
  })
}

/**
 * Mount the route.
 * @param ctx - the plugin context.
 * @param config - the plugin configuration; volatile fields are read through `.get()`.
 */
export function apply(ctx, config) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: REFINE_PATH,
    handler: (req, res) => handleRefine(ctx, config, req, res),
  }), `prompt-refine: POST ${REFINE_PATH}`)
}
