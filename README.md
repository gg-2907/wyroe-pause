# Wyroe Pause

**Protect your savings goal from impulse buys.**

Set a goal. Pause before you buy. See what it really costs.

🎯 Set your goal → ⏸ Pause before you buy → 💚 Keep what matters

The welcome screen offers **Get started**, **Try a demo** (loads sample data and lands on Home) and **▶ See how it works** (a short walkthrough that ends on Home).

### Set your goal (one question per screen)

Your goal lives in a single **Pod**: the name you type, shown with an emoji (e.g. "My birthday" → 🎂 My birthday). Your wording is kept exactly as typed.

1. What are you saving for? (e.g. "My birthday")
2. How much do you need?
3. By when? (date picker, or quick picks: 2 weeks / 1 month / 3 months)
4. How much have you saved so far? (or "Starting from $0")

Pause turns that into a weekly target: *"Save $59 a week to fill your Pod."*

### Home: your Pod first

After setup (and on every return visit) you land on **Home**:

- Your **Pod card**: emoji and name, % and progress bar, "$150 of $500 · 42 days left", and "Save $59/week to stay on track". The weekly figure is (target − saved) ÷ (days left ÷ 7), rounded up to the nearest dollar. **+ Add money** adds to what you've saved.
- A big **⏸ Pause before you buy** button
- **Protected by Pause**: the running total of everything you chose not to buy
- **Recent pauses**: your last 5 paused items with ✅ Saved / 🛍 Bought badges (and "See all" when there are more)

"Edit Pod" on the Pod card changes your goal, and tapping the logo always brings you back Home.

### Pause before you buy

Tap **⏸ Pause before you buy**, then enter an item and its price, or **paste a product link** to fill them in (see below). Wyroe Pause shows what it really costs your Pod:

- **% of what's left in your Pod**: price ÷ (target − saved)
- **"You'd need to save $Y/week instead of $X"**: (target − saved + price) ÷ weeks left
- **"Or your goal slips N weeks"**: price ÷ your weekly target
- **A warning** when the item is 25% or more of what's left: *"⚠️ This puts your Pod at risk"*
- **An AI coach line**: a short, warm, goal-aware nudge

Then you choose:

- **Save it instead.** Back to Home with a short toast: the price goes into your Pod (the bar moves up) and into *Protected by Pause*.
- **Buy anyway.** This stays locked until you type `I still want this` exactly. Either choice is recorded in your recent pauses.

Everything is stored in your browser's `localStorage`. There is no database and no account.

### Paste a link: auto-fill name and price

Pasting a product link calls the server route `app/api/product/route.ts`, which reads the page and tries, in order:

1. **JSON-LD** Product schema (`name`, `offers.price`, `priceCurrency`)
2. **Open Graph / meta tags** (`og:title`, `product:price:amount`, `og:price:amount`), microdata, then the page `<title>`
3. **A fast Fireworks model**, given the page title and visible text (~6,000 characters), if the name or price is still missing (needs `FIREWORKS_API_KEY`)
4. **The URL slug** for the name, leaving the price for you to type

Both fields stay editable and get a small "Found from link ✓" tag. If a store refuses automated reads, the app says *"This store blocks automatic reading. Please type the price."* It doesn't try to get around a store's bot protection.

Safety (`lib/safe-fetch.ts`): only http/https on standard ports. localhost and private, loopback, link-local and metadata addresses are blocked, checked at connect time so DNS tricks don't work. Every redirect is re-checked. 8-second timeout, 2 MB cap. HTML is read as text only: page scripts are never run.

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
| `FIREWORKS_EXTRACT_MODEL` | No | Model for reading product pages. Defaults to `FIREWORKS_MODEL`. |

\* Without a key, link reading skips the AI step, and the coach falls back to: *"Sales come back. Your [goal] doesn't. Wait 24 hours?"*

`.env*` files are git-ignored (except `.env.example`). **Never commit your key.**

## Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel.
2. Add `FIREWORKS_API_KEY` (and optionally `FIREWORKS_MODEL`) under **Project → Settings → Environment Variables**.
3. Deploy.

## Built with Fireworks Nexus during the Ultra-fast Buildathon (Dec 14–20, 2026)

Wyroe Pause was built with **Fireworks Nexus** during the **Ultra-fast Buildathon (Dec 14–20, 2026)**. The AI coach runs on Fireworks AI inference, so the "pause and reflect" nudge comes back fast enough to feel instant at the moment of temptation.

---

Part of Wyroe · Join the beta at [wyroe.com](https://wyroe.com)
