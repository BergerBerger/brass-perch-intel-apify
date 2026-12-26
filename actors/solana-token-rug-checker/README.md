# Apple App Store & Shopify App `1–2★` Churn Reviews Lead Scraper (`$0.15 / 1,000` reviews)

Two high-ROI voice-of-customer & competitor-poaching workflows in one ultra-fast, zero-proxy Actor at **`$0.15 / 1,000` reviews** (`70%` cheaper than legacy `$0.50/1k` review scrapers):

1. **Multi-Country Apple iOS App Store Reviews (`platform: "ios"`):**
   - Search by app name (`"ChatGPT"`, `"Slack"`, `"Shopify"`, `"Duolingo"`) or numeric `appId` across up to 5 ISO countries in parallel (`us,gb,ca,au,de`).
   - Returns structured JSON reviews (`rating`, `title`, `reviewText`, `version`, `author`, `country`, `updatedAt`) plus app-level `averageUserRating` & `userRatingCount`.
   - Tags every review with automated churn signals (`pricing_complaint`, `bug_or_reliability`, `support_failure`, `active_churn_intent`).

2. **Shopify App Store `1–2★` Competitor Churn -> Verified Store Lead Resolver (`platform: "shopify_app"`):**
   - Point at any competitor's Shopify App slug (`"klaviyo-email-marketing"`, `"gorgias"`, `"yotpo-social-reviews"`, `"recharge-subscriptions"`).
   - Scrapes recent `1★` and `2★` merchant reviews (including how many years the store used the app and why they're angry), then **automatically resolves the merchant's store name into their live Shopify domain, verified B2B contact emails, catalog SKU count, median price, and installed app stack** so your sales team can reach out the same day they churn.

## Example Input (Multi-Country iOS Reviews)

```json
{
  "platform": "ios",
  "appQuery": "ChatGPT",
  "countries": "us,gb,ca",
  "maxRating": 5,
  "limit": 25
}
```

## Example Input (Shopify Competitor Churn Poaching)

```json
{
  "platform": "shopify_app",
  "appSlug": "klaviyo-email-marketing",
  "maxRating": 2,
  "resolveLeads": true,
  "limit": 15
}
```
