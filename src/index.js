import 'dotenv/config';
import {
  ActivityType,
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
} from 'discord.js';
import { MODAL_ID_PREFIX, OPEN_BUTTON_ID } from './content.js';
import { ConfigError, loadConfig } from './config.js';
import { grantGuestRoleOnJoin, reconcileRecentGuestRoles } from './lib/guest-role.js';
import {
  reportInteractionFailure,
  replyStaleInteraction,
} from './lib/interaction-response.js';
import { ApplicationStore } from './lib/store.js';
import { AuctionStore } from './lib/auction-store.js';
import { DominionStore } from './lib/dominion-store.js';
import { RchdStore } from './lib/rchd-store.js';
import { VoiceStore } from './lib/voice-store.js';
import { NicknameStore } from './lib/nickname-store.js';
import { KpStore } from './lib/kp-store.js';
import { RchdRosterStore } from './lib/rchd-roster-store.js';
import { ClassmastersStore } from './lib/classmasters-store.js';
import { DismissedStore } from './lib/dismissed-store.js';
import { StatsReportStore } from './lib/stats-report-store.js';
import { logger } from './lib/logger.js';
import { ensureOpenApplicationPermissions } from './lib/thread-permissions.js';
import {
  handleApplicationButton,
  handleApplicationStep,
  handleContinueButton,
} from './handlers/application.js';
import { ensurePanelOnReady } from './handlers/panel.js';
import { handleVoteButton } from './handlers/vote.js';
import { handleReviewButton, handleReviewConfirm } from './handlers/review.js';
import { handleStatsMessage } from './handlers/stats.js';
import { handleStatsSearchButton, handleStatsSearchModal } from './handlers/stats-search.js';
import { STATS_SEARCH_MODAL_PREFIX, STATS_SEARCH_PREFIX } from './lib/stats-search-ui.js';
import {
  handleStatsReportCandidates,
  handleStatsReportFind,
  handleStatsReportFindModal,
  handleStatsReportTop,
} from './handlers/stats-report.js';
import {
  STATS_REPORT_CANDIDATES_PREFIX,
  STATS_REPORT_FIND_MODAL_PREFIX,
  STATS_REPORT_FIND_PREFIX,
  STATS_REPORT_TOP_PREFIX,
} from './lib/stats-report-ui.js';
import {
  DOMINION_LEADER_PREFIX,
  DOMINION_LEADERS_PREFIX,
  DOMINION_MAIN_PREFIX,
  DOMINION_RATE_PREFIX,
  DOMINION_TOP_ID,
  DOMINION_VIEW_CD_PREFIX,
  DOMINION_VIEW_OD_PREFIX,
} from './lib/dominion-ui.js';
import {
  handleDominionLeaderButton,
  handleDominionLeadersButton,
  handleDominionMain,
  handleDominionMessage,
  handleDominionRate,
  handleDominionTop,
  handleDominionView,
} from './handlers/dominion.js';
import {
  AUCTION_CREATE_BANNER_BUTTON_ID,
  AUCTION_CREATE_BANNER_MODAL_ID,
  AUCTION_CREATE_BUTTON_ID,
  AUCTION_CREATE_MODAL_ID,
  handleAuctionBidButton,
  handleAuctionCreateButton,
  handleAuctionCreateModal,
  restoreAuction,
} from './handlers/auction.js';
import {
  RCHD_SIGNUP_BUTTON_ID,
  RCHD_SIGNUP_MODAL_ID,
  RCHD_TAKE_MODAL_PREFIX,
  handleRchdRejectButton,
  handleRchdSignupButton,
  handleRchdSignupModal,
  handleRchdTakeButton,
  handleRchdTakeModal,
  restoreRchd,
} from './handlers/rchd.js';
import { startRchdHonorScheduler } from './lib/rchd-honor.js';
import {
  handleVoiceChannelDelete,
  handleVoiceMemberRemove,
  handleVoiceStateUpdate,
  recoverVoiceChannels,
  startVoiceCleanupScheduler,
} from './handlers/voice.js';
import {
  NICKNAME_REQUEST_BUTTON_ID,
  NICKNAME_REQUEST_MODAL_ID,
  handleNicknameAccept,
  handleNicknameReject,
  handleNicknameRequestButton,
  handleNicknameRequestModal,
  restoreNickname,
} from './handlers/nickname.js';
import {
  KP_CREATE_BUTTON_ID,
  KP_CREATE_MODAL_ID,
  KP_EDIT_MODAL_PREFIX,
  handleKpCreateButton,
  handleKpCreateModal,
  handleKpAdminButton,
  handleKpAdminSelect,
  handleKpDeleteButton,
  handleKpDeleteCancel,
  handleKpDeleteConfirm,
  handleKpEditButton,
  handleKpEditModal,
  handleKpLeaveButton,
  handleKpMessageDelete,
  handleKpMyButton,
  handleKpTransferButton,
  handleKpTransferSelect,
  restoreKp,
} from './handlers/kp.js';
import { ensureSayCommand, handleSayCommand } from './handlers/say.js';
import { SAY_COMMAND_NAME } from './lib/say-command.js';
import {
  KP_ADMIN_BUTTON_ID,
  KP_ADMIN_SELECT_ID,
  KP_LEAVE_BUTTON_ID,
  KP_MY_BUTTON_ID,
  KP_TRANSFER_PREFIX,
  KP_TRANSFER_SELECT_PREFIX,
} from './lib/kp-ui.js';
import {
  RCHD_ROSTER_ADD_PREFIX,
  RCHD_ROSTER_ASPECT_PREFIX,
  RCHD_ROSTER_CANCEL_PREFIX,
  RCHD_ROSTER_CLASSIFY_PREFIX,
  RCHD_ROSTER_CLASS_PREFIX,
  RCHD_ROSTER_EDIT_PREFIX,
  RCHD_ROSTER_OPEN_PREFIX,
  RCHD_ROSTER_OPPONENT_MODAL_PREFIX,
  RCHD_ROSTER_OPPONENT_PREFIX,
  RCHD_ROSTER_PUBLISH_PREFIX,
  RCHD_ROSTER_REMOVE_PREFIX,
  RCHD_ROSTER_USERS_PREFIX,
  handleRchdRosterAdd,
  handleRchdRosterAspect,
  handleRchdRosterCancel,
  handleRchdRosterClass,
  handleRchdRosterClassify,
  handleRchdRosterEdit,
  handleRchdRosterOpen,
  handleRchdRosterOpponent,
  handleRchdRosterOpponentModal,
  handleRchdRosterPublish,
  handleRchdRosterRemove,
  handleRchdRosterUsers,
  restoreRchdRoster,
} from './handlers/rchd-roster.js';
import { startRchdResetScheduler } from './lib/rchd-reset.js';
import { startRchdRosterCleanupScheduler } from './lib/rchd-roster-cleanup.js';
import { startRchdRosterLockScheduler } from './lib/rchd-roster-lock.js';
import { startRchdReminderScheduler } from './lib/rchd-reminder.js';
import { startNewYearCountdown } from './lib/newyear-countdown.js';
import { appendInteractionTiming, interactionTimingMeta } from './lib/interaction-timing.js';
import { syncRchdRosterHonorRoles } from './lib/rchd-roster-honor-sync.js';
import { startMemberCacheScheduler } from './lib/member-cache.js';
import {
  CLASSMASTERS_EDIT_BUTTON_ID,
  CLASSMASTERS_MODAL_PREFIX,
  CLASSMASTERS_SELECT_ID,
  ensureClassmasters,
  handleClassmastersEditButton,
  handleClassmastersModal,
  handleClassmastersSelect,
} from './handlers/classmasters.js';
import {
  DISMISSED_ADD_BUTTON_ID,
  DISMISSED_ADD_MODAL_ID,
  DISMISSED_PAGE_PREFIX,
  DISMISSED_SEARCH_BUTTON_ID,
  DISMISSED_SEARCH_MODAL_ID,
  ensureDismissed,
  handleDismissedAddButton,
  handleDismissedAddModal,
  handleDismissedPageButton,
  handleDismissedSearchButton,
  handleDismissedSearchModal,
} from './handlers/dismissed.js';

