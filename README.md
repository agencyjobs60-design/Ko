# KoboDesk (React + Vite)

    npm install
    npm run dev        # Vite on :5173, proxies /api to `netlify dev` (run it in a second terminal)
    npm run build      # outputs dist/ (Netlify builds this automatically)

- `src/` React app: `store.jsx` (state, offline queue, sync), `components/`, `lib/`, `styles.css`
- `public/` static PWA files (sw.js, manifest, icons, admin.html) copied as-is into `dist/`
- `netlify/` backend functions, unchanged
- `legacy/index.legacy.html` the original single-file page, kept for reference
