# Screenstory Business Model

**Version:** 1.0  
**Status:** Proposed strategy for validation — not an approved commercial commitment  
**Prepared:** 2026-12-14  
**Product stage:** Advanced MVP / pre-beta  
**Initial market:** Linux-first technical creators

> This document defines a recommended business direction. Prices and premium features below are hypotheses to validate, not promises that those capabilities are already shipped.

## 1. Executive recommendation

Launch Screenstory as a **local-first, Linux-first tutorial creation desktop app** using a staged **Freemium + Creator subscription** model.

- Keep the core local workflow useful without a subscription.
- Use **Bring Your Own AI Key (BYOK)** for Gemini in private/public beta so Screenstory does not absorb unbounded inference costs.
- Do not build billing, cloud storage, or team collaboration before validating repeated user demand.
- Introduce a paid Creator plan only when it contains shipped, tested premium value.
- Defer Team and Enterprise plans until collaboration, administration, and support capabilities exist.

**Proposed first commercial price to test:** $5.99/month or $49/year. These are hypotheses, not validated willingness-to-pay.

## 2. Product and positioning

### Positioning statement

For developers, technical educators, and software teams who create software tutorials, Screenstory turns local screen recordings into editable, AI-assisted tutorial videos through one focused desktop workflow.

### The workflow

1. Record the screen on a supported environment.
2. Analyze selected frames with AI, after explicit user consent.
3. Review the generated tutorial-step draft.
4. Edit the video timeline non-destructively.
5. Adjust zooms and captions.
6. Export an MP4 tutorial.

### Differentiators

- **Local-first:** recordings and project files remain under the user's control.
- **AI-assisted, not AI-controlled:** suggestions are reviewable; the user controls the final timeline.
- **Video-first:** a real editing timeline and MP4 output, rather than only a sequence of screenshots or documentation cards.
- **Linux-first:** Linux is a primary product target, not an afterthought.
- **BYOK:** users control their AI provider key and associated provider usage costs in the initial release.

Do not claim complete Wayland support, universal Linux compatibility, or a fully verified release until those capabilities pass target-device acceptance testing.

## 3. Target customers

### Primary: technical creators

Developers, open-source maintainers, technical consultants, and independent educators who regularly produce software walkthroughs, product demos, and tutorials.

**Problem:** turning a raw screen recording into a clear tutorial takes repeated manual work across several tools.

**Value:** shorten the path from recording to a structured, editable video.

### Secondary: small software teams

Small SaaS companies, engineering teams, and support teams producing onboarding and feature walkthroughs.

**Problem:** creating and updating consistent product walkthroughs takes time.

**Value:** a repeatable tutorial-production workflow with local project ownership.

### Later: agencies and training organizations

Defer this segment until the product has reusable templates, project handoff, team workflows, and a support model.

**Initial focus:** technical creators, especially Linux users. Avoid marketing to every video creator or enterprise team at launch.

## 4. Customer value proposition

The product should sell **time saved and clarity gained**, not merely screen capture.

Core promise:

> Turn a screen recording into an editable tutorial video with less manual work.

Validate this promise by measuring time to first export, repeat exports, and whether users choose Screenstory over their current multi-tool workflow.

## 5. Business model and packaging

### Free — Local Creator

Purpose: adoption, product discovery, and community growth.

Recommended initial inclusions:

- Local project creation and management.
- Recording on explicitly supported environments.
- Manual timeline editing.
- Manual captions and zoom editing.
- MP4 export.
- BYOK AI analysis, subject to provider availability and explicit cloud-transfer consent.

Keep local storage and project ownership free. Avoid arbitrary project-count restrictions. Any future restrictions should have a clear product or support-cost rationale.

### Creator — paid individual plan

**Proposed price to test:**
- $5.99 monthly.
- $49 annually.

The paid plan should eventually offer premium capabilities such as:

- Advanced export presets and quality controls.
- Reusable tutorial, caption, and zoom templates.
- Batch export and creator productivity shortcuts.
- Advanced project organization and recovery capabilities.
- Additional workflow automation.