async function validateServer(client, config) {
  const warnings = [];
  const guild = await client.guilds.fetch(config.guildId);
  const me = guild.members.me ?? (await guild.members.fetchMe());

  const panelChannel = await client.channels.fetch(config.panelChannelId).catch(() => null);
  if (!panelChannel) {
    warnings.push('Канал панели (PANEL_CHANNEL_ID) не найден.');
  } else if (
    panelChannel.type !== ChannelType.GuildText &&
    panelChannel.type !== ChannelType.GuildAnnouncement
  ) {
    warnings.push('PANEL_CHANNEL_ID должен указывать на текстовый канал.');
  } else {
    const permissions = panelChannel.permissionsFor(me);
    if (
      !permissions.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ReadMessageHistory,
      ])
    ) {
      warnings.push('Боту не хватает прав в канале панели (просмотр, отправка, embeds).');
    }
    if (config.guestRoleId) {
      const guestRole = await guild.roles.fetch(config.guestRoleId).catch(() => null);
      if (guestRole && !panelChannel.permissionsFor(guestRole)?.has(PermissionFlagsBits.ViewChannel)) {
        warnings.push(
          'Канал панели не виден гостевой роли (GUEST_ROLE_ID) — новые участники не смогут подать заявку.',
        );
      }
    }
  }

  const applicationsChannel = await client
    .channels.fetch(config.applicationsChannelId)
    .catch(() => null);
  if (!applicationsChannel) {
    warnings.push('Форум заявок (APPLICATIONS_CHANNEL_ID) не найден.');
  } else if (applicationsChannel.type !== ChannelType.GuildForum) {
    warnings.push('APPLICATIONS_CHANNEL_ID должен указывать на форумный канал.');
  } else {
    const permissions = applicationsChannel.permissionsFor(me);
    if (
      !permissions.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.CreatePublicThreads,
        PermissionFlagsBits.SendMessagesInThreads,
        PermissionFlagsBits.ManageThreads,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
      ])
    ) {
      warnings.push('Боту не хватает прав в форуме заявок.');
    }

    const availableTags = new Map(
      (applicationsChannel.availableTags ?? []).map((tag) => [tag.id, tag.name]),
    );
    for (const [name, tagId] of [
      ['TAG_NEW_ID', config.tagNewId],
      ['TAG_ACCEPTED_ID', config.tagAcceptedId],
      ['TAG_REJECTED_ID', config.tagRejectedId],
    ]) {
      if (!availableTags.has(tagId)) {
        warnings.push(`${name}: тег не найден в форуме заявок.`);
      }
    }
  }

  const memberRole = await guild.roles.fetch(config.memberRoleId).catch(() => null);
  if (!memberRole) {
    warnings.push('Роль участника (MEMBER_ROLE_ID) не найдена.');
  } else if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    warnings.push('У бота нет права «Управлять ролями».');
  } else if (me.roles.highest.comparePositionTo(memberRole) <= 0) {
    warnings.push('Роль бота должна быть выше роли участника.');
  }

  if (config.setNicknameOnAccept && !me.permissions.has(PermissionFlagsBits.ManageNicknames)) {
    warnings.push('У бота нет права «Управлять никами» — сменить ник при приёме не получится.');
  }

  if (config.reviewerRoleId) {
    const reviewerRole = await guild.roles.fetch(config.reviewerRoleId).catch(() => null);
    if (!reviewerRole) warnings.push('Роль проверяющих (REVIEWER_ROLE_ID) не найдена.');
  }
  if (config.guestRoleId) {
    const guestRole = await guild.roles.fetch(config.guestRoleId).catch(() => null);
    if (!guestRole) {
      warnings.push('Гостевая роль (GUEST_ROLE_ID) не найдена.');
    } else if (me.roles.highest.comparePositionTo(guestRole) <= 0) {
      warnings.push('Роль бота должна быть выше гостевой роли.');
    }
  }
  if (config.pendingRoleId) {
    const pendingRole = await guild.roles.fetch(config.pendingRoleId).catch(() => null);
    if (!pendingRole) warnings.push('Роль ожидания (PENDING_ROLE_ID) не найдена.');
  }
  if (config.logChannelId) {
    const logChannel = await client.channels.fetch(config.logChannelId).catch(() => null);
    if (!logChannel?.isTextBased()) warnings.push('Лог-канал (LOG_CHANNEL_ID) не найден.');
  }

  if (config.statsSourceChannelId) {
    const source = await client.channels.fetch(config.statsSourceChannelId).catch(() => null);
    if (!source?.isTextBased()) {
      warnings.push('Канал статистики (STATS_SOURCE_CHANNEL_ID) не найден.');
    } else if (!source.permissionsFor(me)?.has(PermissionFlagsBits.ReadMessageHistory)) {
      warnings.push('Боту не хватает Read Message History в канале статистики.');
    }

    const target = await client.channels.fetch(config.statsTargetId).catch(() => null);
    if (!target?.isTextBased()) {
      warnings.push('Целевая ветка статистики (STATS_TARGET_ID) не найдена.');
    } else if (
      !target.permissionsFor?.(me)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ReadMessageHistory,
      ])
    ) {
      warnings.push('Боту не хватает прав в целевой ветке статистики.');
    }
  }

  if (config.dominionSourceChannelId) {
    const source = await client.channels.fetch(config.dominionSourceChannelId).catch(() => null);
    if (!source?.isTextBased()) {
      warnings.push('Канал доминиона (DOMINION_SOURCE_CHANNEL_ID) не найден.');
    } else if (!source.permissionsFor(me)?.has(PermissionFlagsBits.ReadMessageHistory)) {
      warnings.push('Боту не хватает Read Message History в канале доминиона.');
    }

    const target = await client.channels.fetch(config.dominionTargetId).catch(() => null);
    if (!target?.isTextBased()) {
      warnings.push('Ветка доминиона (DOMINION_TARGET_ID) не найдена.');
    } else if (
      !target.permissionsFor?.(me)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ReadMessageHistory,
      ])
    ) {
      warnings.push('Боту не хватает прав в ветке доминиона.');
    }
  }

  if (config.auctionAdminChannelId) {
    for (const [name, channelId] of [
      ['AUCTION_ADMIN_CHANNEL_ID', config.auctionAdminChannelId],
      ['AUCTION_CHANNEL_ID', config.auctionChannelId],
      ['BANNER_AUCTION_CHANNEL_ID', config.bannerAuctionChannelId],
      ['AUCTION_LOG_CHANNEL_ID', config.auctionLogChannelId],
    ]) {
      if (!channelId) continue;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) {
        warnings.push(`Канал ${name} не найден или не является текстовым.`);
      } else if (
        !channel.permissionsFor?.(me)?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ])
      ) {
        warnings.push(`Боту не хватает прав в канале ${name}.`);
      }
    }

  }

  if (config.rchdPanelChannelId) {
    for (const [name, channelId] of [
      ['RCHD_PANEL_CHANNEL_ID', config.rchdPanelChannelId],
      ['RCHD_ADMIN_CHANNEL_ID', config.rchdAdminChannelId],
      ['RCHD_HONOR_CHANNEL_ID', config.rchdHonorChannelId],
    ]) {
      if (!channelId) continue;
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) {
        warnings.push(`Канал ${name} не найден или не является текстовым.`);
      } else if (
        !channel.permissionsFor?.(me)?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ])
      ) {
        warnings.push(`Боту не хватает прав в канале ${name}.`);
      }
    }

    if (config.rchdHonorRoleId) {
      const role = await guild.roles.fetch(config.rchdHonorRoleId).catch(() => null);
      if (!role) {
        warnings.push('Роль RCHD_HONOR_ROLE_ID не найдена.');
      } else if (role.position >= me.roles.highest.position) {
        warnings.push('Роль RCHD_HONOR_ROLE_ID должна быть ниже роли бота.');
      }
    }
  }

  if (config.voiceHubChannelIds.length > 0) {
    for (const hubId of config.voiceHubChannelIds) {
      const hub = await client.channels.fetch(hubId).catch(() => null);
      if (!hub || hub.type !== ChannelType.GuildVoice) {
        warnings.push('VOICE_HUB_CHANNEL_ID должен указывать на голосовой канал.');
      } else if (
        !hub.permissionsFor?.(me)?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.Connect,
          PermissionFlagsBits.ManageChannels,
          PermissionFlagsBits.MoveMembers,
        ])
      ) {
        warnings.push(
          'Боту не хватает прав в голосовом хабе (Connect/Manage Channels/Move Members).',
        );
      }
    }

    if (config.voiceCategoryId) {
      const category = await client.channels.fetch(config.voiceCategoryId).catch(() => null);
      if (!category || category.type !== ChannelType.GuildCategory) {
        warnings.push('VOICE_CATEGORY_ID должен указывать на категорию.');
      }
    }
  }

  if (config.nicknamePanelChannelId) {
    for (const [name, channelId] of [
      ['NICKNAME_PANEL_CHANNEL_ID', config.nicknamePanelChannelId],
      ['NICKNAME_ADMIN_CHANNEL_ID', config.nicknameAdminChannelId],
    ]) {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) {
        warnings.push(`Канал ${name} не найден или не является текстовым.`);
      } else if (
        !channel.permissionsFor?.(me)?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ])
      ) {
        warnings.push(`Боту не хватает прав в канале ${name}.`);
      }
    }
  }

  if (config.kpChannelId) {
    const channel = await client.channels.fetch(config.kpChannelId).catch(() => null);
    if (!channel?.isTextBased()) {
      warnings.push('Канал KP_CHANNEL_ID не найден или не является текстовым.');
    } else if (
      !channel.permissionsFor?.(me)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ReadMessageHistory,
      ])
    ) {
      warnings.push('Боту не хватает прав в канале КП.');
    }

    if (config.kpVoiceCategoryId) {
      const category = await client.channels.fetch(config.kpVoiceCategoryId).catch(() => null);
      if (!category || category.type !== ChannelType.GuildCategory) {
        warnings.push('KP_VOICE_CATEGORY_ID должен указывать на категорию.');
      }
    }
  }

  if (config.rchdRosterChannelId) {
    for (const [name, channelId] of [
      ['RCHD_ROSTER_CHANNEL_ID', config.rchdRosterChannelId],
      ['RCHD_LIST_CHANNEL_ID', config.rchdListChannelId],
    ]) {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel?.isTextBased()) {
        warnings.push(`Канал ${name} не найден или не является текстовым.`);
      } else if (
        !channel.permissionsFor?.(me)?.has([
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.EmbedLinks,
          PermissionFlagsBits.ReadMessageHistory,
        ])
      ) {
        warnings.push(`Боту не хватает прав в канале ${name}.`);
      }
    }
  }

  for (const warning of warnings) logger.warn({}, warning);
  if (warnings.length === 0) logger.info({}, 'Проверка каналов, тегов и ролей пройдена.');
  return warnings;
}

