import 'dotenv/config';
import path from 'node:path';

const SNOWFLAKE_RE = /^\d{17,20}$/;
const AUTO_ARCHIVE_VALUES = new Set([60, 1440, 4320, 10080]);

export class ConfigError extends Error {
  constructor(messages) {
    super(`Некорректная конфигурация:\n- ${messages.join('\n- ')}`);
    this.name = 'ConfigError';
    this.messages = messages;
  }
}

function parseInteger(raw, name, { min, max, fallback }, errors) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push(`${name} должно быть целым числом от ${min} до ${max}`);
    return fallback;
  }
  return value;
}

function parseSnowflake(raw, name, { required }, errors) {
  const value = String(raw ?? '').trim();
  if (!value) {
    if (required) errors.push(`${name} не задан`);
    return null;
  }
  if (!SNOWFLAKE_RE.test(value)) {
    errors.push(`${name} должен быть ID канала/роли/сервера/тега (17–20 цифр)`);
    return null;
  }
  return value;
}

function parseBoolean(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

export function loadConfig(env = process.env) {
  const errors = [];

  const token = String(env.DISCORD_TOKEN ?? '').trim();
  if (!token) {
    errors.push('DISCORD_TOKEN не задан');
  } else if (token.length < 20 || /\s/.test(token)) {
    errors.push('DISCORD_TOKEN выглядит некорректно');
  }

  const guildId = parseSnowflake(env.GUILD_ID, 'GUILD_ID', { required: true }, errors);
  const panelChannelId = parseSnowflake(
    env.PANEL_CHANNEL_ID,
    'PANEL_CHANNEL_ID',
    { required: true },
    errors,
  );
  const applicationsChannelId = parseSnowflake(
    env.APPLICATIONS_CHANNEL_ID,
    'APPLICATIONS_CHANNEL_ID',
    { required: true },
    errors,
  );
  const memberRoleId = parseSnowflake(
    env.MEMBER_ROLE_ID,
    'MEMBER_ROLE_ID',
    { required: true },
    errors,
  );
  const tagNewId = parseSnowflake(env.TAG_NEW_ID, 'TAG_NEW_ID', { required: true }, errors);
  const tagAcceptedId = parseSnowflake(
    env.TAG_ACCEPTED_ID,
    'TAG_ACCEPTED_ID',
    { required: true },
    errors,
  );
  const tagRejectedId = parseSnowflake(
    env.TAG_REJECTED_ID,
    'TAG_REJECTED_ID',
    { required: true },
    errors,
  );
  const reviewerRoleId = parseSnowflake(
    env.REVIEWER_ROLE_ID,
    'REVIEWER_ROLE_ID',
    { required: false },
    errors,
  );
  const guestRoleId = parseSnowflake(
    env.GUEST_ROLE_ID,
    'GUEST_ROLE_ID',
    { required: false },
    errors,
  );
  const pendingRoleId = parseSnowflake(
    env.PENDING_ROLE_ID,
    'PENDING_ROLE_ID',
    { required: false },
    errors,
  );
  const logChannelId = parseSnowflake(
    env.LOG_CHANNEL_ID,
    'LOG_CHANNEL_ID',
    { required: false },
    errors,
  );
  const statsSourceChannelId = parseSnowflake(
    env.STATS_SOURCE_CHANNEL_ID,
    'STATS_SOURCE_CHANNEL_ID',
    { required: false },
    errors,
  );
  const statsTargetId = parseSnowflake(
    env.STATS_TARGET_ID,
    'STATS_TARGET_ID',
    { required: false },
    errors,
  );
  const dominionSourceChannelId = parseSnowflake(
    env.DOMINION_SOURCE_CHANNEL_ID,
    'DOMINION_SOURCE_CHANNEL_ID',
    { required: false },
    errors,
  );
  const dominionTargetId = parseSnowflake(
    env.DOMINION_TARGET_ID,
    'DOMINION_TARGET_ID',
    { required: false },
    errors,
  );
  const dominionDataFile = path.resolve(
    process.cwd(),
    String(env.DOMINION_DATA_FILE ?? 'data/dominion-ratings.json').trim() ||
      'data/dominion-ratings.json',
  );
  const auctionAdminChannelId = parseSnowflake(
    env.AUCTION_ADMIN_CHANNEL_ID,
    'AUCTION_ADMIN_CHANNEL_ID',
    { required: false },
    errors,
  );
  const auctionChannelId = parseSnowflake(
    env.AUCTION_CHANNEL_ID,
    'AUCTION_CHANNEL_ID',
    { required: false },
    errors,
  );
  const bannerAuctionChannelId = parseSnowflake(
    env.BANNER_AUCTION_CHANNEL_ID,
    'BANNER_AUCTION_CHANNEL_ID',
    { required: false },
    errors,
  );
  const auctionLogChannelId = parseSnowflake(
    env.AUCTION_LOG_CHANNEL_ID,
    'AUCTION_LOG_CHANNEL_ID',
    { required: false },
    errors,
  );
  const rchdPanelChannelId = parseSnowflake(
    env.RCHD_PANEL_CHANNEL_ID,
    'RCHD_PANEL_CHANNEL_ID',
    { required: false },
    errors,
  );
  const rchdAdminChannelId = parseSnowflake(
    env.RCHD_ADMIN_CHANNEL_ID,
    'RCHD_ADMIN_CHANNEL_ID',
    { required: false },
    errors,
  );
  const rchdHonorRoleId = parseSnowflake(
    env.RCHD_HONOR_ROLE_ID,
    'RCHD_HONOR_ROLE_ID',
    { required: false },
    errors,
  );
  const rchdHonorChannelId = parseSnowflake(
    env.RCHD_HONOR_CHANNEL_ID,
    'RCHD_HONOR_CHANNEL_ID',
    { required: false },
    errors,
  );
  const voiceHubChannelIds = [];
  for (const [index, raw] of [
    env.VOICE_HUB_CHANNEL_ID,
    ...String(env.VOICE_HUB_CHANNEL_IDS ?? '')
      .split(',')
      .map((value) => value.trim()),
  ].entries()) {
    const parsed = parseSnowflake(
      raw,
      index === 0 ? 'VOICE_HUB_CHANNEL_ID' : 'VOICE_HUB_CHANNEL_IDS',
      { required: false },
      errors,
    );
    if (parsed && !voiceHubChannelIds.includes(parsed)) voiceHubChannelIds.push(parsed);
  }
  const voiceHubChannelId = voiceHubChannelIds[0] ?? null;
  const voiceCategoryId = parseSnowflake(
    env.VOICE_CATEGORY_ID,
    'VOICE_CATEGORY_ID',
    { required: false },
    errors,
  );
  const nicknamePanelChannelId = parseSnowflake(
    env.NICKNAME_PANEL_CHANNEL_ID,
    'NICKNAME_PANEL_CHANNEL_ID',
    { required: false },
    errors,
  );
  const nicknameAdminChannelId = parseSnowflake(
    env.NICKNAME_ADMIN_CHANNEL_ID,
    'NICKNAME_ADMIN_CHANNEL_ID',
    { required: false },
    errors,
  );
  const kpChannelId = parseSnowflake(
    env.KP_CHANNEL_ID,
    'KP_CHANNEL_ID',
    { required: false },
    errors,
  );
  const kpMyChannelId = parseSnowflake(
    env.KP_MY_CHANNEL_ID,
    'KP_MY_CHANNEL_ID',
    { required: false },
    errors,
  );
  const rchdRosterChannelId = parseSnowflake(
    env.RCHD_ROSTER_CHANNEL_ID,
    'RCHD_ROSTER_CHANNEL_ID',
    { required: false },
    errors,
  );
  const rchdListChannelId = parseSnowflake(
    env.RCHD_LIST_CHANNEL_ID,
    'RCHD_LIST_CHANNEL_ID',
    { required: false },
    errors,
  );
  const classmastersChannelId = parseSnowflake(
    env.CLASSMASTERS_CHANNEL_ID,
    'CLASSMASTERS_CHANNEL_ID',
    { required: false },
    errors,
  );
  const classmastersAdminChannelId = parseSnowflake(
    env.CLASSMASTERS_ADMIN_CHANNEL_ID,
    'CLASSMASTERS_ADMIN_CHANNEL_ID',
    { required: false },
    errors,
  );
  const dismissedChannelId = parseSnowflake(
    env.DISMISSED_CHANNEL_ID,
    'DISMISSED_CHANNEL_ID',
    { required: false },
    errors,
  );

  const voteQuorum = parseInteger(
    env.VOTE_QUORUM,
    'VOTE_QUORUM',
    { min: 0, max: 1000, fallback: 0 },
    errors,
  );
  const threadAutoArchiveMinutes = parseInteger(
    env.THREAD_AUTO_ARCHIVE_MINUTES,
    'THREAD_AUTO_ARCHIVE_MINUTES',
    { min: 60, max: 10080, fallback: 10080 },
    errors,
  );
  if (!AUTO_ARCHIVE_VALUES.has(threadAutoArchiveMinutes)) {
    errors.push('THREAD_AUTO_ARCHIVE_MINUTES должен быть одним из: 60, 1440, 4320, 10080');
  }

  const auctionMinBid = parseInteger(
    env.AUCTION_MIN_BID,
    'AUCTION_MIN_BID',
    { min: 1000, max: 1000000000, fallback: 200000 },
    errors,
  );
  const auctionBidStep = parseInteger(
    env.AUCTION_BID_STEP,
    'AUCTION_BID_STEP',
    { min: 1000, max: 1000000000, fallback: 100000 },
    errors,
  );
  const bannerAuctionMinBid = parseInteger(
    env.BANNER_AUCTION_MIN_BID,
    'BANNER_AUCTION_MIN_BID',
    { min: 1000, max: 1000000000, fallback: 500000 },
    errors,
  );
  const bannerAuctionBidStep = parseInteger(
    env.BANNER_AUCTION_BID_STEP,
    'BANNER_AUCTION_BID_STEP',
    { min: 1000, max: 1000000000, fallback: 100000 },
    errors,
  );

  const dataFile = path.resolve(
    process.cwd(),
    String(env.DATA_FILE ?? 'data/applications.json').trim() || 'data/applications.json',
  );
  const statsReportsDataFile = path.resolve(
    process.cwd(),
    String(env.STATS_REPORTS_DATA_FILE ?? 'data/stats-reports.json').trim() ||
      'data/stats-reports.json',
  );
  const auctionDataFile = path.resolve(
    process.cwd(),
    String(env.AUCTION_DATA_FILE ?? 'data/auctions.json').trim() || 'data/auctions.json',
  );
  const chdDiscountsFile = path.resolve(
    process.cwd(),
    String(env.CHD_DISCOUNTS_FILE ?? 'ПосещениеЧД.xlsx').trim() || 'ПосещениеЧД.xlsx',
  );
  const chdNickAliasesFile = path.resolve(
    process.cwd(),
    String(env.CHD_NICK_ALIASES_FILE ?? 'data/chd-nick-aliases.json').trim() ||
      'data/chd-nick-aliases.json',
  );
  const rchdDataFile = path.resolve(
    process.cwd(),
    String(env.RCHD_DATA_FILE ?? 'data/rchd.json').trim() || 'data/rchd.json',
  );
  const voiceDataFile = path.resolve(
    process.cwd(),
    String(env.VOICE_DATA_FILE ?? 'data/voice.json').trim() || 'data/voice.json',
  );
  const nicknameDataFile = path.resolve(
    process.cwd(),
    String(env.NICKNAME_DATA_FILE ?? 'data/nicknames.json').trim() || 'data/nicknames.json',
  );
  const kpDataFile = path.resolve(
    process.cwd(),
    String(env.KP_DATA_FILE ?? 'data/kp.json').trim() || 'data/kp.json',
  );
  const kpVoiceCategoryId = parseSnowflake(
    env.KP_VOICE_CATEGORY_ID,
    'KP_VOICE_CATEGORY_ID',
    { required: false },
    errors,
  );
  const rchdRosterDataFile = path.resolve(
    process.cwd(),
    String(env.RCHD_ROSTER_DATA_FILE ?? 'data/rchd-rosters.json').trim() ||
      'data/rchd-rosters.json',
  );
  const classmastersDataFile = path.resolve(
    process.cwd(),
    String(env.CLASSMASTERS_DATA_FILE ?? 'data/classmasters.json').trim() ||
      'data/classmasters.json',
  );
  const dismissedDataFile = path.resolve(
    process.cwd(),
    String(env.DISMISSED_DATA_FILE ?? 'data/dismissed.json').trim() ||
      'data/dismissed.json',
  );
  const kpMaxMembers = parseInteger(
    env.KP_MAX_MEMBERS,
    'KP_MAX_MEMBERS',
    { min: 1, max: 5, fallback: 5 },
    errors,
  );
  const voiceNameTemplate = String(env.VOICE_NAME_TEMPLATE ?? '🔊 {name}').trim() || '🔊 {name}';
  const voiceUserLimit = parseInteger(
    env.VOICE_USER_LIMIT,
    'VOICE_USER_LIMIT',
    { min: 0, max: 99, fallback: 0 },
    errors,
  );

  if (errors.length > 0) throw new ConfigError(errors);

  const tags = [tagNewId, tagAcceptedId, tagRejectedId];
  if (new Set(tags).size !== tags.length) {
    errors.push('TAG_NEW_ID, TAG_ACCEPTED_ID и TAG_REJECTED_ID должны быть разными тегами');
  }
  if (pendingRoleId && memberRoleId === pendingRoleId) {
    errors.push('PENDING_ROLE_ID не должен совпадать с MEMBER_ROLE_ID');
  }
  if (guestRoleId && memberRoleId === guestRoleId) {
    errors.push('GUEST_ROLE_ID не должен совпадать с MEMBER_ROLE_ID');
  }
  if (guestRoleId && pendingRoleId && guestRoleId === pendingRoleId) {
    errors.push('GUEST_ROLE_ID не должен совпадать с PENDING_ROLE_ID');
  }
  if ((statsSourceChannelId && !statsTargetId) || (!statsSourceChannelId && statsTargetId)) {
    errors.push('STATS_SOURCE_CHANNEL_ID и STATS_TARGET_ID должны быть заданы вместе');
  }
  if (
    (dominionSourceChannelId && !dominionTargetId) ||
    (!dominionSourceChannelId && dominionTargetId)
  ) {
    errors.push('DOMINION_SOURCE_CHANNEL_ID и DOMINION_TARGET_ID должны быть заданы вместе');
  }
  if (
    (auctionAdminChannelId && !auctionChannelId) ||
    (!auctionAdminChannelId && auctionChannelId)
  ) {
    errors.push('AUCTION_ADMIN_CHANNEL_ID и AUCTION_CHANNEL_ID должны быть заданы вместе');
  }
  if (auctionAdminChannelId && !bannerAuctionChannelId) {
    errors.push('Для аукциона знамён укажите BANNER_AUCTION_CHANNEL_ID');
  }
  if (
    (rchdPanelChannelId && !rchdAdminChannelId) ||
    (!rchdPanelChannelId && rchdAdminChannelId)
  ) {
    errors.push('RCHD_PANEL_CHANNEL_ID и RCHD_ADMIN_CHANNEL_ID должны быть заданы вместе');
  }
  if (
    (rchdHonorRoleId && !rchdHonorChannelId) ||
    (!rchdHonorRoleId && rchdHonorChannelId)
  ) {
    errors.push('RCHD_HONOR_ROLE_ID и RCHD_HONOR_CHANNEL_ID должны быть заданы вместе');
  }
  if (voiceCategoryId && voiceHubChannelIds.length === 0) {
    errors.push('VOICE_CATEGORY_ID задаётся только вместе с VOICE_HUB_CHANNEL_ID');
  }
  if (
    (nicknamePanelChannelId && !nicknameAdminChannelId) ||
    (!nicknamePanelChannelId && nicknameAdminChannelId)
  ) {
    errors.push('NICKNAME_PANEL_CHANNEL_ID и NICKNAME_ADMIN_CHANNEL_ID должны быть заданы вместе');
  }
  if (
    (rchdRosterChannelId && !rchdListChannelId) ||
    (!rchdRosterChannelId && rchdListChannelId)
  ) {
    errors.push('RCHD_ROSTER_CHANNEL_ID и RCHD_LIST_CHANNEL_ID должны быть заданы вместе');
  }
  if (kpMyChannelId && !kpChannelId) {
    errors.push('KP_MY_CHANNEL_ID задаётся только вместе с KP_CHANNEL_ID');
  }
  if (
    (classmastersChannelId && !classmastersAdminChannelId) ||
    (!classmastersChannelId && classmastersAdminChannelId)
  ) {
    errors.push('CLASSMASTERS_CHANNEL_ID и CLASSMASTERS_ADMIN_CHANNEL_ID должны быть заданы вместе');
  }

  if (errors.length > 0) throw new ConfigError(errors);

  return {
    token,
    guildId,
    panelChannelId,
    applicationsChannelId,
    memberRoleId,
    tagNewId,
    tagAcceptedId,
    tagRejectedId,
    reviewerRoleId,
    guestRoleId,
    pendingRoleId,
    logChannelId,
    statsSourceChannelId,
    statsTargetId,
    statsReportsDataFile,
    dominionSourceChannelId,
    dominionTargetId,
    dominionDataFile,
    auctionAdminChannelId,
    auctionChannelId,
    bannerAuctionChannelId,
    auctionLogChannelId,
    auctionMinBid,
    auctionBidStep,
    bannerAuctionMinBid,
    bannerAuctionBidStep,
    auctionDataFile,
    chdDiscountsFile,
    chdNickAliasesFile,
    rchdPanelChannelId,
    rchdAdminChannelId,
    rchdHonorRoleId,
    rchdHonorChannelId,
    rchdDataFile,
    voiceHubChannelId,
    voiceHubChannelIds,
    voiceCategoryId,
    voiceNameTemplate,
    voiceUserLimit,
    voiceDataFile,
    nicknamePanelChannelId,
    nicknameAdminChannelId,
    nicknameDataFile,
    kpChannelId,
    kpMyChannelId,
    kpMaxMembers,
    kpDataFile,
    kpVoiceCategoryId,
    rchdRosterChannelId,
    rchdListChannelId,
    rchdRosterDataFile,
    classmastersChannelId,
    classmastersAdminChannelId,
    classmastersDataFile,
    dismissedChannelId,
    dismissedDataFile,
    voteQuorum,
    threadAutoArchiveMinutes,
    dataFile,
    setNicknameOnAccept: parseBoolean(env.SET_NICKNAME_ON_ACCEPT, true),
  };
}
