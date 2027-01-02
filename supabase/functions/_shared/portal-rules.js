// src/app/shared/domain/portal.ts. Do not edit.
// portal-rules-source: bedce5fb

// src/app/shared/domain/day-math.ts
var MS_DAY = 864e5;
function dayNo(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY);
}
function fromDayNo(n) {
  return new Date(n * MS_DAY).toISOString().slice(0, 10);
}
function addDaysIso(iso, days) {
  return fromDayNo(dayNo(iso) + days);
}
function diffDays(a, b) {
  return dayNo(b) - dayNo(a);
}
function daysInMonth(year, month0) {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}
function addMonthsIso(iso, n, keepDay) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const day = Math.min(keepDay ?? d, daysInMonth(t.getUTCFullYear(), t.getUTCMonth()));
  return fromDayNo(Math.round(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), day) / MS_DAY));
}
function monthsBetween(anchor, d) {
  if (dayNo(d) <= dayNo(anchor)) return 0;
  const aDay = Number(anchor.slice(8, 10));
  const [ay, am] = anchor.split("-").map(Number);
  const [dy, dm] = d.split("-").map(Number);
  let whole = (dy - ay) * 12 + (dm - am);
  if (dayNo(addMonthsIso(anchor, whole, aDay)) > dayNo(d)) whole--;
  const from = addMonthsIso(anchor, whole, aDay);
  const to = addMonthsIso(anchor, whole + 1, aDay);
  return whole + diffDays(from, d) / diffDays(from, to);
}
function maxIso(a, b) {
  return a >= b ? a : b;
}