**Important:** these are candidate premium features, not a claim that they are all implemented today. Do not charge for a feature until it has shipped, been tested, and is clearly described in the plan comparison.

If the current build does not yet provide enough differentiated premium value, keep the product free during beta and postpone subscription launch.

### Team — deferred

Potential future price hypothesis: $12–$15 per user/month, billed annually.

Only consider after implementing and validating:
- Shared templates and brand presets.
- Team project handoff or collaboration.
- Roles and access management.
- Team billing and administration.

Do not sell this plan before those capabilities exist.

### Enterprise — deferred

Custom pricing may be considered only after enterprise-grade administration, security documentation, deployment options, support commitments, and relevant compliance requirements are addressed.

## 6. Competitor pricing and positioning

Public pricing pages reviewed on 2026-12-14. Prices are USD and may vary by region, billing cycle, taxes, promotions, or plan changes. These products are not exact feature-for-feature substitutes.

| Product | Publicly listed reference price | Competitive category |
|---|---:|---|
| Screen Studio | $9/month billed yearly; $29 monthly | Polished screen recording and tutorial videos; macOS-focused |
| Tella | $13/user/month Pro and $19/user/month Premium on annual billing | Screen recording, editing, sharing, and team features |
| Loom | $18/user/month Business; $24/user/month Business + AI | Asynchronous video communication |
| Guidde | $19/creator/month Pro and $39/creator/month Business on annual billing | AI video documentation and walkthroughs |
| Descript | $16/person/month Hobbyist and $24/person/month Creator on annual billing | AI-assisted audio/video editing |

Official pricing pages:
- Screen Studio: https://screen.studio/pricing
- Tella: https://www.tella.com/pricing
- Loom: https://www.loom.com/pricing
- Guidde: https://www.guidde.com/pricing
- Descript: https://www.descript.com/pricing

### What this means for Screenstory

- A $49/year Creator hypothesis is intentionally below these paid reference plans.
- Screen Studio is the closest reference for polished screen-recorded tutorials, but its platform focus and feature set differ.
- Loom primarily sells hosted asynchronous communication; Screenstory should not compete on hosted video messaging.
- Guidde emphasizes AI-generated documentation; Screenstory's differentiation is editable video-first production.
- Descript is a broader editor and AI media suite; Screenstory should win through a focused workflow, not feature breadth.

Do not infer willingness to pay from competitor prices alone. Validate with interviews, beta behavior, and real purchase intent.

## 7. AI and usage-cost strategy

### Phase 1 — BYOK (recommended for beta and initial launch)

- Users supply their own Gemini API key.
- Store the key securely on the user's device using the platform's secure credential storage.
- Send only the selected frames/context after explicit user consent.
- Disclose that the AI provider may charge the user directly under its own terms.
- Keep AI availability separate from the Creator subscription.
- Do not advertise unlimited hosted AI because Screenstory is not paying for those requests.

### Phase 2 — managed AI credits (only after validation)

Consider managed AI only if users demonstrate demand for a simpler, Screenstory-paid experience.

Before launch:
- Measure tokens, model, request count, retries, and provider cost per analysis.
- Calculate average and high-percentile cost per active user.
- Set transparent allowances and paid top-ups.
- Maintain a sustainable gross margin.
- Publish clear usage limits and provider/data disclosures.

Never bundle unlimited AI inference into a fixed subscription until real usage economics are understood.

## 8. Go-to-market

### Stage A — private beta

Audience:
- Linux developers and technical creators.
- Open-source communities.
- Technical educators and consultants.

Goals:
- Verify the full recording-to-export workflow on real machines.
- Identify failures in storage, editing, export, and AI consent.
- Learn which customer segment gets recurring value.
- Collect feedback and testimonials only with permission.

No paid subscription at this stage.

### Stage B — public beta

Channels:
- GitHub releases and project documentation.
- Linux Mint, Ubuntu, and relevant Linux communities.
- Developer and technical-education communities.
- Demonstration videos showing the complete workflow.

Provide clear supported-platform information and an accessible feedback route.

### Stage C — commercial launch

