
        let pageLifetime;
        function mountPage() {
          pageLifetime?.abort();
          const signal = (pageLifetime = new AbortController()).signal;
          const onPage = (target, type, handler, options) => target.addEventListener(type, handler, { ...options, signal });
onPage(document, 'click', event => {
  const link = event.target.closest?.('.figure-preview');
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const modal = document.createElement('dialog');
  modal.className = 'figure-viewer';
  modal.setAttribute('aria-label', link.getAttribute('aria-label'));
  const image = link.querySelector('img').cloneNode();
  image.loading = 'eager';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭';
  const full = document.createElement('a');
  full.href = link.href;
  full.target = '_blank';
  full.rel = 'noreferrer';
  full.textContent = '查看原图';
  const tools = document.createElement('div');
  tools.append(full, close);
  modal.append(image, tools);
  modal.addEventListener('click', e => { if (e.target !== full) modal.close(); });
  modal.addEventListener('close', () => modal.remove(), { once: true });
  document.querySelector('main').append(modal);
  modal.showModal();
});
function hideBrokenFigure(img) {
  if (img?.matches?.('.figure-preview img')) img.closest('.feed-figure').hidden = true;
}
onPage(document, 'error', event => hideBrokenFigure(event.target), { capture: true });
for (const img of document.querySelectorAll('.figure-preview img')) {
  if (img.complete && !img.naturalWidth) hideBrokenFigure(img);
}

const reviewMessages = {
  archive: '已归档', restore: '已取消归档', delete: '已删除',
};
function restoredLinks(status, links) {
  if (!links.length) return;
  if (links.length === 1) {
    links[0].textContent = '查看已恢复条目';
    status.append(' ', links[0]);
    return;
  }
  const group = document.createElement('details');
  const heading = document.createElement('summary');
  heading.textContent = '查看已恢复条目';
  group.append(heading);
  for (const link of links) {
    const row = document.createElement('div');
    row.append(link);
    group.append(row);
  }
  status.append(group);
}
for (const form of document.querySelectorAll('form[data-review]')) {
  const message = form.querySelector('[role=status]');
  const results = form.dataset.review === 'list' ? document.querySelector('[data-review-results]') : null;
  const batchActions = form.querySelector('[data-review-actions]');
  const batchButtons = [...batchActions?.querySelectorAll('button[type=submit]') ?? []];
  const batchPicker = form.querySelector('[data-batch-labels]');
  const batchLabel = batchPicker?.querySelector('[name=newLabels]');
  const countButton = form.querySelector('.batch-count');
  const selectionList = form.querySelector('#batch-selection');
  const selectedRows = new Map();
  let saving = false;
  function syncBatchActions() {
    for (const button of batchButtons) button.disabled = saving || !selectedRows.size || (button.value === 'label' && !selectedLabelValues(batchPicker).length);
  }
  function syncSelection() {
    if (!results) return;
    // Keep the card checkboxes authoritative, including restored pages and partial saves.
    for (const [input, row] of selectedRows) {
      if (input.checked && results.contains(input)) continue;
      row.remove();
      selectedRows.delete(input);
    }
    for (const input of results.querySelectorAll('input[name=reviewItem]:checked')) {
      if (selectedRows.has(input)) continue;
      const card = input.closest('[data-review-row]');
      const title = card.querySelector('h2').textContent;
      const row = document.createElement('li');
      const jump = document.createElement('a');
      jump.href = '#' + card.id;
      jump.textContent = title;
      jump.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        selectionList.querySelector('[aria-current]')?.removeAttribute('aria-current');
        jump.setAttribute('aria-current', 'location');
        card.tabIndex = -1;
        card.focus({ preventScroll: true });
        window.scrollBy(0, card.getBoundingClientRect().top - form.getBoundingClientRect().height - 8);
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.setAttribute('aria-label', '取消选择 ' + title);
      remove.addEventListener('click', () => {
        const next = row.nextElementSibling ?? row.previousElementSibling;
        input.click();
        (next?.querySelector('button') ?? input).focus({ preventScroll: true });
      });
      row.append(jump, remove);
      selectedRows.set(input, row);
      // Append in selection order without moving the user's current reading position.
      selectionList.append(row);
    }
    batchActions.hidden = !selectedRows.size;
    countButton.textContent = '已选 ' + selectedRows.size + ' 条';
    syncBatchActions();
  }
  if (results) {
    countButton.addEventListener('click', () => {
      selectionList.hidden = !selectionList.hidden;
      countButton.setAttribute('aria-expanded', String(!selectionList.hidden));
    });
    results.addEventListener('change', event => {
      if (event.target.matches('input[name=reviewItem]')) syncSelection();
    });
    batchPicker?.addEventListener('input', syncBatchActions);
    batchLabel?.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      const button = batchButtons.find(button => button.value === 'label');
      if (!button.disabled) form.requestSubmit(button);
    });
    onPage(window, 'pageshow', syncSelection);
    syncSelection();
  }
  let retry = null;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || !event.submitter || event.submitter.disabled) return;
    const controls = [...form.elements];
    const single = event.submitter.hasAttribute('data-single-review') ? event.submitter.closest('[data-review-row]') : null;
    const moveFocus = single && document.activeElement === event.submitter;
    const adjacent = moveFocus && (single.nextElementSibling ?? single.previousElementSibling);
    const feedback = single?.querySelector('.single-review-status') ?? message;
    const marked = single
      ? [single.querySelector('input[name=reviewItem]')]
      : controls.filter(input => input.name === 'reviewItem' && (input.type === 'hidden' || input.checked));
    if (!marked.length) { message.textContent = '请至少选择一条。'; return; }
    const action = event.submitter.value;
    if (action === 'label') {
      saving = true;
      syncBatchActions();
      feedback.textContent = '正在添加标签…';
      try {
        const count = await applyBatchLabels(marked, selectedLabelValues(batchPicker));
        clearLabelPicker(batchPicker);
        feedback.textContent = '已给 ' + count + ' 条资讯添加标签。';
      } catch (error) { feedback.textContent = error.message || '标签保存失败'; }
      finally {
        saving = false;
        syncBatchActions();
        batchLabel.focus({ preventScroll: true });
      }
      return;
    }
    if (action === 'delete' && !window.confirm('删除所选 ' + marked.length + ' 条？这些条目的归档、编辑和评论将被清除。')) return;

    const note = form.querySelector('input[name=note]')?.value ?? '';
    const selection = marked.map(item => ({ itemId: item.value, expectedVersion: Number(item.dataset.version) }));
    const key = JSON.stringify({ selection, note, action });
    const requests = retry?.key === key ? retry.requests
      : selection.map(item => ({ ...item, requestId: crypto.randomUUID(), action, note }));
    retry = { key, requests };
    const buttons = controls.filter(control => control.type === 'submit');
    saving = true;
    for (const button of buttons) button.disabled = true;
    feedback.textContent = '正在保存…';
    try {
      const response = await fetch('/api/review/decisions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: requests }),
      });
      const output = await response.json();
      if (!response.ok) throw new Error(output.error);
      const failed = [];
      const restored = [];
      let saved = 0;
      for (const [index, item] of output.items.entries()) {
        if (item.ok) {
          saved++;
          const row = marked[index].closest('[data-review-row]');
          if (item.restoredUrl) {
            const link = document.createElement('a');
            link.href = item.restoredUrl;
            link.textContent = row?.querySelector('h2')?.textContent || '条目 ' + (index + 1);
            restored.push(link);
          }
          row?.remove();
        } else failed.push(item.error);
      }
      if (saved && form.isConnected && form.dataset.review === 'detail') {
        if (action === 'delete') {
          location.assign(document.querySelector('.site-nav a[href^="/archive"]')?.href ?? '/archive');
          return;
        }
        const response = await fetch(location.href, { signal });
        if (!response.ok) throw new Error(reviewMessages[action] + '，但页面更新失败。');
        const page = new DOMParser().parseFromString(await response.text(), 'text/html');
        const current = document.querySelector('main');
        const next = page.querySelector('main');
        if (!next) throw new Error(reviewMessages[action] + '，但页面更新失败。');
        if (signal.aborted || !form.isConnected) return;
        const scroll = window.scrollY;
        const oldRevisions = current.querySelector('.previous-revisions');
        const newRevisions = next.querySelector('.previous-revisions');
        if (oldRevisions?.open && newRevisions) newRevisions.open = true;
        const status = next.querySelector('form[data-review] [role=status]');
        if (status) {
          status.textContent = reviewMessages[action];
          restoredLinks(status, restored);
        }
        current.replaceWith(next);
        window.scrollTo(0, scroll);
        mountPage();
        return;
      }
      const remaining = results?.querySelectorAll('[data-review-row]').length;
      if (results && remaining === 0) {
        const empty = document.createElement('p');
        empty.className = 'card';
        empty.textContent = '当前筛选条件下没有条目。';
        if (!document.querySelector('[data-history-next]:not([hidden])')) results.replaceChildren(empty);
      }
      message.textContent = [saved ? reviewMessages[action] + ' ' + saved + ' 条。' : '', ...new Set(failed)].filter(Boolean).join(' ');
      restoredLinks(message, restored);
      if (single && !saved) feedback.textContent = message.textContent;
    } catch (error) { feedback.textContent = error.message || '保存失败'; }
    finally {
      saving = false;
      for (const button of buttons) button.disabled = false;
      syncSelection();
      if (moveFocus && form.isConnected && document.activeElement === document.body) {
        const target = single.isConnected ? event.submitter : adjacent?.querySelector('[data-single-review]')
          ?? document.querySelector('[data-history-next]:not([hidden])') ?? message;
        if (target === message) message.tabIndex = -1;
        target.focus();
      }
    }
  });
}

