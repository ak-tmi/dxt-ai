// AI usage tracker: every AI request (summaries, agent answers, reports, and the background reading of posts: AI Noise,
// AI tagging, own tags, sentiment) is logged with its
// tokens and the cost OpenRouter charged. Spend is counted down from a USD allowance; at zero, AI actions stop.
import { HttpError } from './http.mjs';
import { fmtCredits } from '../../public/credits.mjs';

const ACTION_LABELS = {
  summary: 'Home AI summary', influencers: 'Key Influencers read-out', chat: 'Agent answer',
  report: 'Report', 'report-edit': 'Report change', 'mydata-report': 'My Data summary report', dashboard: 'Dashboard builder', readout: 'Dashboard AI readout', peak: 'Peak summary',
  video: 'Video audio analysis', sentiment: 'Sentiment analysis', noise: 'AI Noise', tagging: 'AI tagging', tags: 'Own tags', accounts: 'Account profiles', 'lemon8-sentiment': 'Lemon8 sentiment', 'video-auto': 'Automatic video summaries', 'video-digest': 'Video news digest', translate: 'Post translation',
};
const CHARS_PER_TOKEN = 4;

export function createUsage({ store, ai, config, log }) {
  const budget = () => { const v = Number(store.kvGet('aiBudgetUsd')); return Number.isFinite(v) && v > 0 ? v : config.aiBudgetUsd; };
  const afterId = () => Number(store.kvGet('aiUsageAfterId')) || 0;
  const spent = () => store.usageSince(afterId()).tot.cost;

  // usage: OpenRouter's usage block, or null when none arrived (a cancelled stream). Then tokens are estimated
  // from the text length and priced from the model list, and the row is flagged as an estimate.
  async function record({ action, label, model, usage, promptChars = 0, completionChars = 0 }) {
    try {
      let p = Number(usage?.prompt_tokens), c = Number(usage?.completion_tokens), cost = Number(usage?.cost), estimated = false;
      if (!usage || !Number.isFinite(p) || !Number.isFinite(c)) { p = promptChars / CHARS_PER_TOKEN; c = completionChars / CHARS_PER_TOKEN; estimated = true; }
      if (!usage || usage.cost === undefined || usage.cost === null || !Number.isFinite(cost)) {
        const price = await ai.pricing(model);
        cost = price ? p * price.prompt + c * price.completion : 0;
        estimated = true;
      }
      store.addUsage({ action, label, model, promptTokens: p, completionTokens: c, costUsd: cost, estimated });
      return cost;
    } catch (e) { log?.warn?.('could not record AI usage', e.message); return 0; }
  }

  function guard() {
    const b = budget(), s = spent();
    if (s >= b) throw new HttpError(402, `Your ${fmtCredits(b)} of AI are used up. Raise the allowance from the credits gauge in the header.`);
  }

  function summary() {
    const s = Number(store.kvGet('aiUsageSince')) || 0;
    const { tot, by, recent } = store.usageSince(afterId());
    const b = budget();
    return {
      budgetUsd: b, spentUsd: tot.cost, remainingUsd: Math.max(0, b - tot.cost), since: s ? new Date(s).toISOString() : null,
      generations: tot.n, estimated: tot.est,
      tokens: { prompt: tot.p, completion: tot.c, total: tot.p + tot.c },
      byAction: by.map((x) => ({ action: x.action, label: ACTION_LABELS[x.action] || x.action, generations: x.n, tokens: x.p + x.c, costUsd: x.cost })),
      recent: recent.map((x) => ({ at: new Date(x.at).toISOString(), action: x.action, label: x.label || ACTION_LABELS[x.action] || x.action, model: x.model, tokens: x.p + x.c, promptTokens: x.p, completionTokens: x.c, costUsd: x.cost, estimated: Boolean(x.est) })),
    };
  }

  return {
    record, guard, summary, budget,
    remaining: () => Math.max(0, budget() - spent()),
    setBudget(v) { store.kvSet('aiBudgetUsd', String(v)); },
    // Start counting again from zero; the log itself is kept.
    restart() { store.kvSet('aiUsageAfterId', String(store.lastUsageId())); store.kvSet('aiUsageSince', String(Date.now())); },
  };
}
