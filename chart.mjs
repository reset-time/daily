// Only numeric fields and fixed lab names are drawn. The same values are in the Markdown tables.
import { stamp } from "./temperatures.mjs";
const colors = ["#087c69", "#cc562e", "#3958e7", "#7950b4"];
const ink = "#151e37", dim = "#54627c";
const format = (x) => x === null ? "—" : x.toFixed(1) + "°";
const fmt = (n) => n.toLocaleString("en-US");
const line = (x, y, x2, y2, stroke, width = 2) =>
  `<path d="M${x} ${y} L${x2} ${y2}" stroke="${stroke}" stroke-width="${width}"/>`;
const rect = (x, y, w, h, fill, r = 0) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const text = (x, y, s, size, fill = ink, bold = false, anchor = "start") =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold ? 700 : 400}" text-anchor="${anchor}" fill="${fill}">${s}</text>`;
const dot = (x, y, r, c, ring = 0) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="white" stroke-width="${ring}"/>`;

export function graphic({ end, dates, rows, min, posts }) {
  const values = rows.flatMap((r) => r.history).filter(Number.isFinite);
  const low = Math.max(0, Math.floor((Math.min(45, ...values) - 2) / 5) * 5);
  const high = Math.min(100, Math.ceil((Math.max(50, ...values) + 1) / 5) * 5);
  const X = (i) => 162 + i * 218;
  const Y = (v) => 878 - 302 * (v - low) / (high - low);
  const body = [
    rect(0, 0, 1600, 1050, "#f2f5fd"),
    rect(48, 44, 68, 68, "#3a50f3", 18),
    '<g transform="translate(48 44) scale(1.889)" fill="none" stroke="#fff" stroke-width="2.65" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 14a11.25 11.25 0 1 1 0 8M7 8.1v6.3h6.3M18.4 11.7v6.7l4.4 2.7"/></g>',
    text(136, 94, "AI sentiment", 53, ink, true),
    text(1548, 65, stamp(end), 29, ink, true, "end"),
    text(1548, 106, fmt(posts) + " public posts in 24h", 27, dim, false, "end"),
  ];
  rows.forEach((row, i) => {
    const x = 48 + i * 380, c = colors[i];
    body.push(rect(x, 148, 364, 288, "#ffffff", 24),
      dot(x+34, 192, 10, c), text(x+57, 204, row.name, 32, ink, true),
      text(x+25, 274, format(row.score), 58, ink, true),
      text(x+25, 316, "24h", 24, dim),
      text(x+336, 270, format(row.week), 35, dim, true, "end"),
      text(x+336, 316, "7d", 24, dim, false, "end"),
      line(x+26, 338, x+338, 338, "#e4eaf6"),
      text(x+25, 378, fmt(row.opinions) + " clear opinions", 24, dim));
    if (row.delta != null) {
      const shift = (row.delta > 0 ? "+" : "") + row.delta.toFixed(1);
      body.push(text(x+88, 316, shift, 25, row.delta === 0 ? dim : row.delta > 0 ? "#057460" : "#b93636", true));
    } else if (row.score === null) body.push(text(x+88, 316, "limited", 23, dim));
    if (row.mix && row.mentions > 0) {
      let left = x + 25;
      row.mix.forEach((n, j) => {
        const width = n * 312 / row.mentions;
        if (width) body.push(rect(left,399,width,11,["#0b957c","#d7dfea","#e36666"][j]));
        left += width;
      });
    }
  });
  body.push(rect(48,460,1504,496,"#fff",24),
    text(80,519,"Seven complete days",32,ink,true),
    text(1520,518,"Daily temperatures in UTC   ·   50° neutral",25,dim,false,"end"));
  for (let v = low; v <= high; v += (high-low > 40 ? 10 : 5)) {
    body.push(line(156,Y(v),1476,Y(v),v === 50 ? "#a7b5d6" : "#e4e9f3",2),
      text(135,Y(v)+8,v+"°",23,dim,false,"end"));
  }
  dates.forEach((date,i) => body.push(text(X(i),928,date.slice(5).replace("-","/"),25,dim,false,"middle")));
  rows.forEach((row,j) => {
    const c = colors[j];
    row.history.forEach((v,i,a) => {
      if (v !== null && i > 0 && a[i-1] !== null) body.push(line(X(i-1),Y(a[i-1]),X(i),Y(v),c,6));
    });
    row.history.forEach((v,i) => { if (v !== null) body.push(dot(X(i),Y(v),9,c,3)); });
  });
  if (!values.length) body.push(text(800,726,"No days with sufficient data",31,dim,true,"middle"));
  body.push(text(48,1013,"reset-time.com",28,"#354cf4",true),
    dot(366,1004,9,"#0b957c"),text(385,1013,"Positive",23,dim),
    dot(524,1004,9,"#bdc9df"),text(543,1013,"Neutral",23,dim),
    dot(674,1004,9,"#e36666"),text(693,1013,"Negative",23,dim),
    text(1548,1013,`Daily points require ${min}+ clear opinions`,23,dim,false,"end"));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1050" width="1600" height="1050" font-family="DejaVu Sans, Arial, sans-serif">${body.join("")}</svg>`;
}

export async function png(chart) {
  const { Resvg } = await import("@resvg/resvg-js");
  return new Resvg(graphic(chart), { font: { loadSystemFonts: true } }).render().asPng();
}

export function illustrated(brief) {
  const href = "https://raw.githubusercontent.com/reset-time/daily/main/charts/" + brief.date + ".png";
  const [title, dashboard, ...details] = brief.github.split("\n\n");
  return { ...brief, github: [title, dashboard, `![24h and 7d sentiment with daily trends. Data tables follow.](${href})`, ...details].join("\n\n") };
}