const historyNext = document.querySelector('[data-history-next]');
if (historyNext) {
  const results = document.querySelector('[data-review-results]');
  const status = document.querySelector('[data-history-status]');
  let loading = false;
  historyNext.addEventListener('click', async event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (loading) return;
    loading = true;
    historyNext.setAttribute('aria-disabled', 'true');
    status.textContent = '正在加载…';
    try {
      const url = new URL(historyNext.href);
      url.pathname = '/api/history/page';
      const response = await fetch(url);
      if (!response.ok) throw new Error();
      const { html, next } = await response.json();
      const template = document.createElement('template');
      template.innerHTML = html;
      const existing = new Set([...results.querySelectorAll('[data-review-row]')].map(row => row.id));
      const added = [...template.content.children].filter(row => !existing.has(row.id));
      results.append(...added);
      if (added.length) {
        results.dispatchEvent(new CustomEvent('history:append', { bubbles: true, detail: added }));
        added[0].tabIndex = -1;
        if (document.activeElement === historyNext) added[0].focus({ preventScroll: true });
      }
      if (next) historyNext.setAttribute('href', next);
      else historyNext.hidden = true;
      status.textContent = added.length ? '' : '没有更多条目。';
    } catch { status.textContent = '加载失败，请重试。'; }
    finally {
      loading = false;
      historyNext.removeAttribute('aria-disabled');
    }
  });
}

function selectedTrackingTags(input) {
  return new Set(new FormData(input.form).getAll('category').map(name => name.toLowerCase()));
}

const trackingTagChoices = [...(document.getElementById('tracking-tag-names')?.content.querySelectorAll('button') ?? [])];
const trackingTagName = option => option.dataset.trackingTagOption;
const trackingTagKey = value => value.normalize('NFKC').trim().toLowerCase();

function updateTrackingTagSuggestions(input) {
  const query = trackingTagKey(input.value.split(/[,，]/).at(-1));
  const selected = selectedTrackingTags(input);
  const matches = trackingTagChoices.filter(option => {
    const name = trackingTagKey(trackingTagName(option));
    return !selected.has(name) && (name.includes(query) || trackingTagKey(option.textContent).includes(query));
  });
  input.closest('[data-tracking-tag-add]').querySelector('[data-tracking-tag-options]')
    .replaceChildren(...matches.map(option => option.cloneNode(true)));
}

function appendTrackingTag(input, name, label, persisted) {
  const group = input.closest('[data-tracking-tags]');
  const add = input.closest('[data-tracking-tag-add]');
  const chip = document.getElementById('tracking-tag-chip').content.firstElementChild.cloneNode(true);
  chip.querySelector('input').value = name;
  chip.querySelector('span').textContent = label;
  chip.querySelector('button').setAttribute('aria-label', '移除' + group.dataset.trackingTags + ' ' + label);
  chip.toggleAttribute('data-persisted-tracking-tag', persisted);
  add.before(chip);
}

function addTrackingTags(input, value) {
  const selected = selectedTrackingTags(input);
  const additions = [];
  for (const piece of value.split(/[,，]/)) {
    const typed = piece.normalize('NFKC').trim();
    if (!typed) continue;
    const key = trackingTagKey(typed);
    const option = trackingTagChoices.find(choice =>
      trackingTagKey(trackingTagName(choice)) === key || trackingTagKey(choice.textContent) === key);
    const name = option ? trackingTagName(option) : typed;
    if (selected.has(trackingTagKey(name))) continue;
    additions.push({ name, label: option?.textContent ?? name });
    selected.add(trackingTagKey(name));
  }
  if (!additions.length) return;

  const typed = input.value;
  const finish = () => {
    if (input.value === typed) input.value = '';
    updateTrackingTagSuggestions(input);
    if (input.closest('[data-tracking-tag-add]').open && document.activeElement === document.body) {
      input.focus({ preventScroll: true });
    }
  };
  if (!input.form.elements.namedItem('version')) {
    input.form.dataset.unsaved = '';
    for (const { name, label } of additions) appendTrackingTag(input, name, label, false);
    finish();
    input.focus({ preventScroll: true });
    return;
  }

  void updateTrackingTags(input.form, 'add', { values: additions.map(item => item.name) }, (result, badges) => {
    const created = new Set(result.added);
    for (const badge of badges?.children ?? []) {
      const name = badge.dataset.trackingTagKey;
      if (!created.has(name)) continue;
      appendTrackingTag(input, name, badge.textContent, true);
      if (!trackingTagChoices.some(option => trackingTagKey(trackingTagName(option)) === trackingTagKey(name))) {
        const option = document.createElement('button');
        option.type = 'button';
        option.dataset.trackingTagOption = name;
        const wrapper = badges.cloneNode(false);
        wrapper.append(badge.cloneNode(true));
        option.append(wrapper);
        trackingTagChoices.push(option);
      }
    }
    finish();
  });
}

