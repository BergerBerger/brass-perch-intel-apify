# Shopify App Detector — Daily Theme Script Changes

Check the Shopify storefronts you manage or audit for visible **Klaviyo, Gorgias, Recharge, and analytics script markers** in public HTML, alongside a 50-product sampled `/products.json` price check (`$1.90 / 1,000` storefront checks; `$0` for the labeled synthetic demo fixture and `$0` for failed/blocked checks).

### Modes
1. **`mode: "demo"` (`$0` Synthetic Acceptance Fixture)**: Emits a clearly labeled 2-row synthetic example demonstrating a confirmed missing `static.klaviyo.com` script marker vs. a consent-blocked `unknown` check that avoids false alarms.
2. **`mode: "profile"`**: Checks 1–100 customer-authorized domains (`domains: ["..."]`) for visible script hosts and sampled feed prices (up to 50 sampled items, first-variant pricing).
3. **`mode: "search"`**: Filters the pre-indexed 77-store detector reference set by visible app marker (`installedApp: "Klaviyo"`).

*Scope note:* Visible HTML markers indicate script tag exposure on public pages and do not certify client-side firing, tracking health, or backend app uninstalls. No personal contact scraping is performed.