// src/app/shared/domain/lending.ts
var r2 = (x) => Math.round(x);
function periodsFrom(start, d, f) {
  if (dayNo(d) <= dayNo(start)) return 0;
  if (f === "daily") return diffDays(start, d);
  const months = monthsBetween(start, d);
  return f === "monthly" ? months : yearsFrom(start, d);
}
function yearsFrom(start, d) {
  let whole = Number(d.slice(0, 4)) - Number(start.slice(0, 4));
  if (dayNo(addMonthsIso(start, whole * 12)) > dayNo(d)) whole--;
  const from = addMonthsIso(start, whole * 12);
  const to = addMonthsIso(start, (whole + 1) * 12);
  return whole + diffDays(from, d) / diffDays(from, to);
}
function boundary(start, k, f) {
  if (f === "daily") return fromDayNo(dayNo(start) + k);
  return addMonthsIso(start, f === "monthly" ? k : k * 12, Number(start.slice(8, 10)));
}
function rateOn(base, changes, d) {
  let rate = base;
  for (const c of [...changes].sort((a, b) => a.effective_date.localeCompare(b.effective_date))) if (c.effective_date <= d) rate = c.rate_bps;
  return rate;
}
function ledger(rec, payments, rates, asOf) {
  const f = rec.frequency;
  const start = rec.start_date;
  const end = maxIso(asOf, start);
  const pays = [...payments].filter((p) => p.paid_on <= end).sort((a, b) => a.paid_on.localeCompare(b.paid_on) || (a.kind === b.kind ? (a.created_at ?? "").localeCompare(b.created_at ?? "") : a.kind === "disbursement" ? -1 : 1));
  const changes = [...rates].filter((c) => c.effective_date > start).sort((a, b) => a.effective_date.localeCompare(b.effective_date));
  const dates = /* @__PURE__ */ new Set([end]);
  for (const p of pays) dates.add(maxIso(p.paid_on, start));
  for (const c of changes) if (c.effective_date <= end) dates.add(c.effective_date);
  if (rec.method === "compound") {
    for (let k = 1; ; k++) {
      const b = boundary(start, k, f);
      if (b > end) break;
      dates.add(b);
    }
  }
  const timeline = [...dates].sort();
  let P = rec.principal;
  let disbursed = rec.principal;
  let I = 0;
  let accrued = 0;
  let received = 0;
  let principalReceived = 0;
  let capitalised = 0;
  let rate = rateOn(rec.rate_bps, rates, start);
  let atPeriods = 0;
  let pi = 0;
  const rows = [];
  for (const d of timeline) {
    const toPeriods = periodsFrom(start, d, f);
    const span = toPeriods - atPeriods;
    if (span > 0) {
      const base = rec.method === "flat" ? P > 0.5 ? disbursed : 0 : Math.max(0, P);
      const add = base * rate * span / 1e4;
      I += add;
      accrued += add;
    }
    atPeriods = toPeriods;
    rate = rateOn(rec.rate_bps, rates, d);
    while (pi < pays.length && maxIso(pays[pi].paid_on, start) === d) {
      const p = pays[pi++];
      const dueBefore = Math.max(0, I);
      if (p.kind === "disbursement") {
        P += p.amount;
        disbursed += p.amount;
      } else {
        I -= p.interest_part;
        received += p.interest_part;
        P -= p.principal_part;
        principalReceived += p.principal_part;
      }
      rows.push({
        id: p.id,
        date: p.paid_on,
        kind: p.kind,
        amount: p.amount,
        principal: p.principal_part,
        interest: p.interest_part,
        interestDueBefore: r2(dueBefore),
        principalAfter: r2(Math.max(0, P)),
        interestPendingAfter: r2(Math.max(0, I))
      });
    }
    if (rec.method === "compound" && d !== start && isBoundary(start, d, f) && I > 0) {
      P += I;
      capitalised += I;
      I = 0;
    }
  }
  const principalOutstanding = r2(Math.max(0, P));
  const interestPending = r2(Math.max(0, I));
  return {
    asOf: end,
    disbursed,
    principalReceived,
    principalOutstanding,
    interestAccrued: r2(accrued),
    interestReceived: received,
    interestPending,
    interestAdvance: r2(Math.max(0, -I)),
    capitalised: r2(capitalised),
    totalDue: principalOutstanding + interestPending,
    rate_bps: rate,
    rows
  };
}
function isBoundary(start, d, f) {
  if (f === "daily") return true;
  const p = periodsFrom(start, d, f);
  return Math.abs(p - Math.round(p)) < 1e-9;
}
function monthlyRate(rate_bps, f) {
  const r = rate_bps / 1e4;
  return f === "monthly" ? r : f === "yearly" ? r / 12 : r * 365 / 12;
}
function emiAmount(principal, rate_bps, f, n, method) {
  const r = monthlyRate(rate_bps, f);
  if (n <= 0) return principal;
  if (method === "flat") return Math.round((principal + principal * r * n) / n);
  if (r === 0) return Math.round(principal / n);
  const k = Math.pow(1 + r, n);
  return Math.round(principal * r * k / (k - 1));
}
function emiSchedule(rec) {
  const n = rec.tenure_months ?? 0;
  if (rec.schedule !== "emi" || n <= 0) return [];
  const emi = emiAmount(rec.principal, rec.rate_bps, rec.frequency, n, rec.method);
  const r = monthlyRate(rec.rate_bps, rec.frequency);
  const rows = [];
  let bal = rec.principal;
  for (let i = 1; i <= n; i++) {
    const interest = Math.round(rec.method === "flat" ? rec.principal * r : bal * r);
    let principal = emi - interest;
    let pay = emi;
    if (i === n || principal > bal) {
      principal = bal;
      pay = principal + interest;
    }
    bal -= principal;
    rows.push({ no: i, due: addMonthsIso(rec.start_date, i), emi: pay, interest, principal, balance: Math.max(0, bal) });
  }
  return rows;
}
function summarise(rec, payments, rates, today) {
  const live = payments.filter((p) => !p.deleted_at);
  const liveRates = rates.filter((p) => !p.deleted_at);
  const state = ledger(rec, live, liveRates, today);
  const expectedAt = rec.due_date && rec.due_date > today ? rec.due_date : today;
  const expectedInterest = ledger(rec, live, liveRates, expectedAt).interestAccrued;
  const settled = !!rec.closed_on || state.principalOutstanding <= 0 && state.interestPending <= 0;
  let nextDue = null;
  let nextAmount = 0;
  let overdueAmount = 0;
  if (!settled) {
    if (rec.schedule === "emi") {
      const paid = live.filter((p) => p.kind === "payment").reduce((s, p) => s + p.amount, 0);
      let cum = 0;
      for (const row of emiSchedule(rec)) {
        cum += row.emi;
        if (row.due <= today && cum > paid) overdueAmount = cum - paid;
        if (row.due > today && cum > paid && !nextDue) {
          nextDue = row.due;
          nextAmount = Math.min(row.emi, cum - paid);
        }
      }
      if (!nextDue && overdueAmount === 0 && state.totalDue > 0) {
        nextDue = rec.due_date ?? today;
        nextAmount = state.totalDue;
      }
    } else if (rec.schedule === "monthly_interest") {
      const months = Math.floor(periodsFrom(rec.start_date, today, "monthly") + 1e-9);
      const lastDue = months > 0 ? addMonthsIso(rec.start_date, months) : null;
      if (lastDue) {
        const dueThen = ledger(rec, live.filter((p) => p.paid_on <= lastDue), liveRates, lastDue).interestAccrued;
        overdueAmount = Math.max(0, dueThen - state.interestReceived);
      }
      const next = addMonthsIso(rec.start_date, months + 1);
      const principalDue = rec.due_date && rec.due_date <= today;
      if (principalDue) overdueAmount += state.principalOutstanding;
      if (rec.due_date && next >= rec.due_date && !principalDue) {
        nextDue = rec.due_date;
        nextAmount = ledger(rec, live, liveRates, rec.due_date).totalDue;
      } else if (!principalDue) {
        nextDue = next;
        nextAmount = Math.max(0, ledger(rec, live, liveRates, next).interestAccrued - state.interestReceived);
      }
    } else if (rec.due_date) {
      if (rec.due_date < today) overdueAmount = state.totalDue;
      else {
        nextDue = rec.due_date;
        nextAmount = ledger(rec, live, liveRates, rec.due_date).totalDue;
      }
    }
  }
  const soon = nextDue !== null && diffDays(today, nextDue) <= 7;
  const status = settled ? "settled" : overdueAmount > 0 ? "overdue" : soon ? "due_soon" : "active";
  return { state, status, nextDue, nextAmount, overdueAmount, expectedInterest };
}

