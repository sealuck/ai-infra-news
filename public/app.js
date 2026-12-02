import { folded, searchScore } from './search.js';

const filters = document.querySelector('#filters');
const entries = document.querySelector('#entries');
const status = document.querySelector('#status');
const issue = document.querySelector('#issue');
const pagination = document.querySelector('#pagination');
const kinds = { paper: '论文', release: '发布', technical_update: '技术进展' };
const dateTime = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' });
const params = new URLSearchParams(location.search);
const historyView = params.get('view') === 'history';
const view = historyView ? 'history' : 'current';
const viewTitle = historyView ? '历史资讯' : '当日资讯';
const filterNames = ['keyword', 'kind', 'issue', 'topic', 'author', 'organization', 'project', 'from', 'through'];
const pageSize = 24;
let remaining = [];

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function topicPath(item) {
  return item.topicPath?.length ? item.topicPath : [{ id: item.topic, label: item.topic }];
}

function card(item, editionDate) {
  const paper = item.kind === 'paper';
  const article = node('article', 'card feed-entry read-only-entry');
  const heading = node('div', 'feed-heading');
  const badges = node('div', 'feed-badges');
  const category = node('span', 'category-badge', item.topic);
  category.dataset.domain = topicPath(item)[0].id.split('/')[0];
  badges.append(category, node('span', 'kind-badge', kinds[item.kind]));
  const title = node('div', 'feed-title-row');
  title.append(node('h2', '', item.title));
  const meta = node('p', 'muted feed-meta');
  let publicDate = '';
  if (item.published?.precision === 'instant' && Number.isFinite(Date.parse(item.published.utc))) {
    const stamp = dateTime.format(new Date(item.published.utc));
    publicDate = stamp.slice(0, 10);
    const time = node('time', '', publicDate);
    time.dateTime = item.published.utc;
    time.title = stamp + '（北京时间）';
    time.setAttribute('aria-label', time.title);
    meta.append(time);
  } else if (item.published?.precision === 'date') {
    publicDate = item.published.calendarDate;
    meta.append(node('span', '', publicDate));
  }
  if (historyView && editionDate !== publicDate) meta.append(node('span', '', '收录 ' + editionDate));
  if (item.section) meta.append(node('span', '', item.section === 'new' ? '本期新增' : '近期补充'));
  heading.append(badges, title, meta);
  const cardTitle = node('div', 'cardTitle');
  cardTitle.append(heading);
  article.append(cardTitle);

  const credits = node('dl', paper ? 'feed-credits paper-credits' : 'feed-credits');
  for (const [label, names] of [['作者', item.authors], [paper ? '机构' : '相关单位', item.organizations]]) {
    if (!names.length) continue;
    const row = node('div');
    row.append(node('dt', '', label), node('dd', '', names.join('、')));
    credits.append(row);
  }
  if (credits.childElementCount) article.append(credits);
  if (item.digest) {
    const body = node('div', 'feed-text');
    for (const paragraph of item.digest.split(/\n\s*\n/)) body.append(node('p', '', paragraph));
    article.append(body);
  }

  const links = node('ul');
  for (const source of item.sources) {
    const url = URL.parse(source.url);
    if (url?.protocol !== 'https:' || url.username || url.password) continue;
    const link = node('a', '', source.label);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const row = node('li');
    row.append(link);
    links.append(row);
  }
  if (links.childElementCount) {
    const sources = node('div', 'feed-sources');
    sources.append(node('strong', '', '来源'), links);
    const footer = node('footer', 'feed-footer');
    footer.append(sources);
    article.append(footer);
  }
  return article;
}

function appendPage() {
  entries.append(...remaining.splice(0, pageSize).map(({ item, date }) => card(item, date)));
  pagination.hidden = !remaining.length;
}

