[简体中文](README.md) | **English**

# Prompt Refine · Prompt Refinement

Adds a ✨ button to the DeepSeek Harness composer: one press hands the **unsent draft** to the model selected in the current Session, rewrites it into a clearer, better-structured prompt, and replaces the draft in place — **the same button then morphs into a ↺**, and pressing that puts the original text back. The composer gains no extra row and nothing shifts.

The hard part of writing a prompt is rarely deciding *what* you want — it is saying it clearly. This plugin turns a casual draft into a layered statement shaped as "Goal / Background & constraints / Specific requirements / Expected output", and **does not change any of your requirements**: it only tidies the expression, it never invents requirements for you.

![Prompt Refine figure](docs/preview.svg)

> **Summary:** adds a ✨ button to the DSH composer. It rewrites the unsent draft into a clearer, structured prompt using the model the current Session has selected, replaces the draft in place, and **the button itself morphs into a ↺ undo button** — one press puts the original back. There is no notice line: every outcome, including failures, is told on the button's tooltip and screen-reader label. The original intent is preserved and the rewrite is kept within 1.5× the original length.

## Features

- **Tidies, never rewrites**: proper nouns, paths, code snippets, numbers and formatting requirements are preserved; no requirement is added, none is dropped, and no decision is made on your behalf.
- **The Session's model is the model**: by default the model already selected in the current Session is used — no extra key to configure, and no separate "small model" is started; pin `provider`/`model` in the settings when you want one.
- **No trace**: the call goes through the plugin's own HTTP route, so no slash command is involved, no command card is left in the conversation, and the draft is never written to the Session record.
- **The button morphs itself, and undo is one press**: on success ✨ becomes ↺ in place — accent-coloured inset ring + a 12% accent wash + accent glyph, all three at once, so it reads as undo at a glance; press it and the draft goes back to the text from before the refine, with the button returning to ✨ immediately. Touch the draft and ↺ turns back into ✨ by itself.
- **Failures are told on the button only**: on error the button turns red (red glyph + red ring) and the reason goes into the tooltip and the screen-reader label; pressing it again retries. Change a single character of the draft and the red state clears at once.
- **Over-length is only flagged**: past `maxGrowthRatio` (1.5× by default) the rewrite is still applied; only the actual ratio is noted in the ↺ hint.
- **Your edits win**: if you change the draft while a request is in flight, the result is discarded — your later input is never overwritten.

## Requirements

| Item | Requirement |
| --- | --- |
| DeepSeek Harness | `^0.3.0-rc.2` (see `engines.dsh` in `package.json`) |
| Runtime | The web window or the desktop shell — either works (the route resolves against `document.baseURI`) |
| Model | The model already selected in the Session, or a provider + model pinned in the settings |

No build step and no `node_modules`: the plugin is a plain ESM two-half bundle, and its dependencies are supplied by the Harness runtime.

## Installation

Put this package anywhere on your machine (clone the repository or unpack an archive), then install it from a **local directory** with either option:

1. **Let the Agent do it**: call `plugin_manager`'s `install_bundle` with `target` set to the absolute path of the `prompt-refine` directory, for example:

   ```
   <your path>/prompt-refine
   ```

2. **Install from the UI**: open the **Plugins** panel, use "add plugin" and pick the local `prompt-refine` directory (the wording differs slightly between versions — look for "local directory").

After installing, reload the page (or open a new Session) and the ✨ button appears on the left of the composer tool row. The plugin registers **exactly one UI slot**:

| Where | Slot | Content |
| --- | --- | --- |
| Left of the composer tool row | `conversation.input.left` | The ✨ button (28×28 circle, the same size as the host `+`; placed after `+`, permissions and plan). After a successful refine **the same button** becomes ↺ |

Uninstalling: disable it on the Plugins page or remove it with `plugin_manager`. The button disappears; a draft that was already refined keeps its current text.

## Usage

