import { home } from "./links.mjs";

const day = 86_400_000;
const count = (x) => Number.isSafeInteger(x) && x >= 0;
const score = (x) => Number.isFinite(x) && x >= 0 && x <= 100;
const num = (n) => n.toLocaleString("en-US");
const temp = (v) => v === null ? "—" : v.toFixed(1) + "°";
const change = (v) => v == null ? "" : " (" + (v > 0 ? "+" : "") + v.toFixed(1) + ")";
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const stamp = (t) => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";

export function enrich(data, labs, end) {
  const min = data.rule.comparison.minOpinions;
  const start = Date.parse(data.coverageStart);
  const midnight = Math.floor(end / day) * day;
  const dates = Array.from({ length: 7 }, (_, i) => dayKey(midnight - (7 - i) * day));
  const comparable = (r) => r?.comparable === true && score(r.score) && count(r.opinionatedCount) &&
    r.opinionatedCount >= min && count(r.totalMentions) && r.opinionatedCount <= r.totalMentions ? r.score : null;
  const rows = labs.map((base) => {
    const { id } = base;
    const r = data.breakdowns["24h"][id];
    const weekRow = data.breakdowns["7d"]?.[id];
    const week = start > end - 7 * day ? null : comparable(weekRow);
    const validMix = [r.positiveCount, r.neutralCount, r.negativeCount].every(count) &&
      r.positiveCount + r.negativeCount === base.opinions && base.opinions + r.neutralCount === base.mentions;
    const mix = validMix ? [r.positiveCount, r.neutralCount, r.negativeCount] : null;
    const history = dates.map((date) => {
      if (start > Date.parse(date) || !Array.isArray(data.dailyStats)) return null;
      const matches = data.dailyStats.filter((v) => v?.stat_date === date && v.provider === id && v.mode === "all");
      if (matches.length !== 1) return null;
      const s = matches[0];
      const n = s.positiveCount + s.negativeCount;
      return score(s.score) && count(s.positiveCount) && count(s.negativeCount) && count(s.post_count) &&
        n >= min && n <= s.post_count && s.comparable !== false ? s.score : null;
    });
    return { ...base, mix, history, week, weekOpinions: count(weekRow?.opinionatedCount) ? weekRow.opinionatedCount : null,
      chat: comparable(r.modeDetails?.chat), code: comparable(r.modeDetails?.code) };
  });
  return { end, dates, rows, min, posts: data.posts24hCount,
    weekPosts: count(data.postsByWindow?.["7d"]) ? data.postsByWindow["7d"] : null };
}

function table(headers, body) {
  const row = (cells) => "| " + cells.join(" | ") + " |";
  return [row(headers), row(headers.map((_, i) => i ? "--:" : ":--")), ...body.map(row)].join("\n");
}
function insight(rows, ko) {
  const pairs = rows.filter((r) => r.score !== null && r.week !== null)
    .sort((a, b) => Math.abs(b.score - b.week) - Math.abs(a.score - a.week));
  const lead = pairs[0];
  if (!lead || Math.abs(lead.score - lead.week) < 0.05) return "";
  const gap = Math.abs(lead.score - lead.week).toFixed(1);
  const above = lead.score > lead.week;
  return ko ? `${lead.name}의 24시간 온도는 ${temp(lead.score)}로, 7일 온도(${temp(lead.week)})보다 ${gap}점 ${above ? "높습니다" : "낮습니다"}.` :
    `${lead.name} measured ${temp(lead.score)} over 24 hours, ${gap} ${gap === "1.0" ? "point" : "points"} ${above ? "above" : "below"} its seven-day score of ${temp(lead.week)}.`;
}
export function detailSections({ rows, dates, min, weekPosts }, ko) {
  const subtitle = ko ? "지난 7일" : "Rolling 7 days";
  const sample = weekPosts == null ? "" : " · " + num(weekPosts) + (ko ? "건" : " posts");
  const result = [
    "## " + subtitle + sample,
    insight(rows, ko),
    table(ko ? ["제공사", "24시간", "7일", "7일간 명확한 의견", "채팅 24시간", "코딩 24시간"]
      : ["Lab", "24h", "7d", "7d clear opinions", "Chat 24h", "Coding 24h"],
    rows.map((r) => [r.name, temp(r.score), temp(r.week), r.weekOpinions === null ? "—" : num(r.weekOpinions), temp(r.chat), temp(r.code)])),
    ko ? "7일 온도는 보고 시각 직전 168시간의 게시물을 합쳐 계산합니다. 채팅과 코딩 양쪽에 해당하는 게시물도 있습니다."
      : "The 7d score pools posts from the 168 hours ending at the report time. A post can discuss both chat and coding.",
    ko ? "### 최근 7일의 일별 온도 (UTC)" : "### Daily temperatures over seven complete UTC days",
    table([ko ? "날짜" : "Date", ...rows.map((r) => r.name)],
      dates.map((date, i) => [date, ...rows.map((r) => temp(r.history[i]))])),
    ko ? `진행 중인 UTC 날짜는 제외합니다. 일별 관측치는 명확한 의견이 ${min}개 이상일 때만 표시합니다. — 표시는 자료가 부족하거나 없는 경우입니다.`
       : `Daily observations exclude the current UTC day and need at least ${min} clear opinions. A dash marks missing or limited data. The 24h and 7d scores also require multiple sources.`,
    ko ? "### 지난 24시간 의견 분포" : "### Sentiment breakdown over 24 hours",
    table(ko ? ["제공사", "긍정", "중립·불명확", "부정", "전체 언급"] :
      ["Lab", "Positive", "Neutral or unclear", "Negative", "Mentions"],
      rows.map((r) => [r.name, ...(r.mix ? r.mix.map(num) : ["—", "—", "—"]), num(r.mentions)])),
    ko ? "온도는 0°부터 100°까지입니다. 의견의 강도와 전체 언급에서 긍정·부정 의견의 비중 차이를 함께 반영합니다."
       : "Temperature runs from 0° to 100°. It combines how strongly people express an opinion with the balance of positive and negative mentions across all posts about that lab.",
  ];
  return result.filter(Boolean);
}