// src/app/shared/domain/chit-group.ts
var MONTH = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
function dueStateOf(due, paid, dueDate, today, grace) {
  if (paid >= due) return "paid";
  if (addDaysIso(dueDate, grace) < today) return "overdue";
  if (paid > 0) return "partly";
  return dueDate.slice(0, 7) <= today.slice(0, 7) ? "pending" : "upcoming";
}
function chitView(chit, today) {
  const live = chit.group.status === "active" || chit.group.status === "completed";
  const months = chit.cycles.map((c) => ({ c, left: live ? Math.max(0, c.due - c.paid) : 0, state: dueStateOf(c.due, c.paid, c.due_date, today, chit.group.rules.grace_days) }));
  const unpaid = months.filter((m) => m.left > 0);
  const now = unpaid.filter((m) => m.state !== "upcoming" && !(m.state === "partly" && m.c.due_date.slice(0, 7) > today.slice(0, 7)));
  const next = unpaid.find((m) => m.c.due_date >= today) ?? null;
  const sum2 = (l) => l.reduce((s, m) => s + m.left, 0);
  return {
    chit,
    months,
    paidCount: months.filter((m) => m.state === "paid").length,
    pendingCount: unpaid.length,
    totalPaid: chit.cycles.reduce((s, c) => s + c.paid, 0),
    pending: sum2(now),
    overdue: sum2(unpaid.filter((m) => m.state === "overdue")),
    next: next ? { date: next.c.due_date, amount: next.left, month_no: next.c.month_no } : null,
    remaining: sum2(unpaid),
    lifted: chit.cycles.find((c) => c.result?.mine) ?? null,
    nextLifting: chit.group.status === "active" ? chit.cycles.find((c) => !c.result && c.auction_date >= today) ?? null : null,
    open: chit.cycles.filter((c) => !c.block)
  };
}

