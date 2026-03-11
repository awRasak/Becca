const express = require('express');
const cron    = require('node-cron');
const fetch   = require('node-fetch');
const fs      = require('fs');
const path    = require('path');

const app = express();
app.use(express.json({ limit: '2mb' }));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

const DB_PATH = path.join(__dirname, 'schedules.json');
function loadDB() { try { return JSON.parse(fs.readFileSync(DB_PATH,'utf8')); } catch { return {}; } }
function saveDB(d) { fs.writeFileSync(DB_PATH, JSON.stringify(d,null,2)); }
function getSchedule(id) { return loadDB()[id] || null; }
function upsertSchedule(id, fields) {
  const db = loadDB();
  db[id] = Object.assign(db[id] || { created_at: new Date().toISOString() }, fields);
  saveDB(db); return db[id];
}
function deleteSchedule(id) { const db=loadDB(); delete db[id]; saveDB(db); }
function allActive() { return Object.values(loadDB()).filter(s => s.active !== false); }

async function fetchPageViaJina(url) {
  try {
    const res = await fetch('https://r.jina.ai/'+url, { headers:{'Accept':'text/plain','X-Return-Format':'text'} });
    if (!res.ok) return null;
    return (await res.text()).slice(0,3000);
  } catch { return null; }
}

function extractUrls(blocks) {
  const urls = [];
  for (const b of (blocks||[])) {
    if (b.url) urls.push(b.url);
    if (b.content && Array.isArray(b.content)) for (const i of b.content) if (i.url) urls.push(i.url);
  }
  return [...new Set(urls)].slice(0,3);
}

async function briefTopic(topic, profile, memory, key) {
  const h = { 'Content-Type':'application/json', 'x-api-key':key, 'anthropic-version':'2023-06-01' };
  const sr = await fetch('https://api.anthropic.com/v1/messages', {
    method:'POST', headers:h,
    body: JSON.stringify({ model:'claude-sonnet-4-20250514', max_tokens:500,
      tools:[{type:'web_search_20250305',name:'web_search'}],
      messages:[{role:'user',content:'Search web for latest news on: "'+topic.name+'"'+(topic.context?'. Context: '+topic.context:'')}]
    })
  });
  const sd = await sr.json();
  const urls = extractUrls(sd.content||[]);

  let pageContent = '';
  if (urls.length) {
    const pages = (await Promise.all(urls.map(u=>fetchPageViaJina(u)))).filter(Boolean);
    if (pages.length) pageContent = '\n\nSOURCE CONTENT:\n'+pages.map((p,i)=>'--- Source '+(i+1)+' ---\n'+p).join('\n\n');
  }

  const whyCtx = profile.role ? ' (for a '+profile.role+')' : '';
  const memCtx = memory.length ? ' Remember: '+memory.join(' | ')+'.' : '';
  const prompt = 'You are Becca, a sharp intelligence assistant.'+(profile.name?' User: '+profile.name+'.':'')+
    (profile.location?' Location: '+profile.location+'.':'')+memCtx+
    '\n\nUsing sources below, write a briefing.'+pageContent+
    '\n\nReturn ONLY raw JSON:\n{"topic":string,"status":"changed" or "stable" or "uncertain","headline":string,"what_changed":string,"why_it_matters":string'+whyCtx+',"sentiment":"Positive" or "Negative" or "Mixed" or "Neutral","source_note":string,"source_type":"primary" or "secondary","urls":array}\n\nTopic: "'+topic.name+'"';

  const br = await fetch('https://api.anthropic.com/v1/messages', {
    method:'POST', headers:h,
    body: JSON.stringify({ model:'claude-sonnet-4-20250514', max_tokens:1200, messages:[{role:'user',content:prompt}] })
  });
  const bd = await br.json();
  if (bd.error) throw new Error(bd.error.message);
  const text = bd.content.filter(b=>b.type==='text').map(b=>b.text).join('');
  let parsed;
  try { parsed = JSON.parse(text.replace(/```json|```/g,'').trim()); }
  catch { const m=text.match(/\{[\s\S]*\}/); parsed=m?JSON.parse(m[0]):{} ; }
  return {
    topic: parsed.topic||topic.name, status: parsed.status||'uncertain',
    headline: parsed.headline||'No headline', what_changed: parsed.what_changed||'—',
    why_it_matters: parsed.why_it_matters||'—', sentiment: parsed.sentiment||'Neutral',
    source_note: parsed.source_note||'Web search', source_type: parsed.source_type||'secondary',
    urls: parsed.urls||urls
  };
}

