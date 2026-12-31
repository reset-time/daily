import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { kstDate, loadDashboard, renderBrief } from "./brief.mjs";
import { illustrated, png } from "./chart.mjs";

const repo = "reset-time/daily";

// Midnight UTC is 09:00 Seoul, including at the year boundary.
// A recovery run must not issue a second edition or publish tomorrow's edition early.
export function waitForNine(now, edition = "", recovery = false) {
  const today = kstDate(now);
  if (edition && edition !== today) throw Error("Unexpected edition date for Asia/Seoul.");
  const wait = Date.parse(today + "T00:00:00Z") - now;
  if (wait > (edition && recovery ? 90 : 20) * 60_000) throw Error("Outside the daily release window.");
  return Math.max(0, wait);
}

export function shouldPublish(env) {
  return env.GITHUB_ACTIONS === "true" && env.GITHUB_REPOSITORY === repo &&
    env.GITHUB_REF === "refs/heads/main" &&
    (env.GITHUB_EVENT_NAME === "schedule" ||
      (env.GITHUB_EVENT_NAME === "workflow_dispatch" && env.PUBLISH === "true"));
}

export function frontPage(brief) {
  return [
    brief.github,
    "---",
    `[Daily archive](reports/) · [Permalink](reports/${brief.date}.md) · [Telegram](https://t.me/ResetTimeDaily) · [X](https://x.com/ResetTimeDaily)`,
    "Published daily at 09:00 KST (00:00 UTC).",
    "",
  ].join("\n\n");
}

const git = (...args) => execFileSync("git", args, { stdio: "inherit" });

async function archive(brief, image) {
  const file = `reports/${brief.date}.md`;
  const tracked = [file, "README.md"];
  if (image) {
    const graph = `charts/${brief.date}.png`;
    await mkdir("charts", { recursive: true });
    await writeFile(graph, image, { flag: "wx" });
    tracked.push(graph);
  }
  await mkdir("reports", { recursive: true });
  await writeFile(file, brief.github + "\n", { flag: "wx" });
  await writeFile("README.md", frontPage(brief));
  git("add", "--", ...tracked);
  git("-c", "user.name=github-actions[bot]", "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit", "-m", "Reset Time · " + brief.date, "--", ...tracked);
  git("push", "origin", "HEAD:main");
}

// Only the read-only step can be retried. A push or a post must never be replayed.
export async function prepareEdition(load, clock, date, retryDelays = [], sleep = delay) {
  for (let i = 0; ; i++) {
    try {
      const snapshot = await load();
      const now = clock();
      const brief = renderBrief(snapshot, "en", now);
      if (date && (kstDate(now) !== date || brief.date !== date))
        throw Error("Waiting for a snapshot from the current KST date.");
      return brief;
    } catch (error) {
      if (i >= retryDelays.length) throw error;
      console.warn("Retrying dashboard fetch before publication.");
      await sleep(retryDelays[i]);
    }
  }
}

// The archive is the daily lock. Never replay a possibly successful delivery.
export async function publishDay({ now = Date.now(), exists = existsSync, load = loadDashboard,
  save = archive, send, telegram, draw, publish = false, clock = () => now, retryDelays = [] } = {}) {
  const date = kstDate(now);
  if (publish && exists(`reports/${date}.md`)) return { status: "already archived" };
  let brief = await prepareEdition(load, clock, publish ? date : null, retryDelays);
  let image;
  if (draw) {
    try {
      image = await draw(brief.chart);
      if (image) brief = illustrated(brief);
    } catch {
      if (!publish) throw Error("Preview could not render chart.");
      console.warn("Chart unavailable. Publishing text and data tables.");
    }
  }
  if (!publish) return { status: "preview", brief, image };
  await save(brief, image);
  const channels = [
    ...(send ? [["X", send, brief.x]] : []),
    ...(telegram ? [["Telegram", telegram, image ? brief.telegramCaption : brief.telegram]] : []),
  ];
  const deliveries = await Promise.allSettled(channels.map(async ([, deliver, message]) => deliver(message, image)));
  const failures = [];
  for (const [i, item] of deliveries.entries()) {
    if (item.status === "rejected") failures.push(channels[i][0]);
    else if (typeof item.value === "string") console.log(item.value);
  }
  if (failures.length) throw Error(failures.join(", ") + " delivery unconfirmed. Check the channel for a timeout before retrying.");
  return { status: "archived", brief };
}

if (import.meta.main) {
  const job = { publish: shouldPublish(process.env), draw: png, clock: Date.now };
  if (job.publish && (process.env.GITHUB_EVENT_NAME === "schedule" || process.env.EDITION)) {
    const wait = waitForNine(Date.now(), process.env.EDITION, process.env.RECOVERY === "true");
    if (wait) {
      console.log("Waiting for 09:00 Asia/Seoul before fetching live data.");
      await delay(wait);
    }
    job.retryDelays = [30_000, 90_000];
  }
  const mediaKey = process.env.BUFFER_IMAGE_API_KEY;
  let verifyImage;
  if (mediaKey || process.env.BUFFER_API_KEY) {
    const { connectX } = await import("./buffer.mjs");
    const connect = () => connectX(mediaKey || process.env.BUFFER_API_KEY);
    if (job.publish) {
      job.send = async (text, image) => (await connect())(text, mediaKey ? image : undefined);
    } else {
      const channel = await connect();
      if (mediaKey && process.env.VERIFY_IMAGE === "true") verifyImage = channel.upload;
      console.log("Buffer verified @ResetTimeDaily. No X post submitted.");
    }
  } else {
    console.log("Buffer is not configured. X publishing is inactive.");
  }
  if (process.env.TELEGRAM_BOT_TOKEN) {
    const { connectTelegram } = await import("./telegram.mjs");
    const connect = () => connectTelegram(process.env.TELEGRAM_BOT_TOKEN);
    if (job.publish) job.telegram = async (text, image) => (await connect())(text, image, { html: !!image });
    else {
      await connect();
      console.log("Telegram verified @ResetTimeDaily. No Telegram post submitted.");
    }
  } else console.log("Telegram is inactive.");
  const { status, brief, image } = await publishDay(job);
  console.log(status);
  if (brief) console.log(brief.x);
  if (image) console.log("PNG chart rendered (" + image.length + " bytes).");
  if (verifyImage && image) {
    await verifyImage(image);
    console.log("Buffer accepted the PNG. No X post submitted.");
  }
  if (brief && status === "preview") console.log(image ? brief.telegramCaption : brief.telegram);
}