function removeTrackingTag(button) {
  const chip = button.closest('.label-chip-group');
  const picker = button.closest('[data-tracking-tags]').querySelector('[data-tracking-tag-add] > summary');
  if (!chip.hasAttribute('data-persisted-tracking-tag')) {
    button.form.dataset.unsaved = '';
    chip.remove();
    picker.focus({ preventScroll: true });
    return;
  }

  const restoreFocus = document.activeElement === button;
  void updateTrackingTags(button.form, 'remove', { category: chip.querySelector('input[name=category]').value }, () => {
    chip.remove();
    if (restoreFocus && document.activeElement === document.body) picker.focus({ preventScroll: true });
  });
}

async function updateTrackingTags(form, action, change, onSaved) {
  const section = form.closest('.listing-column');
  if (section.dataset.saving) return;
  const status = form.querySelector('[data-settings-status]');
  const version = form.elements.namedItem('version');
  const scope = new URL(form.getAttribute('action'), location.href).searchParams.get('tab');
  const focused = document.activeElement;
  const controls = [...form.querySelectorAll('[data-remove-tracking-tag], [data-tracking-tag-option], [data-add-tracking-tag]')]
    .filter(control => !control.disabled);
  const verb = action === 'add' ? '添加' : '移除';
  section.dataset.saving = '1';
  for (const control of controls) control.disabled = true;
  status.removeAttribute('data-error');
  status.textContent = '正在' + verb + '…';
  try {
    const response = await fetch('/api/settings/tracking-tags/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
      body: JSON.stringify({ scope, id: form.elements.namedItem('id').value, version: version.value, ...change }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || '标签' + verb + '失败，请重试。');
    if (signal.aborted || !form.isConnected) return;
    version.value = result.version;
    const summary = form.closest('.settings-row').querySelector(':scope > summary');
    const previous = summary.querySelector(':scope > .repository-badges');
    const badges = new DOMParser().parseFromString(result.badges, 'text/html').body.firstElementChild;
    if (previous && badges) previous.replaceWith(badges);
    else if (previous) previous.remove();
    else if (badges) summary.querySelector('strong').after(badges);
    onSaved(result, badges);
    status.textContent = '已' + verb;
  } catch (error) {
    if (signal.aborted) return;
    status.dataset.error = '';
    status.textContent = error instanceof TypeError ? '暂时无法确认' + verb + '结果，请刷新后查看。' : error.message;
  } finally {
    for (const control of controls) control.disabled = false;
    delete section.dataset.saving;
    if (controls.includes(focused) && focused.isConnected && document.activeElement === document.body) focused.focus({ preventScroll: true });
  }
}

onPage(document, 'input', event => {
  if (event.target.matches('[data-tracking-tag-input]')) updateTrackingTagSuggestions(event.target);
});
onPage(document, 'click', event => {
  const active = document.querySelector('[data-tracking-tag-add][open]');
  if (active && !active.contains(event.target)) active.open = false;
  const picker = event.target.closest('[data-tracking-tag-add]');
  if (picker) {
    const input = picker.querySelector('[data-tracking-tag-input]');
    if (!picker.open && event.target.closest('summary')) {
      updateTrackingTagSuggestions(input);
      requestAnimationFrame(() => { if (picker.open) input.focus({ preventScroll: true }); });
    }
    const option = event.target.closest('[data-tracking-tag-option]');
    if (option || event.target.closest('[data-add-tracking-tag]'))
      addTrackingTags(input, option ? trackingTagName(option) : input.value);
  }
  const remove = event.target.closest('[data-remove-tracking-tag]');
  if (remove) removeTrackingTag(remove);
});
onPage(document, 'keydown', event => {
  const picker = event.target.closest('[data-tracking-tag-add][open]');
  if (!picker || event.isComposing) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    picker.open = false;
    picker.querySelector('summary').focus();
  } else if (event.key === 'Enter' && event.target.matches('[data-tracking-tag-input]')) {
    event.preventDefault();
    addTrackingTags(event.target, event.target.value);
  }
});

onPage(document, 'submit', event => {
  const confirmation = event.submitter?.dataset.confirmRemove;
  if (confirmation && !window.confirm(confirmation)) event.preventDefault();
});

// Keep unsaved controls in this page only. A direction can contain several independent forms.
function markSettingsDraft(event) {
  const form = event.target.form;
  if (form?.matches('[data-settings-save]:not([data-model-settings])')) form.dataset.unsaved = '';
}
onPage(document, 'input', markSettingsDraft);
onPage(document, 'change', markSettingsDraft);

function retainSettingsDrafts(section, replacement, submitted) {
  const key = form => form.elements.namedItem('id')?.value
    ? 'edit:' + form.elements.namedItem('id').value
    : 'add:' + (form.elements.namedItem('directionId')?.value ?? '');
  const incoming = new Map([...replacement.querySelectorAll('[data-settings-save]')].map(form => [key(form), form]));
  for (const draft of section.querySelectorAll('[data-settings-save][data-unsaved]')) {
    if (draft === submitted) continue;
    const next = incoming.get(key(draft));
    const changed = !next || next.elements.namedItem('version')?.value !== draft.elements.namedItem('version')?.value;
    const original = draft.closest('details');
    if (next) {
      const owner = next.closest('details');
      if (owner && original?.open) owner.open = true;
      // Retain the original version so an older draft cannot overwrite a concurrent edit.
      next.replaceWith(draft);
    } else {
      const orphan = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = original?.querySelector('summary strong')?.textContent ?? '未保存的输入';
      orphan.className = 'settings-row';
      orphan.open = true;
      for (const button of draft.querySelectorAll('button')) button.disabled = true;
      orphan.append(title, draft);
      replacement.prepend(orphan);
    }
    const status = draft.querySelector('[data-settings-status]');
    if (status) {
      status.toggleAttribute('data-error', changed);
      status.textContent = changed ? '此项已更新或移除。你的输入已保留，请先复制再刷新。' : '尚未保存';
    }
  }
}

onPage(document, 'submit', async event => {
  const form = event.target;
  if (event.defaultPrevented || !form.matches('[data-settings-save]')) return;
  event.preventDefault();
  const section = form.closest('.listing-column');
  if (section.dataset.saving) return;
  const button = event.submitter;
  const row = form.closest('.settings-row, .settings-candidate') ?? form.closest('details');
  const restoreFocus = document.activeElement === button;
  const data = new URLSearchParams(button ? new FormData(form, button) : new FormData(form));
  const status = form.querySelector('[data-settings-status]') ?? form.appendChild(document.createElement('span'));
  status.classList.add('repository-save-status');
  status.setAttribute('role', 'status');
  status.removeAttribute('data-error');
  status.textContent = form.hasAttribute('data-paper-topic') && !['remove', 'disable'].includes(data.get('action')) ? '正在验证关键词…' : '正在保存…';
  section.dataset.saving = '1';
  if (button) button.disabled = true;
  try {
    const response = await fetch(form.getAttribute('action'), { method: 'POST', body: data, signal });
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (signal.aborted || !section.isConnected) return;
    if (!response.ok) {
      status.dataset.error = '';
      status.textContent = page.querySelector('[role=alert]')?.textContent || '保存失败，请重试。';
      return;
    }
    const replacement = page.querySelector('.listing-column');
    if (!replacement) throw new Error('Missing settings panel');
    const anchor = [row, row?.nextElementSibling, row?.previousElementSibling].find(item => item?.id && page.getElementById(item.id));
    const top = anchor?.getBoundingClientRect().top;
    const scroll = window.scrollY;
    const saved = row?.id ? page.getElementById(row.id) : null;
    if (row?.matches('.settings-row') && saved) saved.open = row.open;
    const focusSaved = restoreFocus && document.activeElement === document.body;
    const editing = section.querySelector('form[data-unsaved] :focus');
    retainSettingsDrafts(section, replacement, form);
    if (section.hasAttribute('data-watch-settings') && response.redirected) history.replaceState(history.state, '', response.url);
    section.replaceWith(replacement);
    if (anchor) window.scrollBy(0, document.getElementById(anchor.id).getBoundingClientRect().top - top);
    else window.scrollTo(0, scroll);
    mountPage();
    if (editing?.isConnected) editing.focus({ preventScroll: true });
    if (focusSaved) {
      const control = saved?.querySelector('button[type=submit]:not(.danger)')
        ?? (anchor ? document.getElementById(anchor.id)?.querySelector('summary, button') : replacement.querySelector('h2'));
      if (control) {
        if (control.matches('h2')) control.tabIndex = -1;
        control.focus({ preventScroll: true });
      }
    }
  } catch {
    if (!signal.aborted) {
      status.dataset.error = '';
      status.textContent = '暂时无法确认保存结果，请刷新后查看。';
    }
  } finally {
    if (button) button.disabled = false;
    delete section.dataset.saving;
    if (restoreFocus && form.isConnected && document.activeElement === document.body) button.focus({ preventScroll: true });
  }
});

