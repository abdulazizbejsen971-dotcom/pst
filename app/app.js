/* PST: окно */
(async () => {
  'use strict';
  const P = self.PST,
    F = self.PSTFiles,
    $ = (i) => document.getElementById(i),
    KEY = 'pst.v1';
  const el = (t, p = {}, ...k) => {
    const e = document.createElement(t);
    for (const [a, v] of Object.entries(p)) a in e && a !== 'list' ? (e[a] = v) : e.setAttribute(a, v);
    e.append(...k.filter((x) => x !== null && x !== undefined && x !== ''));
    return e;
  };
  const money = (x) => (x === null ? '' : x.toLocaleString('ru-RU', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₸'),
    ru = (x) => String(x).replace('.', ','),
    today = () => new Date().toLocaleDateString('ru-RU');
  let S = { items: [], title: '', city: 'Алматы', markup: 0, vat: 0, skipped: [] },
    open = new Set(),
    filter = '',
    ai = null,
    search = false,
    photo = false,
    dl = null,
    stop = null;
  const hosted = !!self.claude;

  /* ── Сообщения ── */
  function say(t, bad) {
    const m = $('msg');
    m.className = 'w' + (bad ? ' bad' : '');
    m.textContent = '';
    m.hidden = !t;
    if (t) m.append(el('div', {}, el('span', { textContent: t }), el('button', { textContent: '×', ariaLabel: 'Закрыть', onclick: () => (m.hidden = true) })));
  }
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(S));
    } catch {}
  };

  /* ── Открыть файл ── */
  const pdfLib = async () => {
    const L = await import(new URL('vendor/pdf.min.js', document.baseURI).href);
    L.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href;
    return L;
  };
  const PARSE = `Это спецификация, ведомость или коммерческое предложение. Выпиши все товары по порядку, ничего не пропуская и не придумывая. name название вместе с маркой и размерами как в документе, unit единица, qty число, price цена за единицу из документа или null, sec раздел или "". Итоги и НДС не выписывай. Не можешь прочитать: пропусти и напиши это в unread.
Ответь только JSON: {"rows":[{"name":"","unit":"шт","qty":1,"price":null,"sec":""}],"unread":[""]}`;
  async function aiParse(text, img) {
    say(img ? 'Читаю фото…' : 'Таблицу сам не нашёл, прошу нейронку разобрать…');
    const r = await ai([{ role: 'user', content: PARSE + (text ? '\n\nДокумент:\n' + text.slice(0, 60000) : '') }], { modelTier: 'default', ...(img ? { images: [img] } : {}) });
    const j = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1));
    const rows = [['Наименование', 'Ед.', 'Кол.', 'Цена']];
    let sec = '';
    for (const x of j.rows || []) {
      if (x.sec && x.sec !== sec) rows.push([(sec = String(x.sec)), '', '', '']);
      rows.push([String(x.name || ''), String(x.unit || 'шт'), x.qty ?? '', x.price ?? '']);
    }
    const a = P.fromRows(rows);
    a.skipped.push(...(j.unread || []).filter(Boolean).map((t) => ({ row: '', text: String(t), why: 'нейронка не прочитала' })));
    a.byAi = true;
    return a;
  }
  async function load(f) {
    if (!f) return;
    if (f.size > 30e6) return say('Файл больше 30 МБ, это слишком много.', 1);
    say('Читаю ' + f.name + '…');
    try {
      let r;
      if (/^image\//.test(f.type)) {
        if (!photo) return say('Фото читает только нейронка внутри Claude. Здесь открой Excel, PDF, Word или вставь текст.', 1);
        r = await aiParse('', f);
      } else {
        r = await F.read(f.name, new Uint8Array(await f.arrayBuffer()), pdfLib);
        if (!r.items.length && r.text && ai) r = await aiParse(r.text);
        if (r.scan) return say('В этом PDF нет текста, это скан. Сделай фото листа и открой его здесь внутри Claude, или вставь список текстом.', 1);
      }
      start(r, f.name.replace(/\.\w+$/, ''));
    } catch (e) {
      say('Не получилось открыть: ' + (e.message || e.code || e), 1);
    }
  }
  function start(r, title) {
    if (!r.items.length) return say('Не нашёл позиций с количеством. Нужна таблица со столбцами «Наименование» и «Кол.» или строки вида «Кабель ВВГнг 3х2,5 100 м».', 1);
    S = { ...S, items: r.items, title: title || 'Спецификация', skipped: r.skipped || [] };
    open.clear();
    filter = '';
    show();
    const n = r.items.length;
    say(`Позиций: ${n}.${r.byAi ? ' Разобрала нейронка, сверь список с документом.' : ''}${S.skipped.length ? ` Не понял строк: ${S.skipped.length}, они внизу.` : ''}`);
    save();
  }

  /* ── Показ ── */
  function show() {
    const w = S.items.length > 0;
    $('start').hidden = w;
    $('work').hidden = !w;
    $('bNew').hidden = $('bRep').hidden = !w;
    if (!w) return;
    $('fTitle').value = S.title;
    $('fCity').value = S.city;
    $('fMk').value = ru(S.markup);
    $('fVat').value = ru(S.vat);
    list();
    totals();
  }
  const WORD = { ок: 'тот товар', своя: 'своя цена', проверь: 'проверь', реши: 'выбери сам', 'нет цены': 'нет цены' },
    CLS = { ок: 'ok', своя: 'ok', проверь: 'warn', реши: 'warn', 'нет цены': 'none' };
  function totals() {
    const t = P.totals(S.items, S),
      full = S.markup || S.vat;
    $('totL').textContent = full ? (S.vat ? 'Заказчику с НДС' : 'Заказчику') : 'Закупка';
    $('totV').textContent = money(full ? t.all : t.buy);
    const no = t.c['реши'] + t.c['нет цены'];
    $('totS').textContent = [full ? 'закупка ' + money(t.buy) : '', no ? `без цены позиций: ${no}` : 'цены есть у всех'].filter(Boolean).join(', ');
    const L = $('flt');
    L.textContent = '';
    for (const [k, n, w] of [['', t.n, 'всего'], ['ок', t.c['ок'] + t.c['своя'], 'с ценой'], ['реши', t.c['реши'] + t.c['проверь'], 'решить самому'], ['нет цены', t.c['нет цены'], 'без цены']])
      L.append(
        el('button', { type: 'button', 'aria-pressed': String(filter === k), onclick: () => ((filter = k), list(), totals()) }, el('b', { textContent: n + ' ' }), w),
      );
    const s = $('fSel'),
      v = s.value;
    s.textContent = '';
    s.append(el('option', { value: '', textContent: 'где дешевле' }));
    for (const q of P.sellers(S.items).slice(0, 30)) s.append(el('option', { value: q.seller, textContent: `${q.seller}, позиций: ${q.n}` }));
    s.value = [...s.options].some((o) => o.value === v) ? v : '';
    save();
  }
  const pass = (it) => {
    const s = P.status(it);
    return !filter || s === filter || (filter === 'ок' && s === 'своя') || (filter === 'реши' && s === 'проверь');
  };
  function list() {
    const L = $('list');
    L.textContent = '';
    let sec = '';
    for (const it of S.items) {
      if (!pass(it) && !open.has(it)) continue;
      if (it.sec && it.sec !== sec) L.append(el('div', { className: 'sec', textContent: (sec = it.sec) }));
      L.append(card(it));
    }
    if (!L.children.length) L.append(el('p', { className: 'dim', textContent: 'Таких позиций нет.' }));
    $('skip').textContent = S.skipped.length ? 'Не понял эти строки, добавь их сам, если нужны:\n' + S.skipped.map((s) => `${s.row ? 'строка ' + s.row + ': ' : ''}${s.text} (${s.why})`).join('\n') : '';
  }
  const redo = (it, c) => {
    const Q = 'button,input,a,summary',
      k = [...c.querySelectorAll(Q)].indexOf(document.activeElement),
      n = card(it);
    c.replaceWith(n);
    if (k >= 0) n.querySelectorAll(Q)[k]?.focus({ preventScroll: true });
    totals();
  };
  function card(it) {
    const c = el('article', { className: 'it' + (open.has(it) ? ' open' : '') }),
      p = P.priceOf(it),
      st = P.status(it),
      f = it.own > 0 ? null : (it.offers || [])[it.pick],
      q = el('input', { className: 'in num', value: ru(it.qty), inputMode: 'decimal', ariaLabel: 'Количество, позиция ' + it.n });
    q.onchange = () => {
      const v = P.num(q.value);
      if (v !== null && v >= 0) {
        it.qty = v;
        redo(it, c);
      } else q.value = ru(it.qty);
    };
    const nm = el('div', { className: 'nm' }, it.full),
      sub = [it.busy ? 'ищу цены…' : '', it.old ? `в файле ${money(it.old)}` : '', it.note].filter(Boolean).join(', ');
    if (sub) nm.append(el('small', { textContent: sub }));
    c.append(
      el(
        'div',
        { className: 'ih' },
        el('span', { className: 'n num', textContent: it.n }),
        nm,
        el('label', { className: 'q' }, q, el('span', { textContent: it.unit })),
        el('div', { className: 'r pr num', textContent: money(p) }),
        el('div', { className: 'r s num', textContent: p === null ? '' : money(P.r2(p * it.qty)) }),
        el(
          'button',
          { type: 'button', className: 'sel ' + CLS[st], ariaExpanded: String(open.has(it)), onclick: () => (open.has(it) ? open.delete(it) : open.add(it), redo(it, c)) },
          el('b', { textContent: it.own > 0 ? 'Своя цена' : f ? f.seller : it.offers && it.offers.length ? `Вариантов: ${it.offers.length}` : 'Поставщик' }),
          el('span', { textContent: WORD[st] }),
        ),
      ),
    );
    if (open.has(it)) c.append(offers(it, c));
    return c;
  }
  function offers(it, c) {
    const B = el('div', { className: 'of' }),
      all = it.offers || [],
      one = (o, i) => {
        const r = el('input', { type: 'radio', name: 'o' + it.n, checked: it.pick === i && !(it.own > 0), disabled: o.v === 'no' && o.price === null, onchange: () => ((it.pick = i), (it.own = 0), (it.hand = true), redo(it, c)) });
        const d = el('div', { className: 'd' }, el('b', { textContent: o.seller }), el('br'), o.title || 'без названия');
        if (o.url) d.append(' ', el('a', { href: o.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'открыть сайт' }));
        if (o.why.length) d.append(el('div', { className: o.v === 'no' ? 'x' : 'y', textContent: o.why.join('; ') }));
        return el(
          'label',
          { className: 'o ' + o.v },
          r,
          el('div', { className: 'p num' }, money(o.price), el('small', { textContent: `за ${it.unit}${o.pack > 1 ? `, на сайте ${money(o.price0)} за ${o.unit0 || 'упаковку'}` : ''}${o.date ? ', ' + o.date : ''}` })),
          d,
        );
      };
    all.forEach((o, i) => o.v !== 'no' && B.append(one(o, i)));
    const no = all.map((o, i) => [o, i]).filter(([o]) => o.v === 'no');
    if (no.length) B.append(el('details', { open: no.some(([, i]) => i === it.pick) }, el('summary', { textContent: `Не подошли: ${no.length}` }), ...no.map(([o, i]) => one(o, i))));
    if (!all.length) B.append(el('div', { className: 'dim', textContent: 'Предложений пока нет.' }));
    const own = el('input', { className: 'in num', value: it.own ? ru(it.own) : '', inputMode: 'decimal', placeholder: 'цена, ₸', ariaLabel: 'Своя цена за ' + it.unit });
    own.onchange = () => {
      const v = P.num(own.value);
      it.own = v > 0 ? v : 0;
      redo(it, c);
    };
    const nm = el('input', { className: 'in nmx', value: it.full, ariaLabel: 'Название позиции' });
    nm.onchange = () => {
      if (!P.clean(nm.value)) return (nm.value = it.full);
      it.name = it.full = P.clean(nm.value);
      it.type = '';
      it.a = P.attrs(it.full);
      it.hand = false;
      if (all.length) P.setOffers(it, all.map((o) => ({ ...o, price: o.price0, unit: o.unit0 }))), P.copper(S.items);
      redo(it, c);
    };
    const s = encodeURIComponent(it.full.slice(0, 90));
    B.append(
      el('div', { className: 'own' }, 'Своя цена за ' + it.unit, own, 'Название', nm),
      el(
        'div',
        { className: 'row' },
        search ? el('button', { type: 'button', className: 'b', textContent: 'Искать ещё раз', disabled: !!stop, onclick: () => find([it]) }) : null,
        el('a', { href: 'https://satu.kz/search?search_term=' + s, target: '_blank', rel: 'noopener noreferrer', textContent: 'Посмотреть на Satu' }),
        el('a', { href: 'https://www.google.com/search?q=' + s + encodeURIComponent(' цена ' + S.city), target: '_blank', rel: 'noopener noreferrer', textContent: 'в Google' }),
        el('button', {
          type: 'button',
          className: 'b',
          textContent: 'Убрать позицию',
          onclick: () => {
            S.items.splice(S.items.indexOf(it), 1);
            S.items.forEach((x, i) => (x.n = i + 1));
            open.delete(it);
            S.items.length ? (list(), totals()) : (show(), save());
          },
        }),
      ),
    );
    return B;
  }

  /* ── Поиск цен ── */
  async function find(only) {
    if (stop) return;
    const todo = only || S.items.filter((it) => !(it.own > 0) && !(it.offers || []).some((o) => o.v === 'ok'));
    if (!todo.length) return say('Цены уже есть у всех позиций. Чтобы искать заново, открой позицию и нажми «Искать ещё раз».');
    const parts = [];
    for (let i = 0; i < todo.length; i += 3) parts.push(todo.slice(i, i + 3));
    stop = new AbortController();
    let done = 0,
      err = '',
      empty = 0;
    const bar = $('prog');
    bar.hidden = false;
    bar.firstChild.style.width = '3%';
    $('bFind').disabled = true;
    $('bStop').hidden = false;
    say(`Ищу цены: 0 из ${todo.length}. Это может занять несколько минут, окно не закрывай.`);
    const my = stop,
      work = async () => {
        while (parts.length && !my.signal.aborted && !err) {
          const g = parts.shift();
          g.forEach((it) => (it.busy = true));
          list();
          for (let k = 0; ; k++) {
            try {
              const r = await ai(P.ask(g, S), { webSearch: true, modelTier: 'default', signal: my.signal, cache: false });
              const src = (r.sources || []).filter((s) => /^https?:/.test(s.url));
              const n = P.applyAnswer(S.items, r.text, { date: today(), sources: src, only: g, keep: true });
              if (!n) empty++;
              break;
            } catch (e) {
              if (my.signal.aborted) break;
              if (e.code === 'rate_limited' && k < 2) {
                say('Слишком часто, жду минуту и продолжаю…');
                await new Promise((q) => setTimeout(q, 60000));
                continue;
              }
              if (!e.code && k < 1) continue; // ответ не разобрался, ещё раз
              if (!e.code) {
                empty++;
                break;
              }
              err = { not_granted: 'Ты не разрешил странице звать Claude. Обнови страницу и нажми «Разрешить».', rate_limited: 'Лимит Claude на сейчас кончился. Найденное сохранено, продолжи позже.', usage_limited: 'Лимит Claude на сейчас кончился. Найденное сохранено, продолжи позже.', session_expired: 'Войди в Claude заново.' }[e.code] || 'Поиск остановился: ' + (e.message || e.code);
              break;
            }
          }
          g.forEach((it) => delete it.busy);
          done += g.length;
          bar.firstChild.style.width = Math.round((done / todo.length) * 100) + '%';
          list();
          totals();
          if (!err && !my.signal.aborted) say(`Ищу цены: ${done} из ${todo.length}.`);
        }
      };
    await Promise.all([work(), work()]);
    const cut = my.signal.aborted;
    stop = null;
    S.items.forEach((it) => delete it.busy);
    bar.hidden = true;
    $('bFind').disabled = false;
    $('bStop').hidden = true;
    list();
    totals();
    const t = P.totals(todo, S);
    say(err || `${cut ? 'Остановлено. ' : ''}Точно нашёл: ${t.c['ок']} из ${todo.length}.${t.c['реши'] ? ` Решить самому: ${t.c['реши']}.` : ''}${t.c['нет цены'] ? ` Без цены: ${t.c['нет цены']}.` : ''}\nПеред закупкой открой ссылки: цена на сайте могла поменяться.`, !!err);
  }

  /* ── Окошко с текстом ── */
  function dlg(h, p, text, ok, fn, ro) {
    $('dH').textContent = h;
    $('dP').textContent = p;
    $('dT').value = text;
    $('dT').readOnly = !!ro;
    $('dOk').textContent = ok;
    $('dOk').onclick = fn;
    $('dlg').showModal();
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText($('dT').value);
      $('dOk').textContent = 'Скопировано';
    } catch {
      $('dT').select();
      $('dP').textContent = 'Сам скопировать не смог. Текст выделен, скопируй его.';
    }
  };
  async function give(name, data) {
    if (dl) {
      try {
        await dl.save({ filename: name, data: new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) });
      } catch (e) {
        if (e.code !== 'declined') say('Не сохранилось: ' + (e.message || e.code), 1);
      }
      return;
    }
    if (hosted) return say('Здесь файл сохранить нельзя. Открой PST в браузере или в приложении Claude.', 1);
    const u = URL.createObjectURL(new Blob([data]));
    el('a', { href: u, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  }

  /* ── Кнопки ── */
  $('file').onchange = (e) => {
    load(e.target.files[0]);
    e.target.value = '';
  };
  for (const [n, on] of [['dragenter', 1], ['dragover', 1], ['dragleave', 0], ['drop', 0]])
    addEventListener(n, (e) => {
      e.preventDefault();
      $('drop').classList.toggle('on', !!on);
      if (n === 'drop' && e.dataTransfer.files[0]) load(e.dataTransfer.files[0]);
    });
  $('bTxt').onclick = () => {
    const r = P.fromText($('txt').value);
    if (!r.items.length && ai && $('txt').value.trim()) return aiParse($('txt').value).then((a) => start(a, 'Список'), (e) => say('Не получилось: ' + (e.message || e.code), 1));
    start(r, 'Список');
  };
  $('bDemo').onclick = () => {
    const d = JSON.parse(JSON.stringify(self.PSTDemo));
    S = { ...S, ...d, skipped: [] };
    show();
    say('Пример: щит дома и монтаж. Цены настоящие, с сайтов поставщиков на 30.12.2026.');
  };
  $('bNew').onclick = () => {
    if (stop) stop.abort();
    const old = S;
    S = { ...S, items: [], skipped: [] };
    show();
    say('');
    save();
    const m = $('msg');
    m.hidden = false;
    m.append(el('div', {}, el('span', { textContent: 'Прошлая таблица закрыта.' }), el('button', { textContent: 'Вернуть', style: 'font-size:15px;color:var(--link)', onclick: () => ((S = old), show(), say('')) })));
  };
  $('bRep').onclick = () => {
    const nm = (S.title || 'Спецификация').replace(/×/g, 'х').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'Спецификация';
    give(nm + ' PST.xlsx', F.report(S.items, { ...S, date: today() }));
  };
  $('bFind').onclick = () => find();
  $('bStop').onclick = () => stop && stop.abort();
  $('bAsk').onclick = () => {
    const L = S.items.filter((it) => !(it.own > 0) && !(it.offers || []).some((o) => o.v === 'ok'));
    dlg('Задание для нейронки', 'Вставь его в любую нейронку с поиском в интернете. Её ответ вставь сюда кнопкой «Вставить ответ», PST сам проверит товары и цены.', P.ask(L.length ? L : S.items, S), 'Скопировать', copy, 1);
  };
  $('bAns').onclick = () =>
    dlg('Ответ нейронки', 'Вставь ответ целиком.', '', 'Применить', () => {
      try {
        const n = P.applyAnswer(S.items, $('dT').value, { date: today(), keep: true });
        $('dlg').close();
        list();
        totals();
        say(`Цены пришли для позиций: ${n}.`);
      } catch (e) {
        $('dP').textContent = e.message + '. Нужен JSON из ответа целиком.';
      }
    });
  $('bMail').onclick = () => {
    const L = S.items.filter((it) => P.priceOf(it) === null);
    dlg('Письмо поставщику', L.length ? 'Здесь позиции без цены.' : 'Цены есть у всех, поэтому здесь весь список.', P.letter(L.length ? L : S.items), 'Скопировать', copy, 0);
  };
  $('fPrice').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const r = await F.read(f.name, new Uint8Array(await f.arrayBuffer()), pdfLib),
        q = P.fromPrice(S.items, r.rows || [], f.name.replace(/\.\w+$/, ''), today());
      list();
      totals();
      say(q.rows ? `В прайсе строк с ценой: ${q.rows}. Подошло позиций: ${q.hit}.` : 'В прайсе не нашёл столбцы «Наименование» и «Цена».', !q.rows);
    } catch (x) {
      say('Прайс не открылся: ' + x.message, 1);
    }
  };
  $('bAdd').onclick = () => {
    const it = { n: S.items.length + 1, pos: '', name: 'Новая позиция', type: '', full: 'Новая позиция', unit: 'шт', qty: 1, note: '', sec: '', old: null, vendor: '', offers: [], pick: -1 };
    it.a = P.attrs(it.full);
    S.items.push(it);
    open.add(it);
    filter = '';
    list();
    totals();
    const x = $('list').lastChild.querySelector('.nmx');
    x.focus();
    x.select();
  };
  $('dNo').onclick = () => $('dlg').close();
  $('fTitle').onchange = (e) => ((S.title = e.target.value.trim()), save());
  $('fCity').onchange = (e) => ((S.city = e.target.value.trim() || 'Алматы'), save());
  for (const [id, k, max] of [['fMk', 'markup', 500], ['fVat', 'vat', 50]])
    $(id).onchange = (e) => {
      const v = P.num(e.target.value || '0');
      if (v !== null && v >= 0 && v <= max) S[k] = v;
      e.target.value = ru(S[k]);
      totals();
    };
  $('fSel').onchange = (e) => {
    const s = e.target.value;
    for (const it of S.items) {
      if (it.own > 0 || !it.offers) continue;
      const i = s ? it.offers.findIndex((o) => o.seller === s && o.v !== 'no') : -1;
      it.pick = i >= 0 ? i : it.offers.length && it.offers[0].v === 'ok' ? 0 : -1;
      it.hand = i >= 0;
    }
    list();
    totals();
  };

  /* ── Запуск ── */
  const hot = self.claude && self.claude.hot;
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    if (o && Array.isArray(o.items)) S = { ...S, ...o };
  } catch {}
  if (hot && hot.snapshot) hot.snapshot(() => ({ S }));
  const boot = (d) => {
    if (d && d.S && Array.isArray(d.S.items)) S = d.S;
    show();
  };
  hot && hot.ready ? hot.ready(boot) : boot(hot && hot.data);
  const mode = () => {
    $('bFind').hidden = !search;
    $('bAsk').className = $('bAns').className = 'b';
    if (!search) $('bAsk').classList.add('go');
    $('dropHint').textContent = photo ? 'Excel, PDF, Word, CSV или фото' : 'Excel, PDF, Word, CSV';
    $('note').textContent = search ? 'Цены ищет Claude в интернете, это расходует твой лимит.' : 'Своей нейронки у этой страницы нет. Цены можно взять из прайса поставщика или через любую нейронку: PST даст готовое задание и проверит её ответ.';
    if (S.items.length) list();
  };
  $('more').open = innerWidth > 760;
  mode();
  if (self.claude && self.claude.use) {
    self.claude.use('downloads').then((x) => (dl = x), () => {});
    self.claude.use('sample').then(
      async (x) => {
        if (!x) return;
        ai = x;
        try {
          const l = await x.limits();
          search = !!l.webSearch;
          photo = !!l.images;
        } catch {}
        mode();
      },
      () => {},
    );
  }
})();
