# KoboDesk (React + Vite)

    npm install
    npm run dev        # Vite on :5173, proxies /api to `netlify dev` (run it in a second terminal)
    npm run build      # outputs dist/ (Netlify builds this automatically)

- `src/` React app: `store.jsx` (state, offline queue, sync), `components/`, `lib/`, `styles.css`
- `public/` static PWA files (sw.js, manifest, icons, admin.html) copied as-is into `dist/`
- `netlify/` backend functions, unchanged
- `legacy/index.legacy.html` the original single-file page, kept for reference

## Signup codes

SMS needs `TERMII_API_KEY`. WhatsApp needs `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` and `WHATSAPP_OTP_TEMPLATE` (an approved Meta authentication template; optional `WHATSAPP_OTP_LANG`). Signup is blocked if neither is set.

## Subscriptions, fingerprint login and the WhatsApp agent

- **Trial → subscription:** paying (or renewing) starts the pass from that moment and removes any leftover trial days (`startPass` / `dropTrial` in `netlify/lib/core.mjs`).
- **Expired trial or pass:** the user can still log in (password or fingerprint) but every save is refused (HTTP 402 from the server, plus a locked paywall popup with the plans in the app).
- **Fingerprint login:** WebAuthn (fingerprint / face / screen lock). Turn it on in *My account* (or accept the prompt after login). Needs HTTPS. Only the public key is stored on the server.
- **WhatsApp agent** (`netlify/lib/agent.mjs`): answers customer questions from the website facts (plans pulled from `PLANS`) and, when it has no answer, asks them to contact 08122330375 or emevine@gmail.com. Edit the `TOPICS` list to teach it more.

WhatsApp agent setup (Meta WhatsApp Cloud API). Netlify env vars:

    WHATSAPP_TOKEN, WHATSAPP_PHONE_ID      (already used for reminders)
    WHATSAPP_VERIFY_TOKEN                  any secret string you choose
    WHATSAPP_APP_SECRET                    Meta app secret (required: requests are rejected without a valid signature)

In Meta's developer dashboard, set the webhook callback URL to `https://YOUR-SITE/api/whatsapp/webhook`, the verify token to your `WHATSAPP_VERIFY_TOKEN`, and subscribe to the `messages` field. `GET /api/health` shows `whatsappAgent: true` when all four variables are set.
