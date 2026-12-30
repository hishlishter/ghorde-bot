import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUCTION_CREATE_BUTTON_ID,
  buildAuctionPanelComponents,
  buildAuctionPanelEmbed,
  buildAuctionSummaryEmbed,
  buildAuctionLogSummaryEmbed,
  buildLotComponents,
  buildLotEmbed,
} from '../src/lib/auction-ui.js';

function lot(overrides = {}) {
  return {
    id: 'lot-1',
    number: 1,
    minBid: 200000,
    step: 100000,
    currentBid: null,
    currentBidderId: null,
    currentBidderName: null,
    closesAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    status: 'active',
    ...overrides,
  };
}

test('auction ui: панель содержит кнопку создания', () => {
  const embed = buildAuctionPanelEmbed().toJSON();
  assert.match(embed.title, /Аукцион/);
  const [row] = buildAuctionPanelComponents();
  assert.equal(row.components[0].data.custom_id, AUCTION_CREATE_BUTTON_ID);
});

test('auction ui: в лоте видны ставка и лидер', () => {
  const embed = buildLotEmbed(
    lot({ currentBid: 300000, currentBidderName: 'Победитель' }),
  ).toJSON();
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(fields['Текущая ставка'], /300\s000 золота/);
  assert.match(fields['Лидер'], /🟢.*Победитель/);
  assert.match(fields['Шаг'], /100\s000/);
});

test('auction ui: кнопка ставит следующий шаг', () => {
  const [row] = buildLotComponents(lot({ currentBid: 300000 }));
  assert.match(row.components[0].data.label, /^Ставка 400\s000 золота$/);
  assert.equal(row.components[0].data.custom_id, 'auction:bid:lot-1');
});

test('auction ui: закрытый лот нельзя перебить', () => {
  const [row] = buildLotComponents(lot({ status: 'closed' }));
  assert.equal(row.components[0].data.disabled, true);
});

test('auction ui: итоги содержат победителей и суммы', () => {
  const embed = buildAuctionSummaryEmbed({
    id: 'auction-1',
    lots: [
      lot({ number: 1, currentBid: 500000, currentBidderId: '1', currentBidderName: 'Первый' }),
      lot({ number: 2, currentBid: 300000, currentBidderId: '2', currentBidderName: 'Второй' }),
      lot({ number: 3 }),
    ],
  }).toJSON();

  assert.match(embed.title, /🏆 Итоги аукциона/);
  assert.match(embed.title, /\d{2}\.\d{2}\.\d{4}/);
  assert.match(embed.description, /<@1>.*500\s000 золота.*лот #1/);
  assert.match(embed.description, /<@2>.*300\s000 золота.*лот #2/);
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.equal(fields['Продано лотов'], '**2**');
  assert.match(fields['Общая сумма'], /800\s000/);
  assert.equal(fields['Не продано'], '**1**');
});

test('auction ui: итоги учитывают скидку победителя', () => {
  const embed = buildAuctionSummaryEmbed(
    {
      id: 'auction-2',
      lots: [
        lot({ number: 1, currentBid: 200000, currentBidderId: '1', currentBidderName: 'Первый' }),
        lot({ number: 2, currentBid: 200000, currentBidderId: '2', currentBidderName: 'Второй' }),
      ],
    },
    (nick) => (nick === 'Первый' ? 20 : 0),
  ).toJSON();
  assert.match(embed.description, /<@1>.*скидка \*\*20%\*\*.*160\s000/);
  const fields = Object.fromEntries(embed.fields.map((field) => [field.name, field.value]));
  assert.match(fields['К оплате со скидками'], /360\s000/);
});

test('auction ui: лог содержит номер лота, ник и сумму со скидкой', () => {
  const embed = buildAuctionLogSummaryEmbed(
    {
      id: 'auction-3',
      lots: [
        lot({
          number: 1,
          currentBid: 200000,
          currentBidderId: '1',
          currentBidderName: 'Первый',
          closedAt: '2026-12-09T19:00:00.000Z',
        }),
      ],
    },
    () => 20,
  ).toJSON();
  assert.match(embed.title, /09\.12\.2026/);
  assert.match(embed.description, /Лот #1 — <@1> — \*\*160\s000 золота\*\*/);
});
