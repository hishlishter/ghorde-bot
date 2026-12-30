import { load } from 'cheerio';
import sanitizeHtml from 'sanitize-html';

const MAX_SECTIONS = 5;
const MAX_ROWS_PER_IMAGE = 50;
const MAX_TEXT_CHUNK = 3900;

const ALLOWED_TAGS = [
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'br',
  'b',
  'strong',
  'u',
  'i',
  'em',
  'span',
  'div',
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
];

/**
 * Достаёт из сообщения аддона HTML-фрагменты.
 * Поддерживает [parsehtml]...[/parsehtml], [SPOILER] и просто голый HTML.
 */
export function extractHtmlSections(content, maxSections = MAX_SECTIONS) {
  const matches = [...String(content).matchAll(/\[parsehtml\]([\s\S]*?)\[\/parsehtml\]/gi)];
  let sections = matches.map((match) => match[1]);

  if (sections.length === 0 && /<table[\s>]/i.test(content)) {
    sections = [
      String(content)
        .replace(/\[\/?parsehtml\]/gi, '')
        .replace(/\[\/?spoiler\]/gi, ''),
    ];
  }

  // Некоторые аддоны присылают только строки <tr>/<td> без обёртки <table>.
  if (sections.length === 0 && /<(tr|td|th)[\s>]/i.test(content)) {
    const rows = String(content)
      .replace(/\[\/?parsehtml\]/gi, '')
      .replace(/\[\/?spoiler\]/gi, '')
      .trim();
    sections = [`<table><tbody>${rows}</tbody></table>`];
  }

  return sections
    .map((section) => section.trim())
    .filter((section) => /<table[\s>]/i.test(section))
    .slice(0, maxSections);
}

function sanitizeSection(section) {
  return sanitizeHtml(section, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      table: ['class', 'style'],
      th: ['colspan', 'rowspan', 'style'],
      td: ['colspan', 'rowspan', 'style'],
      '*': ['style'],
    },
    allowedStyles: {
      '*': {
        'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgb(a)?\(/i],
        color: [/^#[0-9a-f]{3,8}$/i, /^rgb(a)?\(/i],
        'text-align': [/^(left|right|center)$/i],
      },
    },
  });
}

/**
 * Длинные таблицы режутся построчно по 50 человек.
 * Все колонки сохраняются, заголовок повторяется в каждой части.
 */
export function splitTallSection(section) {
  const $ = load(section, null, false);
  const tables = $('table').toArray();
  const tallTables = tables.filter((table) => tableBodyRows($, table).length > MAX_ROWS_PER_IMAGE);
  if (tallTables.length === 0) return [section];

  const head = load(section, null, false);
  tables.forEach((table) => {
    if (tallTables.includes(table)) {
      const index = tables.indexOf(table);
      if (index !== -1) head('table').eq(index).remove();
    }
  });
  const headHtml = head.root().html().trim();
  const headHasContent = head.text().trim().length > 0 || head('table').length > 0;

  const parts = [];
  let firstPart = true;

  for (const table of tallTables) {
    const rows = tableBodyRows($, table);
    const headerHtml = tableHeaderHtml($, table);

    for (let start = 0; start < rows.length; start += MAX_ROWS_PER_IMAGE) {
      const chunkRows = rows
        .slice(start, start + MAX_ROWS_PER_IMAGE)
        .map((row) => $.html(row))
        .join('');
      const prefix = firstPart && headHasContent ? headHtml : '';
      const suffix = start > 0 ? '<div class="part">Продолжение</div>' : '';
      parts.push(
        `${prefix}${suffix}<table class="table_sort">${headerHtml}<tbody>${chunkRows}</tbody></table>`,
      );
      firstPart = false;
    }
  }

  return parts;
}

function tableRows($, table) {
  return $(table).find('tr').toArray();
}

function tableHeaderRows($, table) {
  const theadRows = $(table).find('thead tr').toArray();
  if (theadRows.length > 0) return theadRows;

  const rows = tableRows($, table);
  const first = rows[0];
  if (first && $(first).find('th').length > 0) return [first];
  return [];
}

function tableHeaderHtml($, table) {
  return tableHeaderRows($, table)
    .map((row) => $.html(row))
    .join('');
}

