// The big pages that tie everything together: the world map, the country index, the six parts of the world,
// the list of capitals and the answer to "how many countries are there".
import { esc, plural } from '../lib/util.mjs';
import { worldMap } from '../lib/maps.mjs';
import { CONTENT_DATE } from '../lib/config.mjs';
import { faqHtml, faqNode } from '../lib/shell.mjs';
import { PARTS, REGIONS } from '../lib/data.mjs';
import { a, andList, byRu, countryPath, partPath, mkPage } from './common.mjs';
import { CROPS, PART_GEN } from './regions.mjs';

const PART_ORDER = ['EU', 'AS', 'AF', 'NA', 'SA', 'OC'];
const stateWord = n => plural(n, 'государство', 'государства', 'государств');
const page = mkPage;

export function hubPages(ctx) {
  const { model, site, chosen } = ctx;
  const all = model.countries;
  const states = all.filter(c => c.type !== 'T');                // 193 members + 2 observers
  const terr = all.filter(c => c.type === 'T');
  const capLink = c => c.capital && chosen.has(c.capital) ? a(`/goroda/${c.capital.slug}/`, c.capRu) : esc(c.capRu);
  const countsByPart = Object.fromEntries(PART_ORDER.map(p => [p, { s: all.filter(c => c.part === p && c.type === 'S').length, o: all.filter(c => c.part === p && c.type === 'O').length, t: all.filter(c => c.part === p && c.type === 'T').length }]));
  const total = states.length, members = all.filter(c => c.type === 'S').length;
  const pages = [];
  const crumbsHome = [{ name: 'Главная', path: '/' }];

  /* ---------------- /karta-mira/ ---------------- */
  {
    const links = new Map(all.map(c => [c.cc, { href: countryPath(c), title: c.ru }]));
    const wm = worldMap(model.world, { links, width: 1000, label: 'Карта мира со странами', desc: `Политическая карта мира: ${total} государств. Нажмите на страну, чтобы открыть её страницу.`, uid: 'wm' });
    const EXAMPLES = { EU: ['Франция', 'Германия', 'Италия', 'Россия'], AS: ['Китай', 'Индия', 'Япония', 'Таиланд'], AF: ['Египет', 'Нигерия', 'ЮАР', 'Кения'], NA: ['США', 'Канада', 'Мексика', 'Куба'], SA: ['Бразилия', 'Аргентина', 'Чили', 'Перу'], OC: ['Австралия', 'Новая Зеландия', 'Фиджи', 'Самоа'] };
    const byName = new Map(all.map(c => [c.ru, c]));
    const rows = PART_ORDER.map(p => `<tr><td>${a(partPath(p), PARTS[p].ru)}</td><td>${countsByPart[p].s + countsByPart[p].o}</td><td>${EXAMPLES[p].map(n => byName.get(n)).filter(Boolean).map(c => a(countryPath(c), c.ru)).join(', ')} и др.</td></tr>`).join('');
    const qa = [
      ['Сколько стран на карте мира?', `На политической карте мира ${total} государств: ${members} члена ООН и 2 государства-наблюдателя — Ватикан и Палестина. Подробнее — на странице «${a('/skolko-stran-v-mire/', 'Сколько стран в мире')}».`],
      ['Чем политическая карта отличается от физической?', 'Политическая карта показывает государства, их границы и столицы. Физическая — рельеф: горы, равнины, реки и океаны. Эта карта политическая: на ней можно открыть любую страну и посмотреть её соседей и города.'],
      ['Какая страна на карте мира самая большая и самая маленькая?', 'Самая большая по площади страна — Россия, самая маленькая — Ватикан: около полукилометра, он целиком расположен внутри Рима.'],
      ['Как найти страну на карте мира?', `Нажмите на неё на карте выше или найдите в списке стран «${a('/strany/', 'от А до Я')}». Чтобы отметить посещённые страны, откройте ${a('/app/', 'интерактивный глобус')}.`],
    ];
    const body = `<h1>Карта мира со странами</h1><p class="sub">Политическая карта: ${total} ${stateWord(total)}, ${terr.length} территорий</p>
<div class="answer"><p>На политической карте мира <b>${total} государств</b>: ${members} члена ООН и 2 государства-наблюдателя (Ватикан и Палестина). <b>Нажмите на любую страну</b>, чтобы увидеть её столицу, соседей и главные города.</p></div>
<figure>${wm.svg}<figcaption>Карта мира онлайн: каждая страна — ссылка. Точки — государства, которые слишком малы для этого масштаба. Границы: Natural Earth.</figcaption></figure>
<h2>Страны по частям света</h2>
<div class="tblw"><table class="tbl"><thead><tr><th>Часть света</th><th>Стран</th><th>Примеры</th></tr></thead><tbody>${rows}</tbody></table></div>
<p class="note">Деление условно: Россия, Турция, Казахстан, Грузия, Армения, Азербайджан, Кипр и Египет лежат на стыке частей света. Здесь они распределены так же, как в остальных разделах сайта.</p>
<h2>Хотите свою карту?</h2><div class="card"><p>На <a href="/app/">3D-глобусе</a> можно отметить города и страны, где вы были: введите город — страна подставится сама, а посещённые страны закрасятся штриховкой.</p><p class="cta" style="margin-bottom:0"><a class="btn" href="/app/">Открыть глобус</a><a class="btn ghost" href="/stolicy-stran-mira/">Столицы стран мира</a></p></div>
${faqHtml(qa)}`;
    pages.push(page(site, '/karta-mira/', 'Карта мира со странами: политическая карта онлайн', `Политическая карта мира онлайн: ${total} государств, столицы и границы. Нажмите на страну — откроется её карта, соседи и города. Есть интерактивный глобус.`, body, [...crumbsHome, { name: 'Карта мира', path: '/karta-mira/' }], qa));
  }

  /* ---------------- /strany/ ---------------- */
  {
    const sorted = [...all].sort(byRu);
    const letters = [...new Set(sorted.map(c => c.ru[0].toUpperCase()))];
    const idOf = l => 'l' + l.codePointAt(0);
    const nav = letters.map(l => `<a href="#${idOf(l)}">${l}</a>`).join('');
    const blocks = letters.map(l => `<h2 id="${idOf(l)}">${l}</h2><ul class="grid">${sorted.filter(c => c.ru[0].toUpperCase() === l).map(c => `<li>${a(countryPath(c), c.ru)}<small>${c.type === 'T' ? 'территория · ' : ''}${esc(c.capRu)}</small></li>`).join('')}</ul>`).join('');
    const partChips = PART_ORDER.map(p => `<li>${a(partPath(p), `${PARTS[p].ru} — ${countsByPart[p].s + countsByPart[p].o + countsByPart[p].t}`)}</li>`).join('');
    const body = `<h1>Страны мира: список от А до Я</h1><p class="sub">${all.length} стран и территорий со столицами</p>
<div class="answer"><p>В каталоге <b>${all.length} записей</b>: ${members} члена ООН, 2 государства-наблюдателя (Ватикан и Палестина) и ${terr.length} территорий с особым или спорным статусом, например Гренландия, Гонконг и Тайвань. У каждой страны есть страница с картой, столицей, соседями и городами.</p></div>
<h2>По частям света</h2><ul class="chips">${partChips}</ul>
<h2>По алфавиту</h2><div class="az">${nav}</div>${blocks}
<p class="note" style="margin-top:22px">Карта: ${a('/karta-mira/', 'карта мира со странами')}. Список столиц: ${a('/stolicy-stran-mira/', 'столицы стран мира')}. Сколько всего стран: ${a('/skolko-stran-v-mire/', 'ответ с источниками')}.</p>`;
    pages.push(page(site, '/strany/', 'Страны мира: список всех стран от А до Я со столицами', `Список из ${all.length} стран и территорий мира по алфавиту: столицы, части света и карты. Откройте страну, чтобы увидеть соседей, города и карту.`, body, [...crumbsHome, { name: 'Страны', path: '/strany/' }], null,
      [{ '@type': 'ItemList', '@id': site + '/strany/#list', name: 'Страны мира', numberOfItems: all.length, itemListElement: sorted.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.ru, url: site + countryPath(c) })) }]));
  }

  /* ---------------- /strany/<part>/ ---------------- */
  for (const p of PART_ORDER) {
    const part = PARTS[p], inPart = all.filter(c => c.part === p), st = inPart.filter(c => c.type !== 'T'), tr = inPart.filter(c => c.type === 'T');
    const links = new Map(inPart.map(c => [c.cc, { href: countryPath(c), title: c.ru }]));
    const { crop, lon0 } = CROPS[p];
    const wm = worldMap(model.world, { links, mark: new Set(inPart.map(c => c.cc)), crop, lon0, width: 900, label: `Карта: страны ${PART_GEN[p]}`, desc: `Страны ${PART_GEN[p]} на карте: ${st.length} ${stateWord(st.length)}. Нажмите на страну, чтобы открыть её страницу.`, uid: 'p' + p });
    const regionKeys = Object.keys(REGIONS).filter(r => inPart.some(c => c.region === r));
    const blocks = regionKeys.map(r => {
      const list = st.filter(c => c.region === r).sort(byRu);
      if (!list.length) return '';
      const name = r === 'anz' ? 'Австралия и Новая Зеландия' : REGIONS[r][0];
      return `<h2>${esc(name)}</h2><div class="tblw"><table class="tbl"><thead><tr><th>Страна</th><th>Столица</th></tr></thead><tbody>${list.map(c => `<tr><td>${a(countryPath(c), c.ru)}${c.type === 'O' ? ' <span class="note">(наблюдатель при ООН)</span>' : ''}</td><td>${capLink(c)}</td></tr>`).join('')}</tbody></table></div>`;
    }).join('');
    const trBlock = tr.length ? `<h2>Территории и места со спорным статусом</h2><p>Эти земли не входят в число ${total} ${stateWord(total)} мира, но на карте и в путешествиях они встречаются часто.</p><ul class="chips">${tr.sort(byRu).map(c => `<li>${a(countryPath(c), c.ru)}</li>`).join('')}</ul>` : '';
    const trans = { EU: 'Россию, Турцию, Кипр, Грузию, Армению и Азербайджан часто относят и к Европе, и к Азии. На этом сайте Россия считается европейской страной, а остальные — азиатскими.', AS: 'Россия, Турция, Кипр, Грузия, Армения, Азербайджан и Казахстан лежат на границе Европы и Азии. На этом сайте Россия отнесена к Европе, остальные — к Азии.', AF: 'Египет входит в Африку, хотя Синайский полуостров находится в Азии.', NA: '', SA: '', OC: 'К Океании относят Австралию, Новую Зеландию и острова Меланезии, Микронезии и Полинезии.' }[p];
    const qa = [
      [`Сколько стран в ${part.where}?`, `В ${part.where} ${st.length} ${stateWord(st.length)}${countsByPart[p].o ? ` (из них ${countsByPart[p].o} — государство-наблюдатель при ООН)` : ''}. Ещё ${tr.length} ${plural(tr.length, 'территория', 'территории', 'территорий')} с особым статусом.${trans ? ' ' + trans : ''}`],
      [`Какие страны входят в ${part.ru === 'Океания' ? 'Океанию' : part.ru}?`, `Все ${st.length} ${stateWord(st.length)} перечислены в таблицах выше, по регионам: ${andList(regionKeys.map(r => r === 'anz' ? 'Австралия и Новая Зеландия' : REGIONS[r][0]))}.`],
      [`Как отметить страны ${PART_GEN[p]} на карте?`, `Откройте <a href="/app/">интерактивный глобус</a>, введите город или страну — каждая посещённая страна закрасится штриховкой своего цвета.`],
    ];
    const body = `<h1>Страны ${PART_GEN[p]}: список и карта</h1><p class="sub">${st.length} ${stateWord(st.length)}${tr.length ? ` и ${tr.length} ${plural(tr.length, 'территория', 'территории', 'территорий')}` : ''}</p>
<div class="answer"><p>В ${part.where} <b>${st.length} ${stateWord(st.length)}</b>${countsByPart[p].o ? ` (включая государство-наблюдателя ${andList(st.filter(c => c.type === 'O').map(c => esc(c.ru)))})` : ''}. Ниже — карта и таблицы со столицами по регионам. Нажмите на страну, чтобы открыть её страницу.</p></div>
<figure>${wm.svg}<figcaption>Страны ${PART_GEN[p]} на карте. Остальные части света показаны блёклым цветом.</figcaption></figure>
${blocks}${trBlock}${trans ? `<p class="note">${esc(trans)}</p>` : ''}${faqHtml(qa)}
<h2>Другие части света</h2><ul class="chips">${PART_ORDER.filter(q => q !== p).map(q => `<li>${a(partPath(q), PARTS[q].ru)}</li>`).join('')}</ul>`;
    pages.push(page(site, partPath(p), `Страны ${PART_GEN[p]}: список, столицы и карта`.length <= 62 ? `Страны ${PART_GEN[p]}: список, столицы и карта` : `Страны ${PART_GEN[p]}: список и карта`, `Все ${st.length} ${stateWord(st.length)} ${PART_GEN[p]} со столицами по регионам. Карта с кликабельными странами, ${tr.length ? 'территории и ' : ''}ссылки на карты и города.`, body, [...crumbsHome, { name: 'Страны', path: '/strany/' }, { name: part.ru, path: partPath(p) }], qa,
      [{ '@type': 'ItemList', '@id': site + partPath(p) + '#list', name: `Страны ${PART_GEN[p]}`, numberOfItems: st.length, itemListElement: st.sort(byRu).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.ru, url: site + countryPath(c) })) }]));
  }

  /* ---------------- /stolicy-stran-mira/ ---------------- */
  {
    const sorted = states.slice().sort(byRu);
    const rows = sorted.map(c => `<tr><td>${a(countryPath(c), c.ru)}</td><td>${capLink(c)}</td><td>${esc(PARTS[c.part].ru)}</td></tr>`).join('');
    const trRows = terr.slice().sort(byRu).map(c => `<tr><td>${a(countryPath(c), c.ru)}</td><td>${capLink(c)}</td><td>${esc(PARTS[c.part].ru)}</td></tr>`).join('');
    const qa = [
      ['Сколько столиц в мире?', `У каждого из ${total} ${stateWord(total)} есть столица, поэтому в списке ${total} названий. У некоторых стран столицы две или три, а у Науру официальной столицы нет, поэтому число городов-столиц немного отличается.`],
      ['У каких стран несколько столиц?', 'В ЮАР три столицы: Претория (исполнительная власть), Кейптаун (законодательная) и Блумфонтейн (судебная). В Нидерландах столица по конституции — Амстердам, а правительство и парламент работают в Гааге. В Боливии конституционная столица — Сукре, а правительство находится в Ла-Пасе. В Бенине официальная столица — Порто-Ново, но учреждения расположены в Котону. В Кот-д’Ивуаре столица — Ямусукро, а экономический центр — Абиджан. В Бурунди политическая столица — Гитега, а крупнейший город — Бужумбура. В Эсватини административная столица — Мбабане, а королевская — Лобамба. В Танзании столица — Додома, а крупнейший город и главный порт — Дар-эс-Салам.'],
      ['Какая столица самая северная и самая южная?', 'Самая северная столица суверенного государства — Рейкьявик (Исландия), самая южная — Веллингтон (Новая Зеландия).'],
      ['Как отметить столицы на карте?', `Откройте <a href="/app/">интерактивный глобус</a> и вводите столицы по одной: каждая отметится точкой на 3D-карте, а страна закрасится штриховкой.`],
    ];
    const body = `<h1>Столицы стран мира</h1><p class="sub">Полный список: ${total} ${stateWord(total)} по алфавиту</p>
<div class="answer"><p>Здесь собраны столицы <b>всех ${total} ${stateWord(total)} мира</b>: ${members} члена ООН и 2 государств-наблюдателей, Ватикана и Палестины. Нажмите на страну или столицу, чтобы увидеть карту и города.</p></div>
<h2>Столицы по алфавиту стран</h2><div class="tblw"><table class="tbl"><thead><tr><th>Страна</th><th>Столица</th><th>Часть света</th></tr></thead><tbody>${rows}</tbody></table></div>
<h2>Территории и места со спорным статусом</h2><div class="tblw"><table class="tbl"><thead><tr><th>Территория</th><th>Главный город</th><th>Часть света</th></tr></thead><tbody>${trRows}</tbody></table></div>
<p class="note">Ватикан — город-государство, поэтому столица там совпадает с названием страны. У Палестины столица по заявлению властей — Восточный Иерусалим, фактически власти работают в Рамалле. По части стран статус столицы объясняется на странице страны.</p>
${faqHtml(qa)}
<h2>Столицы по частям света</h2><ul class="chips">${PART_ORDER.map(p => `<li>${a(partPath(p), 'Столицы ' + PART_GEN[p])}</li>`).join('')}</ul>`;
    pages.push(page(site, '/stolicy-stran-mira/', 'Столицы стран мира: полный список по алфавиту', `Столицы всех ${total} государств мира по алфавиту стран и главные города 13 территорий. У каждой столицы — карта, координаты и ближайшие города.`, body, [...crumbsHome, { name: 'Столицы стран мира', path: '/stolicy-stran-mira/' }], qa));
  }

  /* ---------------- /skolko-stran-v-mire/ ---------------- */
  {
    const rows = PART_ORDER.map(p => `<tr><td>${a(partPath(p), PARTS[p].ru)}</td><td>${countsByPart[p].s}</td><td>${countsByPart[p].o ? andList(all.filter(c => c.part === p && c.type === 'O').map(c => esc(c.ru))) : '—'}</td><td><b>${countsByPart[p].s + countsByPart[p].o}</b></td></tr>`).join('');
    const qa = [
      ['Сколько стран в мире на самом деле?', `Чаще всего называют ${total}: ${members} члена ООН и 2 государства-наблюдателя (Ватикан и Палестина). Если считать только членов ООН, получится ${members}. Если добавить территории и частично признанные государства, цифра будет больше, и общепринятой точной цифры нет.`],
      ['Сколько стран входит в ООН?', `${members} государства. Последним в организацию вступил Южный Судан в июле 2011 года.`],
      ['Сколько стран в Европе?', `По делению этого сайта — ${countsByPart.EU.s + countsByPart.EU.o}: ${countsByPart.EU.s} члена ООН и Ватикан. Число зависит от того, куда отнести Россию, Турцию, Казахстан, Кипр, Грузию, Армению и Азербайджан, поэтому в разных источниках оно отличается.`],
      ['Какое государство самое молодое среди членов ООН?', 'Южный Судан: независимость провозглашена 9 июля 2011 года, членом ООН он стал в июле того же года.'],
      ['Входят ли Тайвань и Косово в число стран мира?', 'В ООН их нет, а их статус остаётся предметом спора: одни государства признают их независимыми, другие — нет. Поэтому в сводных списках они считаются по-разному. На этом сайте у них есть свои страницы, но в число 195 они не входят.'],
    ];
    const body = `<h1>Сколько стран в мире</h1><p class="sub">Ответ с цифрами по частям света. Обновлено ${CONTENT_DATE.split('-').reverse().join('.')}</p>
<div class="answer"><p>В мире <b>${total} стран</b>: <b>${members}</b> государства — члены ООН и <b>2</b> государства-наблюдателя, Ватикан и Государство Палестина. Это число, которое чаще всего используют справочники. Территории и частично признанные государства, например Тайвань и Косово, в него не входят.</p></div>
<h2>Сколько стран в каждой части света</h2>
<div class="tblw"><table class="tbl"><thead><tr><th>Часть света</th><th>Члены ООН</th><th>Наблюдатели</th><th>Всего</th></tr></thead><tbody>${rows}<tr><td><b>Весь мир</b></td><td><b>${members}</b></td><td><b>2</b></td><td><b>${total}</b></td></tr></tbody></table></div>
<p class="note">Страны на границе частей света распределены так: Россия — Европа; Турция, Кипр, Грузия, Армения, Азербайджан и Казахстан — Азия; Египет — Африка. В других источниках деление может быть иным, поэтому цифры по частям света отличаются.</p>
<h2>Почему называют разные цифры</h2>
<ul>
<li><b>${members}</b> — только члены Организации Объединённых Наций.</li>
<li><b>${total}</b> — члены ООН и два государства-наблюдателя, у которых есть постоянные миссии при ООН: Святой Престол (Ватикан) и Государство Палестина.</li>
<li><b>Больше ${total}</b> — если добавить территории и государства, чей статус оспаривается: Тайвань, Косово, Гонконг, Гренландию и другие. Единого списка нет, и каждый источник решает это по-своему.</li>
</ul>
${faqHtml(qa)}
<h2>Смотрите также</h2><ul class="chips"><li>${a('/strany/', 'Все страны от А до Я')}</li><li>${a('/karta-mira/', 'Карта мира со странами')}</li><li>${a('/stolicy-stran-mira/', 'Столицы стран мира')}</li></ul>
<h2>Источники</h2><ul class="note"><li><a href="https://research.un.org/en/unmembers/observers" rel="noopener">Организация Объединённых Наций: государства-наблюдатели (библиотека Дага Хаммаршёльда)</a></li><li><a href="https://www.un.org/en/about-us/member-states" rel="noopener">Организация Объединённых Наций: государства — члены ООН</a></li><li><a href="https://en.wikipedia.org/wiki/List_of_sovereign_states" rel="noopener">Wikipedia: List of sovereign states</a></li></ul>`;
    pages.push(page(site, '/skolko-stran-v-mire/', 'Сколько стран в мире: 195 — ответ с цифрами по частям света', `В мире ${total} стран: ${members} члена ООН и 2 государства-наблюдателя. Сколько стран в Европе, Азии, Африке и Америке, почему называют разные цифры.`, body, [...crumbsHome, { name: 'Сколько стран в мире', path: '/skolko-stran-v-mire/' }], qa,
      [{ '@type': 'Article', '@id': site + '/skolko-stran-v-mire/#article', headline: 'Сколько стран в мире', inLanguage: 'ru', datePublished: CONTENT_DATE, dateModified: CONTENT_DATE, author: { '@id': site + '/#org' }, publisher: { '@id': site + '/#org' }, mainEntityOfPage: site + '/skolko-stran-v-mire/', image: site + '/og-image.png' }]));
  }
  return pages;
}