function render(editions) {
  const { issue: date, topic, keyword, kind, author, organization, project, from, through } = filters.elements;
  const inRange = editions.filter(edition => (!date.value || edition.date === date.value)
    && (!from.value || edition.date >= from.value) && (!through.value || edition.date <= through.value));
  const times = inRange.map(edition => edition.date);
  issue.textContent = historyView ? (times.length ? '收录范围 ' + times.at(-1) + ' 至 ' + times[0] : '') : '最新一期 ' + editions[0].date;
  const matchingName = (value, names) => !value || names.some(name => folded(name) === value);
  remaining = inRange.flatMap(edition => edition.items
    .filter(item => (!topic.value || topicPath(item).some(part => part.id === topic.value))
      && (!kind.value || (kind.value === 'paper') === (item.kind === 'paper'))
      && matchingName(author.value, item.authors) && matchingName(organization.value, item.organizations)
      && matchingName(project.value, item.projects ?? []))
    .map(item => ({ item, date: edition.date, score: searchScore(keyword.value, item.title,
      [item.digest, ...topicPath(item).map(part => part.label), ...item.authors, ...item.organizations, ...(item.projects ?? [])].join(' ')) }))
    .filter(match => match.score >= 0)).sort((a, b) => b.score - a.score);
  entries.replaceChildren();
  status.textContent = from.value && through.value && from.value > through.value ? '收录起日应早于或等于止日。'
    : remaining.length ? '' : '当前筛选条件下没有条目。';
  status.hidden = !status.textContent;
  appendPage();
}

function setOptions(name, options) {
  const select = filters.elements[name];
  select.replaceChildren(new Option('全部', ''), ...options.map(([label, value]) => new Option(label, value)));
}

function facets(editions) {
  const items = editions.flatMap(edition => edition.items);
  const topics = new Map();
  for (const item of items) {
    const path = topicPath(item);
    for (const [index, part] of path.entries()) topics.set(part.id, {
      part, index, sort: path.slice(0, index + 1).map(value => value.label).join('\t'),
    });
  }
  const byLabel = (left, right) => left.localeCompare(right, 'zh-CN');
  const choices = [...topics.values()].sort((a, b) => byLabel(a.sort, b.sort));
  setOptions('topic', choices.map(({ part, index }) => ['　'.repeat(index) + part.label, part.id]));
  const optionsFor = key => [...new Map(items.flatMap(item => item[key] ?? []).map(name => [folded(name), name])).entries()]
    .sort((a, b) => byLabel(a[1], b[1])).map(([key, name]) => [name, key]);
  setOptions('author', optionsFor('authors'));
  setOptions('organization', optionsFor('organizations'));
  setOptions('project', optionsFor('projects'));
  setOptions('issue', editions.map(edition => [edition.date, edition.date]));
}

document.querySelector('#view-title').textContent = viewTitle;
document.title = viewTitle + ' · AI Infra';
filters.elements.view.value = view;
document.querySelector('#issue-filter').hidden = !historyView;
document.querySelector('#reset-filters').href = historyView ? './?view=history' : './';
for (const tab of document.querySelectorAll('[data-view]')) {
  const destination = tab.dataset.view;
  if (destination === view) tab.setAttribute('aria-current', 'page');
  else tab.removeAttribute('aria-current');
  const shared = new URLSearchParams(params);
  shared.delete('issue');
  if (destination === 'history') shared.set('view', destination);
  else shared.delete('view');
  tab.href = './' + (shared.size ? '?' + shared : '');
}
const workbench = URL.parse(document.querySelector('meta[name=workbench-url]').content);
if (workbench && (workbench.protocol === 'https:'
  || (workbench.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(workbench.hostname)))) {
  for (const [tab, label] of [['watch', '关注名单'], ['papers', '论文方向']]) {
    workbench.searchParams.set('tab', tab);
    const link = node('a', '', label);
    link.href = workbench.href;
    document.querySelector('.site-nav').append(link);
  }
}

try {
  const feedUrl = new URL(document.querySelector('meta[name=feed-url]').content, location.href);
  const response = await fetch(feedUrl, { credentials: 'omit' });
  if (!response.ok) throw new Error('Feed request failed');
  const feed = await response.json();
  if (feed.schemaVersion !== 1 || !Array.isArray(feed.editions)) throw new Error('Unsupported feed schema');
  const editions = historyView ? feed.editions.slice(1) : feed.editions.slice(0, 1);
  if (editions.length) {
    facets(editions);
    for (const name of filterNames) if (params.has(name)) filters.elements[name].value = params.get(name);
    filters.querySelector('.filter-more').open = ['issue', 'topic', 'author', 'organization', 'project', 'from', 'through']
      .some(name => filters.elements[name].value);
    document.querySelector('#more').addEventListener('click', appendPage);
    render(editions);
    filters.hidden = false;
  } else status.textContent = historyView ? '暂无公开的历史资讯。' : '暂无公开期次。';
} catch {
  status.textContent = '日报数据暂时无法读取，请刷新重试。';
}