function tableBodyRows($, table) {
  const headerRows = new Set(tableHeaderRows($, table));
  return tableRows($, table).filter((row) => !headerRows.has(row));
}

export function tablesToText(rawSections, { maxChunks = 10 } = {}) {
  const lines = [];
  for (const rawSection of rawSections ?? []) {
    let $;
    try {
      $ = load(sanitizeSection(rawSection), null, false);
    } catch {
      continue;
    }

    const addTable = (table) => {
      const rows = $(table).find('tr').toArray();
      for (const row of rows) {
        const cells = $(row)
          .find('th,td')
          .toArray()
          .map((cell) => String($(cell).text()).replace(/\s+/g, ' ').trim());
        if (cells.some(Boolean)) lines.push(cells.join(' | '));
      }
      if (rows.length > 0) lines.push('');
    };

    const walk = (nodes) => {
      for (const node of nodes) {
        if (node.type === 'tag') {
          const tag = node.name?.toLowerCase();
          if (tag === 'table') {
            addTable(node);
          } else if (/^h[1-4]$/.test(tag ?? '')) {
            const heading = String($(node).text()).replace(/\s+/g, ' ').trim();
            if (heading) lines.push(`**${heading}**`);
          } else {
            walk(node.children ?? []);
          }
        }
      }
    };
    walk($.root()[0]?.children ?? []);
  }

  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  if (lines.length === 0) return [];

  const chunks = [];
  let current = '';
  for (const line of lines) {
    const next = current ? `${current}\n${line}` : line;
    if (next.length <= MAX_TEXT_CHUNK) {
      current = next;
      continue;
    }
    if (current.trim()) chunks.push(current);
    current = '';
    if (line.length <= MAX_TEXT_CHUNK) {
      current = line;
    } else {
      for (let start = 0; start < line.length; start += MAX_TEXT_CHUNK) {
        const piece = line.slice(start, start + MAX_TEXT_CHUNK);
        if (piece.length === MAX_TEXT_CHUNK) chunks.push(piece);
        else current = piece;
      }
    }
    if (chunks.length >= maxChunks) break;
  }
  if (current.trim() && chunks.length < maxChunks) chunks.push(current);
  return chunks.slice(0, maxChunks);
}

/**
 * Находит строки таблиц, в которых встречается ник.
 * Возвращает HTML-фрагмент с заголовком и подходящими строками.
 */
export function findStatsRows(content, query, maxRows = 20) {
  const needle = String(query ?? '').trim().toLocaleLowerCase('ru-RU');
  if (!needle) return { html: '', count: 0 };

  const matches = [];
  let count = 0;
  for (const rawSection of extractHtmlSections(content)) {
    const section = sanitizeSection(rawSection);
    const $ = load(section, null, false);
    $('table').each((_, table) => {
      const header = tableHeaderHtml($, table);
      const rows = tableBodyRows($, table).filter((row) =>
        $(row).text().toLocaleLowerCase('ru-RU').includes(needle),
      );
      if (rows.length === 0) return;
      count += rows.length;
      matches.push(
        `<h2>Результат поиска</h2><table>${header}<tbody>${rows
          .slice(0, maxRows)
          .map((row) => $.html(row))
          .join('')}</tbody></table>`,
      );
    });
  }

  return {
    html: matches.join(''),
    count,
  };
}

/**
 * Одно сообщение может содержать и ЧД, и ОД. Делим блоки по заголовку
 * «Обычный доминион» (или «ОД»).
 */
export function splitDominionSections(content) {
  const text = String(content);
  const ordinaryMatch =
    /Обычный\s+доминион/i.exec(text) ?? /(?:^|\n)\s*ОД\b/i.exec(text);
  const ordinaryIndex = ordinaryMatch ? ordinaryMatch.index : -1;

  const championText = ordinaryIndex >= 0 ? text.slice(0, ordinaryIndex) : text;
  const ordinaryText = ordinaryIndex >= 0 ? text.slice(ordinaryIndex) : '';

  return {
    champion: extractHtmlSections(championText, 20).map(sanitizeSection),
    ordinary: extractHtmlSections(ordinaryText, 20).map(sanitizeSection),
  };
}
