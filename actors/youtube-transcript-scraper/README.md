# YouTube Video Transcript, Timestamped Subtitles & Metadata API (`$0.35 / 1,000` videos)

Extract **clean LLM/RAG transcripts, millisecond-accurate timestamped subtitle segments, word/token counts, available languages, views, duration, keywords, and channel metadata** from any batch of YouTube videos, Shorts, or `youtu.be` URLs at **`$0.35 / 1,000` videos** (`$0.00035 / video` — `30%–93%` cheaper than `$0.50–$5.00/1k` transcript scrapers, zero residential proxy costs required).

## Built for AI Agents, RAG Pipelines, Content Repurposing, n8n, Make & Clay

1. **Both Clean RAG Text & Timestamped Segments Included:** Returns `transcriptText` (ready to drop straight into Claude, GPT, or Gemini context windows with `wordCount` + `estimatedTokens`) AND `segments` (`[{ startSec, durationSec, text }]`) for clip cutting and citation timestamps.
2. **Multi-Language Preference + Auto-Fallback:** Prefers manual creator subtitles in your requested `lang` (`en`, `es`, `de`, `fr`, `pt`, `ja`, etc.), falls back to YouTube ASR auto-captions, and lists all `availableLanguages`.
3. **Full Video & Creator Telemetry in One Call:** Includes `title`, `channelName`, `channelId`, `lengthSeconds`, `viewCount`, `keywords`, and `shortDescription` — no separate YouTube Data API key needed.

## Example Input

```json
{
  "videos": [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  ],
  "lang": "en"
}
```

## Direct MCP & REST API Access

Also available directly via Streamable HTTP MCP (`https://brassperch.com/mcp/world`, tool `youtube_transcript_intel`) and REST (`GET https://brassperch.com/api/x402/youtube-transcript?videoId=dQw4w9WgXcQ`).
