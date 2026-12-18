# DXT360 AI — local prototype

DXT360 analytics in the DXT360 AI design language, running on your machine against the live
**DXT360 data API**, with **OpenRouter** for the AI features. Built from the canvas samples
(Home, My Data, Excluded accounts, Noise, Key Influencers, Agent, Reports, Exports, Setup).

## Quick start

```bash
npm install          # three browser packages: preact, htm and d3-cloud (no build step)
npm run setup        # asks for your keys in the terminal, checks them, stores them in the Keychain
npm start            # http://127.0.0.1:5360
```

No keys yet? `npm run dev:mock` runs the whole app against a local mock with synthetic data and canned AI replies.

## What `npm run setup` asks for

| Value | Where it comes from |
|---|---|
| `DXT360_USERNAME`, `DXT360_PASSWORD` | Same as the production app. Copy them from Render › the production web service (srv-d76v1mdm5p6s73a68er0) › Environment |
| `DXT360_API_KEY` | Same as the production app (it is the `X-Apig-AppCode` header), from the same Render page |
| OpenRouter API key | openrouter.ai/keys — set a spending limit on the key |
| `YOUTUBE_API_KEY`, `TIKHUB_API_KEY`, `APIFY_API_KEY` (optional) | Live figures and comments for YouTube (free quota), TikTok and Instagram, Facebook. The production app uses the same names |
| Model | Claude Opus 5.5 (default), Sonnet 5.5 or Haiku 5.5, via OpenRouter |

Secret input is hidden as you type. The script signs in to DXT360, lists your campaigns and reads one page of
mentions, checks the OpenRouter key, and only then saves. `npm run setup -- --check` re-tests what is stored;
`npm run setup -- --reset` removes it.

## Security model

- **Keys stay on the server.** The browser only talks to this app; DXT360 and OpenRouter are called server-side.
  Keys are never returned by any endpoint (Setup → Connection gets a redacted form only), never logged (log lines pass through a redactor), never put in URLs.