1. Write a draft in the composer (**no need to send it**).
2. Press ✨ on the left of the tool row. The button switches to its busy state at once: the glyph becomes a spinning arc, the button is dimmed and disabled, `aria-busy="true"`, and both the tooltip and the screen reader say `Refining the prompt…`.
3. On success: the draft is replaced in place and the button becomes the ↺ undo state. Its tooltip and screen-reader label are a single line of figures:

   ```
   Refined · 312 chars → 407 chars (1.3×) · click to undo
   ```

   Past `maxGrowthRatio` the same seat carries a different sentence (`562 / 312 ≈ 1.8`), and the rewrite is **still applied**:

   ```
   Refined · 312 chars → 562 chars (1.8×, over the 1.5× limit) · click to undo
   ```

   Both sentences are taken verbatim from `locale/en.json`'s `button.undoHint` / `button.undoOverHint`; the ratio and the limit are each rounded to two decimals and stripped of trailing zeros (`formatRatio` / `formatLimit`), which is why you see `1.3×` and `1.5×` rather than `1.30×`.
4. Press ↺: the draft reverts to the text from before this refine and the button returns to ✨ immediately. The screen reader announces `Reverted to the original draft` — nothing appears visually; that sentence is available only while the draft still equals the text just restored, and retires as soon as you type.
5. Edit the draft after a refine: ↺ turns back into ✨ at once (the test is on **text**, not on an edit counter). Change the draft back to exactly the same text and ↺ reappears — that is intentional; see "Known limitations".

### The button's six states

Exactly one state matches per render; the first match from top to bottom wins:

| Priority | State | When | Appearance | Press |
| --- | --- | --- | --- | --- |
| 1 | `busy` | a request is in flight | spinning arc (`ps-spin` 800 ms; slowed to 2400 ms under `prefers-reduced-motion`), `opacity:.5`, disabled | none (disabled) |
| 2 | `undo` | a refine record exists and the normalized current draft text == the rewritten text in that record | ↺ + accent colour (`--dsw-alias-state-business-primary`), 1.5px inset ring + a 12% accent wash (deepening to 18% on hover) + accent glyph | revert to the pre-refine text |
| 3 | `empty` | the draft is empty after `trim()` | ✨, disabled and dimmed | none (disabled) |
| 4 | `too-long` | the ceiling is known and the draft's code points > that ceiling | ✨, disabled and dimmed | none (disabled) |
| 5 | `error` | a failure record exists and the draft version bound to it == the current version | ✨ with a red glyph + a red 1.5px inset ring | retry the refine |
| 6 | `ready` | anything else | ✨ in its normal state (host hover fill and keyboard focus ring included) | refine |

The three visual changes of the undo state happen together (wash, ring, glyph colour) and all take the same accent token; the error state swaps only the glyph colour and the ring colour and lays down no accent wash (it is still a clickable ordinary button, so on hover it uses the same host hover fill as the ready state); the busy state adds **no ring** at all, keeping the host's disabled look.

### When the button is unavailable, or shows a hint instead

| Situation | Behaviour |
| --- | --- |
| The draft is empty | the button is disabled; `title` and the screen reader read `Type something before refining` |
| A request is in flight | the button is disabled and shows the busy state |
| The draft exceeds `maxInputChars` | the first press gets a 413 from the server; the button learns the ceiling and disables itself (`too-long`), with the ceiling spelled out in `title` |
| Any failure (`error`, red) | ✨ turns red: red glyph + red 1.5px inset ring; the reason goes into the tooltip and the screen-reader label only and takes no visible line. The red state is bound to the draft version at the moment of failure — pressing the red button retries, and editing the draft clears it at once |
| ↳ no model selected in the current Session | `title` and the screen reader read `This Session has no model selected yet`; pick a model and press the red button to retry |
| ↳ model service unavailable / timed out | `title` carries the reason (`The model service is unavailable` / `The model took too long; try again`) and the draft is left untouched |
| ↳ plugin route unreachable (Host half not loaded) | `title` reads `Cannot reach the plugin service; try again in a moment` |
| ↳ host admission refused (sign-in credential missing or expired, etc.) | The host answers plain-text 401/403 before the route runs; the button's `title` reads `Sign-in check failed; refresh the page and try again` (`error.unauthorized`) and the draft is left untouched |
| You changed the draft while waiting | the result is discarded and the draft keeps your later text; **no error, no red state** (red is valid only for the draft at the moment it failed — it must not follow the user around) |

### Keyboard and screen reader