onPage(document, 'submit', async event => {
  const form = event.target;
  if (event.defaultPrevented || !form.matches('[data-manual-prepare], [data-manual-confirm]')) return;
  event.preventDefault();
  const button = event.submitter ?? form.querySelector('button[type=submit]');
  if (button.disabled) return;
  const confirming = form.hasAttribute('data-manual-confirm');
  const status = form.querySelector('[role=status]') ?? form.appendChild(document.createElement('p'));
  status.setAttribute('role', 'status');
  status.textContent = confirming ? '正在归档…' : '正在读取来源并生成草稿…';
  const data = new URLSearchParams(new FormData(form));
  button.disabled = true;
  try {
    const response = await fetch(form.getAttribute('action'), {
      method: 'POST', body: data, signal, headers: { Accept: confirming ? 'application/json' : 'text/html' },
    });
    if (response.ok && confirming) {
      const { location: destination } = await response.json();
      if (!signal.aborted) location.assign(destination);
      return;
    }
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (signal.aborted || !form.isConnected) return;
    if (!response.ok) {
      status.textContent = page.querySelector('[role=alert]')?.textContent || '提交失败，请重试。';
      return;
    }
    const current = form.closest('.manual-archive-card');
    const next = page.querySelector('.manual-archive-card');
    if (!next) throw new Error('Missing archive draft');
    const top = current.getBoundingClientRect().top;
    current.replaceWith(next);
    window.scrollBy(0, next.getBoundingClientRect().top - top);
    mountPage();
    next.tabIndex = -1;
    next.focus({ preventScroll: true });
  } catch {
    if (!signal.aborted) status.textContent = '暂时无法确认提交结果，请刷新后查看。';
  } finally {
    button.disabled = false;
  }
});

const modelForm = document.querySelector('[data-model-settings]');
if (modelForm) {
  const provider = modelForm.elements.provider;
  const model = modelForm.elements.model;
  const base = modelForm.elements.baseUrl;
  const key = modelForm.elements.apiKey;
  const keyStatus = modelForm.querySelector('[data-model-key-status]');
  const profiles = JSON.parse(modelForm.querySelector('[data-model-profiles]').dataset.modelProfiles);
  const test = modelForm.querySelector('[data-model-test]');
  const result = modelForm.querySelector('[data-model-status]');
  function showCredentialState() {
    const normalized = URL.parse(base.value.trim())?.href.replace(/\/+$/, '');
    const configured = profiles.find(profile => profile.provider === provider.value &&
      (provider.value !== 'openai-compatible' || profile.baseUrl === normalized));
    const hasKey = configured?.hasKey === true;
    keyStatus.hidden = !hasKey;
    key.placeholder = hasKey ? '••••••••' : '';
  }
  function showProviderFields() {
    const codex = provider.value === 'codex';
    const custom = provider.value === 'openai-compatible';
    for (const row of modelForm.querySelectorAll('[data-model-api]')) row.hidden = codex;
    modelForm.querySelector('[data-model-base]').hidden = !custom;
    model.required = base.required = custom;
    base.disabled = !custom;
    model.placeholder = provider.value === 'deepseek' ? 'deepseek-flash' : '';
    test.hidden = codex;
    showCredentialState();
  }
  provider.addEventListener('change', () => {
    const configured = profiles.find(profile => profile.provider === provider.value);
    model.value = configured?.model ?? '';
    base.value = configured?.baseUrl ?? '';
    modelForm.elements.jsonMode.value = configured?.jsonMode ?? 'object';
    key.value = '';
    result.textContent = '';
    showProviderFields();
  });
  base.addEventListener('input', showCredentialState);
  showProviderFields();
  modelForm.addEventListener('submit', async event => {
    if (event.submitter !== test) return;
    event.preventDefault();
    const body = new URLSearchParams(new FormData(modelForm));
    body.set('action', 'test');
    test.disabled = true;
    result.textContent = '正在测试连接…';
    try {
      const response = await fetch(modelForm.getAttribute('action'), { method: 'POST', headers: { Accept: 'application/json' }, body });
      const data = await response.json();
      if (result.textContent) result.textContent = response.ok ? data.message : data.error;
    } catch {
      if (result.textContent) result.textContent = '连接测试未完成，请重试。';
    } finally { test.disabled = false; }
  });
}

const watchSettings = document.querySelector('[data-watch-settings]');
if (watchSettings) {
  const links = [...watchSettings.querySelectorAll('[data-watch-view]')];
  const panels = [...watchSettings.querySelectorAll('[data-watch-panel]')];
  const viewField = watchSettings.querySelector('.settings-search [name=view]');
  const clearSearch = watchSettings.querySelector('[data-watch-clear]');
  function updateWatchForm(form) {
    const kind = form.elements.namedItem('kind');
    const organization = kind && kind.value !== 'person';
    const arxiv = form.elements.namedItem('arxivEnabled');
    form.classList.toggle('watch-form-organization', Boolean(organization));
    if (arxiv) arxiv.disabled = Boolean(organization);
    for (const input of form.querySelectorAll('[data-watch-paper-proof] input')) input.disabled = !arxiv?.checked || arxiv.disabled;
  }
  for (const form of watchSettings.querySelectorAll('[data-watch-form]')) updateWatchForm(form);
  watchSettings.addEventListener('change', event => {
    const field = event.target;
    if (field.matches('[name=arxivEnabled], [name=kind]') && field.form?.hasAttribute('data-watch-form')) updateWatchForm(field.form);
  });

  function showWatchView() {
    const pending = new URLSearchParams(location.search).get('view') === 'candidates';
    const current = pending ? 'candidates' : 'following';
    for (const link of links) {
      if (link.dataset.watchView === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    for (const panel of panels) panel.hidden = panel.dataset.watchPanel !== current;
    viewField.disabled = !pending;
    if (clearSearch) clearSearch.href = '/configure?tab=watch' + (pending ? '&view=candidates' : '');
  }

  for (const link of links) link.addEventListener('click', event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.getAttribute('aria-current') === 'page') return;
    history.pushState(null, '', link.href);
    showWatchView();
  });
  onPage(window, 'popstate', showWatchView);
}

