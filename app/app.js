/* PST: окно */
(async () => {
  'use strict';
  const P = self.PST,
    F = self.PSTFiles,
    X = self.PSTReport,
    $ = (i) => document.getElementById(i),
    KEY = 'pst.v1',
    CO = 'pst.company',
    G = self.PSTBase,
    BK = 'pst.base';
  const el = (t, p = {}, ...k) => {
    const e = document.createElement(t);
    for (const [a, v] of Object.entries(p)) a in e && a !== 'list' ? (e[a] = v) : e.setAttribute(a, v);
    e.append(...k.filter((x) => x !== null && x !== undefined && x !== ''));
    return e;
  };
  const money = (x) => (x === null ? '' : x.toLocaleString('ru-RU', { minimumFractionDigits: x % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ₸'),
    ru = (x) => String(x).replace('.', ','),
    today = () => new Date().toLocaleDateString('ru-RU');
  let S = { items: [], title: '', city: 'Алматы', markup: 0, vat: 0, works: [], skipped: [], co: {} },
    open = new Set(),
    filter = '',
    ai = null,
    search = false,
    photo = false,
    dl = null,
    stop = null,
    B = G.fresh(); // база цен и расценки
  const hosted = !!self.claude;

  const localStorageGet = (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };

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

  const keep = () => {
    try {
      localStorage.setItem(BK, JSON.stringify(B));
      return true;
    } catch {
      return false;
    }
  };
  const readBase = (t) => {
    try {
      const o = JSON.parse(t);
      if (o) B = G.tidy(o);
    } catch {}
  };
  /* запомнить найденное; пример в базу не попадает */
  const learn = (L) => !S.demo && G.learn(B, L, today()) && keep();
  /* проект вместе с работами по расценкам */
  const full = () => ({ ...S, works: [...(S.labor ? G.labor(S.items, B.rates).works : []), ...(S.works || [])] });

  /* ── Открыть файл ── */
  const pdfLib = async () => {
    const L = await import(new URL('vendor/pdf.min.js', document.baseURI).href);
    L.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', document.baseURI).href;
    return L;
  };
  const PARSE = `Это спецификация, ведомость или коммерческое предложение. Выпиши все товары по порядку, ничего не пропуская и не придумывая. name название вместе с маркой и размерами как в документе, unit единица, qty число, price цена за единицу из документа или null, sec раздел или "". Итоги и НДС не выписывай. Не можешь прочитать: пропусти и напиши это в unread.
Ответь только JSON: {"rows":[{"name":"","unit":"шт","qty":1,"price":null,"sec":""}],"unread":[""]}`;
  async function aiParse(text, img) {
    say(img ? 'Читаю фото…' : 'Читаю документ…');
    const r = await ai([{ role: 'user', content: PARSE + (text ? '\n\nДокумент:\n' + text.slice(0, 60000) : '') }], { modelTier: 'default', ...(img ? { images: [img] } : {}) });
    const j = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1));
    const rows = [['Наименование', 'Ед.', 'Кол.', 'Цена']];
    let sec = '';
    for (const x of j.rows || []) {
      if (x.sec && x.sec !== sec) rows.push([(sec = String(x.sec)), '', '', '']);
      rows.push([String(x.name || ''), String(x.unit || 'шт'), x.qty ?? '', x.price ?? '']);
    }
    const a = P.fromRows(rows);
    a.skipped.push(...(j.unread || []).filter(Boolean).map((t) => ({ row: '', text: String(t), why: 'не прочитано' })));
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
        if (!photo) return say('Фото здесь не открывается. Подойдёт Excel, PDF, Word или текст.', 1);
        r = await aiParse('', f);
      } else {
        r = await F.read(f.name, new Uint8Array(await f.arrayBuffer()), pdfLib);
        if (!r.items.length && r.text && ai) r = await aiParse(r.text);
        if (r.scan) return say(photo ? 'В этом PDF нет текста, это скан. Открой фото листа или вставь список текстом.' : 'В этом PDF нет текста, это скан. Вставь список текстом.', 1);
      }
      start(r, f.name.replace(/\.\w+$/, ''));
    } catch (e) {
      say('Не получилось открыть: ' + (e.message || e.code || e), 1);
    }
  }
  function start(r, title, from) {
    if (!r.items.length) return say('Позиций с количеством нет. Нужны столбцы «Наименование» и «Кол.» или строки вида «Кабель ВВГнг 3х2,5 100 м».', 1);
    const old = S;
    S = { ...S, items: r.items, title: title || 'Спецификация', skipped: r.skipped || [], works: [], demo: false };
    const hit = B.on ? G.apply(B, S.items, today()) : 0;
    open.clear();
    filter = '';
    show();
    const n = r.items.length;
    say([from || '', r.byAi || S.skipped.length ? `Позиций: ${n}.` : '', r.byAi ? 'Сверь список с документом.' : '', S.skipped.length ? `Не прочитано строк: ${S.skipped.length}. Они под таблицей.` : '', hit ? `Цены из твоей базы: ${hit} из ${n}.` : ''].filter(Boolean).join(' '));
    if (from && old.items.length) $('msg').firstChild.firstChild.after(el('button', { className: 't', textContent: 'Вернуть прежний список', onclick: () => ((S = old), open.clear(), show(), say('')) }));
    save();
  }

  /* ── Показ ── */
  function show() {
    const w = S.items.length > 0;
    $('start').hidden = w;
    $('work').hidden = !w;
    $('bNew').hidden = $('pDown').hidden = $('pPdf').hidden = !w;
    if (!w) return;
    $('fTitle').value = S.title;
    $('fCity').value = S.city;
    list();
    calc();
    totals();
  }
  /* Расчёт для заказчика: поля строятся один раз, суммы обновляет totals() */
  const UN = [['усл.', 'всего'], ['м', 'м'], ['шт', 'шт'], ['м²', 'м²'], ['ч', 'часы'], ['%', '%']];
  function calc() {
    $('cMk').value = S.markup ? ru(S.markup) : '0';
    $('cVatOn').checked = S.vat > 0;
    $('cVat').value = ru(S.vat || 16);
    $('cLab').checked = !!S.labor;
    const W = $('cW');
    W.textContent = '';
    for (const w of S.works || []) {
      const num = (k, label) => {
        const i = el('input', { className: 'in num', value: w[k] ? ru(w[k]) : '', inputMode: 'decimal', ariaLabel: label, placeholder: k === 'qty' ? 'кол.' : w.unit === '%' ? 'от материалов' : 'цена, ₸' });
        i.oninput = () => {
          const v = P.num(i.value || '0');
          w[k] = v !== null && v >= 0 ? v : 0;
          totals();
        };
        return i;
      };
      const nm = el('input', { className: 'in', value: w.name, ariaLabel: 'Название работы', placeholder: 'Монтаж' }),
        un = el('select', { className: 'in', ariaLabel: 'Как считать' }, ...UN.map(([v, t]) => el('option', { value: v, textContent: t }))),
        q = num('qty', 'Количество');
      un.value = w.unit;
      q.style.visibility = w.unit === '%' || w.unit === 'усл.' ? 'hidden' : '';
      nm.oninput = () => ((w.name = nm.value), save());
      un.onchange = () => {
        w.unit = un.value;
        if (w.unit === '%' || w.unit === 'усл.') w.qty = 1;
        calc();
        totals();
        $('cW').children[S.works.indexOf(w)].querySelector('select').focus();
      };
      W.append(el('div', { className: 'wk' }, nm, q, un, num('price', w.unit === '%' ? 'Процент от материалов' : 'Цена'), el('b', { className: 'num' }), el('button', { type: 'button', className: 'x', textContent: '×', ariaLabel: 'Удалить работу', onclick: () => (S.works.splice(S.works.indexOf(w), 1), calc(), totals(), $('bWork').focus()) })));
    }
  }
  function totals() {
    const t = P.totals(S.items, full()),
      no = t.c['реши'] + t.c['нет цены'];
    const J = $('cL');
    J.textContent = '';
    $('cLabS').textContent = '';
    if (S.labor) {
      const l = G.labor(S.items, B.rates);
      const w = P.works({ works: l.works }, t.sell);
      $('cLabS').textContent = money(w.reduce((a, x) => P.r2(a + x.sum), 0));
      for (const x of w) J.append(el('div', { className: 'lb' }, el('span', { textContent: x.name }), el('span', { className: 'num', textContent: `${ru(x.qty)} ${x.unit} × ${money(x.price)}` }), el('span', { className: 'num', textContent: money(x.sum) })));
      if (l.miss.length) J.append(el('details', {}, el('summary', { textContent: `Работа не посчитана, позиций: ${l.miss.length}` }), ...l.miss.map((m) => el('div', { textContent: `${m.n}. ${m.name}: ${m.why}` }))));
    }
    $('cBuy').textContent = money(t.buy);
    $('cMkS').textContent = t.sell - t.buy ? money(P.r2(t.sell - t.buy)) : '';
    (S.works || []).forEach((w, i) => {
      const r = P.works({ works: [w] }, t.sell)[0];
      $('cW').children[i].querySelector('b').textContent = r ? money(r.sum) : 'нет цены';
    });
    $('cVatP').hidden = !S.vat && !$('cVatOn').checked;
    $('cVatS').textContent = S.vat ? money(t.vat) : '';
    $('cAll').textContent = money(t.all);
    $('totV').textContent = money(t.buy);
    $('totS').textContent = [t.all !== t.buy ? `Заказчику ${money(t.all)}` : '', no ? `Без цены: ${no}` : ''].filter(Boolean).join('. ');
    const L = $('flt');
    L.textContent = '';
    for (const [k, n, w] of [['', t.n, 'Все'], ['реши', t.c['реши'] + t.c['проверь'], 'Выбрать поставщика'], ['нет цены', t.c['нет цены'], 'Нет цены']])
      if (n || !k) L.append(el('button', { type: 'button', 'aria-pressed': String(filter === k), textContent: `${w} ${n}`, onclick: () => ((filter = k), list(), totals()) }));
    const s = $('fSel'),
      v = s.value;
    s.textContent = '';
    s.append(el('option', { value: '', textContent: 'Нет, где дешевле' }));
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
    $('skip').textContent = S.skipped.length ? 'Не прочитаны строки:\n' + S.skipped.map((s) => `${s.row ? 'строка ' + s.row + ': ' : ''}${s.text} (${s.why})`).join('\n') : '';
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
      sub = [it.busy ? 'поиск…' : '', it.old ? `в файле ${money(it.old)}` : '', it.note].filter(Boolean).join(', ');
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
          {
            type: 'button',
            className: 'sel ' + { ок: '', своя: '', проверь: 'chk', реши: 'need', 'нет цены': 'no' }[st],
            ariaExpanded: String(open.has(it)),
            onclick: () => (open.has(it) ? open.delete(it) : open.add(it), redo(it, c)),
          },
          el('span', { textContent: it.own > 0 ? 'Своя цена' : f ? f.seller : st === 'реши' ? 'Выбрать' : 'Нет цены' }),
        ),
      ),
    );
    if (open.has(it)) c.append(offers(it, c));
    return c;
  }
  function offers(it, c) {
    const box = el('div', { className: 'of' }),
      all = it.offers || [],
      one = (o, i) => {
        const r = el('input', { type: 'radio', name: 'o' + it.n, checked: it.pick === i && !(it.own > 0), disabled: o.v === 'no' && o.price === null, onchange: () => ((it.pick = i), (it.own = 0), (it.hand = true), learn([it]), redo(it, c)) });
        const d = el('div', { className: 'd' }, o.seller, el('div', {}, (o.src === 'база' ? `Из базы, ${o.date || 'без даты'}. ` : '') + (o.title || '') + ' ', o.url ? el('a', { href: o.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'сайт' }) : ''));
        const w = [...o.why, o.pack > 1 ? `на сайте ${money(o.price0)} за ${o.pack} ${it.unit}` : ''].filter(Boolean).join('; ');
        if (w) d.append(el('div', { className: 'y', textContent: w[0].toUpperCase() + w.slice(1) }));
        return el('label', { className: 'o ' + o.v }, r, el('div', { className: 'p num', textContent: money(o.price) }), d);
      };
    all.forEach((o, i) => o.v !== 'no' && box.append(one(o, i)));
    const no = all.map((o, i) => [o, i]).filter(([o]) => o.v === 'no');
    if (no.length) box.append(el('details', { open: no.some(([, i]) => i === it.pick) }, el('summary', { textContent: `Другой товар: ${no.length}` }), ...no.map(([o, i]) => one(o, i))));
        const own = el('input', { className: 'in num', value: it.own ? ru(it.own) : '', inputMode: 'decimal', ariaLabel: 'Своя цена за ' + it.unit });
    own.onchange = () => {
      const v = P.num(own.value);
      it.own = v > 0 ? v : 0;
      if (!S.demo && G.own(B, it, today())) keep();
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
      if (B.on && !S.demo) G.apply(B, [it], today());
      redo(it, c);
    };
    const s = encodeURIComponent(it.full.slice(0, 90));
    box.append(
      el('div', { className: 'ed' }, el('label', {}, `Своя цена за ${it.unit}, ₸`, own), el('label', {}, 'Наименование', nm)),
      el(
        'div',
        { className: 'row lk' },
        search ? el('button', { type: 'button', className: 't', textContent: 'Искать ещё', disabled: !!stop, onclick: () => find([it]) }) : null,
        el('a', { href: 'https://satu.kz/search?search_term=' + s, target: '_blank', rel: 'noopener noreferrer', textContent: 'Satu' }),
        el('a', { href: 'https://www.google.com/search?q=' + s + encodeURIComponent(' цена ' + S.city), target: '_blank', rel: 'noopener noreferrer', textContent: 'Google' }),
        el('button', {
          type: 'button',
          className: 't',
          textContent: 'Удалить позицию',
          onclick: () => {
            S.items.splice(S.items.indexOf(it), 1);
            S.items.forEach((x, i) => (x.n = i + 1));
            open.delete(it);
            S.items.length ? (list(), totals()) : (show(), save());
          },
        }),
      ),
    );
    return box;
  }

  /* ── Поиск цен ── */
  async function find(only) {
    if (stop) return;
    const todo = only || S.items.filter((it) => !(it.own > 0) && !(it.offers || []).some((o) => o.v === 'ok'));
    if (!todo.length) return say('Цены есть у всех позиций.');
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
    say(`Поиск: 0 из ${todo.length}. Не закрывай страницу. Поиск расходует лимит твоего аккаунта Claude.`);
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
              learn(g);
              break;
            } catch (e) {
              if (my.signal.aborted) break;
              if (e.code === 'rate_limited' && k < 2) {
                say('Пауза одна минута, потом поиск продолжится.');
                await new Promise((q) => setTimeout(q, 60000));
                continue;
              }
              if (!e.code && k < 1) continue; // ответ не разобрался, ещё раз
              if (!e.code) {
                empty++;
                break;
              }
              err = { not_granted: 'Нет разрешения на поиск. Обнови страницу и нажми «Разрешить».', rate_limited: 'Лимит аккаунта закончился. Найденные цены сохранены.', usage_limited: 'Лимит аккаунта закончился. Найденные цены сохранены.', session_expired: 'Войди в Claude заново.' }[e.code] || 'Поиск остановился: ' + (e.message || e.code);
              break;
            }
          }
          g.forEach((it) => delete it.busy);
          done += g.length;
          bar.firstChild.style.width = Math.round((done / todo.length) * 100) + '%';
          list();
          totals();
          if (!err && !my.signal.aborted) say(`Поиск: ${done} из ${todo.length}.`);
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
    say(err || `${cut ? 'Поиск остановлен. ' : ''}Цены найдены: ${t.c['ок']} из ${todo.length}.${t.c['реши'] ? ` Выбрать поставщика: ${t.c['реши']}.` : ''}${t.c['нет цены'] ? ` Нет цены: ${t.c['нет цены']}.` : ''}`, !!err);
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
      $('dP').textContent = 'Текст выделен, скопируй его.';
    }
  };
  async function give(name, data) {
    if (dl) {
      try {
        await dl.save({ filename: name, data: new Blob([data], { type: /pdf$/.test(name) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) });
      } catch (e) {
        if (e.code !== 'declined') say('Не сохранилось: ' + (e.message || e.code), 1);
      }
      return;
    }
    if (hosted) return say('Здесь файл не сохраняется. Открой страницу в браузере.', 1);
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
    S = { ...S, ...d, skipped: [], works: [], demo: true };
    show();
    say('Цены примера взяты с сайтов поставщиков 30.12.2026.');
  };
  $('bNew').onclick = () => {
    if (stop) stop.abort();
    const old = S;
    S = { ...S, items: [], skipped: [], works: [] };
    show();
    say('');
    save();
    if (!old.items.length) return;
    const m = $('msg');
    m.hidden = false;
    m.append(el('div', {}, el('span', { textContent: 'Список закрыт.' }), el('button', { className: 't', textContent: 'Вернуть', onclick: () => ((S = old), show(), say('')) })));
  };
  /* ── Меню ── */
  const pops = ['pDown', 'pPdf', 'pMore'].map($);
  const shut = (keep) => pops.forEach((p) => p !== keep && ((p.lastElementChild.hidden = true), p.firstElementChild.setAttribute('aria-expanded', 'false')));
  for (const p of pops)
    p.firstElementChild.onclick = () => {
      const d = p.lastElementChild;
      shut(p);
      d.hidden = !d.hidden;
      p.firstElementChild.setAttribute('aria-expanded', String(!d.hidden));
      const r = d.getBoundingClientRect();
      if (r.left < 8) d.style.right = r.left - 8 + 'px';
    };
  addEventListener('pointerdown', (e) => !pops.some((p) => p.contains(e.target)) && shut());
  addEventListener('keydown', (e) => e.key === 'Escape' && shut());
  let pdf = false; // какой вариант скачать
  const file = (t) => (S.title || 'Спецификация').replace(/×/g, 'х').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) + ' ' + t + (pdf ? '.pdf' : '.xlsx');
  $('bBuy').onclick = $('bBuyP').onclick = (e) => {
    shut();
    pdf = e.currentTarget.id === 'bBuyP';
    give(file('закупка'), X.purchase(S.items, { ...full(), date: today(), pdf }));
  };
  const FORM = [
    ['Заказчику'],
    ['client', 'Заказчик', 1],
    ['object', 'Объект', 1],
    ['number', 'Номер'],
    ['valid', 'Срок действия', 0, 'до 15.01.2027'],
    ['pay', 'Оплата', 1, 'предоплата 50 %, остаток после поставки'],
    ['delivery', 'Поставка', 1, '5 рабочих дней после оплаты'],
    ['note', 'Примечание', 1],
    ['Твоя компания'],
    ['company', 'Название', 1, 'ТОО «Название»'],
    ['bin', 'БИН'],
    ['phone', 'Телефон'],
    ['email', 'Почта'],
    ['address', 'Адрес'],
    ['post', 'Должность', 0, 'Директор'],
    ['boss', 'Подпись, имя', 0, 'И. И. Иванов'],
  ];
  const OWN = ['company', 'bin', 'phone', 'email', 'address', 'post', 'boss', 'pay', 'delivery'];
  const kpSum = () => {
    const t = P.totals(S.items, full());
    $('kpS').textContent = `${S.vat ? 'Итого с НДС' : 'Итого'} ${money(t.all)}`;
  };
  $('bKp').onclick = $('bKpP').onclick = (e) => {
    shut();
    pdf = e.currentTarget.id === 'bKpP';
    $('kpOk').textContent = pdf ? 'Скачать PDF' : 'Скачать Excel';
    let own = {};
    try {
      own = JSON.parse(localStorage.getItem(CO)) || {};
    } catch {}
    S.co = { ...own, object: S.title, ...S.co };
    const f = $('kpF');
    f.textContent = '';
    for (const [k, t, wide, ph] of FORM) {
      if (!t) {
        f.append(el('h3', { textContent: k }));
        continue;
      }
      const i = el('input', { className: 'in', id: 'kp-' + k, value: S.co[k] || '', placeholder: ph || '' });
      i.oninput = () => ((S.co[k] = i.value.trim()), save());
      f.append(el('label', { className: wide ? 'x' : '' }, t, i));
    }
    kpSum();
    $('kp').showModal();
  };
  $('kpF').onsubmit = (e) => e.preventDefault();
  $('kpNo').onclick = () => $('kp').close();
  $('kpOk').onclick = () => {
    try {
      localStorage.setItem(CO, JSON.stringify(Object.fromEntries(OWN.map((k) => [k, S.co[k] || '']))));
    } catch {}
    $('kp').close();
    give(file('КП'), X.offer(S.items, { ...full(), date: today(), pdf }));
  };
  $('bFind').onclick = () => find();
  $('bStop').onclick = () => stop && stop.abort();
  $('bAsk').onclick = () => {
    const L = S.items.filter((it) => !(it.own > 0) && !(it.offers || []).some((o) => o.v === 'ok'));
    dlg('Задание на поиск цен', 'Вставь его в чат, который умеет искать в интернете. Ответ вставь сюда кнопкой «Вставить цены».', P.ask(L.length ? L : S.items, S), 'Скопировать', copy, 1);
    shut();
  };
  $('bAns').onclick = () =>
    dlg('Вставить цены', 'Вставь ответ целиком.', '', 'Вставить', () => {
      try {
        const n = P.applyAnswer(S.items, $('dT').value, { date: today(), keep: true });
        learn(S.items);
        $('dlg').close();
        list();
        totals();
        say(`Цены добавлены. Позиций: ${n}.`);
      } catch (e) {
        $('dP').textContent = 'Цен в этом тексте нет. Скопируй ответ целиком.';
      }
    });
  $('bMail').onclick = () => {
    const L = S.items.filter((it) => P.priceOf(it) === null);
    shut();
    dlg('Письмо поставщику', L.length ? 'В письме позиции без цены.' : 'В письме весь список.', P.letter(L.length ? L : S.items), 'Скопировать', copy, 0);
  };
  $('fPrice').onchange = async (e) => {
    shut();
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const r = await F.read(f.name, new Uint8Array(await f.arrayBuffer()), pdfLib),
        q = P.fromPrice(S.items, r.rows || [], f.name.replace(/\.\w+$/, ''), today());
      learn(S.items);
      list();
      totals();
      say(q.rows ? `Строк с ценой: ${q.rows}. Подошло позиций: ${q.hit}.` : 'В прайсе нужны столбцы «Наименование» и «Цена».', !q.rows);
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
  $('bCalc').onclick = () => {
    $('calc').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    $('cMk').focus({ preventScroll: true });
  };
  const rate = (id, k, max) =>
    ($(id).oninput = () => {
      const v = P.num($(id).value || '0');
      if (v === null || v < 0 || v > max) return;
      S[k] = v;
      totals();
    });
  rate('cMk', 'markup', 500);
  rate('cVat', 'vat', 50);
  $('cVatOn').onchange = (e) => {
    S.vat = e.target.checked ? P.num($('cVat').value) || 16 : 0;
    if (S.vat) $('cVat').value = ru(S.vat);
    totals();
  };
  $('bWork').onclick = () => {
    (S.works = S.works || []).push({ name: 'Монтаж', unit: 'усл.', qty: 1, price: 0 });
    calc();
    totals();
    $('cW').lastChild.querySelectorAll('input')[2].focus();
  };
  $('dNo').onclick = () => $('dlg').close();
  $('fTitle').onchange = (e) => ((S.title = e.target.value.trim()), save());
  $('fCity').onchange = (e) => ((S.city = e.target.value.trim() || 'Алматы'), save());
  $('bAsk2').onclick = () => $('bAsk').onclick();
  $('bAns2').onclick = () => (shut(), $('bAns').onclick());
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

  /* ── Настройки: база цен и расценки ── */
  let tab = 'P',
    look = '',
    dirty = false;
  const LIM = 60;
  const note = (t) => ($('sM').textContent = t || '');
  const mark = () => {
    dirty = true;
    if (!keep()) note('Не сохранилось: в браузере нет места');
  };
  const numIn = (o, k, label, after) => {
    const i = el('input', { className: 'in num', value: o[k] ? ru(o[k]) : '', inputMode: 'decimal', ariaLabel: label, placeholder: 'цена, ₸' });
    i.onchange = () => {
      const v = P.num(i.value || '0');
      if (v === null || v < 0) return (i.value = o[k] ? ru(o[k]) : '');
      o[k] = P.r2(v);
      after && after();
      mark();
    };
    return i;
  };
  const txtIn = (o, k, label, ph) => el('input', { className: 'in', value: o[k] || '', ariaLabel: label, placeholder: ph || '', onchange: (e) => ((o[k] = P.clean(e.target.value)), k === 'name' && delete o.for, mark()) });
  const unitIn = (o) => {
    const U = [...new Set(['м', 'шт', 'компл', 'уп', 'км', 'кг', 'м²', o.unit])];
    const s = el('select', { className: 'in', ariaLabel: 'Единица' }, ...U.map((u) => el('option', { value: u, textContent: u })));
    s.value = o.unit;
    s.onchange = () => ((o.unit = s.value), mark());
    return s;
  };
  const del = (L, o, label) => el('button', { type: 'button', className: 'x', textContent: '×', ariaLabel: label, onclick: () => (L.splice(L.indexOf(o), 1), mark(), paint()) });
  function rowsP() {
    const R = $('sR'),
      q = P.norm(look),
      all = B.list.filter((e) => !q || P.norm(e.name + ' ' + e.seller).includes(q)).reverse(),
      t = G.day(today());
    R.textContent = '';
    for (const e of all.slice(0, LIM)) {
      const d = G.day(e.date),
        stale = d === null || t - d > B.days,
        dt = el('span', { className: 'dt num' + (stale ? ' y' : ''), textContent: e.date || 'без даты' });
      R.append(
        el('div', { className: 'pr1' }, txtIn(e, 'name', 'Название товара'), numIn(e, 'price', 'Цена, ₸', () => ((e.date = today()), (dt.textContent = e.date), (dt.className = 'dt num'))), unitIn(e), txtIn(e, 'seller', 'Поставщик'), dt, del(B.list, e, 'Удалить цену')),
      );
    }
    $('sN').textContent = !B.list.length ? 'База пустая. Она пополнится сама, когда найдёшь цены, загрузишь прайс или впишешь свою цену.' : !all.length ? 'Ничего не найдено.' : all.length > LIM ? `Показаны ${LIM} из ${all.length}. Остальные найди поиском.` : `Цен: ${all.length}.`;
  }
  let sure = 0;
  function paint() {
    const D = $('sB');
    D.textContent = '';
    for (const k of ['P', 'R']) $('t' + k).setAttribute('aria-selected', String(tab === k));
    sure = 0;
    $('sClr').textContent = tab === 'P' ? 'Очистить базу' : 'Вернуть список по умолчанию';
    $('sClr').hidden = tab === 'P' && !B.list.length;
    if (tab === 'P') {
      const on = el('input', { type: 'checkbox', checked: B.on, id: 'sOn', onchange: (e) => ((B.on = e.target.checked), mark()) }),
        days = el('input', { className: 'in num', value: B.days, inputMode: 'numeric', ariaLabel: 'Через сколько дней цена старая' });
      days.onchange = () => {
        const v = Math.round(P.num(days.value) || 0);
        if (v < 1 || v > 3650) return (days.value = B.days);
        B.days = v;
        mark();
        rowsP();
      };
      const s = el('input', { className: 'in', type: 'search', value: look, placeholder: 'Найти в базе', ariaLabel: 'Найти в базе', oninput: (e) => ((look = e.target.value), rowsP()) });
      D.append(
        el('div', { className: 'row so' }, el('label', { className: 'ck' }, on, 'Подставлять цены в новый список'), el('label', { className: 'row' }, 'Цена старая через', days, 'дней')),
        el('p', { className: 'dim', style: 'font-size:14.5px', textContent: 'Старая цена остаётся в вариантах, но сама не выбирается.' }),
        s,
        el('div', { className: 'ph', style: 'margin-top:8px' }, ...['Товар', 'Цена, ₸', 'За', 'Поставщик', 'Дата', ''].map((x) => el('span', { textContent: x }))),
        el('div', { id: 'sR' }),
        el('button', { type: 'button', className: 't', textContent: 'Добавить цену', onclick: () => (B.list.push({ name: look && !B.list.some((e) => P.norm(e.name) === P.norm(look)) ? P.clean(look) : 'Новый товар', unit: 'шт', price: 0, seller: G.OWN, date: today(), url: '' }), (look = ''), paint(), $('sR').querySelector('input').select(), (dirty = true)) }),
        el('p', { className: 'dim', id: 'sN', style: 'font-size:14.5px' }),
      );
      rowsP();
    } else {
      D.append(
        el('p', { textContent: 'Впиши свои цены. PST умножит их на количество из спецификации. Строка без цены не считается.' }),
        el('p', { className: 'dim', style: 'font-size:14.5px', textContent: '«Для чего»: слова из названия товара через запятую. «кабель до 4» значит сечение до 4 мм², «автомат 3P» значит трёхполюсный. Если подходят несколько строк, берётся верхняя.' }),
        el('div', { className: 'ph rt' }, ...['Работа', 'Цена, ₸', 'За', 'Для чего', ''].map((x) => el('span', { textContent: x }))),
        ...B.rates.map((r) => el('div', { className: 'pr1 rt' }, txtIn(r, 'name', 'Название работы'), numIn(r, 'price', 'Цена, ₸'), unitIn(r), txtIn(r, 'find', 'Для чего', 'слова из названия'), del(B.rates, r, 'Удалить расценку'))),
        el('button', { type: 'button', className: 't', textContent: 'Добавить расценку сверху', onclick: () => (B.rates.unshift({ name: '', unit: 'шт', find: '', price: 0 }), mark(), paint(), D.querySelector('.pr1 input').focus()) }),
      );
    }
  }
  const settings = (t) => {
    tab = t;
    look = '';
    dirty = false;
    note('');
    shut();
    paint();
    $('set').showModal();
  };
  $('bSet').onclick = $('bSet0').onclick = () => settings('P');
  $('bRates').onclick = () => settings('R');
  $('tP').onclick = () => ((tab = 'P'), paint());
  $('tR').onclick = () => ((tab = 'R'), paint());
  const done = () => {
    if (!dirty) return;
    dirty = false;
    B = G.tidy(B); // выбрасывает строки без названия или цены
    keep();
    if (!S.items.length) return;
    if (!S.demo) G.refresh(B, S.items, today());
    list();
    totals();
  };
  $('sOk').onclick = () => ($('set').close(), done());
  $('set').onclose = done;
  $('sClr').onclick = () => {
    if (!sure) {
      sure = 1;
      $('sClr').textContent = 'Точно? Нажми ещё раз';
      return;
    }
    if (tab === 'P') B.list = [];
    else B.rates = G.fresh().rates;
    mark();
    paint();
  };
  $('sDl').onclick = () => give('PST база цен и расценки.xlsx', G.save(G.tidy(B)));
  $('fBase').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const r = await G.open(f.name, new Uint8Array(await f.arrayBuffer()), today()),
        n = G.put(B, r.list);
      if (r.rates && r.rates.length) B.rates = r.rates;
      mark();
      paint();
      note(n || (r.rates && r.rates.length) ? `Загружено цен: ${n}${r.rates && r.rates.length ? `, расценок: ${r.rates.length}` : ''}` : 'Нужны столбцы «Наименование» и «Цена»');
    } catch (x) {
      note('Файл не открылся: ' + x.message);
    }
  };
  $('cLab').onchange = (e) => {
    S.labor = e.target.checked;
    totals();
    if (S.labor && !B.rates.some((r) => r.price > 0)) settings('R');
  };

  /* ── Запуск ── */
  readBase(localStorageGet(BK));
  addEventListener('storage', (e) => e.key === BK && e.newValue && !$('set').open && (readBase(e.newValue), S.items.length && totals()));
  /* спецификация из AutoCraft приходит в адресе после #spec= и на сервер не попадает */
  function inbox() {
    const m = /^#spec=([\w-]+)$/.exec(location.hash);
    if (!m) return;
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch {}
    try {
      const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))));
      const rows = d.rows.slice(0, 2000).map((r) => r.slice(0, 3).map((c) => (typeof c === 'number' ? c : String(c ?? '').slice(0, 300))));
      start(P.fromRows([['Наименование', 'Ед.', 'Кол.'], ...rows]), P.clean(String(d.title || '')).slice(0, 120), 'Спецификация из AutoCraft.');
    } catch {
      say('Ссылка из AutoCraft повреждена. Сохрани там CSV и открой его здесь.', 1);
    }
  }
  addEventListener('hashchange', inbox);
  const hot = self.claude && self.claude.hot;
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    if (o && Array.isArray(o.items)) S = { ...S, ...o };
  } catch {}
  if (hot && hot.snapshot) hot.snapshot(() => ({ S, B }));
  const boot = (d) => {
    if (d && d.S && Array.isArray(d.S.items)) S = d.S;
    if (d && d.B) B = G.tidy(d.B);
    show();
    inbox();
  };
  hot && hot.ready ? hot.ready(boot) : boot(hot && hot.data);
  const mode = () => {
    $('bFind').hidden = !search;
    $('bAsk').hidden = $('bAns').hidden = search;
    $('bAsk2').hidden = $('bAns2').hidden = !search;
    $('dropHint').textContent = photo ? 'Excel, PDF, Word, CSV или фото' : 'Excel, PDF, Word, CSV';
    if (S.items.length) list();
  };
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
