import { z } from 'zod';
import { domainToASCII } from 'node:url';
export const uuid = z.uuid();
const short = z.string().trim().min(1).max(200);
const optionalText = z.string().trim().max(5000).nullable().default(null);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d=new Date(v+'T00:00:00Z'); return Number.isFinite(+d) && d.toISOString().slice(0,10)===v; }, 'Data inválida');
const money = z.number().int().min(0).max(100000000000).nullable().default(null);
export const clientSchema = z.object({ name: short, email: z.email().max(254).nullable().default(null), phone: z.string().trim().max(80).nullable().default(null), notes: optionalText }).strict();
export const providerSchema = z.object({ name: short, website: z.url().refine(v=>/^https?:\/\//.test(v)).nullable().default(null), notes: optionalText }).strict();
export const domainSchema = z.object({
 name: z.string().trim().toLowerCase().transform(domainToASCII).refine(v=>v.length<=253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v),'Domínio inválido'),
 client_id: uuid.nullable().default(null), provider_id: uuid.nullable().default(null),
 registered_on: date.nullable().default(null), expires_on: date.nullable().default(null),
 renewal_cost_cents: money, charge_cents: money, charge_cycle: z.enum(['monthly','annual']).nullable().default(null),
 auto_renew: z.boolean().nullable().default(null), status: z.enum(['active','inactive','transferred']).default('active'),
 observed_panels: z.array(z.string().trim().min(1).max(200)).max(20).default([]), needs_review: z.boolean().default(false), notes: optionalText
}).strict().refine(d=>(d.charge_cents===null)===(d.charge_cycle===null), 'Informe valor de cobrança e periodicidade juntos');
export const paymentSchema = z.object({ domain_id: uuid, kind: z.enum(['income','expense']), amount_cents: z.number().int().positive().max(100000000000), due_on: date, paid_on: date.nullable().default(null), description: short, notes: optionalText }).strict();
export const renewalSchema = z.object({ new_expires_on: date, renewed_on: date, cost_cents: money, notes: optionalText }).strict();
export const loginSchema = z.object({ email: z.email().max(254).transform(v=>v.toLowerCase()), password: z.string().min(1).max(256) }).strict();
export const passwordSchema = z.string().min(12).max(256);
export const importSchema = z.object({ version: z.literal(1), import_key: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), providers: z.array(providerSchema).max(100), domains: z.array(z.object({ provider_name: short.nullable(), data: domainSchema }).strict()).max(10000) }).strict();
export function today() { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Recife',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()); }
export function daysUntil(dateString, reference=today()) { return dateString ? Math.round((Date.parse(dateString)-Date.parse(reference))/86400000) : null; }
export function summarize(domains, payments=[], reference=today()) {
 const active=domains.filter(d=>d.status==='active');
 const knownCost=active.filter(d=>d.renewal_cost_cents!==null), knownCharge=active.filter(d=>d.charge_cents!==null);
 const cost=knownCost.reduce((s,d)=>s+d.renewal_cost_cents,0);
 const income=knownCharge.reduce((s,d)=>s+d.charge_cents*(d.charge_cycle==='monthly'?12:1),0);
 const received=payments.filter(p=>p.kind==='income'&&p.paid_on).reduce((s,p)=>s+p.amount_cents,0);
 const spent=payments.filter(p=>p.kind==='expense'&&p.paid_on).reduce((s,p)=>s+p.amount_cents,0);
 return { total:domains.length, active:active.length, known_cost_cents:cost, unknown_cost_count:active.length-knownCost.length,
  known_annual_charge_cents:income, unknown_charge_count:active.length-knownCharge.length,
  projected_profit_cents:knownCost.length===active.length&&knownCharge.length===active.length?income-cost:null,
  received_cents:received, spent_cents:spent, cash_balance_cents:received-spent,
  overdue_cents:payments.filter(p=>!p.paid_on&&p.kind==='income'&&p.due_on<reference).reduce((s,p)=>s+p.amount_cents,0),
  expiring_30:active.filter(d=>{const days=daysUntil(d.expires_on,reference);return days!==null&&days>=0&&days<=30;}).length,
  expired:active.filter(d=>d.expires_on&&daysUntil(d.expires_on,reference)<0).length,
  providers:[...new Set(domains.map(d=>d.provider_name).filter(Boolean))].map(name=>({name,count:domains.filter(d=>d.provider_name===name).length})),
  months:Array.from({length:12},(_,i)=>({month:i+1,count:active.filter(d=>d.expires_on&&Number(d.expires_on.slice(5,7))===i+1).length,cost_cents:active.filter(d=>d.expires_on&&Number(d.expires_on.slice(5,7))===i+1).reduce((s,d)=>s+(d.renewal_cost_cents??0),0)})) };
}
export function alertsFor(domains, payments=[], reference=today()) {
 const alerts=[];
 for(const d of domains){
  if(d.status==='active'){
   const days=daysUntil(d.expires_on,reference);
   if(days!==null&&days<=60) alerts.push({id:d.id+'-expiry',domain_id:d.id,title:d.name,message:days<0?`Vencido há ${-days} dias`:`Vence em ${days} dias`,severity:days<=7?'danger':'warning',kind:'expiry'});
   if(d.renewal_cost_cents===null) alerts.push({id:d.id+'-cost',domain_id:d.id,title:d.name,message:'Custo de renovação não informado',severity:'warning',kind:'missing_cost'});
   if(!d.expires_on) alerts.push({id:d.id+'-date',domain_id:d.id,title:d.name,message:'Vencimento não informado',severity:'warning',kind:'missing_date'});
  }
  if(d.needs_review||d.observed_panels.length>1) alerts.push({id:d.id+'-review',domain_id:d.id,title:d.name,message:`Conferir cadastro e painéis: ${d.observed_panels.join(', ')||'pendência manual'}`,severity:'warning',kind:'review'});
 }
 for(const p of payments.filter(p=>!p.paid_on&&p.due_on<reference)) alerts.push({id:p.id,domain_id:p.domain_id,title:p.domain_name,message:`${p.kind==='income'?'Cobrança':'Despesa'} vencida em ${p.due_on}`,severity:'danger',kind:'payment'});
 return alerts;
}
export function csv(rows, columns) {
 const cell=v=>{let s=v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);if(/^[\s]*[=+\-@]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 return '\uFEFF'+[columns.map(cell).join(';'),...rows.map(r=>columns.map(k=>cell(r[k])).join(';'))].join('\r\n');
}