// src/app/shared/domain/rentals.ts
var DUE_HORIZON_DAYS = 10;
var MAX_PERIODS = 600;
function parts(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [y, m, d];
}
function isoOf(y, m, d) {
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
}
function daysInMonth2(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function plusDays(iso, n) {
  const [y, m, d] = parts(iso);
  return isoOf(y, m, d + n);
}
function dayDiff(a, b) {
  const [ay, am, ad] = parts(a);
  const [by, bm, bd] = parts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 864e5);
}
var minIso = (a, b) => a < b ? a : b;
var maxIso2 = (a, b) => a > b ? a : b;
function dueDateFor(y, m, day, fallback = "last_day") {
  const dim = daysInMonth2(y, m);
  if (day <= dim) return isoOf(y, m, day);
  return fallback === "next_month_first" ? isoOf(y, m + 1, 1) : isoOf(y, m, dim);
}
function anchoredMonth(anchor, k) {
  const [y, m, d] = parts(anchor);
  const target = new Date(Date.UTC(y, m - 1 + k, 1));
  const ty = target.getUTCFullYear();
  const tm = target.getUTCMonth() + 1;
  return isoOf(ty, tm, Math.min(d, daysInMonth2(ty, tm)));
}
function billingStart(a) {
  return a.first_billing_date ? maxIso2(a.start_date, a.first_billing_date) : a.start_date;
}
function billingStop(a) {
  if (a.end_date && a.ended_on) return minIso(a.end_date, a.ended_on);
  return a.end_date ?? a.ended_on ?? null;
}
function rentOn(a, revisions, on) {
  let best = null;
  for (const r of revisions) {
    if (r.deleted_at || r.effective_date > on) continue;
    if (!best || r.effective_date >= best.effective_date) best = r;
  }
  return best ? best.monthly_rent : a.monthly_rent;
}
function periodsFor(a, revisions, until) {
  if (a.status === "draft" || a.monthly_rent <= 0) return [];
  const first = billingStart(a);
  const stop = billingStop(a);
  if (stop && stop < first) return [];
  const out = [];
  for (let k = 0; k < MAX_PERIODS; k++) {
    let fullStart;
    let fullEnd;
    let due;
    if (a.billing_frequency === "weekly") {
      fullStart = plusDays(first, 7 * k);
      fullEnd = plusDays(fullStart, 6);
      due = fullStart;
    } else if (a.billing_cycle_type === "move_in_date") {
      fullStart = anchoredMonth(first, k);
      fullEnd = plusDays(anchoredMonth(first, k + 1), -1);
      due = fullStart;
    } else {
      const [fy, fm] = parts(first);
      const ms = isoOf(fy, fm + k, 1);
      const [y, m] = parts(ms);
      fullStart = ms;
      fullEnd = isoOf(y, m, daysInMonth2(y, m));
      due = dueDateFor(y, m, a.rent_due_day, a.month_end_fallback);
    }
    const start = maxIso2(fullStart, first);
    if (stop && start > stop) break;
    const end = stop ? minIso(fullEnd, stop) : fullEnd;
    due = maxIso2(due, start);
    if (due > until) break;
    const fullRent = rentOn(a, revisions, start);
    const fullDays = dayDiff(fullStart, fullEnd) + 1;
    const days = dayDiff(start, end) + 1;
    const partial = days < fullDays;
    const rent = partial && a.proration === "daily" ? Math.round(fullRent * days / fullDays) : fullRent;
    out.push({ key: periodKey(a.id, start), start, end, due, rent, partial });
  }
  return out;
}
function periodKey(agreementId, start) {
  return `${agreementId}:${start}`;
}
function missingPeriods(a, revisions, existingKeys, today, horizonDays = DUE_HORIZON_DAYS) {
  if (a.status !== "active" && a.status !== "ended") return [];
  return periodsFor(a, revisions, plusDays(today, horizonDays)).filter((p) => !existingKeys.has(p.key));
}
function dueTotal(d) {
  if (d.status !== "open") return 0;
  return Math.max(0, d.rent_amount + d.late_fee + d.adjustment);
}
function dueState(d, paid, today, graceDays = 0) {
  if (d.status !== "open") return "waived";
  const total = dueTotal(d);
  if (paid >= total) return "paid";
  if (today > plusDays(d.due_date, graceDays)) return "overdue";
  if (paid > 0) return "partial";
  return today >= d.due_date ? "due" : "upcoming";
}
function splitShares(total, type, links) {
  if (!links.length) return [];
  if (type === "joint") return links.map((l) => ({ tenant_id: l.tenant_id, share: null }));
  if (type === "equal") {
    const each = Math.floor(total / links.length);
    const rest = total - each * links.length;
    const primary = Math.max(0, links.findIndex((l) => l.is_primary));
    return links.map((l, i) => ({ tenant_id: l.tenant_id, share: each + (i === primary ? rest : 0) }));
  }
  return links.map((l) => ({
    tenant_id: l.tenant_id,
    share: l.rent_share_bps != null ? Math.round(total * l.rent_share_bps / 1e4) : l.rent_share_amount ?? 0
  }));
}