const sharedFilters = document.querySelector('[data-shared-filters]');
if (sharedFilters) {
  const more = sharedFilters.querySelector('.filter-more');
  const tags = sharedFilters.querySelector('.tag-filter');
  const toggle = sharedFilters.querySelector('.filter-toggle');
  const selected = sharedFilters.querySelector('.selected-filters');
  const sections = sharedFilters.querySelectorAll('.filter-kind, .filter-actions, .tag-filter, .filter-more');
  toggle.setAttribute('aria-controls', [...sections].map((section, index) => section.id ||= 'filter-section-' + index).join(' '));
  toggle.hidden = false;
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
    syncListLinks();
  });
  function syncCompactFilters(query) {
    const labels = query.getAll('label');
    const count = labels.length + ['kind', 'topicId', 'organization', 'author', 'project', 'from', 'through'].filter(key => query.has(key)).length;
    toggle.textContent = (toggle.getAttribute('aria-expanded') === 'true' ? '收起' : '筛选') + (count ? '（' + count + '）' : '');
    if (labels.length === selected.childElementCount && labels.every((label, index) => selected.children[index].value === label)) return;
    selected.replaceChildren(...labels.map(label => {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.value = label;
      remove.className = 'secondary';
      remove.setAttribute('aria-label', '取消标签筛选 ' + label);
      remove.textContent = label + ' ×';
      remove.addEventListener('click', () => {
        const input = [...tags.querySelectorAll('input[name="label"]')].find(option => option.value === label);
        if (input) input.click();
      });
      return remove;
    }));
  }
  const listPaths = new Set(['/inbox', '/history', '/archive']);
  const links = [...document.querySelectorAll('.site-nav a, [data-filter-destination]')]
    .filter(link => listPaths.has(new URL(link.href).pathname));
  sharedFilters.addEventListener('formdata', ({ formData }) => {
    formData.set('filterPanel', more.open ? 'open' : 'closed');
    formData.set('labelPanel', tags && !tags.hidden ? 'open' : 'closed');
    const project = sharedFilters.elements.project;
    if (project.value && project.selectedOptions[0]?.disabled) formData.set('project', project.value);
    const months = Number(formData.get('months'));
    if (!Number.isSafeInteger(months) || months < 1) formData.delete('months');
  });
  function syncListLinks() {
    const query = new URLSearchParams();
    for (const [name, value] of new FormData(sharedFilters)) {
      if (value.trim()) query.append(name, value);
    }
    syncCompactFilters(query);
    for (const link of links) {
      const url = new URL(link.href);
      url.search = query.toString();
      link.href = url.href;
    }
  }
  sharedFilters.addEventListener('input', syncListLinks);
  sharedFilters.addEventListener('change', syncListLinks);
  more.addEventListener('toggle', syncListLinks);
  tags?.addEventListener('change', event => {
    if (event.target.matches('input[name="label"]')) sharedFilters.requestSubmit();
  });
  if (tags) onPage(document, 'click', event => {
    const link = event.target.closest('[data-archive-label]');
    if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const option = [...tags.querySelectorAll('input[name="label"]')].find(input => input.value === link.dataset.archiveLabel);
    if (!option) return;
    event.preventDefault();
    option.checked = true;
    sharedFilters.requestSubmit();
  });
  onPage(window, 'pageshow', syncListLinks);
  syncListLinks();
}

function setupPicker(control, details) {
  const summary = details.querySelector('summary');
  function close() {
    details.open = false;
    summary.focus({ preventScroll: true });
  }
  onPage(document, 'click', event => {
    if (details.open && !event.composedPath().includes(control)) details.open = false;
  });
  control.addEventListener('keydown', event => {
    if (details.open && event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });
  return close;
}

const pickerKey = value => value.normalize('NFKC').trim().toLowerCase();

function pickerSearch(details, render) {
  const search = details.querySelector('input[type=search]');
  search.addEventListener('input', () => render(pickerKey(search.value)));
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    const choices = render(pickerKey(search.value));
    if (choices.length === 1) choices[0].click();
    else choices[0]?.focus();
  });
  details.addEventListener('toggle', () => {
    if (details.open) {
      search.value = '';
      render('');
    }
  });
}

function pickerChoice(label, select) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary picker-choice';
  button.textContent = label;
  button.addEventListener('click', select);
  return button;
}

for (const control of document.querySelectorAll('[data-filter-picker]')) {
  const select = control.querySelector('select');
  const details = control.querySelector('details');
  const summary = details.querySelector('summary');
  const empty = details.querySelector('.picker-empty');
  const close = setupPicker(control, details);

  function updateLabel() {
    const label = select.selectedOptions[0]?.textContent ?? '全部';
    summary.firstElementChild.textContent = label;
    summary.setAttribute('aria-label', control.dataset.filterPicker + ' · ' + label);
  }

  const choices = [...select.options].filter(option => !option.disabled).map(option => ({
    option,
    button: pickerChoice(option.textContent, () => {
      select.value = option.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      updateLabel();
      close();
    }),
  }));
  details.querySelector('.picker-options').append(...choices.map(choice => choice.button));
  pickerSearch(details, query => {
    const shown = [];
    for (const { button, option } of choices) {
      button.hidden = Boolean(query && (!option.value || !pickerKey(option.textContent).includes(query)));
      button.setAttribute('aria-pressed', String(option.selected));
      if (!button.hidden) shown.push(button);
    }
    empty.hidden = shown.length > 0;
    return shown;
  });
  updateLabel();
  select.hidden = true;
  details.hidden = false;
}

