# DXT360 API (v1)

Read your campaign data from your own systems. Ten endpoints, JSON over HTTPS, read-only.

- **Base address:** the address of your DXT360 app, for example `http://localhost:5360` for this prototype.
- **Key:** create one under Setup → MCP (the API uses the same keys). A key can be limited to some campaigns. It is shown once.
- **Limits:** no quota on the number of calls. `messages` returns at most 50 messages per call; page with `cursor`.
  The server's general burst protection (600 requests a minute per address) still applies.

## Authentication

Send the key on every call:

```bash
curl -H "Authorization: Bearer dxt_YOUR_KEY" "http://localhost:5360/api/v1/summary?range=7d"
```

A missing or revoked key answers `401`. Asking for a campaign the key cannot read answers `403`.

## Parameters every endpoint accepts

| Parameter | Values | Default |
|---|---|---|
| `range` | `today`, `7d`, `30d`, `60d`, `90d` | `7d` |
| `campaigns` | campaign ids, comma-separated | all the key can read |
| `channel` | 1 X, 2 Facebook, 3 Online Media, 4 Forum, 5 Blogs, 6 Instagram, 7 YouTube, 8 Printed Media, 9 Radio, 10 TV, 11 TikTok | all |
| `sentiment` | `positive`, `neutral`, `negative` | all |
| `q`, `scope` | keywords (OR; `"quotes"` for a phrase); scope `all`, `mentions` or `authors` | none |

Every answer has the shape `{ "data": …, "meta": { "range", "from", "to", "timeZone", "campaigns", "complete" } }`.
`complete: false` means the period is still being loaded, so figures may still grow.

## Endpoints

| # | Endpoint | Returns |
|---|---|---|
| 1 | `GET /api/v1/campaigns` | Campaigns the key can read, with `role`: `own`, `competitor` or `null` |
| 2 | `GET /api/v1/messages` | Messages, newest first. `limit` 1–50 (default 25), `cursor`, `fullText=true` for whole articles |
| 3 | `GET /api/v1/summary` | Messages, authors, engagement, sentiment counts, net sentiment |
| 4 | `GET /api/v1/summary-per-day` | The same per day of the period |
| 5 | `GET /api/v1/sentiment` | Sentiment and net sentiment for each campaign |
| 6 | `GET /api/v1/channels` | Messages, engagement and share per channel |
| 7 | `GET /api/v1/share-of-voice` | Each campaign's share of all campaign matches |
| 8 | `GET /api/v1/word-cloud` | Most frequent words; `type=hashtags` for hashtags; `limit` up to 200 |
| 9 | `GET /api/v1/top-influencers` | Authors by `by=reach` (default) or `by=engagement`; `limit` up to 50 |
| 10 | `GET /api/v1/top-users` | Most active authors by number of messages; `limit` up to 50 |

### Paging through messages

```bash
curl -H "Authorization: Bearer $KEY" "$BASE/api/v1/messages?range=7d&limit=50"
# → meta.nextCursor: "1795678090_3f31…"
curl -H "Authorization: Bearer $KEY" "$BASE/api/v1/messages?range=7d&limit=50&cursor=1795678090_3f31…"
```

`meta.nextCursor` is `null` on the last page. The cursor is the last message's time and id, so messages that arrive
while you page never shift or repeat a page.

## Definitions

- **Net sentiment** = (positive − negative) ÷ messages × 100.
- **Share of voice** counts a message once for each campaign it matches, so shares add to 100% of campaign matches,
  not of distinct messages.
- **Word cloud** is counted on the newest 5,000 messages of the selection (title plus the first 600 characters of
  text); `meta.basedOn` says how many were read.
- **Reach** for an author is the highest potential reach DXT360 reports on that author's messages.
- Message `text` is a 600-character preview unless `fullText=true`; `textLength` is the full length.
- Times are ISO 8601 in UTC; days in `summary-per-day` follow the app's time zone (`meta.timeZone`).
