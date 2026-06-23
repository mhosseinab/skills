# Paywall ship checklist

Run before shipping any paywall build or redesign.

## Conversion structure
- [ ] Annual + Monthly shown; **annual preselected**
- [ ] Annual labeled with per-month framing ("$X/yr — that's $Y/mo")
- [ ] Discount badge **computed** from live prices, hidden when packages absent (no hard-coded "%")
- [ ] Trial-explainer block present: Today → Day ~5 reminder → Day N charge
- [ ] Self-served Day-5 reminder scheduled (in-app + push), independent of Apple's notice
- [ ] Headline is outcome-led; subhead names the real product nouns
- [ ] 3–5 verb-led benefit bullets, icons, **no comparison table**
- [ ] CTA verb is "Continue" or trial-naming — **not** aspirational ("Start my … journey")
- [ ] CTA reassurance ("no card charged today") in the disclosure, not the button
- [ ] Social proof only if real (4.x★ + specific count), placed above CTA
- [ ] Total copy ~100–150 words; graspable in 3 seconds

## App Store 3.1.2 compliance (any one missing = rejection risk)
- [ ] Subscription name + duration + inclusions per period
- [ ] Billing amount, localized, prominent
- [ ] Trial: both duration AND post-trial billed amount shown
- [ ] Restore Purchases visible
- [ ] In-app Terms of Use (EULA) link
- [ ] In-app Privacy Policy link
- [ ] Auto-renew disclosure ("auto-renews unless cancelled ≥24h before period end")
- [ ] Subscription term ≥ 7 days
- [ ] Auto-renew wording verified against current App Store Connect Help ("Apple ID")

## Prices & data
- [ ] All prices come from the live store/SDK, localized — placeholders only as loading fallback
- [ ] Computed discount sanity-checked against actual annual vs monthly
- [ ] Layout verified on the smallest target device (no clipping; ScrollView if needed)

## When you have analytics
- [ ] Place a paywall at onboarding AND at high-intent moments
- [ ] Consider a post-close 24h win-back offer (not a standing discount)
- [ ] Run experiments continuously — pricing/packaging and the trial timeline first, copy/visuals last
