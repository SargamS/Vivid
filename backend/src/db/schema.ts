import { sql } from 'drizzle-orm';
import {
  pgTable, pgEnum, uuid, text, boolean, integer, timestamp, jsonb, date, primaryKey,
  uniqueIndex, index, customType,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });
const id = () => uuid('id').primaryKey().defaultRandom();
const ts = (n: string) => timestamp(n, { withTimezone: true });
const createdAt = () => ts('created_at').notNull().defaultNow();
const updatedAt = () => ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date());

export const roleEnum = pgEnum('role', ['USER', 'ADMIN', 'SUPER_ADMIN']);
export const userStatus = pgEnum('user_status', ['ACTIVE', 'SUSPENDED']);
export const tokenPurpose = pgEnum('token_purpose', [
  'VERIFY_EMAIL',
  'LOGIN_OTP',
  'RESET_PASSWORD',
  'EXTENSION_PAIR',
  'CALENDAR_FEED',
]);
export const sessionKind = pgEnum('session_kind', ['web', 'extension']);
export const progressStatus = pgEnum('progress_status', ['ATTEMPTED', 'SOLVED']);
export const visibility = pgEnum('visibility', ['private', 'unlisted', 'public']);
export const reviewStatus = pgEnum('review_status', ['none', 'pending', 'approved', 'rejected']);
export const deliveryStatus = pgEnum('delivery_status', ['pending', 'sending', 'sent', 'failed', 'expired']);
export const channelEnum = pgEnum('channel', ['web_push', 'email']);

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull(),
  passwordHash: text('password_hash'),
  googleSub: text('google_sub').unique(),
  role: roleEnum('role').notNull().default('USER'),
  status: userStatus('status').notNull().default('ACTIVE'),
  emailVerifiedAt: ts('email_verified_at'),
  lastLoginAt: ts('last_login_at'),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [uniqueIndex('users_email_uq').on(sql`lower(${t.email})`)]);

const userRef = () => uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' });

export const profiles = pgTable('profiles', {
  userId: userRef().primaryKey(),
  displayName: text('display_name').notNull(),
  bio: text('bio'),
  avatarAssetId: uuid('avatar_asset_id'),
  updatedAt: updatedAt(),
});

export const preferences = pgTable('preferences', {
  userId: userRef().primaryKey(),
  timezone: text('timezone').notNull().default('UTC'),
  weekStartsOn: integer('week_starts_on').notNull().default(1),
  quietStart: text('quiet_start'),
  quietEnd: text('quiet_end'),
  contestAlerts: boolean('contest_alerts').notNull().default(true),
  contestOffsets: integer('contest_offsets').array().notNull().default(sql`'{1440,60,15}'`),
  contestPlatforms: text('contest_platforms').array().notNull().default(sql`'{}'`),
  potdReminderTime: text('potd_reminder_time'),
  emailNotifications: boolean('email_notifications').notNull().default(false),
  pushNotifications: boolean('push_notifications').notNull().default(true),
  announcements: boolean('announcements').notNull().default(true),
  connectedNotifications: boolean('connected_notifications').notNull().default(false),
  activeThemeId: uuid('active_theme_id'),
  platformThemes: jsonb('platform_themes').$type<Record<string, string>>().notNull().default({}),
  updatedAt: updatedAt(),
});

export const sessions = pgTable('sessions', {
  id: id(),
  userId: userRef(),
  tokenHash: text('token_hash').notNull().unique(),
  kind: sessionKind('kind').notNull().default('web'),
  deviceId: uuid('device_id').references(() => extensionDevices.id, { onDelete: 'cascade' }),
  userAgent: text('user_agent'),
  expiresAt: ts('expires_at').notNull(),
  lastSeenAt: ts('last_seen_at').notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [index('sessions_user_idx').on(t.userId)]);

export const authTokens = pgTable('auth_tokens', {
  id: id(),
  userId: userRef(),
  purpose: tokenPurpose('purpose').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: ts('expires_at').notNull(),
  usedAt: ts('used_at'),
  createdAt: createdAt(),
});

export const platforms = pgTable('platforms', {
  slug: text('slug').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  hosts: text('hosts').array().notNull(),
  enabled: boolean('enabled').notNull().default(true),
  themingSupported: boolean('theming_supported').notNull().default(true),
  minExtensionVersion: text('min_extension_version').notNull().default('1.0.0'),
  lastSyncAt: ts('last_sync_at'),
  lastError: text('last_error'),
});
const platformRef = () => text('platform').notNull().references(() => platforms.slug);

export const contests = pgTable('contests', {
  id: id(),
  platform: platformRef(),
  externalId: text('external_id').notNull(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  startsAt: ts('starts_at').notNull(),
  endsAt: ts('ends_at').notNull(),
  source: text('source').notNull(),
  cancelled: boolean('cancelled').notNull().default(false),
  fetchedAt: ts('fetched_at').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('contests_platform_ext_uq').on(t.platform, t.externalId),
  index('contests_starts_idx').on(t.startsAt),
  index('contests_ends_idx').on(t.endsAt),
]);

/** Per-account saved contests; independent of the browser's local workspace cache. */
export const contestBookmarks = pgTable('contest_bookmarks', {
  userId: userRef(),
  contestId: uuid('contest_id').notNull().references(() => contests.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.contestId] }),
  index('contest_bookmarks_user_idx').on(t.userId, t.createdAt),
]);

