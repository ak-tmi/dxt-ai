// Which AI model does which task. Each task starts on the model set by the environment or settings.json (see
// config.mjs); an admin can pick another one in Setup → AI models from the AI service's public model list. A choice
// is kept in the database and applied to the shared config, which every part of the server reads at call time.
import { HttpError } from './http.mjs';

export const TASKS = [
  { key: 'model', label: 'Summaries, agent and reports', about: 'The AI summary, the agent\'s answers, Key Influencers read-outs and new reports.' },
  { key: 'fastModel', label: 'Short answers', about: 'Peak and dip paragraphs, summary cards and the dashboard builder.' },
  { key: 'editModel', label: 'Report changes', about: 'Changes to a report asked for in plain words.' },
  { key: 'sentimentModel', label: 'Sentiment analysis', about: 'Labels posts while Brand perspective or a sentiment prompt of your own is in use.' },
  { key: 'tagModel', label: 'Tagging and noise', about: 'Names, places and products in posts, AI Noise, your own tags, account profiles and Lemon8 sentiment.' },
  { key: 'translateModel', label: 'Post translation', about: 'Translating a post in its detail panel.' },
  { key: 'speechModel', label: 'Video speech', about: 'Writes down what is said in a video. Needs a model that takes audio.', needs: 'audio' },
  { key: 'videoSummaryModel', label: 'Video summaries', about: 'Summarises what was said in a video.' },
  { key: 'lang:TH', label: 'Answers in Thai', about: 'Summaries and agent answers while the app is in Thai.' },
];
const ID = /^[\w.-]+\/[\w.:-]+$/;
const KV = 'aiModels';

const getModel = (config, key) => (key.startsWith('lang:') ? config.langModels?.[key.slice(5)] || config.model : config[key]);
function putModel(config, key, id) {
  if (key.startsWith('lang:')) config.langModels = { ...config.langModels, [key.slice(5)]: id };
  else config[key] = id;
}

export function createModels({ store, ai, config }) {
  // What each task runs on without a choice in Setup: taken once, before any choice is applied.
  config.modelDefaults ||= Object.fromEntries(TASKS.map((t) => [t.key, getModel(config, t.key)]));
  const defaults = config.modelDefaults;
  const chosen = () => { try { const v = JSON.parse(store.kvGet(KV) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };

  function apply() {
    const c = chosen();
    for (const t of TASKS) putModel(config, t.key, ID.test(c[t.key] || '') ? c[t.key] : defaults[t.key]);
    config.allowedModels = [...new Set([config.model, ...(config.allowedModels || [])])];
  }

  // One entry of the public list, in the shape the page shows. Prices are USD per token in the list.
  const shape = (m) => ({
    id: m.id, name: String(m.name || m.id).slice(0, 120), context: Number(m.context_length) || null,
    promptUsd: Number(m.pricing?.prompt) || 0, completionUsd: Number(m.pricing?.completion) || 0,
    input: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities : ['text'],
  });
  async function catalogue() {
    try { return (await ai.models()).map(shape); } catch (e) { throw new HttpError(503, `The model list could not be read: ${e.message}`); }
  }

  return {
    apply,
    async tasks() {
      const c = chosen(); let list = [];
      try { list = await catalogue(); } catch { /* shown without prices */ }
      const by = new Map(list.map((m) => [m.id, m]));
      return TASKS.map((t) => { const id = getModel(config, t.key); return { key: t.key, label: t.label, about: t.about, needs: t.needs || null, model: id, info: by.get(id) || null, default: defaults[t.key], changed: Boolean(c[t.key]) }; });
    },
    // Search the list by id or name; models able to do the task first (audio for speech), then the cheaper ones.
    async search(q = '', task = null) {
      const words = String(q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
      const needs = TASKS.find((t) => t.key === task)?.needs;
      const fit = (m) => !needs || m.input.includes(needs);
      return (await catalogue())
        .filter((m) => words.every((w) => `${m.id} ${m.name}`.toLowerCase().includes(w)))
        .sort((a, b) => fit(b) - fit(a) || a.promptUsd - b.promptUsd || a.id.localeCompare(b.id))
        .slice(0, 60).map((m) => ({ ...m, fits: fit(m) }));
    },
    // id null: back to the default.
    async set(key, id) {
      const t = TASKS.find((x) => x.key === key);
      if (!t) throw new HttpError(400, 'Unknown task');
      const c = chosen();
      if (id === null || id === undefined || id === '' || id === defaults[key]) delete c[key];
      else {
        if (typeof id !== 'string' || !ID.test(id)) throw new HttpError(400, 'Pick a model from the list');
        const m = (await catalogue()).find((x) => x.id === id);
        if (!m) throw new HttpError(400, `${id} is not in the model list`);
        if (t.needs && !m.input.includes(t.needs)) throw new HttpError(400, `${t.label} needs a model that takes ${t.needs}; ${id} does not`);
        c[key] = id;
      }
      store.kvSet(KV, JSON.stringify(c));
      apply();
      return getModel(config, key);
    },
  };
}
