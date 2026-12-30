import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { ConfigError, loadConfig } from '../src/config.js';

const BASE_ENV = {
  DISCORD_TOKEN: 'test-token-that-is-long-enough',
  GUILD_ID: '123456789012345678',
  PANEL_CHANNEL_ID: '223456789012345678',
  APPLICATIONS_CHANNEL_ID: '323456789012345678',
  MEMBER_ROLE_ID: '423456789012345678',
  TAG_NEW_ID: '723456789012345678',
  TAG_ACCEPTED_ID: '823456789012345678',
  TAG_REJECTED_ID: '923456789012345678',
};

test('loadConfig: минимальная корректная конфигурация', () => {
  const config = loadConfig(BASE_ENV);
  assert.equal(config.guildId, BASE_ENV.GUILD_ID);
  assert.equal(config.tagNewId, BASE_ENV.TAG_NEW_ID);
  assert.equal(config.voteQuorum, 0);
  assert.equal(config.setNicknameOnAccept, true);
});

test('loadConfig: собирает ошибки обязательных полей', () => {
  assert.throws(
    () => loadConfig({}),
    (error) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.messages.some((message) => message.includes('DISCORD_TOKEN')));
      assert.ok(error.messages.some((message) => message.includes('GUILD_ID')));
      assert.ok(error.messages.some((message) => message.includes('TAG_NEW_ID')));
      assert.ok(error.messages.some((message) => message.includes('MEMBER_ROLE_ID')));
      return true;
    },
  );
});

test('loadConfig: проверяет формат snowflake', () => {
  assert.throws(
    () => loadConfig({ ...BASE_ENV, GUILD_ID: 'not-a-snowflake' }),
    (error) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.messages.some((message) => message.includes('GUILD_ID')));
      return true;
    },
  );
});

test('loadConfig: теги должны быть разными', () => {
  assert.throws(
    () => loadConfig({ ...BASE_ENV, TAG_ACCEPTED_ID: BASE_ENV.TAG_NEW_ID }),
    (error) => {
      assert.ok(error instanceof ConfigError);
      assert.ok(error.messages.some((message) => message.includes('TAG_NEW_ID')));
      return true;
    },
  );
});

test('loadConfig: опциональные ID и кворум', () => {
  const config = loadConfig({
    ...BASE_ENV,
    REVIEWER_ROLE_ID: '523456789012345678',
    GUEST_ROLE_ID: '623456789012345678',
    LOG_CHANNEL_ID: '723456789012345678',
    STATS_SOURCE_CHANNEL_ID: '823456789012345678',
    STATS_TARGET_ID: '923456789012345678',
    DOMINION_SOURCE_CHANNEL_ID: '123456789012345679',
    DOMINION_TARGET_ID: '223456789012345679',
    AUCTION_ADMIN_CHANNEL_ID: '323456789012345679',
    AUCTION_CHANNEL_ID: '423456789012345679',
    BANNER_AUCTION_CHANNEL_ID: '723456789012345680',
    RCHD_PANEL_CHANNEL_ID: '523456789012345679',
    RCHD_ADMIN_CHANNEL_ID: '623456789012345679',
    RCHD_HONOR_ROLE_ID: '723456789012345679',
    RCHD_HONOR_CHANNEL_ID: '823456789012345679',
    VOICE_HUB_CHANNEL_ID: '923456789012345679',
    VOICE_HUB_CHANNEL_IDS: '923456789012345680,923456789012345679',
    VOICE_CATEGORY_ID: '123456789012345680',
    VOICE_NAME_TEMPLATE: '🔊 {name}',
    VOICE_USER_LIMIT: '5',
    NICKNAME_PANEL_CHANNEL_ID: '223456789012345681',
    NICKNAME_ADMIN_CHANNEL_ID: '323456789012345681',
    KP_CHANNEL_ID: '423456789012345681',
    KP_MAX_MEMBERS: '5',
    KP_VOICE_CATEGORY_ID: '523456789012345682',
    RCHD_ROSTER_CHANNEL_ID: '523456789012345681',
    RCHD_LIST_CHANNEL_ID: '623456789012345681',
    VOTE_QUORUM: '7',
    SET_NICKNAME_ON_ACCEPT: 'false',
  });
  assert.equal(config.reviewerRoleId, '523456789012345678');
  assert.equal(config.guestRoleId, '623456789012345678');
  assert.equal(config.logChannelId, '723456789012345678');
  assert.equal(config.statsSourceChannelId, '823456789012345678');
  assert.equal(config.statsTargetId, '923456789012345678');
  assert.equal(
    config.statsReportsDataFile,
    path.resolve(process.cwd(), 'data/stats-reports.json'),
  );
  assert.equal(config.dominionSourceChannelId, '123456789012345679');
  assert.equal(config.dominionTargetId, '223456789012345679');
  assert.equal(config.auctionAdminChannelId, '323456789012345679');
  assert.equal(config.auctionChannelId, '423456789012345679');
  assert.equal(config.bannerAuctionChannelId, '723456789012345680');
  assert.equal(config.rchdPanelChannelId, '523456789012345679');
  assert.equal(config.rchdAdminChannelId, '623456789012345679');
  assert.equal(config.rchdHonorRoleId, '723456789012345679');
  assert.equal(config.rchdHonorChannelId, '823456789012345679');
  assert.equal(config.voiceHubChannelId, '923456789012345679');
  assert.deepEqual(config.voiceHubChannelIds, [
    '923456789012345679',
    '923456789012345680',
  ]);
  assert.equal(config.voiceCategoryId, '123456789012345680');
  assert.equal(config.voiceNameTemplate, '🔊 {name}');
  assert.equal(config.voiceUserLimit, 5);
  assert.equal(config.nicknamePanelChannelId, '223456789012345681');
  assert.equal(config.nicknameAdminChannelId, '323456789012345681');
  assert.equal(config.kpChannelId, '423456789012345681');
  assert.equal(config.kpMaxMembers, 5);
  assert.equal(config.kpVoiceCategoryId, '523456789012345682');
  assert.equal(config.rchdRosterChannelId, '523456789012345681');
  assert.equal(config.rchdListChannelId, '623456789012345681');
  assert.equal(config.auctionMinBid, 200000);
  assert.equal(config.auctionBidStep, 100000);
  assert.equal(config.voteQuorum, 7);
  assert.equal(config.setNicknameOnAccept, false);
});
