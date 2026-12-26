# B2B Website Contact, Email, DNS Tech-Stack & Markdown Scraper (`$0.50 / 1,000` domains)

Turn any list of company domains or URLs into **sales-ready B2B enrichment records** in one pass — **verified emails (including Cloudflare `data-cfemail` XOR decoding), phone numbers, social profiles, `1.1.1.1` DNS-over-HTTPS `MX`/`SPF`/`DMARC` deliverability, `35+` DNS `TXT`-verified paid SaaS contracts, detected ATS career boards, and clean LLM Markdown** for cold-email personalization.

Priced at **`$0.50 / 1,000` domains** (`$0.0005` per company — `50%–75%` cheaper than legacy contact scrapers) — built as a fast, zero-proxy drop-in enrichment block for **Clay, n8n, Make, Zapier, and AI SDR agents**.

## What Makes This Superior to Basic Contact Scrapers

1. **Multi-Page Smart Crawl (`/`, `/contact`, `/about`, `/privacy` / `/impressum`):** Automatically discovers and crawls legal/GDPR privacy & contact pages where real corporate emails (`privacy@`, `hello@`, `sales@`, `founders@`) live even when hidden from the homepage.
2. **Cloudflare `data-cfemail` Hex Decoder:** Decodes XOR-obfuscated `[email protected]` addresses that naive regex scrapers miss completely.
3. **DNS `TXT` Paid Enterprise SaaS Fingerprinting (`35+` Vendors):** Reads public DNS `TXT` domain-verification records via `1.1.1.1` DoH to prove **active paid enterprise contracts** invisible to HTML/Wappalyzer scrapers:
   - `OpenAI Enterprise`, `Anthropic Claude Enterprise`, `Stripe`, `Atlassian`, `HubSpot`, `Salesforce`, `Klaviyo`, `Notion`, `Slack`, `Linear`, `Figma`, `Okta`, `1Password`, `DocuSign`, `Zendesk`, `Intercom`, `Zoom`, `SendGrid`, `Postmark`, `Customer.io`, `Marketo`, `Google Workspace`, `Microsoft 365`.
4. **Live `MX` + `SPF` + `DMARC` Deliverability Check:** Classifies mail provider and verifies live `MX` servers before you burn sender reputation.
5. **Clean GFM Markdown Preview Included:** Every domain record still includes clean boilerplate-stripped Markdown (`markdown`, `title`, `description`) so your LLM agent can write hyper-specific 1-to-1 icebreakers in the same step.

## Example Input

```json
{
  "domains": ["linear.app", "posthog.com", "supabase.com", "elevenlabs.io"]
}
```
