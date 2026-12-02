import { folded, searchScore } from './search.js';

const filters = document.querySelector('#filters');
const entries = document.querySelector('#entries');
const status = document.querySelector('#status');
const issue = document.querySelector('#issue');
const kinds = { paper: '论文', release: '发布', technical_update: '技术进展' };
const sections = [['new', '本期新增'], ['recent', '近期补充']];
const dateTime = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' });

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function card(item) {
  const article = node('article', 'entry');
  const badges = node('div', 'entry-meta');
  badges.append(node('span', 'topic', item.topic), node('span', 'kind', kinds[item.kind]));
  article.append(badges, node('h3', '', item.title));
  const meta = node('div', 'credits');
  if (item.published?.precision === 'instant' && Number.isFinite(Date.parse(item.published.utc))) {
    const stamp = dateTime.format(new Date(item.published.utc));
    const time = node('time', '', stamp.slice(0, 10));
    time.dateTime = item.published.utc;
    time.title = stamp + '（北京时间）';
    time.setAttribute('aria-label', time.title);
    meta.append(time);
  } else if (item.published?.precision === 'date') meta.append(node('span', '', item.published.calendarDate));
  if (item.authors.length) meta.append(node('span', '', '作者 ' + item.authors.join('、')));
  if (item.organizations.length) meta.append(node('span', '', '单位 ' + item.organizations.join('、')));
  if (meta.childElementCount) article.append(meta);
  article.append(node('p', 'entry-copy', item.digest));
  const links = node('div', 'sources');
  for (const source of item.sources) {
    const url = URL.parse(source.url);
    if (url?.protocol !== 'https:') continue;
    const link = node('a', '', source.label);
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    links.append(link);
  }
  if (links.childElementCount) article.append(links);
  return article;
}

function topicPath(item) {
  return item.topicPath?.length ? item.topicPath : [{ id: item.topic, label: item.topic }];
}

function renderEdition(edition, matches, showDate) {
  const result = node('section', 'edition');
  if (showDate) result.append(node('h2', 'edition-date', edition.date));
  for (const [key, title] of sections) {
    const subset = matches.filter(item => item.section === key);
    if (!subset.length) continue;
    const group = node('section', 'entry-group');
    const list = node('div', 'entry-list');
    list.append(...subset.map(card));
    group.append(node(showDate ? 'h3' : 'h2', 'group-title', title), list);
    result.append(group);
  }
  return result;
}

function activeEditions(editions) {
  const { issue: date, from, through } = filters.elements;
  return editions.filter(edition => (!date.value || edition.date === date.value)
    && (!from.value || edition.date >= from.value) && (!through.value || edition.date <= through.value));
}

function render(editions) {
  const { topic, keyword, kind, author, organization, from, through } = filters.elements;
  issue.textContent = filters.elements.issue.value ? filters.elements.issue.value + ' · 北京时间' : '全部已公开期次 · 北京时间';
  let total = 0;
  const rendered = activeEditions(editions).flatMap(edition => {
    const matches = edition.items.filter(item => (!topic.value || topicPath(item).some(part => part.id === topic.value))
      && (!kind.value || (kind.value === 'paper') === (item.kind === 'paper'))
      && (!author.value || item.authors.some(name => folded(name) === author.value))
      && (!organization.value || item.organizations.some(name => folded(name) === organization.value)))
      .map(item => ({ item, score: searchScore(keyword.value, item.title,
        [item.digest, ...topicPath(item).map(part => part.label), ...item.authors, ...item.organizations, ...(item.projects ?? [])].join(' ')) }))
      .filter(match => match.score >= 0).sort((a, b) => b.score - a.score).map(match => match.item);
    total += matches.length;
    return matches.length ? [renderEdition(edition, matches, !filters.elements.issue.value)] : [];
  });
  status.textContent = from.value && through.value && from.value > through.value ? '收录起日应早于或等于止日。'
    : total ? '共 ' + total + ' 条' : '没有匹配的资讯。';
  entries.replaceChildren(...rendered);
}

function setOptions(select, empty, options) {
  const previous = select.value;
  select.replaceChildren(new Option(empty, ''), ...options.map(([label, value]) => new Option(label, value)));
  if (options.some(([, value]) => value === previous)) select.value = previous;
}

function updateFacets(editions) {
  const items = activeEditions(editions).flatMap(edition => edition.items);
  const topics = new Map();
  for (const item of items) {
    const path = topicPath(item);
    for (const [index, part] of path.entries()) topics.set(part.id, { part, index, sort: path.slice(0, index + 1).map(value => value.label).join('\t') });
  }
  const byLabel = (left, right) => left.localeCompare(right, 'zh-CN');
  const choices = [...topics.values()].sort((a, b) => byLabel(a.sort, b.sort));
  setOptions(filters.elements.topic, '全部主题', choices.map(({ part, index }) => ['　'.repeat(index) + part.label, part.id]));
  const optionsFor = key => [...new Map(items.flatMap(item => item[key] ?? []).map(name => [folded(name), name])).entries()]
    .sort((a, b) => byLabel(a[1], b[1])).map(([key, name]) => [name, key]);
  setOptions(filters.elements.author, '全部作者', optionsFor('authors'));
  setOptions(filters.elements.organization, '全部单位', optionsFor('organizations'));
}

const workbenchUrl = URL.parse(document.querySelector('meta[name=workbench-url]').content);
if (workbenchUrl && (workbenchUrl.protocol === 'https:'
  || (workbenchUrl.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(workbenchUrl.hostname)))) {
  const navigation = document.querySelector('#workbench');
  for (const [tab, label] of [['watch', '关注名单'], ['papers', '论文方向']]) {
    workbenchUrl.searchParams.set('tab', tab);
    const link = node('a', '', label);
    link.href = workbenchUrl.href;
    navigation.append(link);
  }
  navigation.hidden = false;
}

try {
  const feedUrl = new URL(document.querySelector('meta[name=feed-url]').content, location.href);
  const response = await fetch(feedUrl, { credentials: 'omit' });
  if (!response.ok) throw new Error('Feed request failed');
  const feed = await response.json();
  if (feed.schemaVersion !== 1 || !Array.isArray(feed.editions)) throw new Error('Unsupported feed schema');
  if (feed.editions.length) {
    filters.elements.issue.replaceChildren(new Option('全部期次', ''), ...feed.editions.map(edition => new Option(edition.date, edition.date)));
    filters.elements.issue.value = feed.editions[0].date;
    updateFacets(feed.editions);
    filters.addEventListener('submit', event => {
      event.preventDefault();
      render(feed.editions);
    });
    filters.addEventListener('input', event => {
      if (['from', 'through'].includes(event.target.name)) filters.elements.issue.value = '';
      if (['issue', 'from', 'through'].includes(event.target.name)) updateFacets(feed.editions);
    });
    render(feed.editions);
    filters.hidden = false;
  } else status.textContent = '暂无公开期次。';
} catch {
  status.textContent = '日报数据暂时无法读取，请刷新重试。';
}