for (const control of document.querySelectorAll('.topic-control[data-topics]')) {
  const nodes = JSON.parse(control.dataset.topics);
  const byId = new Map(nodes.map(node => [node.id, node]));
  const groups = new Map();
  for (const node of nodes) {
    if (!groups.has(node.parentId)) groups.set(node.parentId, []);
    groups.get(node.parentId).push(node);
  }
  const input = control.querySelector('input[name=topicId]');
  const clear = control.querySelector('[data-topic-clear]');
  const details = control.querySelector('details');
  const summary = details.querySelector('summary');
  const empty = details.querySelector('.picker-empty');
  const close = setupPicker(control, details);
  const rows = new Map();
  let previousExpansion;

  function parents(node) {
    const path = [];
    for (let parent = byId.get(node?.parentId); parent; parent = byId.get(parent.parentId)) path.unshift(parent);
    return path;
  }

  function updateSelection() {
    const node = byId.get(input.value);
    if (clear) clear.hidden = !node;
    summary.firstElementChild.textContent = node?.label ?? '全部';
    summary.title = node ? [...parents(node), node].map(part => part.label).join(' / ') : '全部';
    summary.setAttribute('aria-label', '主题 · ' + summary.title);
    for (const [id, entry] of rows) entry.choice.setAttribute('aria-pressed', String(id === input.value));
  }

  function select(id) {
    input.value = id;
    updateSelection();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    close();
  }

  function tree(parentId) {
    const list = document.createElement('ul');
    list.className = 'topic-tree';
    for (const node of groups.get(parentId) ?? []) {
      const item = document.createElement('li');
      const choice = pickerChoice(node.label, () => select(node.id));
      const row = document.createElement('div');
      row.className = 'topic-row';
      let branch, toggle;
      if (groups.has(node.id)) {
        branch = tree(node.id);
        toggle = pickerChoice('', () => setOpen(rows.get(node.id), branch.hidden));
        toggle.className = 'secondary topic-toggle';
        row.append(toggle);
      }
      row.append(choice);
      item.append(row);
      if (branch) item.append(branch);
      const entry = { node, item, choice, branch, toggle };
      rows.set(node.id, entry);
      if (branch) setOpen(entry, false);
      list.append(item);
    }
    return list;
  }

  function setOpen({ node, branch, toggle }, open) {
    branch.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', (open ? '收起 ' : '展开 ') + node.label);
  }

  details.querySelector('.topic-options').append(tree(''));
  for (const node of parents(byId.get(input.value))) setOpen(rows.get(node.id), true);
  updateSelection();

  pickerSearch(details, query => {
    const matches = query ? nodes.filter(node => pickerKey(node.label).includes(query) || pickerKey(node.id).includes(query)) : nodes;
    const matching = new Set(matches.map(node => node.id));
    const expanded = new Set(matches.flatMap(node => parents(node).map(parent => parent.id)));
    if (query && !previousExpansion) previousExpansion = new Set([...rows].filter(([, row]) => row.branch && !row.branch.hidden).map(([id]) => id));
    for (const [id, entry] of rows) {
      const { node, item, branch } = entry;
      item.hidden = Boolean(query && !matching.has(id) && !expanded.has(id) && !parents(node).some(parent => matching.has(parent.id)));
      if (branch && previousExpansion) setOpen(entry, query ? expanded.has(id) || matching.has(id) : previousExpansion.has(id));
    }
    if (!query) previousExpansion = undefined;
    empty.hidden = matches.length > 0;
    return query ? matches.map(node => rows.get(node.id).choice) : [];
  });
  clear?.addEventListener('click', () => select(''));
}
function renderSectionMath(container) {
  window.renderMathInElement?.(container, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false },
      { left: '$', right: '$', display: false },
    ],
    throwOnError: false,
    trust: false,
    maxSize: 20,
  });
}

function renderSectionText(container, content, html) {
  if (html) {
    container.innerHTML = html;
    renderSectionMath(container);
    return;
  }
  const paragraphs = content ? content.split(/\n\s*\n/) : ['待补充'];
  container.replaceChildren(...paragraphs.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    paragraph.classList.toggle('muted', !content);
    return paragraph;
  }));
  renderSectionMath(container);
}

function setSectionEditing(section, open) {
  const form = section.querySelector('.section-editor');
  const menu = section.querySelector('.section-menu');
  const content = form.elements.content;
  const text = section.querySelector('.section-text');
  if (open) {
    content.value = content.defaultValue;
    content.style.minHeight = Math.min(360, text.offsetHeight) + 'px';
    form.querySelector('[role=status]').textContent = '';
  }
  text.hidden = open;
  form.hidden = !open;
  menu.open = false;
  menu.hidden = open;
  (open ? content : menu.querySelector('summary')).focus({ preventScroll: true });
}

for (const container of document.querySelectorAll('.entry-section .section-text, .feed-text')) renderSectionMath(container);

const outlineLinks = document.querySelectorAll('.entry-outline a');
function markOutlineLink() {
  for (const link of outlineLinks) {
    if (location.hash === link.hash) {
      link.setAttribute('aria-current', 'location');
      link.closest('details').open = true;
      const earlierRevision = link.closest('.previous-revisions');
      if (earlierRevision && !earlierRevision.open) {
        earlierRevision.open = true;
        document.getElementById(location.hash.slice(1))?.scrollIntoView();
      }
    } else link.removeAttribute('aria-current');
  }
}
if (outlineLinks.length) {
  onPage(window, 'hashchange', markOutlineLink);
  markOutlineLink();
}

const sectionMenus = document.querySelectorAll('.section-menu');
const menuQuotes = new WeakMap();
for (const menu of sectionMenus) {
  const summary = menu.querySelector('summary');
  const captureQuote = () => {
    const selection = window.getSelection();
    const text = menu.closest('.entry-section').querySelector('.section-text');
    const quote = text.contains(selection?.anchorNode) && text.contains(selection?.focusNode) ? String(selection).trim() : '';
    menuQuotes.set(menu, quote);
  };
  summary.addEventListener('pointerdown', captureQuote);
  summary.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') captureQuote();
  });
  menu.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return;
    event.stopPropagation();
    menu.open = false;
    summary.focus({ preventScroll: true });
  });
}
if (sectionMenus.length) onPage(document, 'click', event => {
  for (const menu of sectionMenus) if (!menu.contains(event.target)) menu.open = false;
});

for (const section of document.querySelectorAll('.entry-section[data-section]')) {
  const editor = section.querySelector('.section-editor');
  const cancel = editor.querySelector('[data-edit-cancel]');
  section.querySelector('.section-edit').addEventListener('click', () => setSectionEditing(section, true));
  cancel.addEventListener('click', () => setSectionEditing(section, false));
  editor.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || cancel.disabled) return;
    event.stopPropagation();
    setSectionEditing(section, false);
  });
}

function showSavedSection(form, result) {
  const section = form.closest('.entry-section');
  const revision = section.closest('.revision');
  const editorVersion = revision.querySelector('[data-editor-version]');
  if (result.version >= Number(form.elements.version.value)) {
    for (const input of revision.querySelectorAll('input[name=version]')) input.value = result.version;
    editorVersion.hidden = false;
    editorVersion.textContent = '用户编辑';
  }
  form.elements.content.defaultValue = result.content;
  renderSectionText(section.querySelector('.section-text'), result.content, result.html);
  setSectionEditing(section, false);
}

let activeCommentDrawer = null;
function setCommentScope(drawer) {
  const section = drawer.querySelector('select[name=section]').value;
  let count = 0;
  for (const comment of drawer.querySelectorAll('[data-comment-section]')) {
    comment.hidden = section !== 'entry' && comment.dataset.commentSection !== section;
    if (!comment.hidden) count++;
  }
  drawer.querySelector('[data-no-comments]').hidden = count > 0;
}

function closeComments(restoreFocus = true) {
  if (!activeCommentDrawer) return;
  const { drawer, trigger } = activeCommentDrawer;
  drawer.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  activeCommentDrawer = null;
  if (restoreFocus) (trigger.closest('.section-menu')?.querySelector('summary') ?? trigger).focus({ preventScroll: true });
}

for (const drawer of document.querySelectorAll('.comment-drawer')) {
  const form = drawer.querySelector('[data-entry-form="comment"]');
  drawer.querySelector('[data-close-comments]').addEventListener('click', () => closeComments());
  form.elements.section.addEventListener('change', () => {
    form.elements.quote.value = '';
    setCommentScope(drawer);
  });
}

for (const trigger of document.querySelectorAll('.section-comment')) {
  trigger.addEventListener('click', () => {
    const menu = trigger.closest('.section-menu');
    const selection = menu ? menuQuotes.get(menu) ?? '' : '';
    if (menu) menu.open = false;
    const drawer = trigger.closest('.revision').querySelector('.comment-drawer');
    const form = drawer.querySelector('[data-entry-form="comment"]');
    closeComments(false);
    if (selection || form.elements.section.value !== trigger.dataset.section) form.elements.quote.value = selection.slice(0, 1000);
    form.elements.section.value = trigger.dataset.section;
    setCommentScope(drawer);
    drawer.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    activeCommentDrawer = { drawer, trigger };
    form.elements.body.focus({ preventScroll: true });
  });
}
onPage(document, 'keydown', event => {
  if (event.key === 'Escape') closeComments();
});