export const problems = pgTable('problems', {
  id: id(),
  platform: platformRef(),
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  difficulty: text('difficulty'),
  rating: integer('rating'),
  tags: text('tags').array().notNull().default(sql`'{}'`),
  source: text('source').notNull(),
  /** Set for problems a user added for themselves; null means shared catalogue. */
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('problems_platform_ext_uq').on(t.platform, t.externalId),
  index('problems_rating_idx').on(t.rating),
  index('problems_tags_idx').using('gin', t.tags),
]);
const problemRef = () => uuid('problem_id').notNull().references(() => problems.id, { onDelete: 'cascade' });

/** kind: "official" = published by the platform; "vivid_pick" = chosen by VIVID. */
export const potd = pgTable('potd', {
  id: id(),
  platform: platformRef(),
  day: date('day').notNull(),
  kind: text('kind').notNull(),
  problemId: problemRef(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('potd_platform_day_uq').on(t.platform, t.day)]);

export const platformAccounts = pgTable('platform_accounts', {
  userId: userRef(),
  platform: platformRef(),
  handle: text('handle').notNull(),
  lastSyncAt: ts('last_sync_at'),
  lastSyncError: text('last_sync_error'),
  profileData: jsonb('profile_data').$type<Record<string, unknown>>(),
  profileSyncAt: ts('profile_sync_at'),
  profileSyncError: text('profile_sync_error'),
}, (t) => [primaryKey({ columns: [t.userId, t.platform] })]);

/** Contest activity inferred from a user's public submission history. */
export const contestParticipation = pgTable('contest_participation', {
  userId: userRef(),
  contestId: uuid('contest_id').notNull().references(() => contests.id, { onDelete: 'cascade' }),
  platform: platformRef(),
  externalId: text('external_id').notNull(),
  firstActivityAt: ts('first_activity_at').notNull(),
  lastActivityAt: ts('last_activity_at').notNull(),
  updatedAt: updatedAt(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.contestId] }),
  index('contest_participation_user_idx').on(t.userId, t.platform),
]);

export const progress = pgTable('progress', {
  userId: userRef(),
  problemId: problemRef(),
  status: progressStatus('status'),
  bookmarked: boolean('bookmarked').notNull().default(false),
  notes: text('notes'),
  solvedAt: ts('solved_at'),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.problemId] })]);

/** One row per user per local calendar day with a solve; streaks derive from it. */
export const activityDays = pgTable('activity_days', {
  userId: userRef(),
  day: date('day').notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.day] })]);

export const events = pgTable('events', {
  id: id(),
  userId: userRef(),
  title: text('title').notNull(),
  description: text('description'),
  url: text('url'),
  startsAt: ts('starts_at').notNull(),
  endsAt: ts('ends_at').notNull(),
  allDay: boolean('all_day').notNull().default(false),
  color: text('color').notNull().default('#ff773d'),
  timezone: text('timezone').notNull(),
  rrule: text('rrule'),
  importUid: text('import_uid'),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index('events_user_idx').on(t.userId, t.startsAt), uniqueIndex('events_import_uq').on(t.userId, t.importUid)]);

export const reminders = pgTable('reminders', {
  id: id(),
  userId: userRef(),
  title: text('title').notNull(),
  eventId: uuid('event_id').references(() => events.id, { onDelete: 'cascade' }),
  contestId: uuid('contest_id').references(() => contests.id, { onDelete: 'cascade' }),
  offsetMinutes: integer('offset_minutes').notNull().default(0),
  startsAt: ts('starts_at').notNull(),
  timezone: text('timezone').notNull(),
  rrule: text('rrule'),
  nextFireAt: ts('next_fire_at'),
  createdAt: createdAt(),
}, (t) => [index('reminders_due_idx').on(t.nextFireAt), index('reminders_user_idx').on(t.userId)]);

