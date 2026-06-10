const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const recipientList = $("#recipientList");
const eventList = $("#eventList");
const recipientTemplate = $("#recipientTemplate");
const eventTemplate = $("#eventTemplate");
const STORAGE_KEY = "changliu-plan-v1";
const colors = { low: "#a66b62", base: "#26756a", high: "#c39a55" };

const formatMoney = (value, compact = false) => {
  const abs = Math.abs(value);
  if (compact && abs >= 100000000) return `${(value / 100000000).toFixed(1)}亿`;
  if (compact && abs >= 10000) return `${(value / 10000).toFixed(1)}万`;
  return new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 }).format(value);
};

const toMonthIndex = (monthString) => {
  if (!/^\d{4}-\d{2}$/.test(monthString || "")) return null;
  const [year, month] = monthString.split("-").map(Number);
  return year * 12 + month - 1;
};

const fromMonthIndex = (index) => {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}年${month}月`;
};

function addRecipient(data = {}) {
  const node = recipientTemplate.content.firstElementChild.cloneNode(true);
  $(".recipient-name", node).value = data.name ?? "家庭成员";
  $(".recipient-amount", node).value = data.amount ?? 5000;
  $(".recipient-start", node).value = data.startYear ?? 0;
  $(".recipient-duration", node).value = data.durationYears ?? 30;
  $(".recipient-growth", node).value = data.growth ?? Number($("#inflation").value);
  recipientList.append(node);
}

function addEvent(data = {}) {
  const node = eventTemplate.content.firstElementChild.cloneNode(true);
  $(".event-name", node).value = data.name ?? "重要支出";
  $(".event-month", node).value = data.month ?? "2030-09";
  $(".event-amount", node).value = data.amount ?? 200000;
  $(".event-owner", node).value = data.owner ?? "全家";
  eventList.append(node);
}

function getPlan() {
  return {
    principal: Number($("#principal").value) || 0,
    startMonth: $("#startMonth").value,
    years: Math.max(1, Number($("#years").value) || 1),
    interestMode: $("#interestMode").value,
    inflation: Number($("#inflation").value) || 0,
    rates: {
      low: Number($("#rateLow").value) || 0,
      base: Number($("#rateBase").value) || 0,
      high: Number($("#rateHigh").value) || 0,
    },
    recipients: $$(".recipient-card").map((card) => ({
      name: $(".recipient-name", card).value.trim() || "未命名成员",
      amount: Math.max(0, Number($(".recipient-amount", card).value) || 0),
      startYear: Math.max(0, Number($(".recipient-start", card).value) || 0),
      durationYears: Math.max(0, Number($(".recipient-duration", card).value) || 0),
      growth: Number($(".recipient-growth", card).value) || 0,
    })),
    events: $$(".event-card").map((card) => ({
      name: $(".event-name", card).value.trim() || "重要支出",
      month: $(".event-month", card).value,
      amount: Math.max(0, Number($(".event-amount", card).value) || 0),
      owner: $(".event-owner", card).value.trim() || "全家",
    })),
  };
}

function setPlan(plan) {
  $("#principal").value = plan.principal;
  $("#startMonth").value = plan.startMonth;
  $("#years").value = plan.years;
  $("#interestMode").value = plan.interestMode;
  $("#inflation").value = plan.inflation;
  $("#rateLow").value = plan.rates.low;
  $("#rateBase").value = plan.rates.base;
  $("#rateHigh").value = plan.rates.high;
  recipientList.innerHTML = "";
  eventList.innerHTML = "";
  plan.recipients.forEach(addRecipient);
  plan.events.forEach(addEvent);
  calculate();
}

function simulate(plan, annualRate) {
  const months = Math.round(plan.years * 12);
  const startIndex = toMonthIndex(plan.startMonth) ?? toMonthIndex("2026-07");
  const eventMap = new Map();
  const byOwner = new Map();

  plan.events.forEach((event) => {
    if (!event.month) return;
    const eventIndex = toMonthIndex(event.month);
    if (eventIndex === null) return;
    const index = eventIndex - startIndex;
    if (index < 0 || index > months) return;
    eventMap.set(index, (eventMap.get(index) || 0) + event.amount);
    byOwner.set(event.owner, (byOwner.get(event.owner) || 0) + event.amount);
  });

  let balance = plan.principal;
  let totalIncome = 0;
  let totalRegular = 0;
  let totalEvents = 0;
  let depletedAt = null;
  const points = [];

  for (let month = 0; month <= months; month += 1) {
    if (month > 0) {
      const monthlyIncome = plan.interestMode === "compound"
        ? Math.max(0, balance) * (annualRate / 100 / 12)
        : plan.principal * (annualRate / 100 / 12);
      totalIncome += monthlyIncome;
      balance += monthlyIncome;
    }

    let regular = 0;
    plan.recipients.forEach((recipient) => {
      const start = Math.round(recipient.startYear * 12);
      const end = start + Math.round(recipient.durationYears * 12);
      if (month < start || month >= end) return;
      const elapsedYears = Math.floor((month - start) / 12);
      const amount = recipient.amount * Math.pow(1 + recipient.growth / 100, elapsedYears);
      regular += amount;
      byOwner.set(recipient.name, (byOwner.get(recipient.name) || 0) + amount);
    });

    const eventSpending = eventMap.get(month) || 0;
    totalRegular += regular;
    totalEvents += eventSpending;
    balance -= regular + eventSpending;

    if (balance <= 0 && depletedAt === null) depletedAt = month;
    points.push({ month, balance });
  }

  return {
    annualRate,
    balance,
    depletedAt,
    points,
    totalIncome,
    totalRegular,
    totalEvents,
    totalSpending: totalRegular + totalEvents,
    byOwner,
  };
}

function durationText(result, plan) {
  if (result.depletedAt === null) return `超过 ${plan.years} 年`;
  if (result.depletedAt < 12) return `${result.depletedAt} 个月`;
  const years = Math.floor(result.depletedAt / 12);
  const months = result.depletedAt % 12;
  return months ? `${years}年${months}个月` : `${years} 年`;
}

function renderCards(results, plan) {
  const definitions = [
    ["low", "保守情景", results.low],
    ["base", "基准情景", results.base],
    ["high", "乐观情景", results.high],
  ];
  $("#summaryCards").innerHTML = definitions.map(([key, name, result]) => `
    <article class="summary-card ${key}">
      <header><strong>${name}</strong><span>年化 ${result.annualRate.toFixed(1)}%</span></header>
      <div class="primary-number">${durationText(result, plan)}</div>
      <div class="primary-label">预计可持续时间</div>
      <footer><span>${result.depletedAt === null ? "期末剩余" : "耗尽时间"}</span><strong>${
        result.depletedAt === null
          ? `¥ ${formatMoney(Math.max(0, result.balance), true)}`
          : fromMonthIndex((toMonthIndex(plan.startMonth) ?? toMonthIndex("2026-07")) + result.depletedAt)
      }</strong></footer>
    </article>
  `).join("");
}

function renderMetrics(result, plan) {
  const items = [
    ["初始资金", `¥ ${formatMoney(plan.principal)}`],
    ["累计资金收益", `¥ ${formatMoney(result.totalIncome)}`],
    ["累计常规发放", `¥ ${formatMoney(result.totalRegular)}`],
    ["累计事件支出", `¥ ${formatMoney(result.totalEvents)}`],
    ["期末资金余额", `¥ ${formatMoney(Math.max(0, result.balance))}`],
  ];
  $("#baseMetrics").innerHTML = items.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("");
}

function renderDistribution(result) {
  const entries = [...result.byOwner.entries()]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const max = entries[0]?.[1] || 1;
  $("#distributionBars").innerHTML = entries.length
    ? entries.map(([name, value]) => `
      <div class="bar-row">
        <header><span>${name}</span><strong>¥ ${formatMoney(value, true)}</strong></header>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(3, value / max * 100)}%"></div></div>
      </div>
    `).join("")
    : `<p class="empty-state">尚未添加支出安排</p>`;
}

function renderChart(results, plan) {
  const svg = $("#balanceChart");
  const width = Math.max(560, svg.clientWidth || 800);
  const height = Math.max(240, svg.clientHeight || 330);
  const pad = { top: 16, right: 18, bottom: 34, left: 58 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const allValues = Object.values(results).flatMap((result) => result.points.map((point) => point.balance));
  const maxY = Math.max(plan.principal, ...allValues, 1);
  const minY = Math.min(0, ...allValues);
  const rangeY = maxY - minY || 1;
  const totalMonths = plan.years * 12;
  const x = (month) => pad.left + (month / totalMonths) * plotW;
  const y = (value) => pad.top + ((maxY - value) / rangeY) * plotH;
  const ticks = 4;
  const pieces = [];

  for (let i = 0; i <= ticks; i += 1) {
    const value = maxY - (rangeY / ticks) * i;
    const py = y(value);
    pieces.push(`<line x1="${pad.left}" y1="${py}" x2="${width - pad.right}" y2="${py}" stroke="#e5e5df" stroke-width="1"/>`);
    pieces.push(`<text x="${pad.left - 10}" y="${py + 3}" text-anchor="end" fill="#87918e" font-size="9">${formatMoney(value, true)}</text>`);
  }

  const yearStep = plan.years <= 20 ? 5 : plan.years <= 50 ? 10 : 20;
  for (let year = 0; year <= plan.years; year += yearStep) {
    const px = x(year * 12);
    pieces.push(`<text x="${px}" y="${height - 9}" text-anchor="middle" fill="#87918e" font-size="9">第${year}年</text>`);
  }

  Object.entries(results).forEach(([key, result]) => {
    const sampled = result.points.filter((_, index) => index % 3 === 0 || index === result.points.length - 1);
    const path = sampled.map((point, index) => `${index ? "L" : "M"}${x(point.month).toFixed(2)},${y(point.balance).toFixed(2)}`).join(" ");
    pieces.push(`<path d="${path}" fill="none" stroke="${colors[key]}" stroke-width="${key === "base" ? 2.6 : 1.7}" stroke-linecap="round" stroke-linejoin="round"/>`);
  });

  pieces.push(`<line x1="${pad.left}" y1="${y(0)}" x2="${width - pad.right}" y2="${y(0)}" stroke="#aeb5b1" stroke-dasharray="4 4"/>`);
  pieces.push(`<rect class="chart-hitbox" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent"/>`);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = pieces.join("");

  $(".chart-hitbox", svg).addEventListener("mousemove", (event) => {
    const rect = svg.getBoundingClientRect();
    const relativeX = (event.clientX - rect.left) / rect.width * width;
    const month = Math.max(0, Math.min(totalMonths, Math.round((relativeX - pad.left) / plotW * totalMonths)));
    const tooltip = $("#chartTooltip");
    tooltip.innerHTML = `<strong>第 ${(month / 12).toFixed(1)} 年</strong><br>` +
      Object.entries(results).map(([key, result]) => `${key === "low" ? "保守" : key === "base" ? "基准" : "乐观"}：¥ ${formatMoney(result.points[month]?.balance || 0, true)}`).join("<br>");
    tooltip.style.display = "block";
    tooltip.style.left = `${Math.min(rect.width - 115, Math.max(4, event.clientX - rect.left + 10))}px`;
    tooltip.style.top = `${Math.max(4, event.clientY - rect.top - 54)}px`;
  });
  $(".chart-hitbox", svg).addEventListener("mouseleave", () => { $("#chartTooltip").style.display = "none"; });
}