function showSavedComment(form, result) {
  const drawer = form.closest('.comment-drawer');
  const list = drawer.querySelector('[data-comment-list]');
  const article = document.createElement('article');
  article.className = 'comment';
  article.dataset.commentSection = result.section;
  const title = document.createElement('strong');
  title.textContent = [...form.elements.section.options].find(option => option.value === result.section)?.textContent ?? '整条';
  article.append(title);
  if (result.quote) {
    const quote = document.createElement('blockquote');
    quote.textContent = result.quote;
    article.append(quote);
  }
  const body = document.createElement('p');
  body.textContent = result.body;
  const time = document.createElement('time');
  time.dateTime = result.created_at_utc;
  time.textContent = result.created_at_utc;
  article.append(body, time);
  list.insertBefore(article, list.querySelector('[data-no-comments]'));
  setCommentScope(drawer);
  list.scrollTop = list.scrollHeight;
  form.elements.quote.value = '';
  form.elements.body.value = '';
  if (!drawer.hidden) form.elements.body.focus({ preventScroll: true });
}

for (const form of document.querySelectorAll('form[data-entry-form]')) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const status = form.querySelector('[role=status]');
    const isSection = form.dataset.entryForm === 'section';
    const route = isSection ? 'section' : 'comments';
    const payload = isSection ? { ...data, version: Number(data.version) } : data;
    const controls = form.querySelectorAll('button[type=submit], [data-edit-cancel], textarea:not([hidden]), select[name=section]');
    if (form.querySelector('button[type=submit]').disabled) return;
    for (const control of controls) control.disabled = true;
    status.textContent = '';
    try {
      const response = await fetch('/api/entries/' + route, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      for (const control of controls) control.disabled = false;
      if (isSection) showSavedSection(form, result);
      else showSavedComment(form, result);
    } catch (error) { status.textContent = error.message; }
    finally { for (const control of controls) control.disabled = false; }
  });
}

let knownLabels = JSON.parse(document.querySelector('#available-labels')?.dataset.labels ?? '[]');
const filterLabels = document.querySelector('[data-filter-labels]');
const updatingLabels = new Set();

function splitLabelInput(value) {
  return value.split(/[,，]/).map(label => label.trim()).filter(Boolean);
}

function selectedLabelValues(picker) {
  const selected = [...picker.querySelectorAll('[data-label-checklist] input:checked')].map(input => input.value);
  return [...new Set([...selected, ...splitLabelInput(picker.querySelector('[name=newLabels]').value)])];
}

function clearLabelPicker(picker) {
  picker.querySelector('[name=newLabels]').value = '';
  for (const input of picker.querySelectorAll('[data-label-checklist] input:checked')) input.checked = false;
  filterLabelPicker(picker);
}

function filterLabelPicker(picker) {
  const query = picker.querySelector('[name=newLabels]').value.split(/[,，]/).at(-1).trim().toLowerCase();
  const options = [...picker.querySelector('[data-label-checklist]').children];
  for (const option of options) {
    const input = option.querySelector('input');
    const value = input?.value ?? option.dataset.addLabel;
    option.hidden = !input?.checked && !value.toLowerCase().includes(query);
  }
  const empty = picker.querySelector('[data-empty-labels]');
  empty.hidden = options.some(option => !option.hidden);
  empty.textContent = options.length ? '没有匹配的标签' : knownLabels.length ? '可用标签已全部添加' : '暂无已有标签';
}

function populateLabelPicker(picker) {
  const checklist = picker.querySelector('[data-label-checklist]');
  const batch = picker.hasAttribute('data-batch-labels');
  const checked = new Set([...checklist.querySelectorAll('input:checked')].map(input => input.value));
  const applied = new Set([...picker.closest('[data-label-entry]')?.querySelectorAll('[data-remove-label]') ?? []]
    .map(button => button.dataset.removeLabel));
  const available = knownLabels.filter(label => !applied.has(label));
  checklist.replaceChildren(...available.map(label => {
    const option = document.createElement(batch ? 'label' : 'button');
    option.className = 'tag-option';
    if (batch) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'visually-hidden';
      input.value = label;
      input.checked = checked.has(label);
      option.append(input);
    } else {
      option.type = 'button';
      option.dataset.addLabel = label;
    }
    const name = document.createElement('span');
    name.className = 'category-badge';
    name.textContent = label;
    let hash = 2166136261;
    for (const char of label.toLowerCase()) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    name.style.setProperty('--category-hue', (hash >>> 0) % 360);
    option.append(name);
    return option;
  }));
  filterLabelPicker(picker);
}

function updateLabelChoices(choices) {
  if (signal.aborted) return;
  knownLabels = choices;
  for (const picker of document.querySelectorAll('.label-add[open]')) populateLabelPicker(picker);
  if (!filterLabels) return;
  const selected = new Set([...filterLabels.querySelectorAll('input:checked')].map(input => input.value));
  filterLabels.replaceChildren(...choices.map(label => {
    const option = document.createElement('label');
    option.className = 'filter-checkbox';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'label';
    input.value = label;
    input.checked = selected.has(label);
    option.append(input, label);
    return option;
  }));
  filterLabels.parentElement.hidden = !choices.length;
}

function labelChip(label, entry) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'label-chip-remove secondary';
  button.dataset.removeLabel = label;
  button.setAttribute('aria-label', '移除标签 ' + label);
  button.textContent = '×';
  const filterable = location.pathname === '/archive' && entry.closest('[data-review-row]');
  const chip = document.createElement(filterable ? 'a' : 'span');
  chip.className = 'chip label-text';
  chip.textContent = label;
  if (filterable) {
    const url = new URL(location.href);
    url.hash = '';
    if (!url.searchParams.getAll('label').includes(label)) url.searchParams.append('label', label);
    url.searchParams.set('labelPanel', 'open');
    chip.dataset.archiveLabel = label;
    chip.href = url.href;
  }
  const group = document.createElement('span');
  group.className = 'label-chip-group';
  group.append(chip, button);
  return group;
}

async function applyBatchLabels(marked, labels) {
  const entries = [...new Set(marked.flatMap(input => [...input.closest('[data-review-row]').querySelectorAll('[data-label-entry]')]))];
  const eventIds = new Set(entries.map(entry => entry.dataset.labelEntry));
  if ([...eventIds].some(id => updatingLabels.has(id))) throw new Error('部分条目的标签正在保存，请稍后重试');
  for (const id of eventIds) updatingLabels.add(id);
  try {
    const response = await fetch('/api/entries/labels/batch', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemIds: marked.map(input => input.value), labels }),
    });
    const output = await response.json();
    if (!response.ok) throw new Error(output.error);
    const updated = new Map(output.items.map(item => [item.eventId, item.labels]));
    for (const entry of document.querySelectorAll('[data-label-entry]')) {
      const current = updated.get(entry.dataset.labelEntry);
      if (current) entry.querySelector('[data-applied-labels]').replaceChildren(...current.map(label => labelChip(label, entry)));
    }
    updateLabelChoices(output.choices);
    return output.items.length;
  } finally {
    for (const id of eventIds) updatingLabels.delete(id);
  }
}

