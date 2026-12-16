# Wyroe Pause

**A calm, single-page app that stops impulse buys.**

Before you check out, you pause. Wyroe Pause shows you what a purchase really costs:

- **Which Pod it comes from.** Your *Spending* pod, or your *Savings* pod if it costs more than what's left this month.
- **How much of your monthly limit you'll have used**, with a progress bar that turns amber at 80% and red at 100%.
- **How many days of savings it costs**, e.g. "This costs 12 days of your Japan trip savings".
- **An AI coach line** that suggests one cheaper alternative or a 24-hour wait.

Then you choose:

- **Save it instead.** A small celebration, and the price is added to your running *Money saved with Pause* total.
- **Buy anyway.** This stays locked until you type `I still want this` exactly. The price is then added to this month's spending.

Everything is stored in your browser's `localStorage`. There is no database and no account.

## Tech

- Next.js (App Router) + Tailwind CSS, deployable to Vercel
- AI coach: a Fireworks AI model, called **only** from the server-side route `app/api/coach/route.ts`
- If the AI call fails (or no key is set), the app falls back to a friendly built-in message

## Run it locally

```bash
npm install
cp .env.example .env.local   # then paste your Fireworks API key
npm run dev
```

Open http://localhost:3000.

### Environment variables

| Name                | Required | Description                                                                 |
| ------------------- | -------- | --------------------------------------------------------------------------- |
| `FIREWORKS_API_KEY` | No\*     | Your Fireworks AI API key. Server-only; never exposed to the browser.       |
| `FIREWORKS_MODEL`   | No       | Model ID to use. Defaults to `accounts/fireworks/models/llama-v3p1-8b-instruct`. |

\* Without a key, the coach uses built-in fallback messages.

`.env*` files are git-ignored (except `.env.example`). **Never commit your key.**

## Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel.
2. Add `FIREWORKS_API_KEY` (and optionally `FIREWORKS_MODEL`) under **Project → Settings → Environment Variables**.
3. Deploy.

## Built with Fireworks Nexus during the Ultra-fast Buildathon (Dec 14–20, 2026)

Wyroe Pause was built with **Fireworks Nexus** during the **Ultra-fast Buildathon (Dec 14–20, 2026)**. The AI coach runs on Fireworks AI inference, so the "pause and reflect" nudge comes back fast enough to feel instant at the moment of temptation.

---

Part of Wyroe · Join the beta at [wyroe.com](https://wyroe.com)