// src/app/shared/domain/portal.ts
function placeOf(a) {
  return `${a.property.name} · ${a.unit.code}`;
}
function rentView(ag, today) {
  const a = ag.agreement;
  const dues = ag.dues.map((due) => {
    const total = dueTotal(due);
    return { due, total, paid: due.paid, outstanding: Math.max(0, total - due.paid), state: dueState(due, due.paid, today, a.grace_days) };
  }).sort((x, y) => y.due.period_start.localeCompare(x.due.period_start));
  const fallen = dues.filter((d) => d.due.due_date <= today);
  const rent = rentOn(a, ag.revisions, today);
  const left = !!ag.stay.to && ag.stay.to < today;
  const ahead = [...dues].reverse().find((d) => d.due.due_date > today && d.outstanding > 0);
  const known = new Set(ag.dues.map((d) => d.period_start));
  const planned = left || a.status !== "active" ? void 0 : periodsFor(a, ag.revisions, plusDays(today, 62)).find((p) => p.due > today && !known.has(p.start) && (!ag.stay.to || p.start <= ag.stay.to));
  return {
    ag,
    place: placeOf(ag),
    rent,
    share: shareOf(ag, rent),
    dues,
    pending: sum(fallen, (d) => d.outstanding),
    overdue: sum(fallen.filter((d) => d.state === "overdue"), (d) => d.outstanding),
    paid: sum(dues, (d) => Math.min(d.paid, d.total)),
    next: ahead ? { date: ahead.due.due_date, amount: ahead.outstanding } : planned ? { date: planned.due, amount: planned.rent } : null
  };
}
function shareOf(ag, rent) {
  const type = ag.agreement.responsibility_type;
  const n = Math.max(1, ag.stay.tenants);
  if (type === "joint" || n === 1) return null;
  const me = { tenant_id: "me", is_primary: ag.stay.primary, rent_share_amount: ag.stay.share_amount, rent_share_bps: ag.stay.share_bps };
  if (type === "custom") return splitShares(rent, "custom", [me])[0].share;
  const others = Array.from({ length: n - 1 }, (_, i) => ({ tenant_id: String(i), is_primary: !me.is_primary && i === 0, rent_share_amount: null, rent_share_bps: null }));
  return splitShares(rent, "equal", [me, ...others])[0].share;
}
function loanSummary(loan, today) {
  return summarise(loan.record, loan.payments, loan.rates, today);
}
function loanView(loan, today) {
  const s = loanSummary(loan, today);
  const given = Math.max(1, s.state.disbursed);
  return {
    loan,
    sum: s,
    progress: s.status === "settled" ? 100 : Math.min(100, Math.floor(s.state.principalReceived / given * 100)),
    last: loan.payments.filter((p) => p.kind === "payment").sort((a, b) => b.paid_on.localeCompare(a.paid_on) || b.created_at.localeCompare(a.created_at))[0] ?? null
  };
}
function lastLoanDue(rec, today) {
  let last = null;
  const take = (d) => {
    if (d && d <= today && (!last || d > last)) last = d;
  };
  if (rec.schedule === "emi") emiSchedule(rec).forEach((r) => take(r.due));
  if (rec.schedule === "monthly_interest") {
    const months = Math.floor(periodsFrom(rec.start_date, today, "monthly") + 1e-9);
    if (months > 0) take(addMonthsIso(rec.start_date, months));
  }
  take(rec.due_date);
  return last;
}
function paymentStatus(p) {
  if (p.status === "reversed") return "reversed";
  return p.verification === "verified" ? "paid" : p.verification === "rejected" ? "rejected" : "checking";
}
function portalOverview(customers, today) {
  const rents = customers.flatMap((c) => c.agreements).map((a) => rentView(a, today));
  const loans = customers.flatMap((c) => c.loans).map((l) => loanView(l, today));
  const chits = customers.flatMap((c) => c.chits ?? []).map((c) => chitView(c, today));
  const current = rents.filter((r) => r.ag.agreement.status === "active" && (!r.ag.stay.to || r.ag.stay.to >= today));
  const open = loans.filter((l) => l.sum.status !== "settled");
  const upcoming = [
    ...current.filter((r) => r.next).map((r) => ({ kind: "rent", title: `Rent · ${r.place}`, date: r.next.date, amount: r.next.amount, link: `/portal/rent/${r.ag.agreement.id}` })),
    ...open.filter((l) => l.sum.nextDue && l.sum.nextDue >= today).map((l) => ({ kind: "loan", title: "Loan repayment", date: l.sum.nextDue, amount: l.sum.nextAmount, link: `/portal/loans/${l.loan.record.id}` })),
    ...chits.filter((v) => v.next).map((v) => ({ kind: "chit", title: `Chit · ${v.chit.group.name}`, date: v.next.date, amount: v.next.amount, link: `/portal/chits/${v.chit.group.id}` }))
  ].sort((a, b) => a.date.localeCompare(b.date));
  const recent = [
    ...rents.flatMap((r) => r.ag.payments.map((p) => ({ kind: "rent", id: p.id, title: r.place, date: p.payment_date, amount: p.amount, counts: paymentStatus(p) === "paid", status: paymentStatus(p) }))),
    ...loans.flatMap((l) => l.loan.payments.filter((p) => p.kind === "payment").map((p) => ({ kind: "loan", id: p.id, title: "Loan repayment", date: p.paid_on, amount: p.amount, counts: true, status: "paid" }))),
    ...chits.flatMap((v) => v.chit.payments.map((p) => ({ kind: "chit", id: p.id, title: v.chit.group.name, date: p.paid_on, amount: p.amount, counts: p.status === "active", status: p.status === "active" ? "paid" : "reversed" })))
  ].sort((a, b) => b.date.localeCompare(a.date));
  const first = (k) => upcoming.find((u) => u.kind === k) ?? null;
  return {
    tenant: customers.some((c) => c.roles.includes("tenant")),
    borrower: customers.some((c) => c.roles.includes("borrower")),
    chitMember: customers.some((c) => c.roles.includes("chit")),
    rents,
    loans,
    chits,
    monthlyRent: sum(current, (r) => r.rent),
    pendingRent: sum(rents, (r) => r.pending),
    overdueRent: sum(rents, (r) => r.overdue),
    rentPaid: sum(rents, (r) => r.paid),
    nextRent: first("rent"),
    originalLoan: sum(open, (l) => l.sum.state.disbursed),
    outstandingLoan: sum(open, (l) => l.sum.state.principalOutstanding),
    pendingInterest: sum(open, (l) => l.sum.state.interestPending),
    overdueLoan: sum(open, (l) => l.sum.overdueAmount),
    nextLoan: first("loan"),
    upcoming,
    recent
  };
}
function rentStatement(ag, from, to) {
  const mine = /* @__PURE__ */ new Map();
  const counted = ag.payments.filter((p) => paymentStatus(p) === "paid");
  for (const p of counted) for (const x of p.allocations) mine.set(x.due_id, (mine.get(x.due_id) ?? 0) + x.amount);
  const othersOn = (d) => Math.max(0, d.paid - (mine.get(d.id) ?? 0));
  const before = ag.dues.filter((d) => d.due_date < from);
  const within = ag.dues.filter((d) => d.due_date >= from && d.due_date <= to);
  const opening = sum(before, (d) => dueTotal(d) - othersOn(d)) - sum(counted.filter((p) => p.payment_date < from), (p) => p.amount);
  const payments = counted.filter((p) => p.payment_date >= from && p.payment_date <= to).sort((a, b) => a.payment_date.localeCompare(b.payment_date));
  const charged = sum(within, dueTotal);
  const paid = sum(payments, (p) => p.amount);
  const others = sum(within, othersOn);
  const months = within.map((due) => ({ due, total: dueTotal(due), paid: due.paid, outstanding: Math.max(0, dueTotal(due) - due.paid), state: dueState(due, due.paid, to, ag.agreement.grace_days) })).sort((a, b) => a.due.due_date.localeCompare(b.due.due_date));
  return { from, to, opening, charged, paid, others, closing: opening + charged - paid - others, overdue: sum(months.filter((m) => m.state === "overdue"), (m) => m.outstanding), months, payments };
}
function loanStatement(loan, from, to) {
  const rec = loan.record;
  const started = from > rec.start_date;
  const open = started ? ledger(rec, loan.payments, loan.rates, plusDays(from, -1)) : null;
  const end = ledger(rec, loan.payments, loan.rates, to);
  return {
    from,
    to,
    original: rec.principal,
    openingPrincipal: open?.principalOutstanding ?? 0,
    openingInterest: open?.interestPending ?? 0,
    given: end.disbursed - (open?.disbursed ?? 0),
    principalRepaid: end.principalReceived - (open?.principalReceived ?? 0),
    interestCharged: end.interestAccrued - (open?.interestAccrued ?? 0),
    interestPaid: end.interestReceived - (open?.interestReceived ?? 0),
    principal: end.principalOutstanding,
    interestPending: end.interestPending,
    closing: end.totalDue,
    rows: end.rows.filter((r) => r.date >= from && r.date <= to)
  };
}
var MAX_OVERDUE_NOTICES = 10;
var DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
var dayLabel = (d) => DAY.format(/* @__PURE__ */ new Date(`${d}T00:00:00Z`));
function remindersFor(c, s, today) {
  const out = [];
  const add = (kind, ref, due, graceDays, partly, what, link) => {
    const days = dayDiff(today, due);
    const tail = `${partly ? "Part of it is paid; the rest is due" : "Due"} ${dayLabel(due)}. Open Nexora to see the amount.`;
    const name = kind === "rent" ? "Rent" : kind === "chit" ? "Chit instalment" : "Loan repayment";
    if (days > 0) {
      const stage = [...s.days_before].sort((a, b) => a - b).find((n) => n >= days);
      if (stage) out.push({ kind: `${kind}_upcoming`, key: `${c.id}:${ref}:before:${stage}`, title: `${name} due ${days === 1 ? "tomorrow" : `in ${days} days`}`, body: `${what}. ${tail}`, link });
      return;
    }
    if (days === 0) {
      if (s.on_due_day) out.push({ kind: `${kind}_due`, key: `${c.id}:${ref}:today`, title: `${name} due today`, body: `${what}. ${tail}`, link });
      return;
    }
    const late = -days - graceDays;
    if (late <= 0 || s.overdue_every <= 0) return;
    const nth = Math.floor((late - 1) / s.overdue_every);
    if (nth < MAX_OVERDUE_NOTICES) out.push({ kind: `${kind}_overdue`, key: `${c.id}:${ref}:late:${nth}`, title: `${name} overdue`, body: `${what}. ${tail}`, link });
  };
  for (const ag of c.agreements) {
    const v = rentView(ag, today);
    const unpaid = v.dues.filter((d) => d.outstanding > 0 && d.due.status === "open").reverse();
    const late = unpaid.filter((d) => d.state === "overdue").at(-1);
    for (const d of unpaid) if (d.state !== "overdue" || d === late) add("rent", `rent:${d.due.id}`, d.due.due_date, ag.agreement.grace_days, d.paid > 0, v.place, `/portal/rent/${ag.agreement.id}`);
  }
  for (const loan of c.loans) {
    const sm = loanSummary(loan, today);
    if (sm.status === "settled") continue;
    const link = `/portal/loans/${loan.record.id}`;
    const last = lastLoanDue(loan.record, today);
    if (last && (sm.overdueAmount > 0 || sm.nextDue === last)) add("loan", `loan:${loan.record.id}:${last}`, last, 0, false, "Your loan", link);
    if (sm.nextDue && sm.nextDue > today) add("loan", `loan:${loan.record.id}:${sm.nextDue}`, sm.nextDue, 0, false, "Your loan", link);
  }
  for (const chit of c.chits ?? []) {
    if (chit.group.status !== "active" && chit.group.status !== "completed") continue;
    const v = chitView(chit, today);
    const link = `/portal/chits/${chit.group.id}`;
    const unpaid = v.months.filter((m) => m.left > 0);
    const late = unpaid.filter((m) => m.state === "overdue").at(-1);
    for (const m of unpaid) if (m.state !== "overdue" || m === late) add("chit", `chit:${chit.member.id}:${m.c.id}`, m.c.due_date, chit.group.rules.grace_days, m.c.paid > 0, chit.group.name, `${link}?tab=payments`);
    const l = v.nextLifting;
    const days = l ? dayDiff(today, l.auction_date) : 0;
    const stage = l && [0, ...s.days_before].sort((a, b) => a - b).find((n) => n >= days);
    if (l && stage !== void 0) out.push({ kind: "chit_lifting", key: `${c.id}:chitlift:${l.id}:${stage}`, title: `Lifting date ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}`, body: `${chit.group.name}, ${dayLabel(l.auction_date)}. Open Nexora for the schedule.`, link: `${link}?tab=upcoming` });
  }
  return out;
}
function periodsToBill(ag, today) {
  const id = ag.agreement.id;
  return missingPeriods(ag.agreement, ag.revisions, new Set(ag.dues.map((d) => `${id}:${d.period_start}`)), today);
}
function sum(list, f) {
  return list.reduce((s, x) => s + f(x), 0);
}
export {
  MAX_OVERDUE_NOTICES,
  lastLoanDue,
  loanStatement,
  loanSummary,
  loanView,
  paymentStatus,
  periodsToBill,
  placeOf,
  portalOverview,
  remindersFor,
  rentStatement,
  rentView
};
