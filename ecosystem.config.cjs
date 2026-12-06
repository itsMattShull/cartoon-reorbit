/**
 * PM2 ecosystem file — cartoon-reorbit
 *
 * Usage:
 *   First deploy:  pm2 start ecosystem.config.cjs
 *   Subsequent:    pm2 reload ecosystem.config.cjs --update-env
 *   Status:        pm2 list
 *   Logs:          pm2 logs
 *
 * Process breakdown:
 *   nuxt-server       – Nuxt 3 HTTP server, cluster mode (2 instances, stateless JWT)
 *   socket-server     – Standalone Socket.io server, fork mode (single instance,
 *                       coordinates all real-time game state)
 *   worker-mint                   – BullMQ worker: NFT minting
 *   worker-mint-end               – BullMQ worker: time-based mint window closure
 *   worker-holiday-redeem          – BullMQ worker: Holiday Item open/redeem
 *   worker-dissolve               – BullMQ worker: account dissolution
 *   worker-dissolve-auction-launch – BullMQ worker: dissolve auction launch
 *   worker-achieve                – BullMQ worker: daily achievements
 *   worker-content-analyzer       – BullMQ worker: survey content analysis
 *   worker-dissolve-misfire-resolve – BullMQ worker: admin dissolve-misfire resolution
 *   cron-critical                 – BullMQ job schedulers: time-critical cron jobs + exact-time delayed jobs
 *   cron-maintenance              – BullMQ job schedulers: heavy/slow cron jobs, one at a time
 *
 * Workers run as single fork-mode instances to prevent double-processing of jobs.
 */

'use strict'

// Load .env so NUXT_PORT / SOCKET_PORT are available at config-parse time
require('dotenv').config()

const NUXT_PORT             = process.env.NUXT_PORT   || '3000'
const SOCKET_PORT           = process.env.SOCKET_PORT || '3001'
// Both environments fall back to the same account name: prisma/SeedOfficialAccount.js (now run
// on every dev deploy, see .github/workflows/deploy.yml) seeds/maintains whatever OFFICIAL_USERNAME
// resolves to via its own identical fallback — if this ever diverged from that, the account the
// live app treats as official and the one the seed script actually populates would be two
// different accounts. UmbraRobotTycoon was a real player account repurposed as a dev stand-in
// before the seed script was wired in; see server/api/czone/[username].get.js's own isOfficial
// check for why pointing this at an arbitrary real account is never what's actually wanted.
const OFFICIAL_USERNAME_PROD = process.env.OFFICIAL_USERNAME || 'CartoonReOrbitOfficial'
const OFFICIAL_USERNAME_DEV  = process.env.OFFICIAL_USERNAME || 'CartoonReOrbitOfficial'

const DIAG_ENV = {
  // Off by default. To turn on per-minute telemetry (heap/handles/request counts by route) and
  // heap snapshots via `kill -USR2 <pid>`, set DIAG_ENABLED=1 in .env and
  // `pm2 reload ecosystem.config.cjs --update-env` — no need to edit this file.
  DIAG_ENABLED:           process.env.DIAG_ENABLED || '0',
  DIAG_DIR:               '/var/www/log/cartoon-reorbit/diagnostics',
  DIAG_INTERVAL_SEC:      '60',
  DIAG_LOG_MAX_MB:        '200',
  DIAG_HEAPSNAP_ON_SIGNAL: '1',
  DIAG_REPORT_ON_SIGNAL:  '1',
  DIAG_ACTIVE_HANDLES:    '1',
  DIAG_REQ_METRICS:       '1',
  DIAG_WS_METRICS:        '1',
}

// glibc malloc creates up to 8 arenas per core and Prisma's multi-threaded in-process query
// engine fragments them: RSS climbs by hundreds of MB while the V8 heap stays small, and the
// memory isn't returned to the OS (seen in telemetry: rss ~900 MB with heapUsed ~100 MB, which
// then trips max_memory_restart). Capping the arenas keeps RSS closer to what's really in use.
const NATIVE_MEM_ENV = {
  MALLOC_ARENA_MAX: '2',
}

