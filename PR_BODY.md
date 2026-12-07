## Summary

Closes #133.

Adds an inline **Translate / Show original / Show translation** action for text notes in desktop and phone feeds, threads, suggestions and primary-note views. This follows the existing SolidJS context, CSS-module and `solid-intl` conventions and adds no dependencies.

- Prefer installed browser **LanguageDetector + Translator APIs**. Detect the source language locally, check the exact source/target pair with `Translator.availability()`, and use `Translator.create()` / `translate()` only when the models are already `available`.
- Local translation works with an empty service URL and takes precedence even if a fallback is configured. The app does not initiate model downloads or send note text over the network on this path.
- Use the user's explicitly configured, keyless **LibreTranslate-compatible endpoint** only when local APIs/models or the language pair are unavailable. Local runtime errors and cancellation do not silently send text to the external provider.
- Add preferred target language and optional fallback URL under **Settings → Appearance → Note translation**. Preferences are browser-local and account-scoped; the target defaults to the browser language.
- Keep URLs, Nostr/bech32 references, emails, mentions, hashtags, custom emoji and payment tokens out of the translated prose. Translate prose fragments and reassemble them with the original tokens and surrounding whitespace verbatim.
- Show loading and retryable errors per note. Cancel work on unmount or note/settings changes, release local model resources, enforce the existing 20,000-character limit, and cache up to 100 translations in memory by content hash, language and translation backend.
- Render translations through the existing `ParsedNote` renderer, which uses Solid text interpolation. No new HTML injection sink is introduced.
- Fix base-URL normalization so `https://example.org/` resolves to `/translate`, not `//translate`.

## Backend and privacy choice

I read the repository README, CONTRIBUTING guide and the in-app privacy policy before choosing a backend. The contribution docs do not mandate a translation provider; the privacy policy emphasizes minimal collection and no sharing of personal information.

The first choice is therefore the browser's on-device APIs, using installed models only. These APIs require a secure context and supporting browser, and their presence alone does not guarantee model/language-pair availability. Source detection uses the local LanguageDetector API rather than guessing English or calling a network detection service.

LibreTranslate is a small, replaceable fallback behind `src/lib/translation.ts`. It has a documented `source: "auto"` / `format: "text"` API, supports a keyless self-hosted deployment, and accepts batches of prose fragments. No public instance is selected automatically and no paid API key or Primal backend change is required. MyMemory was not chosen because its documented API requires a source-language pair and limits a query to 500 bytes.

The settings explain that a chosen fallback receives prose and sees the reader's IP address. Requests occur only after clicking Translate; they omit credentials and referrer, disallow redirects, and never include a Primal account identifier, signature or private message. With the URL empty, only on-device translation is attempted. Translations remain in a bounded memory cache instead of localStorage.

References:

- [Translator availability and model states](https://developer.mozilla.org/en-US/docs/Web/API/Translator/availability_static)
- [LanguageDetector API](https://developer.mozilla.org/en-US/docs/Web/API/LanguageDetector/detect)
- [LibreTranslate API](https://docs.libretranslate.com/api/operations/translate/)
- [Keyless self-hosting](https://docs.libretranslate.com/guides/installation/)
- [Public-instance list](https://docs.libretranslate.com/community/mirrors/)
- [MyMemory API specification](https://mymemory.translated.net/doc/spec.php)

## UI flow (screenshots unavailable)

1. Open **Settings → Appearance → Note translation**. The page reports whether the browser exposes both local APIs; it also explains that model availability is checked on the click.
2. Choose a target code such as `es` and save. Leave the fallback URL empty for local-only translation, or explicitly select a trusted keyless LibreTranslate service.
3. Click **Translate** beneath a note. The button reads **Translating…** and is disabled while that request runs; the original note remains visible.
4. If installed local models support the detected pair, the translated prose appears without a service request. Otherwise, an explicitly configured fallback can translate it. Protected entities remain unchanged.
5. The control switches to **Show original**, with the detected source language when supplied. Switching back exposes **Show translation**, reusing the result.
6. On failure the original remains visible with a retryable error and settings link. On a browser without local APIs and with no service configured, Translate links directly to preferences. Notes containing only identifiers, links, numbers or emoji do not show the action.

## Files

| File | Change |
| --- | --- |
| `src/lib/translation.ts` | Local-first provider boundary, prose protection, optional LibreTranslate fallback, cancellation, response validation and bounded content-hash cache |
| `src/components/Note/TranslatableNote.tsx` | Shared inline translation state/control using the existing note renderer |
| `src/components/Note/TranslatableNote.module.scss` | Compact, theme-aware controls and error styling |
| `src/components/Note/Note.tsx` | Integrate the shared component into feed, phone, thread, suggestion and primary layouts |
| `src/components/Note/NotePrimary/NotePrimary.tsx` | Integrate the independent primary-note view |
| `src/components/ParsedNote/ParsedNote.tsx` | Export its existing props type for reuse; note rendering remains the same |
| `src/contexts/SettingsContext.tsx` | Reactive account-scoped translation preferences and cache clearing |
| `src/lib/localStore.ts` | Browser-local, account-scoped preference persistence with validation |
| `src/pages/Settings/Appearance.tsx` | Target language, optional fallback URL and local-support messaging |
| `src/pages/Settings/Settings.module.scss` | Preference form layout using existing theme variables |
| `src/translations.ts` | `solid-intl` messages for settings, loading, errors and toggles |
| `scripts/test-translation.mjs` | Focused Node regression suite with mocked browser models and HTTP responses |
| `package.json` | `npm run test:translation`; no added dependencies |
| `README.md` | Setup, privacy, browser/model limitations and test instructions |
| `PR_BODY.md` | This review and verification record |

## Testing

Environment: Windows, Node `v24.22.3`, npm `11.19.1`; cloned baseline `c96ee211043c6fee8a8b7c431746aab06392f765`.

### Dependency install — PASS (exit 0)

Command: `npm ci`

Observed output:

```text
added 730 packages, and audited 731 packages in 3m
274 packages are looking for funding
34 vulnerabilities (2 low, 11 moderate, 20 high, 1 critical)
```

npm also reported existing deprecations and an esbuild postinstall approval warning. The subsequent real production build succeeded. Dependency remediation is outside this feature patch; the lockfile was unchanged.

### Translation regressions — PASS (exit 0)

Command: `npm run test:translation`

Observed final output:

```text
> primal-web-app@3.0.122 test:translation
> node --test scripts/test-translation.mjs

ℹ tests 24
ℹ suites 0
ℹ pass 24
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1869.6304
```

Covers API detection, local translation without an endpoint or fetch, local-first priority, protected-token round trips on both paths, Traditional Chinese mapping, matching-language short circuit, unsupported/unready model fallback, no fallback on local errors or cancellation, URL normalization, strict HTTP request shape, limits, invalid responses, cache separation/eviction and timeouts. Earlier tests caught the base-URL double-slash bug; the final run above includes its fix.

### Production build — PASS (exit 0)

Command: `npm run build`

Observed relevant output:

```text
> primal-web-app@3.0.122 build
> vite build

vite v4.4.9 building for production...
transforming...
✓ 1794 modules transformed.
rendering chunks...
computing gzip size...
...
PWA v1.0.1
Building imageCacheWorker.js service worker ("es" format)...
vite v4.4.9 building for production...
transforming...
✓ 1 modules transformed.
rendering chunks...
computing gzip size...
dist/imageCacheWorker.mjs  2.00 kB │ gzip: 0.92 kB │ map: 7.33 kB
✓ built in 24ms
✓ built in 1m 6s
```

Warnings included stale `baseline-browser-mapping` data, two existing corner-icon paths left for runtime resolution, mixed static/dynamic imports for Blossom/NostrWalletConnect, and chunks over 500 kB. These did not fail the build. Full local output: `.git/translation-validation/build-on-device.log`.

### Strict translation-module typecheck — PASS (exit 0, no diagnostics)

```text
node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ESNext --module ESNext --moduleResolution node --lib ESNext,DOM src/lib/translation.ts
```

### Whole-project typecheck — existing baseline failure (exit 2)

Command: `node node_modules/typescript/bin/tsc --noEmit --pretty false`

The same diagnostic was observed before the feature edits and afterward:

```text
src/components/PrimalMarkdown/MarkdownEditor.tsx(78,1): error TS1005: '}' expected.
```

The production build succeeds because Vite does not perform the full project typecheck. I am not claiming a passing whole-project typecheck. No lint script is defined by the repository.

### Diff integrity — PASS (exit 0, no output)

```text
git -c core.whitespace=cr-at-eol diff c96ee21 HEAD --check
```

`cr-at-eol` accounts for CRLF already tracked in existing repository files on this Windows clone.

### Verification limits

The local browser-model and provider behavior was tested with mocks, not a real Chrome model installation or a live translation engine. No screenshot/browser interaction test was performed. A separate synthetic `Invoke-WebRequest` probe of the documented `https://translate.cutie.dating/translate` keyless instance timed out (`The operation has timed out`, exit 1); no public service is therefore advertised as verified or selected by default. Users choose their own trusted/locally hosted fallback. No private user note was sent to a public translation service during these checks.