function toHtml(briefings, name, ts) {
  const sc = { changed:'#e05050', stable:'#a0c200', uncertain:'#c08000' };
  const cards = briefings.map(b => {
    const col = sc[b.status]||'#888';
    const src = b.urls&&b.urls[0]?b.urls[0]:null;
    return `<div style="background:#f7f8f7;border:1.5px solid #e0e3e0;border-radius:16px;padding:20px 22px;margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;margin-bottom:12px">
        <div style="font-size:15px;font-weight:700;color:#1e211e">${b.topic}</div>
        <span style="background:${col}18;color:${col};border:1px solid ${col}40;border-radius:100px;padding:3px 10px;font-size:11px;font-weight:600;text-transform:uppercase">${b.status}</span>
      </div>
      <div style="font-size:14px;font-weight:600;color:#1e211e;margin-bottom:10px">${b.headline}</div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:10px"><tr>
        <td style="width:50%;padding-right:10px;vertical-align:top">
          <div style="font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#8a8e8a;margin-bottom:4px">What Changed</div>
          <div style="font-size:13px;font-weight:300;color:#3a3d3a;line-height:1.5">${b.what_changed}</div>
        </td>
        <td style="width:50%;padding-left:10px;vertical-align:top;border-left:1px solid #e0e3e0">
          <div style="font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#8a8e8a;margin-bottom:4px">Why It Matters</div>
          <div style="font-size:13px;font-weight:300;color:#3a3d3a;line-height:1.5">${b.why_it_matters}</div>
        </td>
      </tr></table>
      <div style="font-size:11px;color:#8a8e8a">📌 ${b.source_note} · ${b.sentiment}${src?' · <a href="'+src+'" style="color:#a0c200">Read source ↗</a>':''}</div>
    </div>`;
  }).join('');
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f0f2f0;font-family:'Helvetica Neue',Arial,sans-serif">
    <div style="max-width:600px;margin:0 auto;padding:32px 16px">
      <div style="text-align:center;margin-bottom:28px">
        <div style="font-size:22px;font-weight:800;color:#1e211e">✦ Becca</div>
        <div style="font-size:12px;color:#8a8e8a;margin-top:4px">Daily Briefing · ${ts}</div>
        ${name?'<div style="font-size:13px;color:#5a5e5a;margin-top:2px">Good morning, '+name+'!</div>':''}
      </div>${cards}
      <div style="text-align:center;margin-top:24px;font-size:11px;color:#8a8e8a">Sent by Becca</div>
    </div></body></html>`;
}

async function sendEmail(to, subject, html, resendKey) {
  const res = await fetch('https://api.resend.com/emails', {
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+resendKey},
    body: JSON.stringify({ from:'Becca <onboarding@resend.dev>', to, subject, html })
  });
  return res.json();
}

async function runBriefing(schedule) {
  const topics  = JSON.parse(schedule.topics  || '[]');
  const profile = JSON.parse(schedule.profile || '{}');
  const memory  = JSON.parse(schedule.memory  || '[]');
  if (!topics.length) return;
  const ts = new Date().toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:schedule.timezone||'Africa/Lagos'});
  const results = await Promise.allSettled(topics.map(t=>briefTopic(t,profile,memory,schedule.anthropic_key)));
  const briefings = results.filter(r=>r.status==='fulfilled').map(r=>r.value);
  if (!briefings.length) { console.error('No briefings for',schedule.id); return; }
  const subject = '✦ Becca: '+briefings.length+' topic'+(briefings.length!==1?'s':'')+' briefed · '+ts;
  const result  = await sendEmail(schedule.email, subject, toHtml(briefings,profile.name,ts), schedule.resend_key);
  console.log('✓ Sent to', schedule.email, result.id||JSON.stringify(result));
  upsertSchedule(schedule.id, { last_run: new Date().toISOString() });
}

cron.schedule('* * * * *', async () => {
  const now  = new Date();
  const hhmm = String(now.getUTCHours()).padStart(2,'0')+':'+String(now.getUTCMinutes()).padStart(2,'0');
  for (const s of allActive()) {
    if (s.time !== hhmm) continue;
    const diff = s.last_run ? (now-new Date(s.last_run))/60000 : 999;
    if (diff < 5) continue;
    runBriefing(s).catch(e=>console.error('Cron error:',e.message));
  }
});

app.get('/', (req,res) => res.json({ status:'ok', service:'Becca Backend', version:'1.1.0' }));

app.post('/api/schedule', (req,res) => {
  const {id,email,time,timezone,topics,profile,memory,anthropic_key,resend_key} = req.body;
  if (!id||!email||!time||!anthropic_key||!resend_key) return res.status(400).json({error:'Missing required fields'});
  upsertSchedule(id,{id,email,time,timezone:timezone||'Africa/Lagos',
    topics:JSON.stringify(topics||[]),profile:JSON.stringify(profile||{}),
    memory:JSON.stringify(memory||[]),anthropic_key,resend_key,active:true});
  res.json({ok:true,message:'Schedule saved. Fires at '+time+' UTC.'});
});

app.get('/api/schedule/:id', (req,res) => {
  const s = getSchedule(req.params.id);
  if (!s) return res.status(404).json({error:'Not found'});
  const {anthropic_key,resend_key,...safe}=s; res.json(safe);
});

app.post('/api/schedule/:id/pause',  (req,res) => { upsertSchedule(req.params.id,{active:false}); res.json({ok:true}); });
app.post('/api/schedule/:id/resume', (req,res) => { upsertSchedule(req.params.id,{active:true});  res.json({ok:true}); });
app.delete('/api/schedule/:id',      (req,res) => { deleteSchedule(req.params.id); res.json({ok:true}); });

app.post('/api/schedule/:id/run-now', async (req,res) => {
  const s = getSchedule(req.params.id);
  if (!s) return res.status(404).json({error:'Not found'});
  res.json({ok:true,message:'Running in background…'});
  runBriefing(s).catch(e=>console.error('Manual run error:',e.message));
});

app.post('/api/schedule/:id/topics', (req,res) => {
  const {topics,memory,profile} = req.body;
  upsertSchedule(req.params.id,{topics:JSON.stringify(topics||[]),memory:JSON.stringify(memory||[]),profile:JSON.stringify(profile||{})});
  res.json({ok:true});
});

const PORT = process.env.PORT||3000;
app.listen(PORT, ()=>console.log('✦ Becca backend on port', PORT));