function calculate() {
  const plan = getPlan();
  const results = {
    low: simulate(plan, plan.rates.low),
    base: simulate(plan, plan.rates.base),
    high: simulate(plan, plan.rates.high),
  };
  renderCards(results, plan);
  renderMetrics(results.base, plan);
  renderDistribution(results.base);
  renderChart(results, plan);
  $("#calculationNote").textContent = `${plan.interestMode === "compound" ? "按月复利" : "按月单利"} · 每满12个月调整发放金额`;
}

const examplePlan = {
  principal: 50000000,
  startMonth: "2026-08",
  years: 50,
  interestMode: "compound",
  inflation: 3,
  rates: { low: 1.5, base: 2.5, high: 3.5 },
  recipients: [
    { name: "父母生活费", amount: 42000, startYear: 0, durationYears: 30, growth: 3 },
    { name: "子女一", amount: 9000, startYear: 0, durationYears: 8, growth: 3 },
    { name: "子女二", amount: 9000, startYear: 0, durationYears: 10, growth: 3 },
    { name: "其他家人", amount: 20000, startYear: 0, durationYears: 30, growth: 3 },
  ],
  events: [
    { name: "本科教育金", month: "2033-09", amount: 300000, owner: "子女一" },
    { name: "海外研究生", month: "2037-09", amount: 1500000, owner: "子女一" },
    { name: "婚嫁支持", month: "2039-08", amount: 5000000, owner: "子女一" },
    { name: "本科教育金", month: "2035-09", amount: 300000, owner: "子女二" },
    { name: "婚嫁支持", month: "2041-08", amount: 5000000, owner: "子女二" },
  ],
};