async function updatePresence(client) {
  try {
    await client.user.setPresence({
      status: 'online',
      activities: [{ name: 'Причина топ 3 МЧД', type: ActivityType.Watching }],
    });
  } catch (error) {
    logger.warn({ err: error }, 'Не удалось обновить статус бота');
  }
}

async function routeInteraction(interaction, ctx) {
  const { config } = ctx;

  if (!interaction.inGuild() || interaction.guildId !== config.guildId) {
    if (interaction.isRepliable()) {
      await interaction.reply({
        content: 'Этот бот работает только на одном сервере.',
        flags: MessageFlags.Ephemeral,
      });
    }
    return;
  }

  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === SAY_COMMAND_NAME) {
      await handleSayCommand(interaction, ctx);
    }
    return;
  }

  if (interaction.isStringSelectMenu()) {
    if (interaction.customId.startsWith(KP_TRANSFER_SELECT_PREFIX)) {
      await handleKpTransferSelect(interaction, ctx);
    } else if (interaction.customId === KP_ADMIN_SELECT_ID) {
      await handleKpAdminSelect(interaction, ctx);
    } else if (interaction.customId === CLASSMASTERS_SELECT_ID) {
      await handleClassmastersSelect(interaction, ctx);
    } else if (interaction.customId.startsWith(RCHD_ROSTER_CLASS_PREFIX)) {
      await handleRchdRosterClass(interaction, ctx);
    } else if (interaction.customId.startsWith(RCHD_ROSTER_ASPECT_PREFIX)) {
      await handleRchdRosterAspect(interaction, ctx);
    } else {
      await replyStaleInteraction(interaction, ctx.logger);
    }
    return;
  }

  if (interaction.isUserSelectMenu()) {
    if (interaction.customId.startsWith(RCHD_ROSTER_USERS_PREFIX)) {
      await handleRchdRosterUsers(interaction, ctx);
    } else {
      await replyStaleInteraction(interaction, ctx.logger);
    }
    return;
  }

  if (interaction.isModalSubmit()) {
    if (interaction.customId === AUCTION_CREATE_MODAL_ID || interaction.customId === AUCTION_CREATE_BANNER_MODAL_ID) {
      await handleAuctionCreateModal(interaction, ctx);
      return;
    }
    if (interaction.customId === RCHD_SIGNUP_MODAL_ID) {
      await handleRchdSignupModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(RCHD_TAKE_MODAL_PREFIX)) {
      await handleRchdTakeModal(interaction, ctx);
      return;
    }
    if (interaction.customId === NICKNAME_REQUEST_MODAL_ID) {
      await handleNicknameRequestModal(interaction, ctx);
      return;
    }
    if (interaction.customId === KP_CREATE_MODAL_ID) {
      await handleKpCreateModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(KP_EDIT_MODAL_PREFIX)) {
      await handleKpEditModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(STATS_SEARCH_MODAL_PREFIX)) {
      await handleStatsSearchModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(STATS_REPORT_FIND_MODAL_PREFIX)) {
      await handleStatsReportFindModal(interaction, ctx);
      return;
    }
    if (interaction.customId === DISMISSED_ADD_MODAL_ID) {
      await handleDismissedAddModal(interaction, ctx);
      return;
    }
    if (interaction.customId === DISMISSED_SEARCH_MODAL_ID) {
      await handleDismissedSearchModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(CLASSMASTERS_MODAL_PREFIX)) {
      await handleClassmastersModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(RCHD_ROSTER_OPPONENT_MODAL_PREFIX)) {
      await handleRchdRosterOpponentModal(interaction, ctx);
      return;
    }
    if (interaction.customId.startsWith(MODAL_ID_PREFIX)) {
      await handleApplicationStep(interaction, ctx);
      return;
    }
    await replyStaleInteraction(interaction, ctx.logger);
    return;
  }

  if (!interaction.isButton()) return;

  if (interaction.customId === OPEN_BUTTON_ID) {
    await handleApplicationButton(interaction, ctx);
    return;
  }

  if (interaction.customId === AUCTION_CREATE_BUTTON_ID || interaction.customId === AUCTION_CREATE_BANNER_BUTTON_ID) {
    await handleAuctionCreateButton(interaction, ctx);
    return;
  }

  if (interaction.customId === RCHD_SIGNUP_BUTTON_ID) {
    await handleRchdSignupButton(interaction, ctx);
    return;
  }

  if (interaction.customId === NICKNAME_REQUEST_BUTTON_ID) {
    await handleNicknameRequestButton(interaction, ctx);
    return;
  }

  if (interaction.customId === KP_CREATE_BUTTON_ID) {
    await handleKpCreateButton(interaction, ctx);
    return;
  }

  if (interaction.customId === KP_LEAVE_BUTTON_ID) {
    await handleKpLeaveButton(interaction, ctx);
    return;
  }

  if (interaction.customId === KP_MY_BUTTON_ID) {
    await handleKpMyButton(interaction, ctx);
    return;
  }

  if (interaction.customId === KP_ADMIN_BUTTON_ID) {
    await handleKpAdminButton(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(KP_TRANSFER_PREFIX)) {
    await handleKpTransferButton(interaction, ctx);
    return;
  }

  if (interaction.customId === CLASSMASTERS_EDIT_BUTTON_ID) {
    await handleClassmastersEditButton(interaction, ctx);
    return;
  }

  if (interaction.customId === DISMISSED_ADD_BUTTON_ID) {
    await handleDismissedAddButton(interaction, ctx);
    return;
  }

  if (interaction.customId === DISMISSED_SEARCH_BUTTON_ID) {
    await handleDismissedSearchButton(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(DISMISSED_PAGE_PREFIX)) {
    await handleDismissedPageButton(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(STATS_SEARCH_PREFIX)) {
    await handleStatsSearchButton(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(STATS_REPORT_CANDIDATES_PREFIX)) {
    await handleStatsReportCandidates(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(STATS_REPORT_TOP_PREFIX)) {
    await handleStatsReportTop(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(STATS_REPORT_FIND_PREFIX)) {
    await handleStatsReportFind(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(RCHD_ROSTER_OPEN_PREFIX)) {
    await handleRchdRosterOpen(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(RCHD_ROSTER_EDIT_PREFIX)) {
    await handleRchdRosterEdit(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(RCHD_ROSTER_OPPONENT_PREFIX)) {
    await handleRchdRosterOpponent(interaction, ctx);
    return;
  }

  if (interaction.customId.startsWith(DOMINION_MAIN_PREFIX)) {
    await handleDominionMain(
      interaction,
      ctx,
      interaction.customId.slice(DOMINION_MAIN_PREFIX.length),
    );
    return;
  }
  if (interaction.customId.startsWith(DOMINION_VIEW_CD_PREFIX)) {    await handleDominionView(
      interaction,
      ctx,
      'champion',
      interaction.customId.slice(DOMINION_VIEW_CD_PREFIX.length),
    );
    return;
  }
  if (interaction.customId.startsWith(DOMINION_VIEW_OD_PREFIX)) {
    await handleDominionView(
      interaction,
      ctx,
      'ordinary',
      interaction.customId.slice(DOMINION_VIEW_OD_PREFIX.length),
    );
    return;
  }
  if (interaction.customId === DOMINION_TOP_ID) {
    await handleDominionTop(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(DOMINION_LEADERS_PREFIX)) {
    await handleDominionLeadersButton(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(DOMINION_LEADER_PREFIX)) {
    await handleDominionLeaderButton(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(DOMINION_RATE_PREFIX)) {
    await handleDominionRate(interaction, ctx);
    return;
  }

  const [namespace, action] = interaction.customId.split(':');
  if (namespace === 'auction' && action === 'bid') {
    await handleAuctionBidButton(interaction, ctx);
    return;
  }
  if (namespace === 'rchd' && action === 'take') {
    await handleRchdTakeButton(interaction, ctx);
    return;
  }
  if (namespace === 'rchd' && action === 'reject') {
    await handleRchdRejectButton(interaction, ctx);
    return;
  }
  if (namespace === 'nickname' && action === 'accept') {
    await handleNicknameAccept(interaction, ctx);
    return;
  }
  if (namespace === 'nickname' && action === 'reject') {
    await handleNicknameReject(interaction, ctx);
    return;
  }
  if (namespace === 'kp' && action === 'edit') {
    await handleKpEditButton(interaction, ctx);
    return;
  }
  if (namespace === 'kp' && action === 'delete') {
    await handleKpDeleteButton(interaction, ctx);
    return;
  }
  if (namespace === 'kp' && action === 'delete-confirm') {
    await handleKpDeleteConfirm(interaction, ctx);
    return;
  }
  if (namespace === 'kp' && action === 'delete-cancel') {
    await handleKpDeleteCancel(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(RCHD_ROSTER_ADD_PREFIX)) {
    await handleRchdRosterAdd(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(RCHD_ROSTER_CLASSIFY_PREFIX)) {
    await handleRchdRosterClassify(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(RCHD_ROSTER_PUBLISH_PREFIX)) {
    await handleRchdRosterPublish(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(RCHD_ROSTER_REMOVE_PREFIX)) {
    await handleRchdRosterRemove(interaction, ctx);
    return;
  }
  if (interaction.customId.startsWith(RCHD_ROSTER_CANCEL_PREFIX)) {
    await handleRchdRosterCancel(interaction, ctx);
    return;
  }
  if (namespace === 'application' && action === 'continue') {
    await handleContinueButton(interaction, ctx);
    return;
  }
  if (
    namespace === 'vote' &&
    (action === 'for' || action === 'against' || action === 'neutral')
  ) {
    await handleVoteButton(interaction, ctx, action);
    return;
  }
  if (namespace === 'review') {
    if (action === 'do') await handleReviewConfirm(interaction, ctx);
    else await handleReviewButton(interaction, ctx, action);
    return;
  }

  await replyStaleInteraction(interaction, ctx.logger);
}

async function main() {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(error.message);
      console.error('\nЗаполните .env по образцу .env.example.');
    } else {
      console.error(error);
    }
    process.exitCode = 1;
    return;
  }

  const store = await ApplicationStore.open(config.dataFile);
  logger.info({ dataFile: config.dataFile }, 'Хранилище заявок загружено');

  const auctionStore = config.auctionAdminChannelId
    ? await AuctionStore.open(config.auctionDataFile)
    : null;
  if (auctionStore) {
    logger.info({ dataFile: config.auctionDataFile }, 'Хранилище аукциона загружено');
  }

  const dominionStore = config.dominionSourceChannelId
    ? await DominionStore.open(config.dominionDataFile)
    : null;
  if (dominionStore) {
    logger.info({ dataFile: config.dominionDataFile }, 'Хранилище доминиона загружено');
  }

  const statsReportStore = config.statsSourceChannelId
    ? await StatsReportStore.open(config.statsReportsDataFile)
    : null;
  if (statsReportStore) {
    logger.info({ dataFile: config.statsReportsDataFile }, 'Хранилище снимков статистики загружено');
  }

  const rchdStore = config.rchdPanelChannelId
    ? await RchdStore.open(config.rchdDataFile)
    : null;
  if (rchdStore) {
    logger.info({ dataFile: config.rchdDataFile }, 'Хранилище РЧД загружено');
  }

  const voiceStore = config.voiceHubChannelIds.length > 0
    ? await VoiceStore.open(config.voiceDataFile)
    : null;
  if (voiceStore) {
    logger.info({ dataFile: config.voiceDataFile }, 'Хранилище голосовых каналов загружено');
  }

  const nicknameStore = config.nicknamePanelChannelId
    ? await NicknameStore.open(config.nicknameDataFile)
    : null;
  if (nicknameStore) {
    logger.info({ dataFile: config.nicknameDataFile }, 'Хранилище заявок на ник загружено');
  }

  const kpStore = config.kpChannelId ? await KpStore.open(config.kpDataFile) : null;
  if (kpStore) {
    logger.info({ dataFile: config.kpDataFile }, 'Хранилище КП загружено');
  }

  const rchdRosterStore = config.rchdRosterChannelId
    ? await RchdRosterStore.open(config.rchdRosterDataFile)
    : null;
  if (rchdRosterStore) {
    logger.info({ dataFile: config.rchdRosterDataFile }, 'Хранилище составов РЧД загружено');
  }

  const classmastersStore = config.classmastersChannelId
    ? await ClassmastersStore.open(config.classmastersDataFile)
    : null;
  if (classmastersStore) {
    logger.info({ dataFile: config.classmastersDataFile }, 'Хранилище классмастеров загружено');
  }

  const dismissedStore = config.dismissedChannelId
    ? await DismissedStore.open(config.dismissedDataFile)
    : null;
  if (dismissedStore) {
    logger.info({ dataFile: config.dismissedDataFile }, 'Хранилище отчисленных загружено');
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      ...(config.guestRoleId || config.rchdHonorRoleId
        ? [GatewayIntentBits.GuildMembers]
        : []),
      ...(config.statsSourceChannelId || config.dominionSourceChannelId
        ? [GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent]
        : []),
      ...(config.voiceHubChannelIds.length > 0 ? [GatewayIntentBits.GuildVoiceStates] : []),
    ],
  });
  client.on(Events.Warn, (message) => logger.warn({}, message));
  client.on(Events.Error, (error) => logger.error({ err: error }, 'Ошибка клиента Discord'));

  const ctx = {
    client,
    config,
    store,
    auctionStore,
    dominionStore,
    statsReportStore,
    rchdStore,
    voiceStore,
    nicknameStore,
    kpStore,
    rchdRosterStore,
    classmastersStore,
    dismissedStore,
    logger,
    refreshPresence: () => updatePresence(client, store),
  };

  client.once(Events.ClientReady, async (readyClient) => {
    logger.info({ user: readyClient.user.tag, guildId: config.guildId }, 'Бот подключён');
    try {
      await validateServer(readyClient, config);
    } catch (error) {
      logger.error({ err: error }, 'Не удалось проверить сервер');
    }
    await ensurePanelOnReady(readyClient, config, store, logger);
    await ensureOpenApplicationPermissions(readyClient, store, config, logger);
    if (auctionStore) {
      await restoreAuction(readyClient, config, auctionStore, logger);
    }
    if (rchdStore) {
      await restoreRchd(readyClient, config, rchdStore, logger);
      startRchdHonorScheduler(readyClient, config, rchdStore, logger);
    }
    if (voiceStore) {
      await recoverVoiceChannels(readyClient, config, voiceStore, logger);
      startVoiceCleanupScheduler(readyClient, config, voiceStore, logger);
    }
    if (nicknameStore) {
      await restoreNickname(readyClient, config, nicknameStore, logger);
    }
    if (kpStore) {
      await restoreKp(readyClient, config, kpStore, logger);
    }
    if (rchdRosterStore) {
      await restoreRchdRoster(readyClient, config, rchdRosterStore, logger);
    }
    if (rchdStore && rchdRosterStore) {
      await syncRchdRosterHonorRoles(
        readyClient,
        config,
        rchdStore,
        rchdRosterStore,
        logger,
      );
    }
    if (classmastersStore) {
      await ensureClassmasters(readyClient, config, classmastersStore, logger);
    }
    if (dismissedStore) {
      await ensureDismissed(readyClient, config, dismissedStore, logger);
    }
    startRchdResetScheduler(readyClient, config, rchdStore, rchdRosterStore, logger);
    startRchdRosterCleanupScheduler(readyClient, config, rchdStore, rchdRosterStore, logger);
    startRchdRosterLockScheduler(readyClient, config, rchdStore, rchdRosterStore, logger);
    startRchdReminderScheduler(readyClient, config, rchdStore, rchdRosterStore, logger);
    startMemberCacheScheduler(readyClient, config, logger);
    startNewYearCountdown(readyClient, logger);
    void reconcileRecentGuestRoles(readyClient, config, logger).catch((error) => {
      logger.warn({ err: error }, 'Не удалось проверить недавних участников без гостевой роли');
    });
    await ensureSayCommand(readyClient, config, logger);
    await updatePresence(readyClient, store);
  });

  client.on(Events.GuildMemberAdd, (member) => {
    if (member.guild.id !== config.guildId) return;
    void grantGuestRoleOnJoin(member, config, logger).catch((error) => {
      logger.error({ err: error, userId: member.id }, 'Не удалось выдать гостевую роль');
    });
  });

  client.on(Events.InteractionCreate, (interaction) => {
    const startedAt = performance.now();
    routeInteraction(interaction, ctx)
      .catch((error) => reportInteractionFailure(error, interaction, logger))
      .finally(() => {
        const meta = interactionTimingMeta(interaction, performance.now() - startedAt);
        if (meta.slow) logger.warn(meta, 'Interaction timing');
        else logger.info(meta, 'Interaction timing');
        void appendInteractionTiming(meta).catch(() => {});
      });
  });

  client.on(Events.MessageCreate, (message) => {
    const handler =
      config.dominionSourceChannelId && message.channelId === config.dominionSourceChannelId
        ? handleDominionMessage
        : handleStatsMessage;

    handler(message, ctx).catch((error) => {
      logger.error({ err: error, messageId: message.id }, 'Ошибка обработки сообщения статистики');
    });
  });

  client.on(Events.VoiceStateUpdate, (oldState, newState) => {
    handleVoiceStateUpdate(oldState, newState, ctx).catch((error) => {
      logger.error({ err: error }, 'Ошибка обработки голосового состояния');
    });
  });

  client.on(Events.ChannelDelete, (channel) => {
    handleVoiceChannelDelete(channel, ctx).catch((error) => {
      logger.error({ err: error, channelId: channel.id }, 'Ошибка очистки голосового канала');
    });
  });

  client.on(Events.MessageDelete, (message) => {
    handleKpMessageDelete(message, ctx).catch((error) => {
      logger.error({ err: error, messageId: message.id }, 'Ошибка очистки КП после удаления сообщения');
    });
  });

  client.on(Events.GuildMemberRemove, (member) => {
    handleVoiceMemberRemove(member, ctx).catch((error) => {
      logger.error({ err: error, userId: member.id }, 'Ошибка удаления канала ушедшего участника');
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Завершение работы бота');
    try {
      await store.flush();
      await statsReportStore?.flush();
      await auctionStore?.flush();
      await dominionStore?.flush();
      await rchdStore?.flush();
      await voiceStore?.flush();
      await nicknameStore?.flush();
      await kpStore?.flush();
      await rchdRosterStore?.flush();
      await classmastersStore?.flush();
      await dismissedStore?.flush();
      client.destroy();
    } finally {
      process.exit(exitCode);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Необработанное отклонение промиса');
  });
  process.on('uncaughtException', (error) => {
    logger.error({ err: error }, 'Необработанное исключение, завершаем процесс');
    void shutdown('uncaughtException', 1);
  });

  try {
    await client.login(config.token);
  } catch (error) {
    logger.error({ err: error }, 'Не удалось подключиться к Discord. Проверьте DISCORD_TOKEN.');
    client.destroy();
    process.exitCode = 1;
  }
}

main().catch((error) => {
  logger.error({ err: error }, 'Критическая ошибка запуска');
  process.exitCode = 1;
});
