# Excel Kitchen public menu A/B lab

**Latest decision (29 December 2026): HOLD, production unchanged.** [Observer run 52521122727](https://github.com/sinanmintas/excelkitchen-menu-ab-lab/actions/runs/52521122727) passed 28 unit tests and 6 functional cases, then stopped after 3 scored runs because actual Lighthouse benchmark max/min was 1.25846 (predeclared limit 1.25). No complete A/B medians or global improvement are claimed. The rail forced-read attribution disappeared, but a subsequent menu style read still incurred cost. Neither observer, batching nor the rejected menu candidate has been deployed by this lab. A green Actions job means a report was emitted, **not** that the release gate passed.

## Current follow-up: rail read/write batching

The batching candidate was rejected: the first paired trace still showed 31.601ms baseline versus 33.807ms candidate forced style/layout; that pair also exceeded the existing LCP regression limit. Its incomplete run was retained and no overall median benefit is claimed. Invalidation diagnostics traced body style and `atelier-motion-ready` mutations immediately before rail reads (1501 affected elements).

The separate `experiment=observer` candidate therefore changes only initial rail measurement: existing ResizeObserver first delivery handles initialization, while browsers without it retain immediate initialization. Header initialization and menu are unchanged. The actual bundle differs by one reversible replacement (+2 bytes), tested directly for LTR/RTL, observer/fallback and resizing. This is not the earlier combined header+rail candidate.

The harness no longer pauses ordinary responsive image GET requests, after an `Invalid InterceptionId` on a cancelled responsive logo request stopped the batching series. Form/fetch/XHR/beacon write channels and analytics pixels remain intercepted, response replacement is still verified, and source/interception errors still fail rather than being ignored. Both variants use this same policy.

The manual `experiment=rail` input tests a separate, bounded change in the already public app bundle. The rejected menu candidate is NOT combined with it. Only homepage card-rail geometry reads are coalesced and completed before control writes. Existing imports, header, analytics, consent, banner, wave and snow code are preserved. The app response must match its original production SHA before browser-only substitution. EN/AR arrow/keyboard/range controls are checked before measurements. The same predeclared release gates remain in force. `mode=traces` collects two diagnostic baseline traces and never qualifies a release; full rail runs also retain Chrome trace summaries for the first mobile pair. Nested observed trace durations are not treated as summed simulated TBT.

This repository contains only a read-only browser test harness and two versions of the already publicly served storefront menu JavaScript. It contains no Laravel/PHP application source, production access credentials, customer records or private business data.

The baseline source was read from `https://excelkitchen.com/js/storefront-mobile-menu.js?v=20261116`. The candidate guards the redundant initialization close of an already hidden drawer; real open/close handlers are unchanged.

## Free isolated execution

Manual `workflow_dispatch` only, on a fresh standard `windows-2025` GitHub-hosted VM. The initial Linux VM confirmed stable runs were possible, but a later allocation failed calibration; a queued macOS allocation was cancelled before measurement and the available alternate standard platform is tested without relaxing gates. Standard runners in public repositories are free: https://docs.github.com/en/actions/reference/runners/github-hosted-runners . No larger runner, artifact upload, cache storage, deployment secret or production write access is configured. The workflow has read-only repository permissions. It cannot deploy the candidate.

Lighthouse 13.4.1 and puppeteer-core 25.8.0 are locked. The VM's preinstalled official Google Chrome is used unchanged and its exact version is recorded; every navigation must use that same version. Each run launches a fresh browser with cold storage/cache. Mobile and desktop use Lighthouse's respective default configurations. Both variants explicitly use the browser media preference `prefers-reduced-motion: no-preference`, so the banner/wave remain enabled during measurement regardless of the VM's accessibility defaults. A separate reduced-motion functional case verifies the preference is still respected. Native Chrome sandbox and TLS verification remain enabled.

## Controls

Both variants fetch the same real production URL. Only this isolated browser's decoded menu response is substituted; the real response must match the verified baseline SHA256 first. Baseline/candidate receive identical response handling. Production files remain untouched. All non-GET requests and known analytics collection URLs are blocked; tests do not submit RFQs, customer messages or orders. GTM/GA4 SDKs, consent implementation, RATIONAL banner and hand wave remain present.

SDK assertions distinguish the primary GTM container load from Google's auxiliary `is_td=1` script URLs (observed returning empty HTTP 204). Auxiliary URLs are recorded separately, not disabled or removed. Two actual primary script loads still fail the duplicate-load check; dedicated regression tests cover this distinction. No production Google tag behavior is changed.

Five benchmark samples gate the cycle before Lighthouse: CV <= 10%, max/min <= 1.25. EN/AR/mobile/desktop menu, banner, tracking-script count, dismissal and RFQ-access regressions must pass. Then five complete baseline/candidate pairs are measured per device (20 runs total), alternating AB/BA order by pair on the same VM. Actual per-run Lighthouse benchmark plus before/after benchmark and machine load are recorded; instability stops the cycle without retries or cherry-picking. Only an unscored document navigation that fails with a specifically identified transient transport error can be retried once on the same VM. Security errors, HTTP blocks, unknown failures, scored regressions and benchmark failures are never retried or bypassed.

Release eligibility requires complete valid pairs, verified substitutions, no increase in median LCP or TBT on either device, no paired LCP increase above 5%, CLS median delta <= .005 and absolute CLS <= .1. At least one device must show lower TBT in ALL five pairs, with median reduction >= 5% and >= 10ms. Benchmark pair ratio must stay <=1.20. These thresholds are defined before results. A small structural change alone is not declared an overall speed gain.

Results are emitted in workflow logs and job summary; no billable artifacts or cache are uploaded. They are laboratory comparisons, not Google PSI scores or CrUX field measurements. Production release, if eligible, is a separate authenticated operation with a verified backup and rollback.
