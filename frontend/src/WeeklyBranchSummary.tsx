import {useState} from 'react';
import {branches} from './catalog';
import FridgeSales from './FridgeSales';

type RequestRow = {
 branch: string;
 createdAt: string;
 type?: string;
 status?: string;
 decidedAt?: string;
 items: {name: string; category: string; quantity: number}[];
};
const fridgeBranch = 'Bourj Hammoud';
const statuses = ['Pending', 'Accepted', 'Refused'] as const;
const beirutDay = new Intl.DateTimeFormat('en-CA', {
 timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit',
});
const label = new Intl.DateTimeFormat('en-GB', {
 timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
});

// Represent Beirut calendar dates at UTC midnight so week shifts work across DST.
export function calendarDay(date: Date) {
 const parts = Object.fromEntries(beirutDay.formatToParts(date).map(part => [part.type, part.value]));
 return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}

const monthLabel = new Intl.DateTimeFormat('en-GB', {timeZone: 'UTC', month: 'long', year: 'numeric'});

const day = 86_400_000;
export function weekStart(date: Date) {
 const civil = calendarDay(date);
 return civil - ((new Date(civil).getUTCDay() + 6) % 7) * day;
}

export function summarize(rows: RequestRow[], start: number, end = start + 7 * day, branch = fridgeBranch) {
 const totals = {Pending: 0, Accepted: 0, Refused: 0};
 const categories = new Map<string, Map<string, {name: string; requested: number; taken: number}>>();
 const inPeriod = (value: string) => {
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime())) return false;
  const civil = calendarDay(timestamp);
  return civil >= start && civil < end;
 };

 for (const row of rows) {
  if (row.branch !== branch) continue;
  const requested = row.type === 'Request' && inPeriod(row.createdAt);
  const taken = (row.type === 'Request' && row.status === 'Accepted' && inPeriod(row.decidedAt || row.createdAt))
   || (row.type === 'Taken from stock' && inPeriod(row.createdAt));
  if (!requested && !taken) continue;
  if (requested) totals[statuses.find(value => value === row.status) ?? 'Pending']++;
  for (const item of row.items) {
   const group = categories.get(item.category) ?? new Map();
   const total = group.get(item.name) ?? {name: item.name, requested: 0, taken: 0};
   if (requested) total.requested += item.quantity;
   if (taken) total.taken += item.quantity;
   group.set(item.name, total);
   categories.set(item.category, group);
  }
 }
 const groups = [...categories].sort(([a], [b]) => a.localeCompare(b)).map(([name, group]) => {
  const items = [...group.values()].sort((a, b) => a.name.localeCompare(b.name));
  return {name, items, requested: items.reduce((sum, item) => sum + item.requested, 0),
   taken: items.reduce((sum, item) => sum + item.taken, 0)};
 });
 return {totals, categories: groups};
}

export default function BourjHammoudReport({rows, catalog, view, weeksBack, setWeeksBack, onLoginRequired}: {
 rows: RequestRow[];
 catalog: Record<string,string[]>;
 view: 'weekly'|'fridge';
 weeksBack: number;
 setWeeksBack: (weeks: number) => void;
 onLoginRequired: () => void;
}) {
 const [selectedBranch, setSelectedBranch] = useState<string>(fridgeBranch);
 const [period, setPeriod] = useState<'week'|'month'>('week');
 const [monthsBack, setMonthsBack] = useState(0);
 const isSummary = view === 'weekly';
 const monthly = isSummary && period === 'month';
 const today = new Date(calendarDay(new Date()));
 const year = today.getUTCFullYear(), month = today.getUTCMonth() - monthsBack;
 const start = monthly ? Date.UTC(year, month, 1) : weekStart(new Date()) - weeksBack * 7 * day;
 const end = monthly ? Date.UTC(year, month + 1, 1) : start + 7 * day;
 const {totals, categories} = summarize(rows, start, end, isSummary ? selectedBranch : fridgeBranch);
 const offset = monthly ? monthsBack : weeksBack;
 const setOffset = monthly ? setMonthsBack : setWeeksBack;
 const unit = monthly ? 'month' : 'week';
 const dateKey = new Date(start).toISOString().slice(0,10);
 const exportParams = new URLSearchParams({branch: selectedBranch});
 if (monthly) exportParams.set('period', 'month');
 else exportParams.set('week', dateKey);
 const exportUrl = '/api/summary-export?' + exportParams.toString();
 const periodLabel = monthly ? monthLabel.format(start) : label.format(start) + ' – ' + label.format(end - day);
 return <section className="identity stocktable weekly-summary" aria-label={isSummary?'Summary':'Fridge counts'}>
  {isSummary && <div className="historytoolbar">
   <label className="filter">Branch
    <select value={selectedBranch} onChange={event=>setSelectedBranch(event.target.value)}>
     {branches.map(branch=><option key={branch}>{branch}</option>)}
    </select>
   </label>
   <label className="filter">Period
    <select value={period} onChange={event=>setPeriod(event.target.value==='month'?'month':'week')}>
     <option value="week">Weekly</option>
     <option value="month">Monthly</option>
    </select>
   </label>
   <a className="download" href={exportUrl}>Download for WPS</a>
   <a className="download" href={exportUrl}>Download for Excel</a>
  </div>}
  {monthly && <p>The download includes one worksheet per month.</p>}
  <div className="weekly-controls">
   <button type="button" className="refresh" onClick={() => setOffset(offset + 1)}>Previous {unit}</button>
   <strong aria-live="polite">{periodLabel}</strong>
   <button type="button" className="refresh" disabled={offset === 0} onClick={() => setOffset(offset - 1)}>Next {unit}</button>
  </div>
  {view==='weekly'?<WeeklyBranchSummary totals={totals} categories={categories}/>:<FridgeSales
   key={start} week={new Date(start).toISOString().slice(0,10)} catalog={catalog}
   restocks={Object.fromEntries(categories.flatMap(group=>group.items.map(item=>[item.name,item.taken])))}
   onLoginRequired={onLoginRequired}/>}
 </section>;
}

function WeeklyBranchSummary({totals,categories}:ReturnType<typeof summarize>) {
 return <>
  <p>Requests count on the day submitted. Units taken count on the day stock was deducted. Dates use Beirut time.</p>
  <p>{totals.Pending + totals.Accepted + totals.Refused} requests · {totals.Pending} pending · {totals.Accepted} accepted · {totals.Refused} refused</p>
  {categories.length === 0 ? <p>No requests or stock deductions in this period.</p> :
   <div className="tablewrap"><table>
    <thead><tr><th scope="col">Item</th><th scope="col">Units requested</th><th scope="col">Units taken</th></tr></thead>
    {categories.map(category => <tbody key={category.name}>
     <tr><th scope="rowgroup">{category.name} total</th>
      <td><strong>{category.requested}</strong></td><td><strong>{category.taken}</strong></td>
     </tr>
     {category.items.map(item => <tr key={item.name}>
      <th scope="row">{item.name}</th><td>{item.requested}</td><td>{item.taken}</td>
     </tr>)}
    </tbody>)}
   </table></div>}
 </>;
}
