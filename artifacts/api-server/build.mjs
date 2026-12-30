import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { cp, mkdir, rm } from "node:fs/promises";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      // Voice dependencies load optional/native codecs at runtime.
      "@discordjs/voice",
      "@snazzah/davey",
      "prism-media",
      "opusscript",
      "@discordjs/opus",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      "@opentelemetry/*",
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
    ],
    sourcemap: "linked",
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] })
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });
  const barDir = path.join(distDir, "activity-bars");
  await mkdir(barDir, { recursive: true });
  await cp(path.join(artifactDir, "src/bot/activity-bars/render.py"), path.join(barDir, "render.py"));
  await cp(path.join(artifactDir, "src/bot/activity-bars/sprites.py"), path.join(barDir, "sprites.py"));
  await cp(path.join(artifactDir, "assets/activity-rank-default.png"), path.join(barDir, "default-banner.png"));
  await cp(path.join(artifactDir, "assets/activity-rank-font.ttf"), path.join(barDir, "member-font.ttf"));
  await cp(path.join(artifactDir, "assets/activity-rank-font-license.txt"), path.join(barDir, "member-font-license.txt"));
  // The daily report's card: its script and the same font, next to the bundle.
  const reportDir = path.join(distDir, "daily-report");
  await mkdir(reportDir, { recursive: true });
  await cp(path.join(artifactDir, "src/bot/daily-report/render.py"), path.join(reportDir, "render.py"));
  await cp(path.join(artifactDir, "assets/activity-rank-font.ttf"), path.join(reportDir, "report-font.ttf"));
  await cp(path.join(artifactDir, "assets/activity-rank-font-license.txt"), path.join(reportDir, "report-font-license.txt"));
  // Anunțuri: bannerul animat și fonturile lui.
  const announceDir = path.join(distDir, "announce");
  await mkdir(announceDir, { recursive: true });
  await cp(path.join(artifactDir, "src/bot/announce/render.py"), path.join(announceDir, "render.py"));
  await cp(path.join(artifactDir, "src/bot/announce/cards.py"), path.join(announceDir, "cards.py"));
  await cp(path.join(artifactDir, "src/bot/announce/theme.py"), path.join(announceDir, "theme.py"));
  await cp(path.join(artifactDir, "src/bot/announce/gate.py"), path.join(announceDir, "gate.py"));
  await cp(path.join(artifactDir, "src/bot/announce/hall.py"), path.join(announceDir, "hall.py"));
  await cp(path.join(artifactDir, "src/bot/announce/people.py"), path.join(announceDir, "people.py"));
  await cp(path.join(artifactDir, "assets/sali"), path.join(announceDir, "sali"), { recursive: true });
  await cp(path.join(artifactDir, "assets/sali-font.ttf"), path.join(announceDir, "sali-font.ttf"));
  await cp(path.join(artifactDir, "assets/sali-font-license.txt"), path.join(announceDir, "sali-font-license.txt"));
  for (const look of ["craciun", "iarna", "vara"]) await cp(path.join(artifactDir, `assets/boost-gate-${look}.jpg`), path.join(announceDir, `boost-gate-${look}.jpg`));
  await cp(path.join(artifactDir, "src/bot/announce/look.py"), path.join(announceDir, "look.py"));
  await cp(path.join(artifactDir, "assets/look"), path.join(announceDir, "look"), { recursive: true });
  await cp(path.join(artifactDir, "src/bot/announce/rank.py"), path.join(announceDir, "rank.py"));
  await cp(path.join(artifactDir, "assets/announce-font-serif.ttf"), path.join(announceDir, "announce-font-serif.ttf"));
  await cp(path.join(artifactDir, "assets/announce-font-sans.ttf"), path.join(announceDir, "announce-font-sans.ttf"));
  await cp(path.join(artifactDir, "assets/activity-rank-font-license.txt"), path.join(announceDir, "font-license.txt"));
  const staffBoardDir = path.join(distDir, "staff-board");
  await mkdir(staffBoardDir, { recursive: true });
  await cp(path.join(artifactDir, "src/bot/staff-board/render.py"), path.join(staffBoardDir, "render.py"));
  // Daily XP: cardul desenat de Python, cu același font.
  const dailyXpDir = path.join(distDir, "daily-xp");
  await mkdir(dailyXpDir, { recursive: true });
  await cp(path.join(artifactDir, "src/bot/daily-xp/render.py"), path.join(dailyXpDir, "render.py"));
  await cp(path.join(artifactDir, "assets/activity-rank-font.ttf"), path.join(dailyXpDir, "card-font.ttf"));
  await cp(path.join(artifactDir, "assets/activity-rank-font-license.txt"), path.join(dailyXpDir, "card-font-license.txt"));
  const artwork = {
    normal: "xp_bar_normale_1791233452457.py",
    pro: "xp_bar_pro_1791233452441.py",
    sword: "xp_bar_sword_1791233452379.py",
  };
  await Promise.all(Object.entries(artwork).map(([name, file]) =>
    cp(path.resolve(artifactDir, "../../attached_assets", file), path.join(barDir, `${name}.py`))
  ));
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
