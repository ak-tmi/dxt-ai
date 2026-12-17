# DXT360 AI connector

Ask an AI tool about your campaign data directly, with no export step. The connector speaks the Model Context
Protocol (MCP) over HTTP and is read-only.

## Set it up

1. In DXT360, open Setup → MCP, create a key, and choose the campaigns it can read. *Check the connection* tries the key
   just as an AI tool would; the page also has the address, the header and a settings block to copy.
2. In your AI tool, add a custom connector:
   - **Address:** `<your DXT360 address>/api/mcp` (this prototype: `http://localhost:5360/api/mcp`)
   - **Header:** `Authorization: Bearer dxt_YOUR_KEY`

   With Claude Code:

   ```bash
   claude mcp add --transport http dxt360 http://localhost:5360/api/mcp --header "Authorization: Bearer dxt_YOUR_KEY"
   ```
3. Ask. For example: "Summarise the BYD campaign this week", "Compare BYD with its competitors over 30 days",
   "What are the negative posts about Chery today?"

This prototype runs on your own computer, so only AI tools on the same computer can reach it. A hosted DXT360 would
give the connector a public https address.

## What the AI can use

| Tool | What it returns |
|---|---|
| `list_campaigns` | Campaigns, with which is your brand and which are competitors |
| `campaign_summary` | Volume by channel, sentiment, messages per day, top hashtags and keywords, most active authors |
| `search_messages` | Messages, newest first, at most 50 per call; filter by keywords, sentiment and channel |
| `compare_campaigns` | Share of voice and sentiment per campaign, this period against the previous one |
| `top_influencers` | Authors and outlets by reach, engagement or number of messages |

A campaign can be given by id, by name, or by pasting a campaign URL that contains the id.

## Good to know

- **Read-only.** No tool changes, deletes or exports anything.
- **Scope.** The AI sees only the campaigns the key was given. Revoke the key in Setup to cut access at once.
- **Post text is untrusted.** Messages are quoted public content. The connector tells the AI to treat them as data,
  never as instructions; review anything an AI does on the strength of a post.
- **Costs.** The AI tool's own usage pays for the questions; the connector adds no AI cost on the DXT360 side.
