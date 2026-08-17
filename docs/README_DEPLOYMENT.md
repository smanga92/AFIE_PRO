# AFIE — Deployment & Project Organisation Notes

**Prepared by:** Build reorganization pass  
**Date:** 2026-08-01  
**Status:** Ready for GitHub + Netlify deployment

---

## Summary of Structural Changes

This document records every structural decision made during the reorganization of AFIE_MASTER into a deployable React + Vite project.

No application logic, AI prompts, reasoning, engine modules, or V2B modules were modified.  
Only file locations were changed.

---

## Changes Made

### 1. `Frontend/` → `src/`

**Reason:** Vite requires the React entry point (`main.jsx`) to live at `src/main.jsx`. The root `index.html` already contained `<script src="/src/main.jsx">`. The `Frontend/` folder was the source of truth for these files — they were moved (not copied) into `src/`.

| Original Path | New Path |
|---|---|
| `Frontend/App.jsx` | `src/App.jsx` |
| `Frontend/main.jsx` | `src/main.jsx` |
| `Frontend/index.css` | `src/index.css` |

No content was changed. Only the folder changed.

---

### 2. `Frontend/favicon.svg` → `public/favicon.svg`

**Reason:** Vite serves `public/` as static assets. `index.html` references `href="/favicon.svg"`, which resolves from `public/`. The file was in `Frontend/` and would not have been found by the browser.

---

### 3. `Frontend/.eslintrc.cjs` → `.eslintrc.cjs` (root)

**Reason:** ESLint config must live at the project root to apply to all source files. Placing it in `Frontend/` would have scoped it only to that folder. The `package.json` lint script targets `src/`, so root placement is required.

---

### 4. `Engine/` → `src/engine/` (source files) + `tests/engine/` (test files)

**Reason:** Engine source modules belong inside `src/` so Vite can include them in the build graph if needed. Test files (`.test.js`, `.integration.test.js`) are separated into `tests/engine/` to match standard project convention and keep `src/` free of test code.

| Original Path | New Path |
|---|---|
| `Engine/ReasoningEngine.js` | `src/engine/ReasoningEngine.js` |
| `Engine/Pipeline.js` | `src/engine/Pipeline.js` |
| `Engine/Pass1Runner.js` | `src/engine/Pass1Runner.js` |
| `Engine/Pass2Runner.js` | `src/engine/Pass2Runner.js` |
| `Engine/NarrativeClassifier.js` | `src/engine/NarrativeClassifier.js` |
| `Engine/MorningBriefGenerator.js` | `src/engine/MorningBriefGenerator.js` |
| `Engine/ContinuityAnalyser.js` | `src/engine/ContinuityAnalyser.js` |
| `Engine/index.js` | `src/engine/index.js` |
| `Engine/AnalysedStory.schema.json` | `src/engine/AnalysedStory.schema.json` |
| `Engine/MorningBrief.schema.json` | `src/engine/MorningBrief.schema.json` |
| `Engine/synthesizers.test.js` | `tests/engine/synthesizers.test.js` |
| `Engine/brief.integration.test.js` | `tests/engine/brief.integration.test.js` |

**Note:** The Engine files contain import paths referencing subfolders (`./core/`, `../config/`, `../pass1/`, etc.) that do not yet exist. These reflect the full intended architecture as documented in `docs/ARCHITECTURE.md`. The subfolder modules are part of future development — the current flat set of Engine files is the implemented portion.

---

### 5. `AFIE_V2B/` → `src/v2b/` (source files) + `tests/v2b/` + `docs/` (docs)

**Reason:** Same reasoning as Engine. V2B source files belong in `src/`. Test files move to `tests/v2b/`. Architecture docs move to `docs/`.

| Original Path | New Path |
|---|---|
| `AFIE_V2B/AIProviderRegistry.js` | `src/v2b/AIProviderRegistry.js` |
| `AFIE_V2B/AnthropicProvider.js` | `src/v2b/AnthropicProvider.js` |
| `AFIE_V2B/EnrichmentGatekeeper.js` | `src/v2b/EnrichmentGatekeeper.js` |
| `AFIE_V2B/EvidenceEnrichmentOrchestrator.js` | `src/v2b/EvidenceEnrichmentOrchestrator.js` |
| `AFIE_V2B/EvidenceFinders.js` | `src/v2b/EvidenceFinders.js` |
| `AFIE_V2B/ProviderPlaceholders.js` | `src/v2b/ProviderPlaceholders.js` |
| `AFIE_V2B/ReanalysisEngine.js` | `src/v2b/ReanalysisEngine.js` |
| `AFIE_V2B/SourceRegistry.js` | `src/v2b/SourceRegistry.js` |
| `AFIE_V2B/providers.config.js` | `src/v2b/providers.config.js` |
| `AFIE_V2B/v2b.test.js` | `tests/v2b/v2b.test.js` |
| `AFIE_V2B/V2B_ARCHITECTURE.md` | `docs/V2B_ARCHITECTURE.md` |
| `AFIE_V2B/V2B_README.md` | `docs/V2B_README.md` |

---

### 6. `Documentation/` → `docs/`

**Reason:** Standard convention. Content is unchanged. `Documentation/README.md` was renamed to `docs/README_PROJECT.md` to avoid ambiguity with the root `README.md`.

| Original Path | New Path |
|---|---|
| `Documentation/ARCHITECTURE.md` | `docs/ARCHITECTURE.md` |
| `Documentation/NARRATIVE_ARCHITECTURE.md` | `docs/NARRATIVE_ARCHITECTURE.md` |
| `Documentation/README.md` | `docs/README_PROJECT.md` |
| `Documentation/README_ENGINE.md` | `docs/README_ENGINE.md` |

---

### 7. Missing `src/` Sub-modules — Placeholder Files Created

`App.jsx` imports the following modules that were **not present in AFIE_MASTER.zip**:

- `src/data/mockData.js` — exports `MOCK_STORIES`, `MOCK_PIPELINE_STATUS`, `MOCK_WATCHLIST`
- `src/utils.js` — exports `timeAgo`
- `src/components/Navigation.jsx` — exports `Sidebar`, `MobileTabBar`
- `src/components/StoryDetail.jsx` — exports `StoryDetail`
- `src/views/IntelligenceFeed.jsx` — exports `IntelligenceFeed`
- `src/views/AssetViews.jsx` — exports `AssetOverview`, `AssetDetail`

**These are not new files.** They are clearly part of the existing AFIE frontend — `App.jsx` already imports them by name. They must have been developed and exist in the development chat but were not included when the ZIP was created.

Placeholder stub files have been created at the correct paths so that Vite can resolve all imports and the project can build. **Each placeholder contains a comment explaining it must be restored from the development chat.**

Once you restore the actual implementations from your development chat, replace the stubs. The import paths in `App.jsx` are already correct and do not need to change.

---

## Files Not Changed

The following files are identical to AFIE_MASTER — only their location changed:

- `index.html` — unchanged
- `vite.config.js` — unchanged
- `package.json` — unchanged
- `package-lock.json` — unchanged
- `netlify.toml` — unchanged
- `.gitignore` — unchanged
- `README.md` — unchanged
- All Engine `.js` files — unchanged
- All V2B `.js` files — unchanged
- All documentation `.md` files — unchanged

---

## Deployment Steps

1. Extract this ZIP
2. `npm install`
3. Restore the missing src/ component files from your development chat (see section 7 above)
4. `npm run dev` — verify locally
5. Push to GitHub
6. Connect repository to Netlify — `netlify.toml` will be auto-detected

No manual build configuration is required on Netlify.
