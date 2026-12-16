# Wyroe Pause

**A calm, single-page app that protects what you're saving for from impulse buys.**

### Set a goal (one question per screen)

1. What are you saving for? (e.g. "My birthday")
2. How much do you need?
3. By when? (date picker, or quick picks: 2 weeks / 1 month / 3 months)
4. How much have you saved so far? (or "Starting from $0")

Pause turns that into a weekly target: *"Save $59 a week to hit your birthday goal."*

### Pause before you buy

Enter an item and its price (or paste a link). Wyroe Pause shows what it really costs your goal:

- **% of what's left for your goal**: price ÷ (target − saved)
- **"You'd need to save $Y/week instead of $X"**: (target − saved + price) ÷ weeks left
- **"Or your goal slips N weeks"**: price ÷ your weekly target
- **A warning** when the item is 25% or more of what's left: *"⚠️ This puts your birthday at risk"*
- **An AI coach line**: a short, warm, goal-aware nudge

Then you choose:

- **Save it instead.** A celebration. The price is added to your goal (the progress bar moves up) and to your running *Money protected with Pause* total.
- **Buy anyway.** This stays locked until you type `I still want this` exactly.

New here? On the first screen, **Try a demo** loads sample data and **▶ See how it works** plays a 15-second walkthrough.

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

\* Without a key, the coach falls back to: *"Sales come back. Your [goal] doesn't. Wait 24 hours?"*

`.env*` files are git-ignored (except `.env.example`). **Never commit your key.**

## Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel.
2. Add `FIREWORKS_API_KEY` (and optionally `FIREWORKS_MODEL`) under **Project → Settings → Environment Variables**.
3. Deploy.

## Built with Fireworks Nexus during the Ultra-fast Buildathon (Dec 14–20, 2026)

Wyroe Pause was built with **Fireworks Nexus** during the **Ultra-fast Buildathon (Dec 14–20, 2026)**. The AI coach runs on Fireworks AI inference, so the "pause and reflect" nudge comes back fast enough to feel instant at the moment of temptation.

---

Part of Wyroe · Join the beta at [wyroe.com](https://wyroe.com)
