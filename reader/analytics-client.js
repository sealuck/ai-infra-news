const dashboard = document.querySelector('.traffic-dashboard[data-analytics-url]');
const formatter = new Intl.NumberFormat('zh-CN');
const time = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
});
const count = value => Number.isSafeInteger(value) && value >= 0;

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function update(snapshot, titles) {
  const { updatedAt, daily, papers } = snapshot;
  if (!Number.isFinite(Date.parse(updatedAt)) || !Array.isArray(daily) || daily.length !== 7
    || !daily.every(row => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && count(row.visits) && count(row.views))
    || new Set(daily.map(row => row.date)).size !== 7 || !Array.isArray(papers)) {
    throw new Error('Invalid analytics snapshot');
  }
  const rankings = new Map();
  for (const { path, views } of papers) {
    if (titles.has(path) && count(views) && views > 0) rankings.set(path, (rankings.get(path) ?? 0) + views);
  }
  const ranked = [...rankings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10);
  const links = ranked.map(([path, views]) => {
    const link = element('a', titles.get(path));
    link.href = path;
    const counter = element('span', formatter.format(views));
    counter.setAttribute('aria-label', '浏览量');
    const item = document.createElement('li');
    item.append(link, counter);
    return item;
  });
  const rows = [...daily].sort((a, b) => b.date.localeCompare(a.date)).map(day => {
    const date = element('time', day.date);
    date.dateTime = day.date;
    const heading = document.createElement('th');
    heading.scope = 'row';
    heading.append(date);
    const row = document.createElement('tr');
    row.append(heading, element('td', formatter.format(day.visits)), element('td', formatter.format(day.views)));
    return row;
  });
  const totals = dashboard.querySelectorAll('.traffic-totals dd');
  totals[0].textContent = formatter.format(daily.reduce((sum, row) => sum + row.visits, 0));
  totals[1].textContent = formatter.format(daily.reduce((sum, row) => sum + row.views, 0));
  dashboard.querySelector('tbody').replaceChildren(...rows);
  const list = dashboard.querySelector('.traffic-ranking');
  list.replaceChildren(...links);
  list.hidden = !links.length;
  dashboard.querySelector('[data-traffic-no-papers]').hidden = Boolean(links.length);
  dashboard.querySelector('.traffic-meta').textContent = '最近 7 天 · 北京时间 · 更新于 ' + time.format(new Date(updatedAt));
  dashboard.hidden = false;
  const pending = document.querySelector('[data-traffic-pending]');
  if (pending) pending.hidden = true;
}

const titleUrl = new URL('./data/analytics-titles.json', import.meta.url);
let titles;
let refreshing = false;
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    if (!titles) {
      const response = await fetch(titleUrl);
      if (!response.ok) return;
      titles = new Map(Object.entries(await response.json()));
    }
    const response = await fetch(dashboard.dataset.analyticsUrl, { signal: AbortSignal.timeout(10_000) });
    if (response.ok) update(await response.json(), titles);
  } catch {
    // Keep the last rendered figures when a refresh fails.
  } finally {
    refreshing = false;
  }
}

if (dashboard) {
  void refresh();
  setInterval(refresh, 5 * 60 * 1000);
}
