---
name: paywall-conversion
description: >-
  Evidence-backed design + copywriting patterns for mobile subscription paywalls
  that maximize trial-to-paid conversion and revenue per impression: price
  anchoring, plan layout & default selection, the trial-explainer timeline, CTA
  wording, social proof, and App Store guideline 3.1.2 compliance. Carries the
  measured A/B numbers and the priority order of which levers move money most.
when_to_use: >-
  Trigger when building, redesigning, reviewing, or writing copy for a paywall,
  subscription/upgrade screen, pricing page, or trial flow — choosing plan
  layout, default selection, discount badges, trial length/mechanics, headline,
  or CTA text. Do NOT trigger for server-side entitlement/billing logic, receipt
  validation, RevenueCat/StoreKit wiring, or general pricing strategy unrelated
  to the on-screen paywall.
---

# Paywall conversion & copywriting

Standing guidance distilled from 2025–2026 A/B and benchmark research. Apply in
**priority order** — the levers are listed by revenue impact, not by screen
position. Evidence tags: **[A/B]** measured test with a number · **[BENCHMARK]**
aggregate cohort median (not controlled) · **[OPINION]** practitioner consensus.

Full citations + source URLs: [evidence-and-sources.md](/Users/zen/.claude/skills/paywall-conversion/references/evidence-and-sources.md).
Worked compliance + copy checklist: [checklist.md](/Users/zen/.claude/skills/paywall-conversion/references/checklist.md).

## The lever priority (where the money is)

Vendor consensus on testing leverage, highest → lowest:
**pricing/packaging (~up to 80% uplift) > placement & trial mechanics > visual/design (~30%) > copy > social proof.** Spend design effort top-down. Don't burn a redesign on button-color tests while the annual default or trial timeline is wrong.

## 1. Pricing, packaging & anchoring (biggest lever)

- **Preselect annual, framed as a per-month price.** Cleanest attributable result in the field. **[A/B]** Defaulting to yearly + moving monthly behind "view all plans" → **+15–20% yearly take-up**. Changing annual copy from "$59.99/year" → **"$4.99 per month, billed annually"** → significant rise in **revenue per impression** (strongest in lower-income regions).
- **Show two plans (annual + monthly); monthly is the anchor/decoy, not the seller.** **[A/B]** Adding an annual plan beside monthly → **+80% proceeds/user, +22% trial conversion**. Directional **[A/B-aggregate]**: 1→2 products +61% CR, 2→3 +44% — but uncontrolled; 2 is the safe, well-evidenced default. There's a real expert split (single-annual vs more options) — if you can A/B, do; otherwise ship 2.
- **Compute the discount badge, never hard-code it.** Derive "X% OFF" / "SAVE X%" from the live annual-per-month vs monthly price; hide it if packages haven't loaded. ~17% is the typical consumer annual discount; **~9/10 subscriptions sell at full price** — heavy discounting is not the norm and badges are a weak LTV lever (**[A/B]** visual/copy tests win LTV only ~34.6% of the time vs localization ~62.3%).
- **Category caveat:** productivity apps skew **77% monthly** by default — the annual nudge matters *more* there, users won't pick annual on their own.

## 2. Trial mechanics & the trial-explainer timeline

- **Build the "Today → Day ~5 reminder → Day N charge" timeline.** Best-evidenced single screen decision. **[A/B]** A trial paywall that **dropped feature copy** and showed only the timeline + a promise to remind before charge → **+23% trial starts, −55% support complaints**, push opt-in 6%→74%. Mechanism is **anxiety reduction / loss aversion** ("no surprise charge"), not feature persuasion. The timeline also satisfies Apple's trial-disclosure requirement.
- **Day 0 is the whole battle.** **[BENCHMARK]** ~82–90% of trial decisions happen on Day 0; most cancellations land Day 0–1. The "aha moment" (the product visibly delivering) must hit in the **first session / first ~60 min**, or onboarding amplifies churn.
- **Trial length:** 7-day is reasonable when value lands in the first session. **[BENCHMARK]** Longer trials (17–32d ~42% trial-to-paid) out-convert short ones (<4d ~25%), yet ~46% of apps now use ≤4d for faster revenue realization. Net: keep 7 unless Day-0 activation is weak; test longer only after activation is strong.
- **Card-on-file:** iOS App Store auto-renew trials are inherently card-required (~45% trial-to-paid median) — structurally the high-conversion side. Reassure with "no card charged today," not "no card needed" (the latter is usually false on iOS).
- **Ship your own reminder** (in-app + push, ~Day 5). Apple's trial-ending notice is unreliable; this is the controllable lever and was load-bearing in the +23% result.