- The button has **no visible text**; `aria-label` is always one complete sentence (`title` comes from the same source, so the native tooltip and the screen reader never disagree). The ready and undo states additionally carry an `aria-description`: the ready state explains the side effect (`Rewrite the draft with the current model (replaces the draft; undo is available)`), the undo state adds a short action name (`Undo refine`) — the undo label is already a whole sentence of figures (`Refined · 312 chars → 407 chars (1.3×) · click to undo`), and squeezing an action name into it would only make that sentence harder to read. `aria-description` takes no part in the accessible-name computation and produces no visible text.
- Tabbing to the button draws a focus ring (`2px` host focus colour + 2px offset); clicking with the mouse leaves none.
- Every state change is announced through a visually hidden `role="status" aria-live="polite"` region carrying that state's full sentence, so transitions such as "busy → undo" and "busy → error" are not merely visual.

## Settings

Where: **Settings → Plugins → prompt-refine**; changes take effect immediately.

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `provider` | string | `''` | The route's provider id. Empty = follow the model selected in the current Session |
| `model` | string | `''` | The model id under that provider. Empty = follow the model selected in the current Session |
| `reasoningEffort` | string | `''` | Reasoning effort. Empty = whatever the provider defaults to |
| `maxGrowthRatio` | number | `1.5` | Past this multiple the ratio is only noted in the ↺ hint; the replacement is **not** blocked |
| `timeoutMs` | number | `60000` | Per-request timeout in ms (effective floor 1000) |
| `maxInputChars` | number | `20000` | Longest accepted draft, counted in Unicode code points (one CJK character / emoji counts as 1) |
| `temperature` | number | `0.3` | Rewrite temperature; lower stays closer to the original wording, `0` means deterministic output |
| `systemPrompt` | string | `''` | When non-empty, replaces the built-in Chinese rewrite instruction wholesale |

Notes:

- `provider` / `model` / `reasoningEffort` are **volatile** fields: written from the settings page they take effect at once, without restarting the plugin. With all three empty the plugin resolves the route as "the Session's current model → the default model", and answers `NO_MODEL_SELECTED` when neither can be resolved.
- The remaining fields take effect on the **next request**.
- The server also enforces a hard 64 KiB body ceiling and answers 413 beyond it, independently of `maxInputChars`.
- `maxGrowthRatio` and the "1.5×" in the built-in instruction are two different things: `DEFAULT_SYSTEM_PROMPT` hard-codes 1.5 into the instruction text, so changing `maxGrowthRatio` only changes the annotation in the button hint and the `overLimit` flag — it does not change how long the model is asked to write. To rewrite at another ratio you have to override the instruction with `systemPrompt`.

## How it works

The plugin is two halves of one bundle: install once, and each half does its job on its own.

```
prompt-refine/
├── index.js     Host half: POST /prompt-refine/refine
└── client.js    Client half: the button (six-state morph, browser, no build)
```

**The client half** registers through `window.__ModuleLoader__.load()`, requires nothing but `react`, injects the button component into **one** slot, and `POST`s the draft to the Host. The route is resolved as a relative path against the directory form of `document.baseURI`, so the same code works both in the web window (`http://…`) and in the desktop shell (`dsh-app://app/`) — the host's own plugin routes send no CORS headers, and only a page-same-origin base satisfies both at once. The request itself has a 90 s backstop (above the Host's 60 s default) that fires only when the Host never answers at all.

