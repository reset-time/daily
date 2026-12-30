// All channels share one public snapshot, including their chart and reset times.
import { enrich, detailSections, telegramText, telegramCaption } from "./temperatures.mjs";
const home = "https://reset-time.com/";
const permalink = (date) => "https://github.com/reset-time/daily/blob/main/reports/" + date + ".md";
const day = 86_400_000;
const labs = [
  ["openai", "OpenAI", "Codex"],
  ["anthropic", "Anthropic", "Claude Code"],
  ["google", "Google", "Antigravity"],
  ["xai", "xAI", "Grok Build"],
];
const iso = (time) => new Date(time).toISOString();
export const kstDate = (time) => iso(time + 9 * 3_600_000).slice(0, 10);
const scoreOK = (n) => Number.isFinite(n) && n >= 0 && n <= 100;
const countOK = (n) => Number.isSafeInteger(n) && n >= 0;
const signed = (n) => (n > 0 ? "+" : "") + n.toFixed(1);
const number = (n) => n.toLocaleString("en-US");

// User observations never enter the list of public grants or announcement URLs.
const observationSources = {
  openai: ["Codex", "gpt-resets.com", "GPT Resets"],
  anthropic: ["Claude Code", "claude-reset.com", "Claude Code Resets"],
  google: ["Antigravity", "gemini-resets.com", "Gemini Resets"],
  xai: ["Grok", "grok.si-resets.com", "Grok Resets"],
};
function observedResets(data, end, latest) {
  const reports = new Map();
  for (const r of Array.isArray(data.resetObservations) ? data.resetObservations : []) {
    if (!Object.hasOwn(observationSources, r?.provider)) continue;
    const [product, host, name] = observationSources[r.provider];
    const time = Date.parse(r.at);
    if (r.kind !== "unannounced" || r.tracker !== host || r.product !== product ||
        !["some", "all", "unspecified"].includes(r.scope) || !(time <= end && time > end - 30 * day) ||
        iso(time) !== r.at || r.source_url !== "https://" + host + "/resets/" + r.at.slice(0, 10)) continue;
    if (latest.some(e => e.provider === r.provider && e.time >= time) || reports.get(product)?.time >= time) continue;
    reports.set(product, { product, time, name, url: r.source_url, some: r.scope === "some" });
  }
  return [...reports.values()].sort((a, b) => b.time - a.time);
}

function snapshot(data, now) {
  const end = Date.parse(data.generatedAt);
  if (data.ok !== true || data.standby || !Number.isFinite(end) || end > now || now - end > 25 * 60_000)
    throw Error("No fresh live snapshot. Try again after the next dashboard update.");
  if (!countOK(data.posts24hCount) || !Array.isArray(data.resets) || !Array.isArray(data.resetReports)
      || data.rule?.neutral !== 50 || !countOK(data.rule.comparison?.minOpinions)
      || data.rule.comparison.minOpinions === 0)
    throw Error("Incomplete dashboard data. No draft was written.");

  const rows = labs.map(([id, name]) => {
    const row = data.breakdowns?.["24h"]?.[id];
    if (!countOK(row?.totalMentions) || !countOK(row.opinionatedCount) || row.opinionatedCount > row.totalMentions ||
        row.totalMentions > data.posts24hCount ||
        typeof row.comparable !== "boolean" || (row.comparable && !scoreOK(row.score)))
      throw Error("Invalid 24h data for " + name);
    // The raw observedScore can still exist when the comparison is withheld.
    const score = row.comparable && row.opinionatedCount >= data.rule.comparison.minOpinions ? row.score : null;
    const delta = score !== null && row.comparisonCovered === true && scoreOK(row.prevScore) &&
      Number.isFinite(row.delta) && Math.abs(score - row.prevScore - row.delta) < 0.051 ? row.delta : null;
    return { id, name, score, delta, mentions: row.totalMentions, opinions: row.opinionatedCount };
  });
  const isAgent = (r) => labs.some(([id, , product]) => r.provider === id && r.product === product);
  const complete = [], plans = [];
  for (const r of data.resets.filter(isAgent)) {
    const time = Date.parse(r.reset_at);
    if (!Number.isFinite(time)) throw Error("Invalid public reset date");
    if (r.reset_type === "scheduled") {
      plans.push({ ...r, time, status: time > end ? "scheduled" : "pending" });
    } else if (["regular", "banked"].includes(r.reset_type)) {
      if (time <= end) complete.push({ ...r, time, status: r.reset_type });
    } else throw Error("Unknown public reset type");
  }
  for (const r of data.resetReports.filter(isAgent)) {
    if (r.planned === true && Date.parse(r.posted_at) <= end &&
        !plans.some((p) => p.source_url === r.source_url || p.product === r.product))
      plans.push({ ...r, time: null, status: "untimed" });
  }
  complete.sort((a, b) => b.time - a.time);
  plans.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
  const recent = complete.filter((r) => r.time > end - day);
  const latest = labs.map(([, , product]) => complete.find((r) => r.product === product)).filter(Boolean);
  const temperatures = enrich(data, rows, end);
  const activity = data.grokActivity;
  const at = Date.parse(activity?.at);
  const grokReport = activity?.provider === "xai" && activity.product === "Grok" &&
    activity.kind === "unannounced" && activity.tracker === "si-resets.com" &&
    activity.source_url === "https://grok.si-resets.com/" && at <= end && at > end - 30 * day &&
    !latest.some(r => r.product === "Grok Build" && r.time >= at) ? at : null;
  return { end, rows: temperatures.rows, temperatures, recent, latest, plans, grokReport,
    observations: observedResets(data, end, latest), count: number(data.posts24hCount) };
}