export const notifications = pgTable('notifications', {
  id: id(),
  userId: userRef(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  url: text('url'),
  groupKey: text('group_key'),
  dedupeKey: text('dedupe_key').notNull(),
  readAt: ts('read_at'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('notifications_dedupe_uq').on(t.userId, t.dedupeKey),
  index('notifications_user_idx').on(t.userId, t.createdAt),
]);

export const pushSubscriptions = pgTable('push_subscriptions', {
  id: id(),
  userId: userRef(),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: createdAt(),
});

export const deliveries = pgTable('deliveries', {
  id: id(),
  notificationId: uuid('notification_id').notNull().references(() => notifications.id, { onDelete: 'cascade' }),
  channel: channelEnum('channel').notNull(),
  target: text('target').notNull(),
  status: deliveryStatus('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
  expiresAt: ts('expires_at').notNull(),
  lastError: text('last_error'),
}, (t) => [
  uniqueIndex('deliveries_uq').on(t.notificationId, t.channel, t.target),
  index('deliveries_due_idx').on(t.status, t.nextAttemptAt),
]);

export const assets = pgTable('assets', {
  id: id(),
  userId: userRef(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  data: bytea('data').notNull(),
  createdAt: createdAt(),
}, (t) => [index('assets_user_idx').on(t.userId)]);

export const themeCategories = pgTable('theme_categories', {
  slug: text('slug').primaryKey(),
  name: text('name').notNull(),
  position: integer('position').notNull().default(0),
});

export const themes = pgTable('themes', {
  id: id(),
  ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().references(() => themeCategories.slug),
  tags: text('tags').array().notNull().default(sql`'{}'`),
  isPreset: boolean('is_preset').notNull().default(false),
  visibility: visibility('visibility').notNull().default('private'),
  reviewStatus: reviewStatus('review_status').notNull().default('none'),
  shareSlug: text('share_slug').unique(),
  currentVersion: integer('current_version').notNull().default(1),
  applyCount: integer('apply_count').notNull().default(0),
  createdAt: createdAt(), updatedAt: updatedAt(),
}, (t) => [index('themes_category_idx').on(t.category), index('themes_owner_idx').on(t.ownerId)]);
const themeRef = () => uuid('theme_id').notNull().references(() => themes.id, { onDelete: 'cascade' });

export const themeVersions = pgTable('theme_versions', {
  themeId: themeRef(),
  version: integer('version').notNull(),
  schemaVersion: integer('schema_version').notNull(),
  minExtensionVersion: text('min_extension_version').notNull(),
  tokens: jsonb('tokens').notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.themeId, t.version] })]);

export const themeFavorites = pgTable('theme_favorites', {
  userId: userRef(), themeId: themeRef(), createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.themeId] })]);

export const themeUsage = pgTable('theme_usage', {
  userId: userRef(), themeId: themeRef(), usedAt: ts('used_at').notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.themeId] })]);

export const extensionDevices = pgTable('extension_devices', {
  id: id(),
  userId: userRef(),
  installId: text('install_id').notNull(),
  name: text('name').notNull(),
  extensionVersion: text('extension_version').notNull(),
  browser: text('browser'),
  lastSyncAt: ts('last_sync_at'),
  revokedAt: ts('revoked_at'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('devices_install_uq').on(t.userId, t.installId)]);

export const releases = pgTable('extension_releases', {
  version: text('version').primaryKey(),
  channel: text('channel').notNull().default('stable'),
  notes: text('notes').notNull().default(''),
  minChromeVersion: text('min_chrome_version').notNull().default('116'),
  webStoreUrl: text('web_store_url'),
  sha256: text('sha256'),
  size: integer('size'),
  file: bytea('file'),
  published: boolean('published').notNull().default(false),
  publishedAt: ts('published_at'),
  createdAt: createdAt(),
});

export const syncLogs = pgTable('sync_logs', {
  id: id(),
  deviceId: uuid('device_id').notNull().references(() => extensionDevices.id, { onDelete: 'cascade' }),
  extensionVersion: text('extension_version').notNull(),
  changed: boolean('changed').notNull(),
  createdAt: createdAt(),
}, (t) => [index('sync_logs_device_idx').on(t.deviceId, t.createdAt)]);

export const announcements = pgTable('announcements', {
  id: id(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  url: text('url'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  dispatchedAt: ts('dispatched_at'),
  createdAt: createdAt(),
});

export const auditLogs = pgTable('audit_logs', {
  id: id(),
  actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  target: text('target'),
  detail: jsonb('detail'),
  createdAt: createdAt(),
}, (t) => [index('audit_created_idx').on(t.createdAt)]);

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: updatedAt(),
});

export const jobState = pgTable('job_state', {
  name: text('name').primaryKey(),
  lockedUntil: ts('locked_until'),
  lastStartedAt: ts('last_started_at'),
  lastSuccessAt: ts('last_success_at'),
  nextRunAt: ts('next_run_at').notNull().defaultNow(),
  failures: integer('failures').notNull().default(0),
});

export const jobRuns = pgTable('job_runs', {
  id: id(),
  name: text('name').notNull(),
  ok: boolean('ok').notNull(),
  detail: text('detail'),
  startedAt: ts('started_at').notNull(),
  finishedAt: ts('finished_at').notNull().defaultNow(),
}, (t) => [index('job_runs_name_idx').on(t.name, t.startedAt)]);