module.exports = {
  apps: [
    // ── Nuxt HTTP server ───────────────────────────────────────────────────
    {
      name:               'nuxt-server',
      script:             '.output/server/index.mjs',
      exec_mode:          'cluster',
      instances:          2,
      // Disabled: PM2's pmx/require-in-the-middle require() hook mis-resolves
      // dual ESM/CJS packages (e.g. sanitize-html -> htmlparser2), causing
      // ERR_REQUIRE_ESM crashes that don't happen under plain `npm start`.
      pmx:                false,
      // Graceful reload: PM2 waits for process.send('ready') before swapping
      wait_ready:         true,
      listen_timeout:     15000,   // ms to wait for 'ready' signal
      kill_timeout:       5000,    // ms to allow in-flight requests to finish
      // Heap cap sits below max_memory_restart so a leaking worker is recycled
      // by PM2 before V8 starts GC-thrashing (100% CPU, multi-second event-loop
      // stalls) at the heap limit. Two instances run; keep this small enough
      // that both fit in RAM alongside socket-server and the workers.
      node_args:          '--max-old-space-size=1024',
      max_memory_restart: '1200M',
      // PM2 does NOT inherit the shell's full environment for ecosystem-file
      // apps — only what's listed below. Spread ...process.env first (loaded
      // from .env above) so DATABASE_URL, REDIS_*, queue keys, JWT_SECRET,
      // Discord creds, etc. actually reach the process; explicit keys after
      // the spread still override/select the right variant.
      env: {
        ...process.env,
        NODE_ENV:            'production',
        DEPLOY_ENV:          process.env.DEPLOY_ENV || 'production',
        NITRO_PORT:          NUXT_PORT,
        NUXT_PORT:           NUXT_PORT,
        OFFICIAL_USERNAME:   OFFICIAL_USERNAME_PROD,
        ...NATIVE_MEM_ENV,
        ...DIAG_ENV,
      },
      env_development: {
        ...process.env,
        NODE_ENV:            'production',
        DEPLOY_ENV:          process.env.DEPLOY_ENV || 'dev',
        NITRO_PORT:          NUXT_PORT,
        NUXT_PORT:           NUXT_PORT,
        OFFICIAL_USERNAME:   OFFICIAL_USERNAME_DEV,
        ...NATIVE_MEM_ENV,
        ...DIAG_ENV,
      },
    },

    // ── Socket.io server ───────────────────────────────────────────────────
    // Single instance — game state is coordinated in this one process and
    // persisted to Redis so it survives a graceful reload.
    {
      name:               'socket-server',
      script:             'server/socket-server.js',
      exec_mode:          'fork',
      instances:          1,
      wait_ready:         true,
      listen_timeout:     15000,
      kill_timeout:       8000,    // extra time to drain active game connections
      node_args:          '--max-old-space-size=1024',
      max_memory_restart: '1200M',
      env: {
        ...process.env,
        NODE_ENV:         'production',
        SOCKET_PORT:      SOCKET_PORT,
        OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD,
        ...NATIVE_MEM_ENV,
        ...DIAG_ENV,
      },
      env_development: {
        ...process.env,
        NODE_ENV:         'production',
        SOCKET_PORT:      SOCKET_PORT,
        OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV,
        ...NATIVE_MEM_ENV,
        ...DIAG_ENV,
      },
    },

    // ── BullMQ worker: NFT minting ─────────────────────────────────────────
    {
      name:      'worker-mint',
      script:    'server/workers/mint.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: time-based mint window closure ───────────────────────
    {
      name:      'worker-mint-end',
      script:    'server/workers/mint-end.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: Holiday Item open/redeem ───────────────────────────
    {
      name:      'worker-holiday-redeem',
      script:    'server/workers/holiday-redeem.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: account dissolution ────────────────────────────────
    {
      name:      'worker-dissolve',
      script:    'server/workers/dissolve.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: dissolve auction launch ────────────────────────────
    {
      name:      'worker-dissolve-auction-launch',
      script:    'server/workers/dissolve-auction-launch.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: admin user-to-user asset transfer ──────────────────
    {
      name:      'worker-transfer',
      script:    'server/workers/transfer.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: daily achievements ─────────────────────────────────
    {
      name:      'worker-achieve',
      script:    'server/workers/achievements.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD, PRISMA_POOL_SIZE: process.env.ACHIEVEMENTS_POOL_SIZE || '10' },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV, PRISMA_POOL_SIZE: process.env.ACHIEVEMENTS_POOL_SIZE || '10' },
    },

    // ── BullMQ worker: survey content analysis ─────────────────────────────
    {
      name:      'worker-content-analyzer',
      script:    'server/workers/content-analyzer.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: admin "Recalculate cMoon Points" one-time correction ──
    {
      name:      'worker-cmoon-rank-recalc',
      script:    'server/workers/cmoon-rank-recalc.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: admin "HP Catch Up" one-time correction ──
    {
      name:      'worker-cmoon-hp-catchup',
      script:    'server/workers/cmoon-hp-catchup.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: admin "Revoke Invalid cMoon Rank Prizes" one-time correction ──
    {
      name:      'worker-cmoon-prize-revoke',
      script:    'server/workers/cmoon-prize-revoke.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: admin "Backfill cMoon Points" one-time correction ──
    {
      name:      'worker-cmoon-daily-task-backfill',
      script:    'server/workers/cmoon-daily-task-backfill.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── BullMQ worker: admin "Resolve Dissolve Misfires" one-time correction ──
    {
      name:      'worker-dissolve-misfire-resolve',
      script:    'server/workers/dissolve-misfire-resolve.worker.js',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV },
    },

    // ── Cron: time-critical scheduler ─────────────────────────────────────
    // Packs going live, AuctionOnly go-live, announcements, tournaments, cMoon scoring, the daily
    // achievements enqueue, plus the exact-time delayed-job worker (pack on/off, AuctionOnly start,
    // announcements). Cheap jobs only — nothing here may block behind the maintenance work below.
    // See server/cron/scheduler.js and server/cron/jobs.js.
    {
      name:      'cron-critical',
      script:    'server/cron/scheduler.js',
      args:      'critical',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD, PRISMA_POOL_SIZE: process.env.CRON_CRITICAL_POOL_SIZE || '8' },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV,  PRISMA_POOL_SIZE: process.env.CRON_CRITICAL_POOL_SIZE || '8' },
    },

    // ── Cron: heavy maintenance scheduler ─────────────────────────────────
    // Discord guild/role syncs, inactivity sweeps, full-table recomputes and aggregates. One job at
    // a time on purpose, with a small DB pool so it can't crowd out the site.
    {
      name:      'cron-maintenance',
      script:    'server/cron/scheduler.js',
      args:      'maintenance',
      exec_mode: 'fork',
      instances: 1,
      env:             { ...process.env, NODE_ENV: 'production',   OFFICIAL_USERNAME: OFFICIAL_USERNAME_PROD, PRISMA_POOL_SIZE: process.env.CRON_MAINTENANCE_POOL_SIZE || '5' },
      env_development: { ...process.env, NODE_ENV: 'development', OFFICIAL_USERNAME: OFFICIAL_USERNAME_DEV,  PRISMA_POOL_SIZE: process.env.CRON_MAINTENANCE_POOL_SIZE || '5' },
    },
  ],
}
