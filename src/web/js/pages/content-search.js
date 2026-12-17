import {api} from '../api.js';
import {el, chip, formatDateTime, formatDate, formatTime, pageHead, emptyState} from '../ui.js';
import {platformLabel} from './shared.js';
import {dayStartMs, dayEndMs} from './history-dates.js';

// Keep only form values and page positions in this tab. Never cache originals,
// put a search phrase in the URL, or replay it after a browser reload.
// Separate connections can deliver an aborted request after its replacement.
const tabId = crypto.randomUUID();
let sequence = 0;
let historyForm = null;
let readerForm = null;

export function platformFilter(ctx, all = '') {
  return el('select', {className: 'select select--compact', attrs: {'aria-label': ctx.t('history.filters.platform')}},
    el('option', {value: all, text: ctx.t('common.all')}),
    ctx.state.bootstrap.capabilities.platforms.filter(p => p.state === 'available')
      .map(({id}) => el('option', {value: id, text: platformLabel(id, ctx.t)})));
}

function marked(line) {
  const p = el('p', {className: 'original-text', attrs: {dir: 'auto'}});
  let end = 0;
  for (const [a,b] of line.ranges.sort((x,y) => x[0]-y[0])) {
    if (b <= end) continue;
    p.append(line.text.slice(end, Math.max(end,a)), el('mark', {text: line.text.slice(Math.max(end,a),b)}));
    end = b;
  }
  p.append(line.text.slice(end));
  return p;
}

function clock(ms) {
  const sec = Math.floor(ms / 1000);
  return [Math.floor(sec/3600), Math.floor(sec/60)%60, sec%60].map(n => String(n).padStart(2,'0')).join(':');
}

function anchor(line) {
  return line.eventId ? {eventId: line.eventId} : {trackId: line.trackId, seq: line.seq};
}

function original(ctx, line, open) {
  const {t,locale} = ctx;
  const origin = {youtubeManual:'manual', youtubeAutomatic:'automatic', local:'local'}[line.origin];
  const time = line.eventId
    ? [formatDate(line.time,locale), formatTime(line.time,locale,{seconds:true})].join(' ')
    : `${clock(line.startMs)} – ${clock(line.endMs)}`;
  const meta = line.eventId ? line.viewer : `${line.language} · #${line.trackId} / ${line.seq}`;
  return el('article', {className: 'original-line', dataset: {target: String(Boolean(line.target))}},
    el('div', {className: 'original-meta'},
      chip(t(line.type === 'chat' ? 'transcripts.chat' : 'content.' + (origin || line.type)), line.type === 'paid' ? 'warn' : 'neutral'),
      el('time', {text: time}), meta && el('bdi', {text: meta}),
      open && el('button', {type:'button', className:'link-button', text:t('content.context'), onClick:open})),
    marked(line), line.continuation && original(ctx,line.continuation));
}

function sessionLabel(ctx, s) {
  return [platformLabel(s.platform,ctx.t), s.host, formatDateTime(s.startedAt,ctx.locale),
    s.archived ? ctx.t('history.detail.archivedTitle') : ''].filter(Boolean).join(' · ');
}

