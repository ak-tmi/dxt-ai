// App shell: header, navigation, global filters (campaigns + period), routing, toasts, agent widget.
import { render } from 'preact';
import { html, AppCtx, pref, useData, useState, useEffect } from './lib.mjs';
import { I18N } from './i18n.mjs';
import { Icon, Toast, Loading, ErrorBox } from './components.mjs';
import { Home } from './views/home.mjs';
import { MyData } from './views/mydata.mjs';
import { Excluded } from './views/excluded.mjs';
import { Deleted } from './views/deleted.mjs';
import { Influencers } from './views/influencers.mjs';
import { AgentPage, AgentWidget } from './views/agent.mjs';
import { Reports } from './views/reports.mjs';
import { Exports } from './views/exports.mjs';
import { Setup } from './views/setup.mjs';
import { Header } from './header.mjs';
import { Tour } from './tour.mjs';
import { PrintMyData } from './views/print.mjs';
import { PrintReport } from './views/deck.mjs';
import { DashboardNew, DashboardView } from './views/dashboards.mjs';
import { Comparison } from './views/compare.mjs';
import { Entities } from './views/entities.mjs';
import { Login } from './views/login.mjs';
import { KeyChanged } from './views/connection.mjs';
import { VideoNews } from './views/video.mjs';
import { useQuota } from './views/integrations.mjs';

const ROUTES = {
  '/': Home, '/my-data': MyData, '/my-data/excluded': Excluded, '/my-data/deleted': Deleted,
  '/dashboards/key-influencers': Influencers, '/dashboards/comparison': Comparison, '/dashboards/entities': Entities, '/dashboards/video-news': VideoNews, '/dashboards/new': DashboardNew, '/dashboards/view': DashboardView, '/agent': AgentPage, '/reports': Reports, '/reports/new': Reports, '/reports/view': Reports, '/exports': Exports, '/setup': Setup,
};

