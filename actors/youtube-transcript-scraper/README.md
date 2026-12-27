# YouTube Transcript, Timestamped Subtitles & Video Metadata Scraper (`$0.35/1k`)

Extract **full timestamped YouTube transcripts, clean RAG-ready text, word & token counts, available subtitle tracks, view counts, duration, keywords, and channel metadata** at **`$0.35 / 1,000 videos`** (`$0.00035` per video — zero residential proxies required, `$0.00` billed on videos without captions).

## Key Capabilities
- **Complete Timed Subtitle Track (`segments` + `transcriptText`):** Returns both clean concatenated text for LLM/RAG ingestion and full `startSec` / `durationSec` timestamped segments (`up to 10,000 segments per video`, covering multi-hour podcasts & lectures with explicit `segmentsTruncated` status).
- **Zero Charge on Captionless Videos:** Only bills `transcript_extracted` when `wordCount > 0` and strictly honors Apify maximum run-cost budgets per video.
- **Universal URL & ID Parsing:** Accepts standard `youtube.com/watch?v=...` URLs, `youtu.be/...` shortlinks, `/shorts/...`, `/live/...`, or raw 11-character `videoId` strings (up to `1,000` videos per run with `8x` concurrency on `128 MB` RAM).

## Example Input

```json
{
  "videos": [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "dQw4w9WgXcQ"
  ],
  "lang": "en"
}
```