document.addEventListener("input", (event) => {
  if (event.target.matches("input, select")) calculate();
});
document.addEventListener("change", (event) => {
  if (event.target.matches("input, select")) calculate();
});
document.addEventListener("click", (event) => {
  if (event.target.closest(".remove-item")) {
    event.target.closest(".list-card").remove();
    calculate();
  }
});

$("#addRecipient").addEventListener("click", () => { addRecipient(); calculate(); });
$("#addEvent").addEventListener("click", () => { addEvent(); calculate(); });
$("#loadExample").addEventListener("click", () => setPlan(examplePlan));
$("#savePlan").addEventListener("click", () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(getPlan()));
  const button = $("#savePlan");
  button.textContent = "已保存";
  setTimeout(() => { button.textContent = "保存方案"; }, 1200);
});
$("#resetPlan").addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY);
  setPlan({
    principal: 5000000,
    startMonth: "2026-07",
    years: 50,
    interestMode: "compound",
    inflation: 3,
    rates: { low: 1.5, base: 2.5, high: 3.5 },
    recipients: [{ name: "家庭生活费", amount: 15000, startYear: 0, durationYears: 30, growth: 3 }],
    events: [],
  });
});

window.addEventListener("resize", () => calculate());

try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  setPlan(saved?.principal ? saved : examplePlan);
} catch {
  setPlan(examplePlan);
}