Launch Creator only after:
- Supported recording environments are verified.
- Projects save and reopen reliably.
- Editing and MP4 export are dependable.
- AI failures are understandable and recoverable.
- Installation and upgrade paths are tested.
- Paid features are shipped and justify the price.
- Billing, cancellation, refunds, and customer support are ready.

Start with technical creators; expand to small teams only after individual demand is proven.

## 9. Cost structure

### Initial costs
- Product development and maintenance.
- Release packaging and distribution.
- Documentation and support.
- Website/domain and basic community operations.
- Optional privacy-conscious crash reporting, with transparent disclosure and user controls.

### Costs deliberately minimized
- Hosted video storage.
- Server-side video processing.
- Cloud project databases.
- AI inference costs through BYOK.

This keeps the initial business operationally lean and consistent with local-first positioning.

## 10. Metrics

Measure product value before optimizing revenue.

### Activation
- Install-to-first-recording conversion.
- First-recording-to-first-export conversion.
- Time to first successful tutorial export.

### Engagement
- Weekly active creators.
- Tutorials exported per active creator.
- Percentage of users who create a second tutorial.
- AI analysis start/completion and failure rates.

### Reliability
- Recording success rate.
- Project save/reopen success rate.
- Export success rate.
- Crash-free sessions.
- Failure rate by supported Linux environment.

### Commercial (after paid launch)
- Free-to-paid conversion.
- Monthly and annual recurring revenue.
- Renewal and churn.
- Revenue per paying user.
- Support cost per paying user.

Do not optimize for downloads alone. Repeat exports by active creators are stronger evidence of product value.

## 11. Key risks and mitigations

| Risk | Mitigation |
|---|---|
| Linux environment fragmentation | Publish a narrow supported-platform matrix and test it |
| AI provider pricing/availability changes | BYOK first; managed credits only after cost measurement |
| Inconsistent AI output | Human review and editable drafts |
| Users prefer existing editors | Focus on the end-to-end tutorial workflow |
| Insufficient premium value | Delay paid launch until premium features ship |
| High support burden | Start with a narrow audience and supported environments |
| Privacy concerns | Local-first defaults, explicit consent, clear retention and provider disclosures |

## 12. Stage-gated roadmap

### Stage 0 — current advanced MVP / pre-beta

Focus: finish and verify the core product.

Required evidence:
- Reliable recording on supported environments.
- Reliable project storage and reopening.
- Usable preview and timeline editing.
- Reliable MP4 export.
- Tested AI consent, key handling, and failure recovery.
- Clear platform support documentation.

### Stage 1 — private beta

Focus: real users and feedback.

Suggested initial cohort: 20–30 testers, treated as a learning cohort rather than a statistical proof of market demand.

Success indicators:
- Testers complete the recording-to-export workflow.
- A meaningful subset returns to create more than one tutorial.
- Main usability and reliability issues are documented.
- The highest-value customer segment becomes clearer.

### Stage 2 — public beta

Focus: adoption, onboarding, and product reliability.

Required:
- Stable installation and upgrade path.
- Public documentation and onboarding.
- Feedback and issue-reporting process.
- Transparent privacy controls.

### Stage 3 — Creator commercial launch

Focus: first recurring revenue.

Required:
- Shipped premium features.
- Subscription and entitlement infrastructure.
- Billing, cancellation, and refund flows.
- Clear pricing and customer support.

### Stage 4 — Team expansion

Proceed only when individual creator demand is demonstrated and collaboration requirements are understood.

## 13. Decisions recommended for approval

1. Position Screenstory as a Linux-first, local-first tutorial creation app.
2. Focus initially on technical creators.
3. Keep beta free and use BYOK for AI.
4. Test Creator pricing at $5.99/month or $49/year.
5. Defer managed AI credits until usage costs are measured.
6. Defer Team and Enterprise until their capabilities exist.
7. Gate commercial launch on real-world product validation, not CI success alone.

**Strategic principle:** Build a dependable tutorial creation product first, prove that people repeatedly use it, and monetize additional value only after that proof. Do not build a complex billing or cloud platform before validating demand.