## 3. Headline, CTA & copy

- **Headline: outcome-led, not feature-led.** Lead with the result the user gets, in one scannable line. The "3-second rule": headline → benefits → price → CTA graspable instantly; keep total paywall copy ~100–150 words.
- **CTA: soft/transactional verb, let the disclosure do reassurance.** **[A/B]** Generic **"Continue" beat aspirational benefit CTAs** ("Start My Fitness Journey", "Unlock Pro Features") **by ~111%** — outcome copy belongs in the headline/bullets, the *button* should feel like a next step. Exception worth keeping: **trial-naming CTAs** ("Start my 7-day free trial") are transaction-clarity, not aspiration — fine, and pair them with the trial disclosure block beneath. Avoid the aspirational class on the button.
- **Benefit bullets: 3–5, verb-led, icon-marked — NOT a comparison table.** **[A/B]** Simple bulleted lists beat comparison tables (tables add parsing load). **[A/B-indirect]** Native/standard-styled paywalls outperformed heavily-customized ones — don't over-design.

## 4. Social proof & trust (only with real numbers)

- **[A/B]** Trial paywall **with** social proof vs text-only: **64.5% vs 44.4%**. Place "Rated 4.x★ by N users" **above the CTA**; specific counts beat "millions."
- **[BENCHMARK]** Purchase likelihood peaks at **4.2–4.5★, not 5.0** (a perfect score at low volume reads fake).
- **Never fabricate.** No real ratings yet → ship none. Fake social proof is both a conversion risk and an App Store risk.

## 5. App Store compliance (gates launch, not revenue)

Required on/near the paywall (HIG + **guideline 3.1.2**) — redesigns are where these get dropped and trigger rejection. Re-verify every one after any restyle:
1. Subscription name + duration + what it includes, per period
2. Billing amount, **localized** (most prominent pricing element)
3. Free-trial details: **both** trial duration **and** the amount billed when it ends
4. **Restore Purchases** (visible)
5. **In-app** links to Terms of Use (EULA) **and** Privacy Policy (not website-only)
6. Auto-renew disclosure ("auto-renews unless cancelled ≥24h before period end")

Top rejection causes: missing in-app Terms/Privacy links · buried/missing Restore · price/period not shown before purchase · auto-renew not disclosed. Subscription term must be ≥7 days. Verify exact auto-renew boilerplate against current App Store Connect Help (use "Apple ID," not legacy "iTunes Account").

## Default decisions (use unless data says otherwise)

| Decision | Default | Why |
|---|---|---|
| Plans shown | Annual + Monthly | +80% proceeds; monthly anchors [A/B] |
| Default selected | Annual | +15–20% annual take-up [A/B] |
| Annual price label | "$X/yr — that's $Y/mo" | per-month framing lifts rev/impression [A/B] |
| Discount badge | computed "X% OFF", hidden if no data | never hard-code; weak but free signal |
| Trial explainer | Today → Day 5 reminder → Day N charge | +23% starts, −55% complaints [A/B] |
| Trial length | 7 days | value lands first session; faster revenue |
| CTA verb | "Continue" or "Start my N-day free trial" | beats aspirational by ~111% [A/B] |
| Benefit bullets | 3–5, verb-led, icons, no table | bullets beat tables [A/B] |
| Social proof | only if real 4.x★ + specific count | 64.5% vs 44.4% [A/B]; never fake |
| Placement | onboarding + at high-intent moments | onboarding converts best [BENCHMARK] |

## Copywriting patterns

- **Headline = outcome.** "Catch every false claim, live" beats "Live fact-checking engine."
- **Subhead = concrete mechanism**, naming the real product nouns the user will see on screen (not abstract category words).
- **Reassurance over persuasion** in the trial block: "no card charged today," "we'll remind you," "cancel anytime in one tap" — loss-aversion language is what converts trials.
- **Button ≠ headline.** Don't repeat the value prop on the button; make it the next step.
- **Match the platform copy rules** of the codebase you're in (sentence case, separators, no exclamation marks if the design system forbids them) — read its design-system rules before writing strings.
