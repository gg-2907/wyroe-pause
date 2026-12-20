# Wyroe Pause

▶ **Live:** https://wyroe-pause.vercel.app

**A pocket pause button that protects your savings goal from impulse buys.**

Set a goal. Pause before you buy. See what it really costs.

## Who it's for

For young people saving toward a real goal (a trip, a birthday, a new phone) who lose progress to sales and impulse buys. Budget apps show what you spent after it's gone; Pause steps in before you buy.

## How it works

1. **Set your goal — one question per screen.** Your goal lives in a single **Pod**: what you're saving for, how much you need, by when, and how much you've already saved. Pause turns that into a weekly target ("Save $59 a week to fill your Pod") and a Pod card with a progress bar, days left, and a **+ Add money** link.
2. **Pause before you buy.** Tap the big **⏸ Pause before you buy** button on Home. **📸 Snap your cart** — upload, drag, paste (⌘V), or take a photo of your cart or checkout — or just type the item and price. The browser shrinks the picture to ≤1600px JPEG before upload; the picture is never stored.
3. **Two Fireworks models, one decision.** **Model A (vision)** reads the screenshot server-side and returns the cart's items, prices, and total — shown as a tickable list with a live total and the real read time ("Read by AI in 1.1s"). **Model B (text)** writes a short, warm, goal-aware coach nudge using those items and your Pod, **streamed word by word** as it's written. A small **"Under the hood"** toggle on the result screen (collapsed by default) shows the whole pipeline: 📸 Vision model → items JSON → 💬 Coach model, each with its real model name and measured time in seconds.
4. **Decide with your eyes open.** You see what the purchase really costs: the **% of what's left in your Pod**, the new weekly target it would force, how many **weeks your goal would slip**, and a warning if it puts your Pod at risk. Then choose **Save it instead** (the money goes into your Pod and the *Protected by Pause* running total) or **Buy anyway** — which stays locked until you type `I still want this` exactly.

Everything is stored in your browser's `localStorage`. **No account. No bank login. Your data never leaves your device.** There is no database.

<p align="center">
  <img src="docs/screenshots/home.png" width="240" alt="Home: your Pod with progress bar, the Pause button, Protected by Pause, and recent pauses" />
  <img src="docs/screenshots/snap-found.png" width="240" alt="Snap your cart: three items read by AI with tick boxes and a live total" />
  <img src="docs/screenshots/result.png" width="240" alt="Result: what the purchase really costs your Pod, with the coach's nudge and Save it instead / Buy anyway" />
  <img src="docs/screenshots/pod-after-save.png" width="240" alt="Pod after Save it instead: savings up, weekly target down, toast confirming the amount saved" />
</p>

<p align="center"><em>Home · Snap your cart · Result · Pod after “Save it instead” — demo data, mobile width (390px)</em></p>

## Try it without a goal

The welcome screen offers **Try a demo** (sample data, lands on Home) and **▶ See how it works** (a short animated walkthrough). **Try with a sample cart** uses `public/sample-cart.png`, a fictional "Nova Shop" cart — no real brands.

## Run it locally

```bash
npm install
cp .env.example .env.local   # then paste your Fireworks API key
npm run dev
```

Open http://localhost:3000.

### Environment variables

| Name                     | Required | Description                                                                                                     |
| ------------------------ | -------- | --------------------------------------------------------------------------------------------------------------- |
| `FIREWORKS_API_KEY`      | No\*     | Your Fireworks AI API key. Server-only; never exposed to the browser.                                            |
| `FIREWORKS_VISION_MODEL` | No       | Model A, reads cart screenshots. Defaults to `accounts/fireworks/models/glm-5p3-flash`.                          |
| `FIREWORKS_TEXT_MODEL`   | No       | Model B, writes the coach's nudge. Defaults to `accounts/fireworks/models/deepseek-v4p1-flash-1214`.              |

\* Without a key, Snap your cart asks you to type the item in, and the coach falls back to: *"Sales come back. Your [goal] Pod doesn't. Wait 24 hours?"*

`.env*` files are git-ignored (except `.env.example`). **Never commit your key.**

## Tech

- Next.js (App Router) + Tailwind CSS, deployable to Vercel
- Both Fireworks models are called **only** from server-side routes (`app/api/snap`, `app/api/coach`); the coach is streamed as NDJSON and revealed word by word in the browser
- If an AI call fails (or no key is set), the app falls back to a friendly built-in message
- **Installable web app:** web app manifest (`app/manifest.ts`), Pause-logo icons (192/512/maskable + `apple-touch-icon`), theme colour, and the iOS meta tags so **Add to Home Screen** works on iPhone
- **Link previews:** Open Graph + Twitter Card tags ("Wyroe Pause: stop impulse buys") with a 1200×630 image (`public/og.png`)
- The page's main text (headline, subline, steps, privacy line) is server-rendered in the HTML before JavaScript runs

## Deploy to Vercel

1. Push the repo to GitHub and import it in Vercel.
2. Add `FIREWORKS_API_KEY` (and optionally the two model vars) under **Project → Settings → Environment Variables**.
3. Deploy.

## Prior work

**Wyroe's iPhone app existed before this project.** Wyroe Pause is a separate, standalone web app that was built **entirely during the buildathon below** — none of its code predates the event.

## Built during the Fireworks Ultra-fast Buildathon (Dec 14–20, 2026)

Wyroe Pause was built during the **Fireworks Ultra-fast Buildathon (Dec 14–20, 2026)** with **Claude Code on Fireworks Nexus Auto**. The AI coach runs on Fireworks AI inference, so the "pause and reflect" nudge comes back fast enough to feel instant at the moment of temptation.

**Disclosure:** this app was built with AI coding assistance (Claude Code). The product design, decisions, and testing direction were human-led; the implementation was AI-assisted.

## How I used Fireworks Nexus

Built with **Claude Code on Nexus Auto** with **Ultra-fast**. Nexus routed the hard steps to **Claude Opus 5.5** and routine steps to open models (**DeepSeek V4.1 Flash 1214**, **GLM 5.3 Flash**, **GLM 5.3**).

- **~59M tokens**, about **$1 of Fireworks spend** — versus an estimated **$21** if it had all run on Claude Opus 5.5
- **55% cache hit rate** (per my Nexus dashboard)

**Example:** when Snap your cart returned no items, Nexus helped diagnose that the model couldn't read images and switch to a vision model with robust parsing.

---

Part of Wyroe · Join the beta at [wyroe.com](https://wyroe.com)
