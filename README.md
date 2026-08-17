# AFIE Intelligence Platform — Frontend

**AI Fundamental Intelligence Engine — UI v1.0**

Institutional macroeconomic intelligence platform. Not a trading signal application.

Built from the locked AFIE UX Architecture Blueprint v1.0.

---

## What This Is

The AFIE frontend is the workspace through which users interact with the AFIE intelligence engine. It consumes `AnalysedStory` JSON objects produced by the engine pipeline and presents them as a professional research environment.

The frontend does not contain any intelligence logic. It reads, displays, and navigates structured engine output.

---

## Tech Stack

- **React 18** — UI framework
- **Vite 5** — build tool and dev server
- **Vanilla CSS** — via `src/index.css` (no CSS framework)

No routing library is required. Navigation is handled internally via React state.

---

## Project Structure

```
afie-ui/
├── index.html              Vite HTML entry point
├── vite.config.js          Vite configuration
├── package.json            Dependencies and scripts
├── netlify.toml            Netlify deployment configuration
├── .gitignore
├── public/
│   └── favicon.svg         AFIE favicon
└── src/
    ├── main.jsx            React mount point
    ├── App.jsx             Application shell + all components
    └── index.css           Global design system (tokens, layout, components)
```

---

## Local Development

### 1. Install dependencies

```bash
npm install
```

### 2. Start the development server

```bash
npm run dev
```

Opens at `http://localhost:5173`

### 3. Production build

```bash
npm run build
```

Output is written to `dist/`

### 4. Preview production build locally

```bash
npm run preview
```

---

## Deployment — Netlify

### Option A: Connect GitHub repository (recommended)

1. Push this repository to GitHub
2. Log in to Netlify
3. Click **Add new site → Import an existing project**
4. Select the GitHub repository
5. Netlify will detect `netlify.toml` automatically

Build settings (auto-detected from `netlify.toml`):
- **Build command:** `npm run build`
- **Publish directory:** `dist`

No manual configuration required.

### Option B: Netlify CLI

```bash
npm install -g netlify-cli
netlify deploy --prod --dir=dist
```

---

## Engine Integration

In the current version, the frontend uses mock `AnalysedStory` data defined in `App.jsx`.

To connect the frontend to the live engine output, replace the `MOCK_STORIES` constant in `App.jsx` with a fetch call:

```js
// Replace MOCK_STORIES with:
const [stories, setStories] = useState([]);

useEffect(() => {
  fetch('/data/output/latest.json')
    .then(r => r.json())
    .then(data => setStories(data.stories));
}, []);
```

The `latest.json` file is written by the engine on each pipeline run. Place it in the `public/` directory or serve it from an API endpoint.

---

## Blueprint Reference

The interface is built from and governed by:

**AFIE UX Architecture Blueprint v1.0 — LOCKED**

All screen layouts, navigation, components, and design decisions are specified in that document. UI changes must be implemented as incremental amendments to the blueprint, not redesigns.

---

## Disclaimer

AFIE provides market context only. It does not issue trading signals. No content constitutes financial advice. All trading decisions remain entirely with the user.