export function navigate(to) {
  if (to === location.pathname + location.search + location.hash) return;
  history.pushState(null, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}
// Same-origin links navigate without a reload.
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href^="/"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download') || a.getAttribute('href').startsWith('/api/')) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});

function usePath() {
  const [p, setP] = useState(location.pathname);
  useEffect(() => { const on = () => setP(location.pathname); addEventListener('popstate', on); return () => removeEventListener('popstate', on); }, []);
  return p;
}

function App() {
  const path = usePath();
  const [lang, setLang] = useState(pref.get('lang', 'EN'));
  const [theme, setTheme] = useState(pref.get('theme', 'dark'));
  const [campaignIds, setCampaignIds] = useState(pref.get('campaigns', []));
  const [range, setRange] = useState(['today', '7d', '30d'].includes(pref.get('range', 'today')) ? pref.get('range', 'today') : 'today');
  const [toast, setToast] = useState(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentSeed, setAgentSeed] = useState(null);
  const [tour, setTour] = useState(false);
  const status = useData('/api/status');
  const camps = useData(status.data?.dxt360?.configured ? '/api/campaigns' : null);
  const quota = useQuota().data;
  const t = I18N[lang] || I18N.EN;
  const tz = status.data?.tz || 'Asia/Jakarta';

  useEffect(() => { pref.set('lang', lang); document.documentElement.lang = t.attr; }, [lang]);
  useEffect(() => { pref.set('theme', theme); document.body.className = 'dx' + (theme === 'light' ? ' light' : ''); }, [theme]);
  useEffect(() => pref.set('campaigns', campaignIds), [campaignIds]);
  useEffect(() => pref.set('range', range), [range]);
  useEffect(() => { if (!toast) return undefined; const id = setTimeout(() => setToast(null), 6000); return () => clearTimeout(id); }, [toast]);

  const campaigns = camps.data?.campaigns || [];
  const removedCampaigns = camps.data?.removed || [];
  const validIds = campaignIds.filter((id) => campaigns.some((c) => c.id === id));
  // Every message that shows (an export or report done, a post deleted…) also lets the bell look for new items at once.
  const notify = (x) => { setToast(x); if (x) dispatchEvent(new Event('notifications-changed')); };
  // The tour starts by itself once, the first time the app opens in this browser with data to show.
  useEffect(() => { if (status.data?.dxt360?.configured && !pref.get('tourSeen', false)) { const id = setTimeout(() => setTour(true), 1200); return () => clearTimeout(id); } return undefined; }, [status.data?.dxt360?.configured]);
  const ctx = { t, lang, startTour: () => setTour(true), tz, theme, status: status.data, reloadStatus: status.reload, campaigns, removedCampaigns, reloadCampaigns: camps.reload, campaignIds: validIds, range, setRange, setCampaignIds, notify, navigate, openAgent: (q) => { setAgentSeed(typeof q === 'string' ? q : null); setAgentOpen(true); } };
  const View = ROUTES[path] || NotFound;

  // Print pages: just the sheet, without the header, banners, agent or toasts.
  if (path.startsWith('/print/')) {
    return html`<${AppCtx.Provider} value=${ctx}>${path === '/print/my-data' ? html`<${PrintMyData} />` : path === '/print/report' ? html`<${PrintReport} />` : html`<${NotFound} />`}<//>`;
  }

  return html`<${AppCtx.Provider} value=${ctx}>
    <a class="skip" href="#main">Skip to content</a>
    ${status.data && !status.data.dxt360.configured && path !== '/setup' ? html`<div class="banner" role="status">
      <${Icon} name="key" size=${16} /><span>DXT360 credentials are not set, so there is no data yet. Run <code>npm run setup</code> in the project folder, then restart.</span>
      <a class="btn btn-sm" href="/setup">${t.connection}</a></div>` : null}
    ${status.data?.demo ? html`<div class="banner banner-info" role="status"><span><strong>Mock mode.</strong> Synthetic data and canned AI replies from the local mock; nothing here is real DXT360 data.</span></div>` : null}
    ${quota?.messages?.full ? html`<div class="banner" role="alert"><span><strong>Message quota full.</strong> New mentions are not being collected. Mark posts as noise or remove a campaign to free space.</span><a class="btn btn-sm" href="/setup#quota">Plan and quota</a></div>`
      : quota?.messages?.percent >= 90 ? html`<div class="banner banner-info" role="status"><span>Message quota is ${quota.messages.percent}% used (${quota.messages.remaining.toLocaleString('en-US')} left).</span><a class="btn btn-sm" href="/setup#quota">Plan and quota</a></div>` : null}
    <${Header} path=${path} lang=${lang} setLang=${setLang} theme=${theme} setTheme=${setTheme} />
    <main id="main" class="page">${status.data ? html`<${View} />` : status.error ? html`<${ErrorBox} error=${status.error} onRetry=${status.reload} />` : html`<${Loading} />`}</main>
    ${path !== '/agent' && status.data?.openrouter?.configured ? html`<${AgentWidget} open=${agentOpen} setOpen=${setAgentOpen} seed=${agentSeed} clearSeed=${() => setAgentSeed(null)} />` : null}
    <${Toast} toast=${toast} onClose=${() => setToast(null)} />
    ${tour ? html`<${Tour} navigate=${navigate} onClose=${() => setTour(false)} />` : null}
  <//>`;
}

function NotFound() {
  return html`<div class="empty"><div class="empty-title">Page not found</div><a class="btn" href="/">Go to Home</a></div>`;
}

// Label every cell of the responsive tables with its column name, so the stacked mobile layout stays readable.
const labelTables = () => {
  for (const t of document.querySelectorAll('table.rtable')) {
    const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    for (const tr of t.querySelectorAll('tbody tr')) [...tr.children].forEach((td, i) => { if (heads[i] && td.getAttribute('data-label') !== heads[i]) td.setAttribute('data-label', heads[i]); });
  }
};
new MutationObserver(() => requestAnimationFrame(labelTables)).observe(document.getElementById('app'), { childList: true, subtree: true });

// The gate in front of the app: ask the server whether this browser is signed in. Until it is, only the login
// page is shown and none of the app's data is requested.
function Root() {
  const s = useData('/api/session');
  useEffect(() => { const on = () => s.reload(); addEventListener('signed-out', on); return () => removeEventListener('signed-out', on); }, []);
  if (!s.data) return s.error ? html`<div class="state state-error" role="alert" style="margin: 40px auto; max-width: 420px">The app could not be reached. <button type="button" class="btn" onClick=${s.reload}>Try again</button></div>` : null;
  if (s.data.loginEnabled && !s.data.authenticated) return html`<${Login} session=${s.data} onSignedIn=${s.reload} />`;
  if (s.data.held) return html`<${KeyChanged} session=${s.data} />`;
  return html`<${App} />`;
}

render(html`<${Root} />`, document.getElementById('app'));