function bindEntryLabels(entry) {
  const eventId = entry.dataset.labelEntry;
  const picker = entry.querySelector('.label-add');
  const summary = picker.querySelector('summary');
  const add = picker.querySelector('form');
  const status = entry.querySelector('[role=status]');
  const input = add.elements.newLabels;

  async function change(action, label, focusTarget) {
    if (updatingLabels.has(eventId)) return;
    updatingLabels.add(eventId);
    const matching = [...document.querySelectorAll('[data-label-entry]')].filter(item => item.dataset.labelEntry === eventId);
    for (const item of matching) for (const control of item.querySelectorAll('button, input')) control.disabled = true;
    status.textContent = '';
    try {
      const response = await fetch('/api/entries/labels?choices', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'add' ? { eventId, action, labels: label } : { eventId, action, label }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      for (const item of matching) item.querySelector('[data-applied-labels]').replaceChildren(...result.labels.map(label => labelChip(label, item)));
      if (action === 'add') add.reset();
      updateLabelChoices(result.choices);
    } catch (error) { status.textContent = error.message || '标签保存失败'; }
    finally {
      for (const item of matching) for (const control of item.querySelectorAll('button, input')) control.disabled = false;
      updatingLabels.delete(eventId);
      if (!signal.aborted && (document.activeElement === document.body || entry.contains(document.activeElement))) {
        const target = focusTarget?.isConnected && picker.open ? focusTarget : summary;
        target.focus({ preventScroll: true });
      }
    }
  }

  add.addEventListener('submit', event => {
    event.preventDefault();
    const labels = splitLabelInput(input.value);
    if (!labels.length) {
      status.textContent = '请输入新标签或选择已有标签';
      input.focus({ preventScroll: true });
      return;
    }
    void change('add', labels, input);
  });
  entry.addEventListener('click', event => {
    const choice = event.target.closest('[data-add-label]');
    if (choice) { void change('add', [choice.dataset.addLabel], input); return; }
    const button = event.target.closest('[data-remove-label]');
    if (button) void change('remove', button.dataset.removeLabel);
  });
  picker.addEventListener('toggle', () => {
    if (!picker.open) return;
    populateLabelPicker(picker);
    input.focus({ preventScroll: true });
  });
  picker.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !picker.open) return;
    event.stopPropagation();
    picker.open = false;
    summary.focus({ preventScroll: true });
  });
}
for (const entry of document.querySelectorAll('[data-label-entry]')) bindEntryLabels(entry);
for (const picker of document.querySelectorAll('[data-batch-labels]')) {
  picker.addEventListener('toggle', () => {
    if (!picker.open) return;
    populateLabelPicker(picker);
    picker.querySelector('[name=newLabels]').focus({ preventScroll: true });
  });
  picker.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !picker.open) return;
    event.stopPropagation();
    picker.open = false;
    picker.querySelector('summary').focus({ preventScroll: true });
  });
}
onPage(document, 'history:append', event => {
  for (const row of event.detail) {
    for (const entry of row.querySelectorAll('[data-label-entry]')) bindEntryLabels(entry);
    for (const container of row.querySelectorAll('.feed-text')) renderSectionMath(container);
  }
});
onPage(document, 'input', event => {
  const picker = event.target.closest('.label-add');
  if (!picker) return;
  if (event.target.matches('[data-label-checklist] input:checked')) {
    picker.querySelector('[name=newLabels]').value = '';
  }
  filterLabelPicker(picker);
});
onPage(document, 'click', event => {
  for (const picker of document.querySelectorAll('.label-add[open]')) {
    if (!event.composedPath().includes(picker)) picker.open = false;
  }
});

for (const setup of document.querySelectorAll('[data-collection-setup]')) {
  const status = setup.querySelector('.setup-status');
  const job = status.dataset.setupJob;
  if (job) {
    const address = '/api/settings/setup/status?job=' + encodeURIComponent(job);
    const poll = async () => {
      try {
        const response = await fetch(address, { signal });
        const update = response.ok ? await response.json() : null;
        if (signal.aborted) return;
        if (response.status === 404 || (update && update.status !== 'running')) {
          location.replace('/configure?tab=setup');
          return;
        }
      } catch {
        if (signal.aborted) return;
      }
      if (!signal.aborted) timer = setTimeout(poll, 2000);
    };
    let timer = setTimeout(poll, 1000);
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    continue;
  }
  const draftId = setup.elements.namedItem('setupDraft')?.value;
  if (draftId) {
    const storageKey = 'ai-infra:setup-selections';
    const choices = [...setup.querySelectorAll('.setup-review input[type="checkbox"]')];
    const keyFor = input => input.dataset.setupChoice || input.name + ':' + input.value;
    const keywords = new Map(choices.filter(input => input.name === 'keyword').map(input => [input.value, input]));
    const summary = setup.querySelector('[data-setup-versions]');
    const versions = summary && JSON.parse(summary.dataset.setupVersions);
    function updateSummary() {
      if (!summary) return;
      const selected = [...keywords.values()].filter(input => input.checked);
      const hits = selected.flatMap(input => versions[input.value] ?? []);
      const added = new Set(hits).size;
      const repeated = hits.length - added;
      summary.textContent = !selected.length ? '未选择关键词组'
        : '已选 ' + selected.length + ' 组，' + (selected.length > 1 ? '合并后' : '') + '新增 ' + added + ' 个论文版本'
          + (repeated ? '，已去除 ' + repeated + ' 次重复命中' : '');
    }
    const links = new Map(choices.filter(input => input.dataset.setupKeywords).map(input => [
      input, JSON.parse(input.dataset.setupKeywords).map(term => keywords.get(term)).filter(Boolean)
    ]));
    let changed = new Map();
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey));
      if (saved?.id === draftId) changed = new Map(saved.choices);
    } catch {}
    const defaultChoice = input => {
      const triggers = links.get(input);
      return input.defaultChecked && (!triggers?.length || triggers.some(keyword => keyword.checked));
    };
    const restore = input => { input.checked = changed.get(keyFor(input)) ?? defaultChoice(input); };
    for (const input of choices) if (!links.has(input)) restore(input);
    for (const input of links.keys()) restore(input);
    updateSummary();
    onPage(setup, 'change', event => {
      const input = event.target;
      if (!choices.includes(input)) return;
      const key = keyFor(input);
      if (input.checked === defaultChoice(input)) changed.delete(key);
      else changed.set(key, input.checked);
      if (input.name === 'keyword') {
        for (const [recommendation, triggers] of links) {
          if (!triggers.includes(input)) continue;
          if (!triggers.some(other => other !== input && other.checked) && recommendation.defaultChecked) {
            changed.delete(keyFor(recommendation));
          }
          restore(recommendation);
        }
        updateSummary();
      }
      try { sessionStorage.setItem(storageKey, JSON.stringify({ id: draftId, choices: [...changed] })); } catch {}
    });
  }
  let submitting = false;
  onPage(setup, 'submit', event => {
    if (submitting) return event.preventDefault();
    submitting = true;
    setup.setAttribute('aria-busy', 'true');
    if (event.submitter?.value === 'analyze') {
      event.submitter.textContent = '分析中';
      status.classList.add('visually-hidden');
      status.textContent = '分析中';
    } else status.textContent = '正在保存采集设置。';
  });
}

}
mountPage();