// Generated copy uses ASCII, Latin-1, Korean and a small number of punctuation marks.
// Count only our fixed links at their t.co length. Overcount non-Latin punctuation.
export function xLength(post) {
  const plain = post.replace(/https:\/\/github\.com\/reset-time\/daily\/blob\/main\/reports\/\d{4}-\d\d-\d\d\.md(?=\s|$)/g, "x".repeat(23))
    .replaceAll(home, "x".repeat(23));
  return [...plain].reduce((n, c) => n + (c.codePointAt(0) < 0x1100 ? 1 : 2), 0);
}

function xPost({ end, rows, recent, plans, count }, ko, stamp) {
  const headline = ko ? `AI 민심 24시간 · 게시물 ${count}건` : `AI sentiment · ${count} posts in 24h`;
  const scores = rows.map(({ name, score, delta }) => {
    const value = score === null ? (ko ? "자료 부족" : "limited data") : score.toFixed(1) + "°";
    return name + " " + value + (delta === null ? "" : ` (${signed(delta)})`);
  });
  const summary = recent.length
    ? (ko ? `24시간 공개 리셋 ${recent.length}건` : `${recent.length} public quota reset${recent.length === 1 ? "" : "s"} in 24h`)
    : (ko ? "24시간 동안 새로 확인된 공개 리셋 없음" : "No public quota resets confirmed in 24h.");
  const events = recent.map((r) => {
    const kind = r.status === "regular" ? (ko ? "리셋" : "quota reset") : (ko ? "적립형 리셋" : "banked reset");
    return `${r.product} ${kind} · ${stamp(r.time)}`;
  });
  const labels = ko
    ? { scheduled: "리셋 예정", pending: "완료 확인 중", untimed: "리셋 예정 · 시간 미정" }
    : { scheduled: "reset due by", pending: "awaiting confirmation", untimed: "reset planned, time TBD" };
  const upcoming = plans.map((p) => p.product + " " + labels[p.status] +
    (p.status === "scheduled" ? " " + stamp(p.time) : ""));
  const note = ko ? "50° 중립 · 괄호는 직전 24시간 대비" : "50° is neutral. Changes vs. prior 24h.";
  const details = [...(events.length ? events : [summary]), ...upcoming].join("\n");
  const compact = summary + (plans.length ? (ko ? ` · 예정/확인 중 ${plans.length}건` : ` · ${plans.length} planned or pending`) : "");
  const link = permalink(kstDate(end));
  const weekly = rows.some((r) => r.week !== null);
  const combined = rows.map((r) => {
    const value = r.score === null ? (ko ? "부족" : "n/a") : r.score.toFixed(1) + "°";
    return r.name + " " + value + (r.delta === null ? "" : " (" + signed(r.delta) + ")") +
      " / " + (r.week === null ? "n/a" : r.week.toFixed(1) + "°");
  });
  const rich = (resets, includeTime) => [
    (ko ? "AI 민심" : "AI sentiment") + " · " + (ko ? count + "건" : count + " posts in 24h") + (includeTime ? " · " + stamp(end) : ""),
    (ko ? "24시간 (전일 대비) / 7일 · 50° 중립" : "24h (vs prior day) / 7d · 50° neutral") + "\n" + combined.join("\n"),
    resets, (ko ? "7일 상세 " : "7-day report ") + link,
  ].join("\n\n");
  if (weekly) {
    for (const candidate of [rich(details, true), rich(details, false), rich(compact, true), rich(compact, false)])
      if (xLength(candidate) <= 280) return candidate;
  }
  const build = (resets, key) => [
    headline + " · " + stamp(end), scores.join("\n"), key, resets, link,
  ].filter(Boolean).join("\n\n");
  for (const candidate of [build(details, note), build(details, ""), build(compact, note), build(compact, "")])
    if (xLength(candidate) <= 280) return candidate;
  throw Error("Review required. The X draft exceeds 280 weighted characters.");
}

