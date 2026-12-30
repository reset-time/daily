import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { kstDate, loadDashboard, renderBrief } from "./brief.mjs";

const repo = "reset-time/daily";

// Midnight UTC is 09:00 Seoul, including at the year boundary.
// A recovery run must not issue a second edition or publish tomorrow's edition early.
export function waitForNine(now) {
  const wait = Date.parse(kstDate(now) + "T00:00:00Z") - now;
  if (wait > 14 * 60_000) throw Error("Outside the daily release window.");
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
    `[Daily archive](reports/) · [Permalink](reports/${brief.date}.md) · Updated daily at 09:00 KST (00:00 UTC).`,
    "",
  ].join("\n\n");
}

const git = (...args) => execFileSync("git", args, { stdio: "inherit" });

async function archive(brief) {
  const file = `reports/${brief.date}.md`;
  await mkdir("reports", { recursive: true });
  await writeFile(file, brief.github + "\n", { flag: "wx" });
  await writeFile("README.md", frontPage(brief));
  git("add", "--", file, "README.md");
  git("-c", "user.name=github-actions[bot]", "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit", "-m", "Reset Time · " + brief.date, "--", file, "README.md");
  git("push", "origin", "HEAD:main");
}

// The archive is the daily lock. Never retry a possibly successful X submission.
export async function publishDay({ now = Date.now(), exists = existsSync, load = loadDashboard,
  save = archive, send, publish = false } = {}) {
  const date = kstDate(now);
  if (publish && exists(`reports/${date}.md`)) return { status: "already archived" };
  const brief = renderBrief(await load(), "en", now);
  if (!publish) return { status: "preview", brief };
  if (brief.date !== date) throw Error("Waiting for a snapshot from the current KST date.");
  await save(brief);
  if (!send) return { status: "archived", brief };
  const result = await send(brief.x);
  return { status: "archived", brief, result };
}

if (import.meta.main) {
  const job = { publish: shouldPublish(process.env) };
  if (job.publish && process.env.GITHUB_EVENT_NAME === "schedule") {
    const wait = waitForNine(Date.now());
    if (wait) {
      console.log("Waiting for 09:00 Asia/Seoul before fetching live data.");
      await delay(wait);
    }
  }
  if (process.env.BUFFER_API_KEY) {
    const { connectX } = await import("./buffer.mjs");
    const connect = () => connectX(process.env.BUFFER_API_KEY);
    if (job.publish) {
      job.send = async (text) => (await connect())(text);
    } else {
      await connect();
      console.log("Buffer verified @ResetTimeDaily. No X post submitted.");
    }
  } else {
    console.log("Buffer is not configured. X publishing is inactive.");
  }
  const { status, brief, result } = await publishDay(job);
  console.log(status);
  if (brief) console.log(brief.x);
  if (status === "archived") console.log(result ?? "X is not connected yet.");
}
