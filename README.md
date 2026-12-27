<p align="center"><img src=".github/readme/banner.webp" width="100%" alt="MediSync AI: Spots medicine shortages before they happen"></p>

<p align="center"><a href="https://medisync-ai-kappa.vercel.app"><img src=".github/readme/live.webp" width="290" alt="Open the live site"></a></p>

An AI-powered platform that **predicts medicine shortages before they happen**, flags stock that will **expire unused**, and recommends **redistribution between healthcare facilities** and **purchase orders** – with plain-language explanations powered by **Google Gemini**.

> Built for PromptWars × Technical Community University (Google for Developers × Hack2skill). Uses simulated data only; every action is a recommendation for authorised personnel.

<p align="center"><picture><source media="(max-width: 600px)" srcset=".github/readme/short-phone.webp"><img src=".github/readme/short.webp" width="100%" alt="One hospital runs out of a medicine while another has it sitting unused, close to expiry. Predicts the date each medicine will run out. Finds stock that will expire before it is used. Suggests which facility should send it, and what to order."></picture></p>

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-1-phone.webp"><img src=".github/readme/title-1.webp" width="100%" alt="A look inside"></picture></h3>

<p align="center"><img src=".github/readme/look.webp" width="100%" alt="MediSync AI dashboard with sample stock data"></p>

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-2-phone.webp"><img src=".github/readme/title-2.webp" width="100%" alt="The problem"></picture></h3>

A hospital runs out of an essential medicine while a nearby facility has the same medicine sitting unused – sometimes about to expire. The medicine exists; it just isn't **visible, predicted or allocated** in time.

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-3-phone.webp"><img src=".github/readme/title-3.webp" width="100%" alt="Features"></picture></h3>

| # | Feature | How it works |
|---|---------|--------------|
| 1 | **Predictive stockout intelligence** | Exponential smoothing + least-squares trend on 60 days of consumption → daily demand forecast, days of cover and projected stockout date. Risk is *critical* when stock runs out before the supplier lead time. |
| 2 | **Medicine expiry intelligence** | First-Expiry-First-Out (FEFO) simulation of every batch at the forecast usage rate → units and ₹ value that will expire unused, with a recommended action. |
| 3 | **Smart redistribution** | Matches surplus and expiring stock to predicted shortages. Respects donor safety buffers, a 150 km transport limit, transit time, and only sends expiring stock the recipient can use before expiry. Approve / reject + CSV export for authorised staff, with a Google Maps route link. |
| 4 | **Procurement planning** | Reorder point = demand × lead time + safety stock (95% service level, z = 1.65). Order quantity covers lead time + 30-day review, net of incoming transfers and expiring stock. |
| 5 | **AI decision intelligence** | Rule engine explains *why* each risk exists, *who* is affected and *what to do*. "Explain with Gemini" sends only server-computed numbers to Gemini for a manager-ready summary. |
| + | **Scenario simulator** | Demand slider (50–200%) to simulate an outbreak; every prediction recalculates instantly. |

The example from the brief is built in (Medicine X/Y/Z across Facilities A/B/C): the platform predicts **Facility A runs out of Medicine X in ~4–5 days**, finds **Facility B's Medicine X batch expiring before use**, and proposes moving it from B → A.

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-4-phone.webp"><img src=".github/readme/title-4.webp" width="100%" alt="Tech stack"></picture></h3>

- **Next.js 15 (App Router) + TypeScript + React 19**
- **Google Gemini API** (`generateContent`) for AI explanations · **Google Maps** route links · **Google Cloud Run** ready (Dockerfile)
- **Zod** input validation · **Vitest** unit tests

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-5-phone.webp"><img src=".github/readme/title-5.webp" width="100%" alt="Security"></picture></h3>

- Strict security headers (CSP, X-Frame-Options DENY, HSTS, nosniff, Referrer & Permissions policy)
- API input validated with a strict Zod schema; body size capped; per-IP rate limit (10/min)
- Gemini key stays server-side; the client only sends facility/medicine IDs – all numbers are recomputed on the server
- No personal or patient data

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-6-phone.webp"><img src=".github/readme/title-6.webp" width="100%" alt="Accessibility"></picture></h3>

Semantic landmarks, skip link, table captions and header scopes, labelled slider, `aria-live` AI answers, visible focus rings, colour **and** text for every risk state, reduced-motion support.

<h3><picture><source media="(max-width: 600px)" srcset=".github/readme/title-7-phone.webp"><img src=".github/readme/title-7.webp" width="100%" alt="For developers"></picture></h3>

<details>
<summary><b>Run locally</b></summary>

```bash
npm install
cp .env.example .env.local   # optional: add GEMINI_API_KEY
npm run dev                  # http://localhost:3000
npm test                     # 18 unit tests
```
Without a Gemini key the app still works fully – explanations come from the built-in rule engine.

</details>

<details>
<summary><b>Deploy</b></summary>

**Vercel:** import the repo, add `GEMINI_API_KEY` as an environment variable, deploy.

**Google Cloud Run:**
```bash
gcloud run deploy medisync-ai --source . --region asia-south1 --allow-unauthenticated --set-env-vars GEMINI_API_KEY=YOUR_KEY
```

</details>

<details>
<summary><b>Project structure</b></summary>

```
src/lib/data.ts        simulated facilities, medicines, batches, consumption history
src/lib/engine.ts      forecasting, FEFO expiry, redistribution, procurement (pure functions)
src/lib/insights.ts    explainable decision intelligence
src/app/api/explain    Gemini endpoint (validated, rate-limited)
src/components         dashboard UI
tests/                 Vitest unit tests
```

</details>

---

<p align="center">
  <a href="https://github.com/Amulpappu"><img src=".github/readme/more.webp" width="290" alt="More projects by Lohith"></a>
  <a href="https://lohith-portfolio-ten.vercel.app"><img src=".github/readme/portfolio.webp" width="290" alt="See my portfolio"></a>
</p>

<p align="center">Built by <b>Lohith K</b>, B.E. CSE (Cyber Security) student at Rathinam Technical Campus. <a href="https://www.linkedin.com/in/lohith-k-b1331a3a8">LinkedIn</a></p>