// Do not interpolate free-form text or unvalidated link syntax into public Markdown.
function announcementURL(r) {
  const url = r.source_url;
  if (typeof url !== "string" || !/^https:\/\/[a-z0-9.-]+\/[a-zA-Z0-9._/#%+~-]+$/.test(url) ||
      !/(^|\.)(x\.com|openai\.com|learn\.chatgpt\.com|anthropic\.com|claude\.com|claude\.ai|google\.com|ai\.google\.dev|antigravity\.google|blog\.google|developers\.googleblog\.com|cursor\.com|x\.ai|grok\.com|github\.com)$/.test(new URL(url).hostname))
    throw Error("Unexpected announcement link");
  return url;
}
function sourceLink(r, ko) {
  const url = announcementURL(r);
  return `[${ko ? "발표 원문" : "Announcement"}](${url})`;
}

const credits = [
  "[Claude Resets](https://claude-resets.com/)",
  "Data from [GPT Resets](https://gpt-resets.com/)",
  "Data from [Claude Code Resets](https://claude-reset.com/)",
  "Data from [Gemini Resets](https://gemini-resets.com/)",
  "Data from [Grok Resets](https://grok.si-resets.com/)",
  "[ResetGemini](https://resetgemini.com/)",
  "[Retro AI Tracker for Codex](https://retroaitracker.com/codex-resets)",
  "[Retro AI Tracker for Claude Code](https://retroaitracker.com/claude-resets)",
  "Data from [SI Resets](https://si-resets.com/)",
].join(" · ");

function report(view, ko, stamp) {
  const { end, rows, temperatures, recent, latest, plans, count } = view;
  const date = kstDate(end);
  const changes = rows.filter((r) => r.delta !== null).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const lead = changes[0];
  const result = [
    `# Reset Time · ${date}`,
    ko ? `${stamp(end)} 기준 지난 24시간 동안 공개 게시물 **${count}건**을 분석했습니다.`
       : `**${count} public posts** in the 24 hours ending ${stamp(end)}.`,
    ko ? "## AI 서비스별 민심" : "## AI sentiment",
    ...(!ko && lead && Math.abs(lead.delta) > 0 && changes.length >= 2 &&
      Math.abs(lead.delta) > Math.abs(changes[1].delta)
      ? [`${lead.name} saw the largest change among comparable labs. Its score ${lead.delta > 0 ? "rose" : "fell"} ${Math.abs(lead.delta).toFixed(1)} ${Math.abs(lead.delta) === 1 ? "point" : "points"} to ${lead.score.toFixed(1)}°.`]
      : []),
    [
      ko ? "| 제공사 | 민심 지수 | 직전 24시간 대비 | 언급 | 긍정·부정 의견 |"
         : "| Lab | Sentiment | Change vs. prior 24h | Mentions | Clear opinions |",
      "| :-- | --: | --: | --: | --: |",
      ...rows.map(({ name, score, delta, mentions, opinions }) => [
        name, score === null ? (ko ? "자료 부족" : "Limited data") : score.toFixed(1) + "°",
        delta === null ? "—" : signed(delta), number(mentions), number(opinions),
      ].map((v) => "| " + v + " ").join("") + "|"),
    ].join("\n"),
    ko ? "50°가 중립입니다. 한 글에 여러 제공사가 언급될 수 있습니다. 의견 수나 출처가 부족하면 지수와 변화를 표시하지 않습니다."
       : "50° is neutral. One post can mention several labs. Scores require enough opinions from multiple sources. A dash means the change is unavailable.",
    ...detailSections(temperatures, ko),
    ko ? "## 공개 사용량 리셋" : "## Public quota resets",
  ];
  const labels = ko
    ? { regular: "리셋 완료", banked: "적립형 리셋", scheduled: "리셋 예정 기한", pending: "예정 시각 경과, 완료 확인 중", untimed: "리셋 예정, 시각 미정" }
    : { regular: "Quota reset", banked: "Banked reset", scheduled: "Scheduled by", pending: "Deadline passed, awaiting confirmation", untimed: "Scheduled, time unannounced" };
  const list = (items) => items.map((r) => {
    const when = r.time === null ? "" : " · " + stamp(r.time);
    const exp = Date.parse(r.usable_until);
    const until = r.status === "banked" && Number.isFinite(exp)
      ? " · " + (ko ? "사용 기한 " : "Expiry ") + stamp(exp) : "";
    return `- **${r.product}** · ${labels[r.status]}${when}${until} · ${sourceLink(r, ko)}`;
  }).join("\n");
  if (recent.length) result.push(ko ? "### 지난 24시간" : "### Past 24 hours", list(recent));
  else result.push(ko ? "지난 24시간 동안 새로 확인된 공개 리셋이 없습니다." : "No new public resets confirmed in the past 24 hours.");
  if (plans.length) result.push(ko ? "### 예정 및 확인 대기" : "### Scheduled or pending", list(plans));
  const earlier = latest.filter((item) => !recent.includes(item));
  if (earlier.length) result.push(ko ? "### 다른 제품의 최근 기록" : "### Most recent earlier resets by product", list(earlier));
  if (view.observations.length) result.push(
    ko ? "### 공식 발표 없는 최신 리셋 제보" : "### Latest unannounced reset reports",
    ko ? "사용자가 한도 복구를 관측한 시각입니다. 공개 리셋 건수에서 제외했습니다."
       : "These times reflect user reports of restored limits. We exclude them from public reset counts.",
    view.observations.map(r => `- **${r.product}** · ${stamp(r.time)}` +
      (r.some ? (ko ? " · 일부 계정" : " · Some accounts") : "") + ` · [${r.name}](${r.url})`).join("\n")
  );
  if (view.grokReport && !view.observations.some(r => r.product === "Grok" && r.time >= view.grokReport)) result.push(ko
    ? `**Grok 사용자 제보** · [SI Resets](https://grok.si-resets.com/)에 따르면 ${stamp(view.grokReport)} 무렵 한도가 복구됐다는 제보가 있었습니다. Grok Build의 공식 리셋 건수에서는 제외했습니다.`
    : `**Grok user reports** · [SI Resets](https://grok.si-resets.com/) recorded reports of restored limits around ${stamp(view.grokReport)}. We exclude this unannounced change from confirmed Grok Build resets.`);
  result.push(
    ko ? "계정별 사용 한도와 갱신 시각은 각 서비스에서 확인하세요." : "Check your account for personal usage limits and reset times.",
    ko ? "### 리셋 자료 출처" : "### Reset data sources",
    ko ? "공식 공지에서 리셋을 먼저 확인합니다. 누락된 기록은 아래 자료로 보완합니다."
       : "We check provider announcements first and use these archives to fill gaps.",
    credits,
    ko ? "리셋 시각을 한국 시간으로 변환하고 제품별로 분류한 뒤 중복을 제거했습니다."
       : "Reset Time groups events by product, converts timestamps to UTC and removes duplicates.",
    ko ? "[대시보드](https://reset-time.com/ko/) · [출처와 가공 내역](https://reset-time.com/sources#reset-history) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)"
       : "[Live dashboard](https://reset-time.com/) · [Reset data credits and changes](https://reset-time.com/sources#reset-history) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)",
  );
  return result.join("\n\n");
}

export function renderBrief(data, lang = "en", now = Date.now()) {
  if (!["en", "ko"].includes(lang)) throw Error("Choose en or ko");
  const view = snapshot(data, now);
  const ko = lang === "ko";
  const stamp = (time) => iso(time + (ko ? 9 * 3_600_000 : 0)).slice(0, 16).replace("T", " ") + (ko ? " KST" : " UTC");
  return {
    date: kstDate(view.end),
    x: xPost(view, ko, (time) => stamp(time).slice(5)),
    github: report(view, ko, stamp),
    telegram: telegramText(view, permalink(kstDate(view.end)), stamp, ko),
    telegramCaption: ko ? undefined : telegramCaption(view, permalink(kstDate(view.end)), stamp, announcementURL),
    chart: view.temperatures,
  };
}

export async function loadDashboard() {
  const response = await fetch(home + "api/summary?v=60", { signal: AbortSignal.timeout(25_000), redirect: "error" });
  if (!response.ok) throw Error(`Dashboard HTTP ${response.status}`);
  return response.json();
}