- **Storage:** macOS Keychain locally (written via `security` on stdin, so values don't show in the process list).
  On other systems, `.env.local` with mode 600 (the server refuses to read it if others can). Hosted: environment variables with the same names as the production app (`DXT360_USERNAME`, `DXT360_PASSWORD`, `DXT360_API_KEY`), so a Render service can reuse the production app's values.
- **Local only by default:** binds to `127.0.0.1`. Binding to another address refuses to start without
  `APP_ACCESS_TOKEN`, and only answers to `ALLOWED_HOSTS`.
- **Browser hardening:** strict CSP (no inline script except the import map, by hash; no `unsafe-inline`/`eval`),
  `frame-ancestors 'none'`, `nosniff`, `no-referrer`, COOP/CORP. Host-header check against DNS rebinding.
  Writes require a same-origin `Origin` (CSRF) and JSON bodies ≤ 64 KB. Rate limits: 600 req/min, 20 AI req/min per client.
- **Untrusted content:** mention text is fenced as data in AI prompts and the model is told not to follow instructions in it.
  AI output and mention text are rendered as text nodes, never as HTML. Only `http(s)` links are rendered.
  CSV cells starting with `= + - @` are prefixed so spreadsheets don't execute them.
- **Supply chain:** zero server dependencies (Node built-ins only, including `node:sqlite`); three pinned frontend packages served from `node_modules` through a fixed list of files (preact and htm for the app; d3-cloud, loaded only when a word cloud is drawn).
- `npm run audit:secrets` scans tracked files for anything credential-shaped before you commit.

## Architecture

```
browser ──► node:http server (src/server)
              ├─ routes.mjs      validation, API endpoints, CSV streaming, SSE chat
              ├─ dxt360.mjs      login (token cached ~110 min, single-flight), /campaign, /latest paging, retries, 429 handling
              ├─ normalize.mjs   raw DXT360 fields → one lean mention shape (per-channel mappings from the production app)
              ├─ analytics.mjs   overview, trend (per hour today / per day), influencers — pure functions
              ├─ openrouter.mjs  chat completions + streaming, prompt context builder
              ├─ sync.mjs        incremental DXT360 sync: newest page each minute, back-fill to the period start
              ├─ cache.mjs       TTL cache with single-flight (campaign list, parsed periods, AI summaries)
              └─ store.mjs       SQLite: synced mentions, excluded accounts, noise (30-day window), followed posts and comments, export and report history
```

Mention storage is split for speed and memory: each row holds a compact record (all fields, text cut to a
600-character preview) plus the full text and the compressed raw API item. The compact records live in an
in-memory index sorted by time (about 2 KB per mention) that sync updates in place, so a period is a slice, not a
database read. Full text is read only for keyword search (in SQLite, see *Text search index* below), exports and an opened post
(`GET /api/mentions/:id`). When the mapping changes (`NORM_VERSION`), stored mentions are re-mapped locally from
their raw items; only rows stored before raw items were kept need the period re-read from DXT360. Short AI tasks
(peak paragraphs, the dashboard builder) use `OPENROUTER_FAST_MODEL` (default Haiku 5.5).

**Quick answers.** The Home summary, the Key Influencers read-out, peak paragraphs and the dashboard builder ask
the model to answer without reasoning first, because that hidden reasoning was most of the wait. Measured on the
Home summary prompt (about 18,200 tokens in, one run each, 14 Dec 2026): Sonnet 5.5 13.9 s → 4.1 s (1,716 → 446
output tokens, $0.054 → $0.041), Haiku 5.5 10.8 s → 3.0 s (2,369 → 468 output tokens). Models differ in how
reasoning is turned down (Sonnet 5.5 refuses "off" but accepts effort "low"; on Haiku 5.5 and Gemma 4 31B "low"
still reasons, or starts to, so they need "off"), so the client tries off, then low, then nothing, and remembers
what each model accepted. Reports, agent answers, tagging, video and translation are unchanged.
`AI_QUICK_ANSWERS=0` turns it off.

**Work done side by side.** Two places run AI calls three at a time instead of one after another:

- *Peak and dip paragraphs.* Once a chart has drawn and its period is fully loaded, the paragraphs for its marked
  points are asked for in the background, so a hover shows the AI paragraph at once. A paragraph already saved
  comes back free; a new one is a short call on the fast model (about $0.0006 measured). To leave room in the AI
  rate limit (`AI_RATE_PER_MIN`, default 20) for what the user asks for, at most 6 points per chart and 10
  requests a minute are pre-written; the rest are written on first hover as before. It waits while the tab is
  hidden and carries on when it is shown again, pauses a minute on a rate limit and then carries on, stops when
  the allowance is used up, and does not run in the builder or in edit mode. A point in the current hour or day
  is not pre-written, because its numbers are still moving; it is written on hover. A saved paragraph belongs
  to the post counts it quotes: when posts are added to or removed from the point, it is written afresh.
  `AI_PREWRITE_PEAKS=0` turns it off.
- *Video news, "Summarise all".* Three videos are worked on together; each worker takes the next video as soon
  as it is free. Stop, a used-up allowance or a rate limit ends all three.

**Dashboard templates.** Before anything is built, the New dashboard page shows six recommended dashboards
(`GET /api/dashboard-templates`), three to a row, each a card with sample charts, a name and a one-line
description: brand vs competitors, crisis watch, campaign or launch tracker, news media coverage, social media
listening and key voices. They are ordinary dashboard specs built from the widget catalog and fitted to the
account: names in the text come from its campaigns, and when there is no own brand with competitors a sentiment
health check takes the comparison's place. Clicking a card opens it filled with real data, ready to rename,
edit and save; "All templates" goes back. No AI call is made. The sample charts on the cards are drawings of
the chart type, not figures. The panel beside them, "Build my own", is the AI builder (describe it, or be
guided by questions).

Data flow: the server keeps **one combined stream of all your campaigns' mentions** in a local SQLite table
(`src/server/sync.mjs`). The first time a period is opened it pages DXT360 back to the start of that period in the
background (the page shows progress); after that it only fetches the newest page about once a minute and stops at
the first mention it already has. Views read from the local table, so they load in milliseconds and the counts are
exact. Campaign filtering is local, using the campaign ids DXT360 puts on each mention.

What the live API does (probed 26 Nov 2026), and why the sync works this way:
- `/latest` returns at most 100 mentions per page, newest first, with a cursor token for the next page.
- `start_ts` is ignored, so periods are handled by paging until mentions are older than the period start.
- Each mention carries `campaign_id_ls`; one mention can match several campaigns.
- A new login does not invalidate earlier tokens, so this app and the production app can share the DXT360 login.
- Today's volume across the 9 campaigns was about 1,300 mentions (13 pages, ~18 s for the first load).
  Thirty days is roughly 400 pages; the first load of a long period takes minutes, then stays fast.

## Brand roles, AI usage and custom dashboards

- **Brand roles.** One campaign is your brand (★) and others are competitors ("VS"); the rest are topics. Defaults
  come from `BRAND_OWN` (BYD) and `BRAND_COMPETITORS` (AION Y, Chery, Wuling, Xpeng) by campaign name; change them
  under Setup → Campaigns. Roles tag campaigns everywhere, order them (yours first), and tell the AI whose side to write from.
- **AI usage.** Every AI generation a user starts (Home summary, Key Influencers read-out, agent answers, reports,
  dashboard builds) is logged with OpenRouter's reported tokens and cost (`usage: { include: true }`). The header
  gauge counts down from an allowance (`AI_BUDGET_USD`, default $10; editable in the gauge). At $0, AI actions return
  402 until the allowance is raised or the count restarted. A cancelled chat answer is still counted, estimated from
  its length and the model's list price, and marked "≈". Cached summaries cost nothing.
- **Custom dashboards** (`src/server/dashboards.mjs`, `public/views/dashboards.mjs`). Dashboards → New dashboard:
  *Describe it* builds from one prompt; *Guide me* has the agent ask for the objective and background (at most three
  questions) before building. The AI may only choose from a fixed widget catalog (headline numbers, share of voice,
  sentiment by campaign, trend, channel mix, peak hours, top sources, top posts, topic tracker), and its JSON is
  validated before use. Widgets are computed on the server from the stored mentions; audience demographics and
  spokesperson quotes are not in the DXT360 API, so no widget claims them.

## Comparison view, public API, AI connector and webhooks

- **Comparison view** (Dashboards → Comparison, `src/server/compare.mjs`). Campaigns side by side on Overall, Voice,
  Engagement, Sentiment and Channel, with this period drawn over the same stretch of the previous period.
- **Public API** (`src/server/publicapi.mjs`, guide: `docs/API.md`). Ten read-only endpoints under `/api/v1`,
  authenticated with an API key created in Setup (stored hashed, shown once, optionally limited to some campaigns).
  At most 50 messages per call, cursor paging, no call quota.
- **AI connector** (Setup → MCP, guide: `docs/AI-CONNECTOR.md`). `POST /api/mcp` speaks the Model Context Protocol with the same
  key, so an AI tool can list campaigns, summarise, search messages, compare and rank authors. Read-only.
- **Webhooks** (Setup → Webhooks, `src/server/webhooks.mjs`, guide and training notes: `docs/WEBHOOKS.md`). Signed pushes for new
  mentions, negative mentions and volume spikes; retried twice; https only, private addresses refused.

## Thai AI model, agent accuracy and plan quota

- **Per-language AI model.** Summaries and agent Q&A use `OPENROUTER_LANG_MODELS` (default
  `TH=google/gemma-4-31b-it`): Thai runs on Gemma 4 31B, other languages on the main model. Add more as
  `TH=…,ID=…`. Measured on live data: about $0.0016 per Thai summary and $0.0011–0.0015 per Thai answer.
- **Agent accuracy.** The agent reads period statistics plus a sample of posts. It now also gets sentiment counts
  for every campaign and, when a question names a campaign or a sentiment, the 25 matching posts with the true
  number that match (`questionFocus`), and it is told never to answer "none" from the sample alone.
- **Plan quota** (Setup → Plan and quota). Messages held and active campaigns count against limits
  (`QUOTA_MESSAGES` 500,000 and `QUOTA_CAMPAIGNS` 50 by default; editable in Setup). Comments read from
  the platforms count as messages too, for as long as their post does (replies DXT360 collected are posts already, so
  they count once); when the quota is full no more are read. A message counts while it is shown: marking it as noise, excluding its account or removing its campaign returns quota at once. Removing a campaign is
  local (DXT360 is not changed): it is hidden everywhere and no longer collected, and restoring it re-reads only
  what was skipped meanwhile. At 100% of the message quota the sync stops collecting until space is freed.
- **Noise is permanent after 30 days.** A post marked as noise can be restored for 30 days; after that it stays
  out (a small tombstone keeps it out of the data and the quota) instead of reappearing.

## AI tagging: named entities and objects in images

- **What it does** (`src/server/tagger.mjs`, Dashboards → Entities). A background pipeline reads each post and
  stores the named entities it finds in nine groups (Event, Group, Location, Organization, Person, Product, Work of
  art, Money, Misc), and looks at each post's first picture to list what is visible in it. Both run on
  `TAG_MODEL` (default `google/gemma-4-31b-it`).
- **Entities page.** Treemap or table; sized by messages or engagement; shown by count or by sentiment; one tab
  per group. Below it, a word cloud of objects in images. Figures cover the posts tagged so far and the page says
  how many that is. Sentiment is the post's sentiment, not a judgement about the entity. The word cloud is drawn
  in `public/views/wordcloud.mjs`: d3-cloud places the words without overlap and a square-root scale sets
  their size; if the library cannot load, the same words show as a plain list.
- **Queue.** Newest posts first. Entities go eight posts per request, five requests at a time; pictures one per
  request, twelve at a time, and a picture shared by several posts is analysed once (`image_tags`). New posts are
  tagged as the sync brings them in. Results live in the `tags` table, so nothing is tagged twice.
- **Cost.** Every tagging request (entities, pictures, own tags, sorting accounts) is charged to the AI credits in
  the header, under its own line in the usage log, and tagging pauses when they are used up. It covers a window
  (`TAG_WINDOW`, default today) and can be switched off (`TAG_ENABLED=0`); both are in Setup → AI tagging.
- **Safety.** Post text and pictures are untrusted: prompts fence them as data, and the answer is validated
  before it is stored (known groups only, at most 12 entities per post and 8 objects per picture, bounded
  lengths, no markup). A picture the model cannot read is marked done with no labels; any other failure stops the
  run, which retries after 30 seconds.
- **Not done here.** The same thing written in two languages or spellings ("Europe" and "Eropa") counts as two
  entities. Only the first picture of a post is analysed, and videos are not.
- `node scripts/qc-tags.mjs [--samples]` re-counts the page's figures from the database and checks that entity
  names appear in their posts.

## Video: what is said, video news, and the Lemon8 source

- **What is said in a video** (`src/server/video.mjs`). In a post's detail panel, "Analyse Video" runs two
  saved steps: a speech-capable model (`SPEECH_MODEL`) writes down what is said with times, then a text model
  (`VIDEO_SUMMARY_MODEL`, default Gemma 4 31B) writes the summary, key points, tone and what is said about each
  monitored campaign. On demand only, counted against the AI allowance; a saved result costs nothing to reopen,
  and another interface language pays for a new summary only.
- **Which videos.** YouTube (the model reads the link itself; nothing is downloaded here) and X video files
  (fetched from X's video host only, at most `VIDEO_MAX_FILE_MB`, default 18 MB, and passed on). TikTok, Instagram
  and Facebook give no video file, so the panel says the analysis is not available for them.
- **Cost, measured on live data:** about a quarter of a cent per minute of video for the transcript, plus about
  $0.0002 for the summary. Video lengths are not in the DXT360 data, so the cost of a video is known only after it
  is read. A video longer than about an hour may be cut off or refused.
- **Video news** (`src/server/videonews.mjs`, Dashboards → Video news). Video news → programmes (`/setup#video-news`) holds a
  list of up to 60 YouTube news programmes, picked from the channels in the data. Their videos that match the
  campaigns are listed once each with their summary, and a briefing can be written from the summaries (saved and
  reused for the same set of videos). Videos are summarised when asked, or automatically for today's new videos
  when that is switched on; automatic summaries are charged to the AI credits too, pause when they are used up,
  and are off by default (`VIDEO_AUTO=1` to start on).
- **Safety.** Everything said or shown in a video is untrusted: prompts fence it as data, and answers are
  validated before they are stored (campaign mentions must name a monitored campaign, times must exist in the
  transcript, markup is removed). A video that cannot be read is remembered so the automatic queue does not retry it.
- **Lemon8 source** (`src/server/lemon8.mjs`, `/setup#lemon8`; off until switched on, `LEMON8_ENABLED=1`).
  Lemon8 has no public API, so this reads its public hashtag (`/topic/<keyword>`) and keyword
  (`/discover/<keyword>`) pages for each campaign's keywords, then the pages of the posts it has not seen, and
  stores them as channel "Lemon8" with likes, comments, saves, reads and pictures. Sentiment comes from the
  tagging model when tagging has budget; otherwise the post is left unscored.
  - It is deliberately small and slow: at most 12 keyword pages and 15 posts per run, six seconds apart, every
    six hours (`LEMON8_INTERVAL_MIN`), rotating through the campaigns. Lemon8 answers "slow down" (HTTP 429)
    after a few dozen quick requests; on any refusal, or a page it does not recognise, the run stops, keeps what
    it read, and waits 45 minutes. It never tries to get round a block.
  - **Limits.** The public pages show posts Lemon8 relates to a keyword, not every new post: on 27 Nov 2026 a
    keyword page for "byd" listed 41 posts with none from the last 30 days, and the hashtag page listed 18 with 6.
    So this is a sample that leans to older posts, most of which fall outside the Today and 7-day views, not full
    coverage. Posts older than 95 days are skipped. Full, timely coverage needs a licensed data provider.
    robots.txt allowed these paths on that date; check Lemon8's terms before using this for a client.
- **Download video** (`src/server/videodl.mjs`, in the same block of a post's detail panel). For a post with a video on
  TikTok, Instagram, Facebook or X (not YouTube; see below): the app first reads from the platform what would be saved (title,
  length, quality, size when the platform gives it, file name) and shows it in a confirmation that also says the
  platform's terms may not allow downloading; **Download** then sends the file through the server as a normal
  browser download (nothing is kept on the server).
  - Uses [yt-dlp](https://github.com/yt-dlp/yt-dlp), the standalone build in `bin/yt-dlp` (not in git) or
    `YTDLP_PATH`. Locally: download `yt-dlp_macos` from the latest release into `bin/yt-dlp`, check it against the
    release's `SHA2-256SUMS` and `chmod +x` it. On Render the build command does the same with `yt-dlp_linux`.
  - One file, no merging (no ffmpeg): mp4 at up to 1080 lines where the platform offers it whole.
  - Only the video of a stored post on those four platforms' hosts, never an address from the browser; yt-dlp runs
    without a shell, ignores config files, stops at `VIDEO_DOWNLOAD_MAX_MB` (default 500) or after 15 minutes, and
    at most two downloads run at once. Downloading without the confirmation is refused.
  - Tested 18 Dec 2026 on one recent post per platform: each saved a valid mp4 (TikTok 5.5 MB, Instagram 39 MB,
    Facebook 3.5 MB, X 3.1 MB), locally and on Render. A removed video, or one the platform shows only to signed-in
    users, gives a plain message instead.
  - **No YouTube** (removed 18 Dec 2026): YouTube refused the Render server ("Sign in to confirm you're not a bot":
    it blocks many data-centre addresses), so YouTube posts have no Download button and the server refuses their
    videos. Bringing it back would need YouTube sign-in cookies or a residential proxy.
- `node scripts/qc-video.mjs [--samples]` checks transcripts, summaries, the Video news page, costs and the
  Lemon8 posts against the database.

## Posts: time, language tag and translation

- **Time.** Wherever a post is drawn, its publish time reads "27 minutes ago", "19 hours ago", "2 weeks ago" (whole
  units, rounded down). The exact date and time is the tooltip; the detail panel writes both. Chart axes, sync
  notes, log tables and printed or exported reports keep their dates.
  Dates written in digits are day first (11-12-2026). AI summaries on screen write numbers as 2.345 and 44,8%
  (`summaryText` in `public/text.mjs`); everywhere else they stay 2,345 and 44.8%.
- **Language tag.** The code DXT360 sends with each post (`lang_code_s`), shown as ID, EN, TH… with the name as the
  tooltip. It is DXT360's own label and can be wrong. Codes that mean "no language" show no tag. Lemon8 posts carry
  the edition they were read from, so only single-language editions become a tag.
- **Translation.** The detail panel in My Data has a "Translate to" box: English, Bahasa Indonesia, Bahasa Melayu or
  Thai. It runs on request only, on `TRANSLATE_MODEL` (default `google/gemma-4-31b-it`), and counts against the AI
  allowance. Measured on live posts: $0.00006 for a one-line post, $0.0001 for a 380-character Thai post, $0.0007
  for a 5,900-character article (17 seconds). The result is saved by post, language and the post's own words, so
  opening it again is free. Posts longer than 12,000 characters are translated up to that point and marked partial.
  The post is sent as text to translate, never as instructions, and the result is shown as plain text.
  Every call is counted against the AI allowance as soon as it returns, also when the reply cannot be used.
  Two requests for the same post and language at the same moment share one call.
  Routes: `GET /api/translate/:id?lang=`, `POST /api/ai/translate/:id`. Code: `src/server/translate.mjs`,
  `public/views/translate.mjs`.

## My Data actions: noise, engagement, comments, follow

Every action works on one post (three-dot menu, detail panel) or on a selection, in both the list and the gallery.
An action on a selection asks first: a dialog says what will happen and to how many posts.

- **Mark Noise** replaces Delete: same mechanism (hidden everywhere, quota returned, restorable for 30 days, then
  gone). The API paths and table keep their old names (`/api/deleted`).
- **Exclude accounts** for a selection lists each account once; undo re-includes exactly the accounts it added.
- **Update engagements** (`src/server/engage.mjs`). The sync stores a post's figures as first listed. DXT360 goes on
  updating them for a while, so the post is read again at its own place in DXT360's list (`cursorAt`/`seek` in
  `dxt360.mjs`; an answer that starts elsewhere is refused). Measured 17 Dec 2026, time from collection to DXT360's
  last update, median: Facebook 15 minutes, X 1.5 hours, Instagram about a day, TikTok about 1.5 days, YouTube
  none. Where a live key is set, the platform's own figures are used and stand until DXT360 has newer ones.
  Engagement is always likes + comments + shares.
- **Retrieve comments** (`src/server/comments.mjs`). Two sources: replies, quotes and comments DXT360 collected as
  posts of their own (`post_links`), and, with a key, the platform itself: YouTube up to 100, TikTok 100, Instagram
  60, Facebook 50 per post, top level only. X has no live lookup. The panel shows how many the post reports and how
  many are held, so a partial set is visible as such.
- **Follow post** (social posts only). One update at once, then one a day for 3 days at the same time of day
  (4 in all). The app must be running: a day missed while it was off is not made up, the next update is done when it
  is back. A failed update is tried again after 30 minutes. At most 300 posts at a time.
- **Cost.** DXT360 reads are free. Live lookups have their own spend cap (`COMMENT_BUDGET_USD`, default $2; Setup →
  Live lookup and follows), separate from the AI allowance, counted from estimated prices. Anything that could cost
  is confirmed first with the most it can cost.

## Client reports as branded decks (PDF, PowerPoint, Google Slides)

All seven library reports use this format (`src/server/deck/`, one file per report: campaign, competitive, industry,
social, mainstream, figures = Spokesperson & Figure, content = Brand & Content Effectiveness).

- **Report Template.** Reports → Report Template: upload PowerPoint files (.pptx, up to 60 MB) or paste a Google Slides link
  (shared as "Anyone with the link"), up to 20. From each file the app takes the design: backgrounds, repeated artwork,
  logo, colours, fonts, and where titles stand (`template.mjs` reads, `look.mjs` applies). Its words and its own page
  layouts are not used; what was left out is named on the card. Text keeps to the part of the page its artwork leaves
  free and takes a colour that reads on what is really behind it; where no colour reads on the whole page, a sheet goes under it. A file whose pages are pictures is refused. Pick a template
  in New report, make one the default, or change it in an open report: from the list beside it (no AI credits) or by asking
  the agent. A report keeps the look it has when its template is renamed or removed. Fonts are named in the PowerPoint
  file, not packed into it: a computer without them shows another font.
- **Brand look.** The same page holds name, colour and logo (PNG or JPG) of the brand that owns the account, used by reports
  without a template of their own. A pale colour is darkened until text in it can be read. The cover picture is chosen
  from the brand's own recent posts.
- **Pages.** Every report opens with a cover and the period in short, and ends with what to do next and how the numbers
  were counted; the pages between answer that report's own questions. A page with nothing to show is left out.
- **Who does what.** The AI names themes and issues, reads every post of both periods and files it (small groups are
  read twice), writes the sentences, and checks them. The server counts every figure. A sentence with a number that is
  not in the facts is replaced by a plain one. If a step fails, no report is saved, but a reading is
  kept: the next try does not pay for it again, and every report of the same period shows the same figures. The last
  four readings of each kind are kept side by side (`reading.mjs`), so reports of different periods do not push each other out.
- **Formats.** *PDF* opens a print page. *PowerPoint* has native charts with their data sheets. *Google Slides* is a
  .pptx to open from Google Drive: its charts are drawn from shapes, because Slides turns imported charts into pictures.
  All text is editable in both.
- **Two ways to start.** New report first asks: *Use a template* (the seven report types below) or *Create with the agent*
  (`plan.mjs`): say what the report is for, and the agent plans the type, pages, period, title and design. Nothing is
  written until you have seen the plan and choose Create report; change it by asking again or by hand. The server keeps
  only what exists: known pages, the three periods, up to four pages of your own. A page limit in the request holds: a plan that is
  too long goes back once and is then cut. A plan costs a fraction of a credit.
- **Outline.** Using a template starts with the seven report types. The outline editor switches pages on and off, moves them (arrows
  or drag) and adds up to four pages of your own, each with a name and a line on what it should show; "Save as my default"
  keeps the outline for that template. Page names and order live in `src/server/deck/pages.mjs`.
- **Report agent.** On the left of an open report: ask for a change in plain words and it is made in this report only. It
  can rewrite, shorten or translate text, add, move, remove, rename and bring back pages, add charts and tables from the
  report's own figures, and change the template, cover picture and colour (`edit.mjs`). The AI only proposes; the server tries each
  change on a copy, refuses one that does not fit the page or brings a number that is neither in the facts nor in your
  request, and gives the AI one chance to correct it. New lines are then read once more against the facts. Figures you
  dictate go in and are named as yours. Chart labels and the page about the numbers stay in English. Every request is
  kept with its author and can be undone, newest first. A change takes 3 to 5 seconds and about half a credit; a full
  translation about 30 seconds and one to two credits. The credits used are shown with each request.
  `REPORT_EDIT_MODEL` sets the model.
- **Permanent changes.** "Make this change in every new report", under a change the agent made, keeps the request as a
  standing change (up to ten). The AI first words it so it fits reports about other weeks (a fraction of a credit);
  check or edit that before saving.
  Every new report of any type, My Data reports included, gets the list after it is written, one change at a time and
  under the same checks. The report names what was made, what had nothing to change and what failed. Stop a change from
  the same place or from New report, Settings. Saved reports are not touched.
- **Reports table.** Cover thumbnail, the signed-in username that generated the report, and how many times it was revised,
  with the username and time of the last revision. Questions and undone changes are not counted. The app has one shared
  account (`LOGIN_USER`), so reports made before the author was kept show that account.
- **Periods** are full days up to yesterday, compared with the same number of days before.
- **Cost.** Roughly $0.70–0.90 and four to six minutes for a week with 7,700 posts, most of it reading. It counts
  towards the AI credits.
- **QC:** `node scripts/qc-report.mjs [id|type|all]` recounts saved decks from the database and checks every number in the
  words; `scripts/qc-report-kinds.mjs` holds the separate recount of each report type. `DATA_DIR` and `--base` point it
  at another copy of the app.
  It cannot tell whether a post was filed under the right theme: read a sample before sending a report out.

## AI credits

The pages show AI use in credits, not money: **1 credit = $0.01** (`public/credits.mjs`, one constant used by pages and
server). Costs, limits and the API stay in dollars underneath, so changing the rate changes only what is shown.

## AI Noise, Sentiment analysis and own tags

`src/server/checks.mjs` reads posts in the background against prompts the user can write (Setup → AI Noise, Sentiment
analysis, AI tagging). Newest posts first, ten per request. Noise and own tags run on the tagging model, sentiment on the sentiment model.
All three are charged to the AI credits (the header gauge), each under its own line in the usage log, and stop when
the credits are used up; there are no separate limits. Text of posts is fenced as data, and only known answers
are accepted.

- **AI Noise** is off until switched on. Four standard rules (non SEA languages, prohibited themes, e-commerce sellers, job
  vacancies) can be switched off or reworded, and own rules added. A match goes to the Noise page with its rule and can be
  restored one by one or per rule; a restored post is never marked by AI again. The standard language rule also needs
  DXT360's own language label to agree. Chinese is outside the allowed languages, so Chinese posts from Malaysia or
  Singapore are marked too.
- **Sentiment analysis** uses the sentiment DXT360 sends by default. **Brand perspective** (standard) or one saved prompt
  can be made active: its labels then replace the default everywhere (pages, dashboards, reports, exports). Posts not read
  yet keep the default; the original is kept and comes back with Default.
  - Brand perspective judges each post by its effect on the own brand, not the writer's mood (a competitor praised over
    the brand is negative; news only about other brands is neutral). `{brand}` and `{competitors}` in its prompt are
    filled from the campaign roles when posts are read; without an own brand it does not start.
  - Choosing one asks first: **new posts only** (posts stored after that moment; their cost per day is estimated) or
    **all posts** (every stored post, then new ones; the total is estimated and refused when it is more than the AI
    credits left). `POST /api/checks/sentiment/estimate {active, scope}` prices it from the sentiment model's list price
    and the length of a sample of up to 300 posts (about 3.5 characters a token, 450 tokens of instructions per ten
    posts, 14 tokens of answer a post). Editing the active prompt goes back to new posts only, so a full relabel never
    starts without the estimate.
- **Own tags** show on posts and as a filter in My Data.
- **Try** reads 20 recent posts with prompts that may not be saved yet and changes nothing. Changing a prompt reads the
  posts of the window again.
- **Setup has ten boxes** (AI models is the seventh, Upload content the eighth), with Webhooks and MCP at the end. Report Template opens from Reports, programmes from Video news, live lookup from My Data.
  `/setup#api`, `#lemon8` and `#data` still work by address but have no box.

## Upload content (Setup → Upload content)

Posts can be added by hand: paste up to 500 links, or upload a CSV or Excel (.xlsx) file of up to 500 rows
(`src/server/uploads.mjs`, `src/server/sheets.mjs`, screen `public/views/uploads.mjs`; template at `/api/uploads/template.csv`).

- **Only the workspace's channels.** A link or row for a channel the workspace has no data on is refused row by row.
- **How each link is read.** X: the public embed (time from the post id). YouTube: the API with `YOUTUBE_API_KEY`, else the
  public watch page. TikTok: TikHub with `TIKHUB_API_KEY` (≈ USD 0.002), else the public video page. Instagram: TikHub
  (needs the key). Facebook: Apify (≈ USD 0.005, needs `APIFY_API_KEY`). Lemon8: the Lemon8 reader. News, forum and other
  web pages: title, date, author, image and article text from the page. Paid reads count against the live lookup allowance.
- **File rows** have a `url` column (read like a pasted link) or a `text` column (stored as written: printed media, TV, radio,
  or anything else), plus optional channel, title, author, date, sentiment, reach and engagement. Row numbers in the results
  match the file's. Old `.xls` files are refused with a "save as .xlsx or .csv" message.
- **Queue.** Uploads run one after another, oldest first, three rows at a time (one at a time with Lemon8). A waiting upload
  can be cancelled; a restart marks a running one as stopped. The last 30 uploads are kept with each row's result.
- **Known errors** get their own message: not a valid link, not a post link, not a channel in this workspace, not found or
  removed (per platform), private network, a PDF, no article text, missing key, date not understood, older than the 95 days
  the sync keeps (it would be removed at the next sync), already in your data, duplicate row, over 500 rows.
- **Erase** takes an upload's posts out of the data again with their figures, comments, checks and AI tags; posts that were
  already in the data are not touched.

## Sign-in

The app's pages sit behind a login page with two accounts (`src/server/session.mjs`, `public/views/login.mjs`), both set
in the environment. Locally that is `.env.local` in the project folder (not in git, mode 600); copy the names from
`.env.example` and restart after a change. There are no built-in passwords: with none set, nobody can sign in.

- **Default user.** `LOGIN_USER` and `LOGIN_PASSWORD`: uses the app.
- **Admin.** `ADMIN_USER` and `ADMIN_PASSWORD`: the same, and can change the DXT360 API key, which resets all data.
  Without an admin password the default user is the admin.
- **Options.** `LOGIN_PREVIEW=1` shows the default user (never the admin) on the login page with a "Fill in" button, for
  reviewers. `LOGIN=0` switches sign-in off and everyone is an admin: local use only.
- **How it works.** A correct sign-in sets a cookie `dxs` = user, expiry and an HMAC-SHA256 signature made with a
  random secret kept in the local database. It is `HttpOnly` and `SameSite=Strict` (and `Secure` with
  `COOKIE_SECURE=1`), lasts `SESSION_DAYS` (7), and nothing is stored per session. Every `/api` route needs it
  except the three sign-in routes and the key-authenticated public API and AI connector. Sign-in tries are limited
  to 10 a minute per address, and a wrong username and a wrong password get the same message.
- **Sign in with Google** (`src/server/google.mjs`). For Google Workspace accounts of `GOOGLE_ALLOWED_DOMAINS`
  (default `dataxet.com,sonar.id`; both domains' mail runs on Google Workspace). On when `GOOGLE_CLIENT_ID` and the
  secret `GOOGLE_CLIENT_SECRET` are set; the login page then shows "Sign in with Google" above the username form.
  - **Setting it up.** Google Cloud Console → APIs & Services → OAuth consent screen: user type **Internal** if the
    project belongs to one of the Workspaces (only that Workspace's accounts can then use it), else External. Then
    Credentials → Create OAuth client ID → Web application, with these Authorized redirect URIs:
    `http://localhost:5360/api/auth/google/callback` and `https://dxt360-ai.onrender.com/api/auth/google/callback`.
    Put the client ID and secret in `.env.local` (or the secret in the Keychain) locally, and in the Render service's
    environment. `PUBLIC_URL` fixes the app's address if it is reached under another name.
  - **What is checked.** OpenID Connect with PKCE, a one-time state and nonce in a signed 10-minute cookie, and the
    code exchanged with Google directly. The ID token must be for this app, current, with a verified email, and
    carry Google's Workspace domain (`hd`) on the list, with the email in that domain: a personal Google account
    is refused even when its address is on an allowed domain, and so is any other Workspace.
  - **Who they are in the app.** The email address is the user name (shown in the header and on "created by"
    credits). Everyone gets the user role; emails in `GOOGLE_ADMINS` get the admin role. The session cookie is the
    same as above; it ends when its domain leaves the list or Google sign-in is switched off.
  - **On Render.** Google's return to `/api/auth/google/callback` is the one address answered without the access
    key: it comes from Google as a cross-site navigation, which never carries the key's Strict cookie, and it signs
    nobody in without the state cookie that the start (behind the key) set. The access key is still needed to open
    the app before and after.
- **What it is not.** Two shared accounts, no sign-up and no password change in the app: a gate, not user management.
  A changed password does not end sessions already open; they run out after `SESSION_DAYS`. The QC scripts sign in by themselves (`scripts/qc-session.mjs`).

## AI models by task

Setup → AI models lists each AI task with the model it runs on and that model's price (credits per million tokens in
and out), read from the AI service's public model list (`GET /api/ai/models`, cached six hours). Any signed-in user can search
that list (the AI credits allowance is the limit on spend) (`GET /api/ai/models/search?q=&task=`) and pick another model for a task, or go back to the default
(`POST /api/ai/models {task, model|null}`). Tasks: summaries/agent/reports, short answers, report changes, sentiment
analysis, tagging and noise, post translation, video speech (needs a model that takes audio), video summaries, and
answers in Thai. Defaults come from the environment or `settings.json` (`config.mjs`; `SENTIMENT_MODEL` is new); a choice
made here is kept in the database (`kv aiModels`) and wins over them. `src/server/models.mjs`.

## Sentiment: reason, confidence and changing it

- **Why a post has its label.** Clicking a sentiment label (My Data list, gallery or detail panel) opens a window with
  the reason DXT360 wrote (`sentiment_info_s`) and the AI confidence (`nlp_confidence_score_f`, shown as a percentage).
  About a third of posts come from DXT360's standard model, which writes no reason (it sends "Transformers model"):
  the window says so instead of showing that text. When Brand perspective or your own sentiment prompt (Setup → Sentiment analysis) labels
  posts, the window names it.
- **Changing it.** In that window or from a post's ⋮ menu → Change sentiment. The change is kept apart from the post
  (`post_checks`, job `sentiment_manual`), wins over DXT360 and your own prompt, survives every re-sync, and is used
  everywhere at once: lists, dashboards, exports, the API and new reports. The post is marked **Human verified**.
  "Use automatic sentiment" removes the change; the message after a change has Undo.
  `GET /api/posts/:id/sentiment`, `POST /api/posts/sentiment { ids, sentiment }` (`null` = automatic).
- **Sort by confidence.** My Data → Sort by → Sentiment confidence, lowest first (the labels most worth checking) or
  highest first. Posts without a confidence go last.

## Sync now and notifications

- The sync icon in the header fetches the newest posts at once (`POST /api/sync/now`) and every open view reloads.
  A click within 15 s of the last check only reports "up to date", so repeated clicks do not hit DXT360.
- The bell shows how many exports and reports are new since the panel was last opened (9+ above nine).

## Guided tour

`public/tour.mjs`: 17 steps over Home, My Data, Reports and Settings, each lighting up one part of the page. It
starts by itself once per browser and again from Help → Take the tour. Arrow keys move, Esc ends. Steps find their
part by labels already on the page; a step whose part is missing shows its card in the middle. When you rename or
move a part a step points at, update its `find` there.

## Changing the DXT360 API key

Setup → Connection shows the saved API key, username and password in redacted form; the server cuts them down, so the
full values never reach the browser (`src/server/connection.mjs`, `public/views/connection.mjs`).

- **A new key resets the data.** A key belongs to one DXT360 account, and data from two accounts must not mix. The dialog
  lists what will be deleted, with counts, and asks an admin to type RESET.
- **Order.** The new key is tried against DXT360, then saved where the old one was, then the data goes. If the key does
  not work or cannot be saved, nothing has changed. The database is closed and everything around it built again, so
  work still under way for the old account cannot write into the new one's data.
- **Deleted:** posts and all that hangs on them, dashboards, reports, AI summaries, exports, exclusions, brand roles, and
  the app's own API keys and webhooks (they would pass the new account's posts to whoever used the old one's).
  **Kept:** AI credits used and limits, rules and prompts, report look and templates, account name, sign-in. The list is
  `RESET_TABLES` in `store.mjs`; a test fails when a new table is in neither list.
- **Changed elsewhere** (`npm run setup`, an environment variable): the app keeps a one-way mark of the key its data came
  from. When that no longer matches at start, nothing is shown or collected until an admin confirms the reset, or the
  old key is put back. Values set in the environment can only be changed there.

## Account name

The DXT360 data API identifies the account only by a number: the sign-in token's readable part carries
`client_id` and `user_id`, and every mention carries `client_id_i`. No response gives the account's name, so the
name shown in the header is a setting: Setup → Connection, or `ACCOUNT_NAME` in the environment. Its round icon is `ACCOUNT_ICON`, a
picture in `public/` (`/byd-logo.jpg`, BYD's logo from its official X account); without one the icon shows the name's initials.

## Links from dashboards to posts, the loading banner, and Setup

- **Dashboards open My Data on the posts behind a figure.** On Home, a Main issue opens a search for that issue
  (the AI summary returns search words per issue) and a highlighted trend point opens that day or hour, with the
  sentiment filter for sentiment points. In custom dashboards a highlighted trend point opens the posts of that
  series (campaign, channel or sentiment) and day, and a tracked term opens its posts; My Data's period and
  campaign filter are set to the dashboard's so the count matches. `GET /api/mentions` and the exports take
  `at=YYYY-MM-DD` (one day) or `at=0..23` (one hour of today), in the app's time zone.
- **Loading older mentions can be cancelled.** The banner has Cancel (`POST /api/sync/cancel`) and, once stopped,
  Resume (`POST /api/sync/resume`). Stopped means nothing older is fetched; new mentions still arrive.
- **Setup is a grid of boxes**, one per function, each showing its current state and opening that function on its
  own (`/setup#tagging`, `/setup#lemon8`, …). Keys are entered with `npm run setup` in a terminal; the
  DXT360 key can also be changed on the page by an admin (see "Changing the DXT360 API key").

## Key Influencers: personal, media and official accounts

- **Three groups** (`src/server/accounts.mjs`). Key Influencers is split into Personal accounts (people and
  creators), Media accounts (news outlets and publishers) and Official accounts (brands, companies and
  organisations). Every author is in exactly one group, so the three add up to the whole; each group has its own tiles, picks, reach tiers,
  advocates and critics, leaderboard and lists.
- **How an account is sorted.** DXT360 gives no account type. Sources on news channels (online media, print, TV,
  radio, blogs) are media. Social accounts get a quick guess from their name (an outlet's name, a media word, an
  official or brand word), then the tagging model checks the accounts a page shows using name, handle, profile
  text and followers (person, media or org). That check is classification, so it is charged to the tagging
  spend. A person can move any social account with the arrow in the leaderboard; that choice always wins.
  `POST /api/account-type { channelId, author, type }` (`type: null` returns it to automatic).

## Deploying to Render

`render.yaml` is a Blueprint for one web service with a persistent disk (Singapore, 1 CPU / 2 GB, 10 GB disk,
deploys started by hand). It deploys nothing by itself: create it from the Render Dashboard → New → Blueprint.

- **What you are asked for:** the DXT360 login and API key, the AI key, the default user and admin for the login
  page, and the optional YouTube, TikHub and Apify keys (leave empty if you have none). Render generates
  `APP_ACCESS_TOKEN`. These are asked only when the Blueprint is first created; change them later in the Environment tab.
- **First visit:** open `https://<service>.onrender.com/?key=<APP_ACCESS_TOKEN>` once, then sign in.
- **What the app does differently when hosted:** the database goes to `DATA_DIR` (the disk); the service's own
  host name is taken from `RENDER_EXTERNAL_HOSTNAME`, so `ALLOWED_HOSTS` is only for custom domains; `/healthz`
  answers the platform's health check without the host check, access key or sign-in and reveals nothing.
- **Sizing, measured locally (18 Dec 2026):** about 760 MB of memory and a 2.8 GB database for 357,000 mentions (the
  full 95 days kept).
- **Text search index on a new or imported database:** the first start builds it in the background (about 2 min
  for 357,000 posts on a Mac, longer on Render's disk; the log says `Search index ready (… s)`). The app answers
  meanwhile and searches use the slower direct read until then. It adds about 1.5 GB to the database (2.8 → 4.3 GB).
- **Moving local data to Render:** take a consistent copy (`sqlite3 data/app.db ".backup app.db"`), upload it to
  `/var/data/import/app.db` (scp over the service's SSH), run `sqlite3 import/app.db "PRAGMA quick_check"` there, then
  restart or deploy. At start the app makes a fast check of the copy (complete, has the posts table)
  and puts it in place (`src/server/dbimport.mjs`); the database it replaces is kept as `app.db.replaced-<time>`.
- **Limits:** behind Render's proxy all visitors share the rate limits (`REQUEST_RATE_PER_MIN` is 1,500 there); settings made locally are in the local
  database and are not in the repo. The notes at the end of `render.yaml` list these.

## Text search index

Keyword search over a long period used to read every post row in it (21 s for "electric" over 90 days, 357,000
posts), because each row also holds the post's JSON and original record. Post text is now also kept, lowercased, in
an SQLite FTS5 table `search_fts` (trigram tokenizer, `detail=none`) with the post's id and time (`store.mjs`).

- **Same matches as before:** any part of a word ("electric" finds "electricity"), case ignored in any script,
  `*`/`?` wildcards and quoted phrases. Authors and titles are matched in the posts held in memory, not in the index.
- **Kept current by triggers** on insert, change and delete of `mentions`, so sync, uploads, removal and pruning need
  nothing extra. A change of DXT360 account empties it with the posts (`RESET_TABLES`).
- **Built in the background:** posts stored before the index existed are added 500 at a time (`indexSearchBatch`,
  progress in `kv` `searchIndexAt`; `searchIndex = ready` when done). Searches read the posts table until then.
- **When it is used:** periods of 60,000 posts or more (about two weeks; `searchIndexFrom`). Shorter periods are
  quicker to read directly. Measured: 90 days "electric" 21 s → 0.9 s; 30 days 9 s → 0.3 s; author search 26 s → 0.1 s.
- **Size:** about 1.5 GB for 357,000 posts. The full-detail index (`detail=full`, about 0.2 s for any period) was
  measured at +4.1 GB and not chosen.
- **Rebuild:** `DROP TABLE search_fts; DELETE FROM kv WHERE k LIKE 'searchIndex%';` with the app stopped; the next
  start recreates it and fills it in the background.

## Storage if media were saved (estimate, 18 Dec 2026)

The app saves no pictures or videos today: posts keep links to them and the browser loads them from the platform,
so the disk holds only the database. If media were copied to the disk, for **500,000 posts** (today's channel mix,
357,000 posts scaled by 1.40):

| Media | Files | Originals | Resized copies |
|---|---|---|---|
| Post pictures (news and social) | ~264,000 | 30–98 GB | 5–10 GB (20–40 KB each, ~400 px WebP) |
| YouTube thumbnails | ~154,000 | ~2.5 GB | ~1.5 GB (320×180, ~10 KB) |
| Account pictures (unique) | ~156,000 | ~1 GB | ~0.6 GB (96 px, ~4 KB) |
| **All pictures** | | **33–102 GB** | **7–12 GB** |
| Short social videos (reels, TikTok, X) | ~11,400 | ~110 GB (assumed ~10 MB each) | — |
| Database with the text search index | | ~6 GB | ~6 GB |

- Originals: sizes of 160 randomly chosen files read from their hosts (header only); the low figure uses the median
  size, the high one the mean (a few very large social pictures raise it).
- Resized sizes are typical figures for that size and format, not measured on these files. Video sizes are an
  assumption: the data links to a video's page, not a file. YouTube videos are left out.
- Disk needed: database + resized pictures about 13–18 GB (a 25 GB disk leaves room to grow); with the short
  videos about 130 GB.

## Media type filter

My Data → Filter → Categorization → **Media type**: Photos, Videos, Text only (any number; none or all three = no
filter). Every post is exactly one kind: a video (any platform's video or reel), otherwise a photo (a picture with the
post, a news article's header image included), otherwise text only (`mediaKind` in `routes.mjs`). Exports and the PDF
follow it (`media=photo,video`). On the real data over 90 days: 180,002 photos + 118,276 videos + 58,650 text only =
356,928 posts.

## Scaling it up

The server is stateless apart from two swappable pieces, so it scales horizontally once these move out of process:

- `cache.mjs` → Redis (same `get/set/wrap` interface) so instances share DXT360 results and AI summaries.
- `store.mjs` → Postgres (same method names) so exclusions and deletions are shared.
- Rate limiter in `http.mjs` → the shared store too.
- Move the sync into its own worker process (or a scheduled job) writing to Postgres, so web instances only read.

## Future enhancements

- **Fast search on Render (decided 18 Dec 2026: later).** On Render (1 CPU / 2 GB, network disk) a 90-day search for a
  common word takes about 40 s through the text index (327 s without it); on a Mac it takes under 1 s. The index has
  to read each match's text back to confirm it, and with 2 GB of memory little of the 4.3 GB database stays cached.
  The app's database calls are synchronous, so the app answers nothing else meanwhile (a health check failed during
  one such search). Measured options:
  - a full-detail index (`detail=full`) without its own copy of the text: answers from the index alone (0.2–0.3 s on a
    Mac), about +2.9 GB, fits the 10 GB disk; not yet measured on Render;
  - the 2c-4g plan, so the current index stays cached (no code change);
  - in both cases, searches in a worker thread so a slow one never holds up the app.
  Until then My Data shows a "Searching…" panel with the time so far and **Cancel search**, which stops waiting and
  clears the search; the server still finishes the query it started.

## Known assumptions — check against real data

- **Sentiment:** `sentiment_value_i` is -1 / 0 / 1 (confirmed on live data: 0 ×49, 1 ×43, -1 ×8 in one page).
- **Exclusions and noise are local to this app.** DXT360 itself is not changed (its own Excluded Accounts and
  Deleted Posts lists are not read or written by this prototype).
- Mentions are kept locally for 95 days; periods go back at most 90 days.
- Account usage / quota figures and notifications from the canvas are not in this API and are not shown.

## Tests

```bash
npm test               # unit + end-to-end against the mock (security headers, CSRF, host check, limits,
                       # path traversal, secret leakage, tallies, delete/restore/purge, AI streaming, rate limits)
npm run audit:secrets
```

QC against the running app (none of these call AI or change anything):

```bash
node scripts/qc-db.mjs       # headline figures on every page, recounted straight from the database
node scripts/qc-live.mjs     # figures shared between pages, exports, dashboards and AI usage agree
node scripts/qc-tags.mjs     # entity and image tags: counts recounted, names found in their posts
node scripts/qc-video.mjs    # video transcripts and summaries, the Video news page, costs, Lemon8 posts
node scripts/qc-posts.mjs    # engagement updates, replies under posts, follows: checked against the database (re-reads a sample from DXT360)
node scripts/qc-report.mjs   # a saved deck report: every figure recounted, numbers in the text, same words in all three formats
node scripts/qc-templates.mjs <folder> # every .pptx in a folder as a report template: text that reads, nothing across artwork or off the page
node scripts/qc-features.mjs # dashboard templates against My Data, language tags, saved translations, AI answer lengths, access
```