export function contentPanel(container, ctx, sessionId = '', params = null) {
  const {t} = ctx;
  const local = Boolean(sessionId);
  const path = '/history/' + encodeURIComponent(sessionId);
  const fromSearch = params?.has('eventId') || params?.has('trackId');
  const locationKey = local ? path + '?' + params : '';
  const initial = fromSearch ? params.has('eventId') ? {eventId:Number(params.get('eventId'))}
    : {trackId:Number(params.get('trackId')), seq:Number(params.get('seq'))} : null;
  const saved = local ? (readerForm?.key === locationKey ? readerForm : null) : historyForm;
  let pages = saved?.pages ?? [];
  const heading = el('div', {className:'original-heading'});
  const info = el('div', {className:'original-info'});
  const status = el('div', {className:'original-status', attrs:{role:'status'}});
  const results = el('div', {className:'original-results'});
  const pager = el('div', {className:'original-pager'});
  const button = (text, onClick, kind = 'secondary') => el('button', {type:'button',className:'button button--'+kind,text,onClick});
  const field = (text,control) => el('label', {className:'filter-field'}, el('span',{className:'filter-label',text}),control);
  const keyword = el('input',{type:'search',className:'input history-search-input',placeholder:t(local?'content.within':'content.placeholder'),
    attrs:{maxlength:120,autocomplete:'off',spellcheck:'false','aria-label':t('content.search')}});
  const source = el('select',{className:'select'}, ['all','chat','paid','speech','subtitles']
    .map(value => el('option',{value,text:t(value==='all'?'common.all':'content.'+value)})));
  const platform = platformFilter(ctx);
  const host = el('input',{type:'search',className:'input',autocomplete:'off',placeholder:t('content.host'),maxlength:120});
  const from = el('input',{type:'date',className:'input'});
  const to = el('input',{type:'date',className:'input'});
  const archived = el('input',{type:'checkbox'});
  from.addEventListener('change', () => { to.min = from.value; });
  const controls = {keyword,source,platform,host,from,to};
  if (saved) {
    for (const [key,input] of Object.entries(controls)) input.value = saved.fields[key];
    archived.checked = saved.archived;
    to.min = from.value;
  } else if (fromSearch) keyword.value = historyForm?.request?.term ?? '';

  let active, expiry, request = saved?.request;
  const cancel = button(t('common.cancel'), () => {
    active?.abort();
    active = null;
    cancel.hidden = true;
    status.textContent = t('content.cancelled');
  });
  cancel.hidden = true;
  const reset = button(t('history.filters.reset'), () => {
    active?.abort();
    clearTimeout(expiry);
    for (const input of Object.values(controls)) input.value = input === source ? 'all' : '';
    to.min = '';
    archived.checked = false;
    pages = [];
    request = null;
    if (local) submit();
    else {
      readerForm = null;
      clearSearch();
    }
    keyword.focus();
  }, 'ghost');
  const form = el('form',{className:'card history-toolbar original-form',onSubmit:e=>{
    e.preventDefault();
    submit();
  }},
    el('div',{className:'history-search-row'},keyword,
      el('button',{type:'submit',className:'button button--primary',text:t('common.search')}),cancel,reset),
    el('div',{className:'history-filters'},
      field(t('content.source'),source),
      !local && [field(t('history.filters.platform'),platform),field(t('history.manage.broadcaster'),host),
        field(t('history.filters.from'),from),field(t('history.filters.to'),to),
        el('label',{className:'filter-check'},archived,t('history.filters.includeArchived'))],
      local && button(t('content.read'),()=>{ keyword.value=''; submit(); },'ghost')));
  if (local) {
    container.append(el('div',{className:'original-nav'},
      button(t(fromSearch?'content.back':'history.detail.back'),()=>ctx.navigate(fromSearch?'/history?mode=content':path),'ghost'),
      fromSearch && button(t('content.overview'),()=>ctx.navigate(path),'ghost')),heading,info);
    heading.append(pageHead({title:t('content.read')}));
    source.addEventListener('change',submit);
  }
  container.append(form,status,results,pager);

  function remember() {
    const state = {fields:Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.value])),
      archived: archived.checked, pages, request, key:locationKey};
    if (local) readerForm = state;
    else historyForm = state;
  }

  function submit() {
    if (!local && !keyword.value.trim()) {
      clearSearch();
      keyword.focus();
      status.textContent = t('content.placeholder');
      return;
    }
    pages = [];
    load({sessionId, term:keyword.value.trim(), source:source.value, platform:platform.value,
      broadcaster:host.value.trim(), from:dayStartMs(from.value), to:dayEndMs(to.value),
      includeArchived:archived.checked});
  }

  function open(session, line) {
    if (local) {
      load({sessionId, term:request.term, anchor:anchor(line)});
    } else {
      readerForm = null;
      ctx.navigate(`/history/${encodeURIComponent(session.id)}?read=1&${new URLSearchParams(anchor(line))}`);
    }
  }

  function render(page) {
    const reading = Boolean(request.anchor);
    if (page.session) {
      heading.replaceChildren(pageHead({title:page.session.title || t('content.read'),subtitle:sessionLabel(ctx,page.session)}));
    }
    if (page.coverage) {
      const {chat,voice,processing} = page.coverage;
      info.replaceChildren(...[chat, voice, processing && 'processing'].filter(Boolean)
        .map(key => chip(t('content.'+key),'neutral')));
    }
    const count = page.groups.reduce((n,g)=>n+g.lines.length,0);
    status.textContent = [count ? t('content.page',{n:count}) : '',page.incomplete ? t('content.incomplete') : ''].filter(Boolean).join(' · ');
    if (!count) {
      remember();
      results.append(el('div',{className:'card card--padded'},emptyState({
        title:t(page.missing?'content.expired':'content.none'),body:t('content.limit'),glyph:'⌕'})));
      return;
    }
    for (const {session,lines} of page.groups) {
      const group = el(local?'section':'details',{className:'card original-group',open:!local});
      if (!local) group.append(el('summary',{},
        el('strong',{text:session.title || session.host || platformLabel(session.platform,t)}),
        el('span',{text:sessionLabel(ctx,session)})));
      for (const line of lines) group.append(original(ctx,line,!reading && request.term ? ()=>open(session,line) : null));
      results.append(group);
    }
    if (reading) {
      const {lines,earlier,later} = page.groups[0];
      const move = (line,direction)=>load({...request,anchor:anchor(line),direction});
      if (earlier) pager.append(button(t('content.earlier'),()=>move(lines[0],'before')));
      if (later) pager.append(button(t('content.later'),()=>move(lines.at(-1),'after')));
      if (pages.length) pager.append(button(t('content.back'),()=>load(pages.at(-1)),'ghost'));
    } else {
      if (!request.cursor) request = {...request,cursor:page.first};
      if (pages.at(-1) !== request) pages.push(request);
      if (pages.length > 1) pager.append(button(t('content.prev'),()=>{pages.pop();load(pages.at(-1));}));
      if (page.next) pager.append(button(t('content.next'),()=>load({...request,cursor:page.next})));
    }
    remember();
    const target = results.querySelector('[data-target="true"]');
    if (target) target.scrollIntoView({block:'center'});
    else if (form.getBoundingClientRect().top < 0) form.scrollIntoView({block:'start'});
    if (page.expiresIn) expiry = setTimeout(()=>{
      results.replaceChildren();
      pager.replaceChildren();
      status.textContent = t('content.expired');
    },Math.min(page.expiresIn,2147483647));
  }

  async function load(body) {
    active?.abort();
    clearTimeout(expiry);
    request = body;
    const controller = active = new AbortController();
    results.replaceChildren();
    pager.replaceChildren();
    cancel.hidden = false;
    status.textContent = t('common.loading');
    try {
      // Coalesce rapid submissions before allocating a connection and Worker.
      // Paging and positioning should always respond immediately.
      if (body.term && !body.anchor && !body.cursor) {
        await new Promise(resolve => setTimeout(resolve, 100));
        if (controller.signal.aborted) return;
      }
      const page = await api.post('/api/search/content', {...body, tabId, sequence: ++sequence}, {signal: controller.signal});
      if (!controller.signal.aborted) render(page);
    } catch (error) {
      if (!controller.signal.aborted) {
        status.textContent = ctx.describeError(error);
        pager.append(button(t('common.retry'),error.code === 'SEARCH_EXPIRED' ? submit : ()=>load(body)));
      }
    } finally {
      if (controller === active) cancel.hidden = true;
    }
  }

  function clearSearch() {
    active?.abort();
    clearTimeout(expiry);
    cancel.hidden = true;
    historyForm = null;
    results.replaceChildren();
    pager.replaceChildren();
    status.textContent = '';
  }
  keyword.addEventListener('input', () => {
    if (!keyword.value && !local) clearSearch();
  });
  if (request) load(request);
  else if (initial) load({sessionId,term:keyword.value,anchor:initial});
  else if (local) submit();
  else keyword.focus();

  return () => {
    active?.abort();
    clearTimeout(expiry);
    results.replaceChildren();
  };
}