Each Session keeps four tables in memory: `records` (this round's refine snapshots), `busy`, `errors` (the latest failure, including the draft version it is bound to) and `limits` (the character ceiling learned from a rejection). The render function only **reads** them; every write happens inside a click handler and the request chain it starts.

**The host half** depends on `webServer` only:

1. The route is registered with `webServer` using `auth: 'required'`: `webServer` performs both the Host/Origin fence and browser credential admission before the route runs, and passes the admitted owner `peer` as the third handler argument; the handler only checks the principal (`peer?.principal?.kind === 'owner'`) and otherwise answers JSON 403 `{ ok: false, code: 'FORBIDDEN', message: 'owner access required' }`. The plugin no longer calls the removed `connection.requestRejection` itself.
2. It checks `content-type: application/json` and reads the request body with a length bound.
3. It checks that the draft is non-empty and within `maxInputChars` (when too long it also returns `limit`, which is how the button learns the ceiling).
4. It resolves the route: when `provider` + `model` are both set the configuration wins; otherwise `agent.model.current()`, then `agentDefaultModel.currentSelection()` as a fallback.
5. It calls `llm.prepareCall()` + `call.stream()` and takes the text blocks through `BlockAssembler`; `maxTokens = min(4096, ceil(characters / 2) + 256)`; `purpose: 'prompt-refine'` is only metadata for adapters to pass through.
6. It strips any code fence and prefixes such as "Rewrite result:" that the model may add, computes length and ratio in Unicode code points, and returns the text.

Interface contract:

```
POST /prompt-refine/refine
  body: { sessionId: string, draft: string }

  200: { ok: true, text, ratio, originalLength, refinedLength,
         maxGrowthRatio, overLimit, model: { provider, model } }
  4xx/5xx: { ok: false, code, message, ... }
```

Failure codes: `NO_MODEL_SELECTED` (409), `EMPTY_DRAFT` (400), `INPUT_TOO_LONG` (413), `PAYLOAD_TOO_LARGE` (413), `INVALID_JSON` (400), `UNSUPPORTED_MEDIA_TYPE` (415), `PROMPT_REFINE_TIMEOUT` (504), `LLM_UNAVAILABLE` (503), `MODEL_ERROR` (502), plus `FORBIDDEN` (403) when the in-route owner check fails.

The host's own admission happens before the route: when it refuses, `webServer` answers **plain text** 401 / 403 / 503 directly (for example missing or expired sign-in credentials, a disallowed source or identity, or a WebServer that is not ready yet). The request never reaches the plugin's handler, and the body is not the JSON shape above. The client therefore tells them apart by "body failed to parse + status code": 401 / 403 map to `error.unauthorized` (`Sign-in check failed; refresh the page and try again`), while 503 and every other non-JSON response still map to `error.network` (`Cannot reach the plugin service; try again in a moment`). A `FORBIDDEN` from inside the handler is JSON and falls through to the generic `error.unknown`.

The two kinds of "too long" are not the same thing — do not mix them up:

| Failure code | Unit | Payload field | What the button does |
| --- | --- | --- | --- |
| `INPUT_TOO_LONG` | **characters** (Unicode code points) | `limit` | remembers the ceiling; later over-long drafts are disabled (`too-long`) without sending a request |
| `PAYLOAD_TOO_LARGE` | **bytes** (the hard 64 KiB body ceiling) | `maxBytes` | reports the error only and does **not** remember a ceiling; says explicitly that it counts bytes |

`PAYLOAD_TOO_LARGE` deliberately does **not** reuse `limit`: 64 KiB of bytes and "draft characters" are different dimensions, and treating it as a character ceiling would leave the button disabled until the draft grew to 65,536 characters — a rule the Host never applies. When the Host is older and sends no `maxBytes`, the button falls back to the un-interpolated full sentence instead of rendering an empty placeholder.

**Why an HTTP route and not a slash command**: DSH's `ctx.remote.*` is a compile-time allowlist, so a third-party plugin cannot add a namespace; and a slash command would leave a `command/run` card in the conversation and write the whole rewrite into the JSONL. A plugin-owned route leaves no trace, and it is the same approach the official `dsh-host-open-in-app` takes.

### The built-in rewrite instruction

When `systemPrompt` is empty the plugin uses `DEFAULT_SYSTEM_PROMPT` from `index.js`, whose four hard constraints are:

1. Preserve the original intent and every specific requirement in full — add nothing, drop nothing, change no meaning, decide nothing on the user's behalf.
2. Stay within 1.5× the length of the original.
3. Use the same language as the original.
4. Output only the rewritten prompt itself: no explanation, no preamble or trailing note, no code fence.

The rewrite techniques are applied as needed: make an implicit goal explicit, group scattered requirements under "Goal / Background & constraints / Specific requirements / Expected output", keep proper nouns and code snippets, and when the original is already clear tidy it lightly rather than forcing a template onto it.

To replace it with your own style (an in-house prompt standard, English output, a particular template), just write the whole instruction into `systemPrompt`; it **replaces** the built-in instruction wholesale, at which point the four constraints above no longer apply automatically and you have to keep them yourself.

### Two design trade-offs worth recording

- **"Can this still be undone?" is decided by comparing text, not by a draft version number**: the plugin's own `setDraft` call also bumps the version number, so the number cannot tell "this rewrite is mine" from "this is your later edit". Comparing normalized text instead (`\r\n` treated as `\n`, trailing whitespace ignored) is far more precise: the draft `setDraft` has just written is equal by construction, and ↺ vanishes the moment you really change the content. The price is that **↺ comes back when you edit the text back to exactly the same string** — kept as a feature, because undo is genuinely harmless and correct at that point. Conversely, "error" *must* be bound to the version number: the red button may only sit on the draft that the failure belongs to.
- **No notice strip — everything lives on the button**: making the undo entry a line above the composer card would add a block of height to the composer on every refine, and "writing the first draft" is exactly the scenario that can least afford a layout jump. With the button morphing itself, the control that holds the undo entry is a permanent one and nothing shifts; the price is that the state has to be read from shape and colour, which is why the undo state changes glyph, ring and wash together and the error state changes both glyph colour and ring colour — any one of those alone would not be recognisable at a glance.

## Privacy

- The draft goes from the page to this machine's plugin route (a same-origin `POST`) and is then handed by the Host to the provider you have selected; if that provider is a cloud API, the draft is handled under that provider's existing terms, and the plugin adds no extra forwarding or retention.
- The plugin itself writes nothing to disk, logs nothing, records no draft content, and sends no data to any other endpoint.
- This request is **not written to the Session record** and never shows up in the message history.

## Known limitations

- **Editing the text back to exactly the same string brings ↺ back**: undo validity is decided by normalized text (see "Two design trade-offs worth recording"). So "refine → edit the draft → ↺ disappears → edit back to exactly the rewritten text → ↺ reappears" is intentional, not a stale state.
- **Changing the draft while waiting silently discards the result**: the draft keeps what you typed afterwards, and the button neither turns red nor says "the result was discarded" — after the busy state it simply returns to the ready ✨ and the screen reader reads the ready sentence again (the red state is bound only to the draft version at the moment of failure; the `error.stale` string stays in the dictionary but is unreachable on a visible path). To find out whether it took effect, check whether the button turned into ↺.
- **The undo accent is the theme colour, not a fixed blue**: the implementation uses `--dsw-alias-state-business-primary` (rather than `--dsw-alias-brand-primary`, which resolves to an ink colour in the installed themes and is almost the same as the ready-state glyph colour). The side effect: under the endfield yellow-and-black theme it is a yellow-family colour (light `#6b6a00` / dark `#f2f013`) that shares a colour family with the button's fill, so the undo state is recognised mainly by the ↺ glyph shape itself, with the ring only reinforcing it. Other themes follow their own brand colour automatically.
- **The native tooltip may not appear while busy**: the busy button is `disabled`, and some platforms do not fire hover tooltips on disabled elements; the screen reader can still read "Refining the prompt…" from `aria-label` / `aria-busy`. This is a deliberate match of the host's disabled look.
- **Reference chips are lost**: `setDraft` is a plain text replacement, so `@file`, quoted-message and other chips already in the draft are gone after a refine (and after an undo). That is the given semantics of this DSH API; the plugin does not touch the kernel and cannot restore them.
- **Only the most recent undo survives, and only on this page**: the snapshot lives in browser memory, so reloading the page, navigating away or reopening the Session loses it; after several refines in a row you can only roll back the last one.
- **Past `maxGrowthRatio` is only flagged, never blocked**: it affects only the ratio shown in the ↺ hint and the `overLimit` flag (see "Settings" above).
- **The draft ceiling is counted in code points**, matching the UI's intuition of "characters" (one CJK character / emoji counts as 1) but unrelated to the UTF-8 byte count.
- **Text only**: attachments, images and structured references in the draft neither enter the rewrite nor get restored.
- **The button only appears inside a Session**: `conversation.input.left` is session-scoped, so the blank page before you enter a Session does not render it.

## Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| The button does not appear | The Host or client half is not loaded: confirm the plugin is enabled, then reload the page or open a new Session |
| The button is red and the tooltip says "Cannot reach the plugin service" | The Host half is down (plugin disabled, load failure), the WebServer is not ready yet (plain-text 503), or the route is blocked by a proxy; check the `prompt-refine` load records in the DSH log |
| The button is red and the tooltip says "Sign-in check failed" | The host refused the request before the route ran (plain-text 401/403: sign-in credentials missing or expired, the current identity is not the owner, and so on); refresh the page to sign in again, and if that does not help confirm the connection is signed in as the owner |
| The button is red and the tooltip says "The model took too long" | The model service is slow or unreachable; first confirm the Session can chat normally, then raise `timeoutMs` as needed |
| The button is red and the tooltip says "This Session has no model selected yet" | Select a model in that Session first, or pin `provider` + `model` in the plugin settings |
| The refine succeeded but the button is red instead of ↺ | The editor refused the write (draft locked or component unmounted): the snapshot is dropped and the red state spells out why. That way no undo entry is left pointing at text you never received |
| The console says `loaded without registering <id>` | The client bundle's `__ModuleLoader__.load({ id })` does not match the package name — usually a rename that was missed |

## Development and verification

The plugin needs no build; reload the page (or reopen the Session) after a change. Before committing it is worth at least one syntax self-check; the package has **no third-party dependencies** at all, so `npm install` is unnecessary:

```bash
# Host half (a CommonJS syntax check is enough)
node --check index.js

# The client half is a browser bundle: copy it as ESM and check that
#   Windows (PowerShell)
   copy client.js "$env:TEMP\client.mjs"; node --check "$env:TEMP\client.mjs"
#   macOS / Linux
   cp client.js /tmp/client.mjs && node --check /tmp/client.mjs
```

`test/smoke-client.mjs` is a zero-dependency offline smoke test: it loads `client.js` through a `require` shim that answers only `react`, together with a fake slot table, a fake locale and a fake React, and verifies "the registration id is right → **exactly one slot is installed** (`conversation.input.left`, and no `conversation.input.dock`) → the six states each render without throwing → one complete refine → ↺ → undo → back to ✨", asserting the request body and the route with a fake `fetch` and the current state through the `data-prompt-refine-state` hook. It also drives the button with non-JSON 401/403 responses and asserts that the error state shows the `error.unauthorized` copy without touching the draft, while other non-JSON statuses still land on `error.network`. It additionally compares the key set and every value of the inline dictionary against `locale/*.json` (22 keys), and asserts that the injected `@keyframes` style "exists while loaded and is removed on unload". The only place it needs a DOM is that one, covered by a six-line `document` recorder, so it still needs no browser and no running DSH:

```bash
node test/smoke-client.mjs
# or
npm test
# expected output: smoke: 1 slot, 22 locale keys, morph+undo OK
```

It covers pure logic and render paths, not real DOM layout or visuals — button size, spacing, focus ring, and the undo state's ring and wash still need an eye on the real UI.

One caution when changing config fields: inside the plugin a `.volatile()` field is a *reference*, not a value, so it has to be read through `config[field].get()` — `String(config.provider)` yields `'[object Object]'`. Every read in `index.js` goes through the `readField()` / `readText()` / `readNumber()` helpers.

## Files

| Path | Purpose |
| --- | --- |
| `index.js` | Host half: route, route resolution, instruction assembly, model call, length counting |
| `client.js` | Client half: the button (six states: refine / undo / error / busy / empty / too-long), `fetch`, `setDraft`, undo |
| `cordis.patch.yml` | The plugin entry inserted at install time |
| `package.json` | Package metadata, `dsh.bundle` / `dsh.client` declarations, `engines.dsh` |
| `locale/en.json`, `locale/zh.json` | English / Chinese UI strings and the plugin detail description |
| `docs/DETAIL.md`, `docs/DETAIL.zh.md` | The plugin detail page's figure document (a single image reference) |
| `docs/preview.svg` | The figure: "original draft" on the left → "structured rewrite" on the right, with the ↺ button morphing in the same seat |
| `icon.svg` | Plugin icon (36×36, hand-drawn) |
| `test/smoke-client.mjs` | The offline smoke test (see the previous section) |

## AI usage disclosure

The code and documentation in this repository were produced with assistance from the **DeepSeek Harness** framework and the **DeepSeek-V4-Flash** model during development. The author reviewed, tested and organised the generated content.

## License

[MIT](LICENSE) © Aurora-5735