export function telegramText(view, link, time, ko) {
  const { rows, recent, plans, temperatures: { end, dates, min, posts } } = view;
  const reset = (r) => {
    const kind = {
      regular: ko ? "한도 리셋" : "quota reset", banked: ko ? "적립형 리셋" : "banked reset",
      scheduled: ko ? "리셋 예정 기한" : "scheduled by", pending: ko ? "완료 확인 중" : "awaiting confirmation",
      untimed: ko ? "예정, 시각 미정" : "planned, time TBD",
    }[r.status];
    return "• " + r.product + " · " + kind + (r.time === null ? "" : " · " + time(r.time));
  };
  const events = [...recent, ...plans];
  const eventList = events.length <= 12 ? events.map(reset).join("\n") :
    (ko ? `완료 ${recent.length}건 · 예정 또는 확인 중 ${plans.length}건` : `${recent.length} confirmed · ${plans.length} scheduled or pending`);
  return [
    `Reset Time · ${time(end)}\n` + (ko ? `지난 24시간의 게시물 ${num(posts)}건` : `AI sentiment · ${num(posts)} public posts in 24h`),
    insight(rows, ko),
    (ko ? "24시간 (전일 대비) / 7일 · 50° 중립" : "24h (change) / 7d · 50° neutral") + "\n" +
      rows.map((r) => `${r.name}   ${temp(r.score)}${change(r.delta)} / ${temp(r.week)}`).join("\n"),
    (ko ? "일별 관측 온도" : "Daily temperatures") + ` · ${dates[0].slice(5)} to ${dates[6].slice(5)} UTC\n` +
      rows.map((r) => r.name + "\n" + r.history.map((s) => s === null ? "—" : s.toFixed(1)).join("  ")).join("\n") +
      "\n" + (ko ? `일별 최소 의견 ${min}개 · — 자료 부족` : `Daily minimum of ${min} opinions · — limited data`),
    (ko ? "24시간 의견 · 긍정 / 중립 / 부정" : "24h mentions · positive / neutral / negative") + "\n" +
      rows.map((r) => r.name + "   " + (r.mix ? r.mix.map(num).join(" / ") : "—")).join("\n"),
    (ko ? "공개 한도 리셋" : "Public quota resets") +
      (recent.length ? "" : "\n" + (ko ? "지난 24시간 새 리셋 없음" : "No new resets confirmed in 24h.")) +
      (eventList ? "\n" + eventList : ""),
    (ko ? "실시간 대시보드" : "Live dashboard") + " · " + home,
    (ko ? "상세 보고서와 출처" : "Full report and sources") + "\n" + link,
  ].filter(Boolean).join("\n\n");
}
export function telegramFooter(link) {
  return `Live dashboard · <a href="${home}">${home}</a>\n<a href="${link}">Full report and sources</a>`;
}

// Avoid tabular spacing. Telegram's web preview collapses whitespace even in preformatted blocks.
// All display names and status labels are local. Only validated announcement URLs are linked.
export function telegramCaption(view, link, time, announcementURL) {
  const { rows, recent, plans, temperatures: { end, min, posts } } = view;
  const dated = time(end);
  const title = "<b>Reset Time · " + dated.slice(0,10) + "</b>\n" +
    num(posts) + " public posts in the 24h to " + dated.slice(11);
  const scores = ["<b>AI sentiment · 24h (change) and 7d</b>",
    ...rows.map(r => r.name + " " + temp(r.score) + change(r.delta).replace("-", "−") + " · 7d " + temp(r.week)),
    "50° is neutral." + (rows.some(r => r.score === null || r.week === null)
      ? " A dash means limited data. Scores need " + min + "+ clear opinions from multiple sources." : ""),
  ].join("\n");
  const breakdown = rows.some(r => r.mix) ? ["<b>24h mentions</b>\nPositive / neutral or unclear / negative",
    ...rows.filter(r => r.mix).map(r => r.name + " " + r.mix.map(num).join(" / ")),
  ].join("\n") : "";
  const labels = { regular: "reset", banked: "banked reset", scheduled: "scheduled by",
    pending: "awaiting confirmation", untimed: "planned, time TBD" };
  const events = [...recent, ...plans];
  const lines = events.slice(0, 6).map(r =>
    '<a href="' + announcementURL(r) + '">' + r.product + '</a> · ' + labels[r.status] +
    (r.time === null ? "" : " · " + time(r.time).slice(5)));
  const footer = telegramFooter(link);
  const summary = "<b>Public quota resets</b>" + (recent.length ? "" : "\nNo new resets confirmed in 24h.");
  const render = (lead, mix, n) => [
    title, lead, scores, mix,
    [summary, ...lines.slice(0,n), events.length > n ? (events.length - n) + " more in the report." : ""]
      .filter(Boolean).join("\n"),
    footer,
  ].filter(Boolean).join("\n\n");
  // Count after entity parsing, preserving the chart and direct links on busy days.
  const fits = s => s.replace(/<[^>]+>/g, "").length <= 1024;
  const full = render(insight(rows, false), breakdown, lines.length);
  if (fits(full)) return full;
  const shorter = render("", breakdown, lines.length);
  if (fits(shorter)) return shorter;
  for (let n = lines.length; n >= 0; n--) {
    const compact = render("", "", n);
    if (fits(compact)) return compact;
  }
  return title + "\n\n" + footer;
}
export { stamp };
