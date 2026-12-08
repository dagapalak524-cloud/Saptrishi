require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const app = express();
const port = Number(process.env.PORT || 3000);
const usePostgres = Boolean(process.env.DATABASE_URL);
const dataDir = path.join(__dirname, '..', 'data');
const dataFile = path.join(dataDir, 'local-store.json');
const jwtSecret = process.env.JWT_SECRET || 'local-development-secret-change-before-deploy-2026';
if (process.env.NODE_ENV === 'production' && (!process.env.JWT_SECRET || jwtSecret.length < 32)) {
  console.error('Set a JWT_SECRET of at least 32 characters before production deployment.'); process.exit(1);
}
const pool = usePostgres ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 }) : null;
let local = { admins: [], enquiries: [], nextId: 1 };

function saveLocal() { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(dataFile, JSON.stringify(local, null, 2)); }
function loadLocal() { try { local = JSON.parse(fs.readFileSync(dataFile, 'utf8')); } catch { saveLocal(); } }
function cleanString(value, max) { if (typeof value !== 'string') return ''; return value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max); }
function makeReference() { return `SAP-${new Date().getUTCFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`; }
function auth(req, res, next) {
  const header = req.headers.authorization || ''; const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Please sign in.' });
  try { req.admin = jwt.verify(token, jwtSecret); return next(); } catch { return res.status(401).json({ error: 'Session expired. Please sign in again.' }); }
}
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.use('/api/enquiries', rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false }));

async function initDb() {
  if (usePostgres) {
    await pool.query(`CREATE TABLE IF NOT EXISTS admins (id BIGSERIAL PRIMARY KEY,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE TABLE IF NOT EXISTS enquiries (id BIGSERIAL PRIMARY KEY,reference TEXT UNIQUE NOT NULL,name VARCHAR(100) NOT NULL,phone VARCHAR(30) NOT NULL,ritual VARCHAR(160) NOT NULL,mode VARCHAR(80) NOT NULL,preferred_date DATE,location VARCHAR(120),message VARCHAR(2000),status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','completed','cancelled')),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
      CREATE INDEX IF NOT EXISTS enquiries_created_at_idx ON enquiries(created_at DESC); CREATE INDEX IF NOT EXISTS enquiries_status_idx ON enquiries(status);`);
    const email = (process.env.ADMIN_EMAIL || 'admin@saptrishi.in').trim().toLowerCase();
    const found = await pool.query('SELECT id FROM admins WHERE email=$1', [email]);
    if (!found.rowCount) { const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD || 'ChangeThisAdminPassword!2026', 12); await pool.query('INSERT INTO admins(email,password_hash) VALUES($1,$2)', [email, hash]); console.log(`Created admin account: ${email}`); }
  } else {
    loadLocal();
    const email = (process.env.ADMIN_EMAIL || 'admin@saptrishi.local').trim().toLowerCase();
    if (!local.admins.some(a => a.email === email)) { local.admins.push({ id: 1, email, password_hash: await bcrypt.hash(process.env.ADMIN_PASSWORD || 'ChangeThisAdminPassword!2026', 12) }); saveLocal(); }
    console.log(`Local JSON storage enabled: ${dataFile}`);
    console.log(`Local admin email: ${email} (set ADMIN_EMAIL / ADMIN_PASSWORD in .env to change)`);
  }
}
app.get('/api/health', async (_req, res) => {
  try { if (usePostgres) await pool.query('SELECT 1'); else { fs.mkdirSync(dataDir, { recursive: true }); } res.json({ ok: true, service: 'SAPTRISHI API', storage: usePostgres ? 'postgresql' : 'local-json' }); }
  catch { res.status(503).json({ ok: false, error: 'Storage unavailable' }); }
});
app.post('/api/enquiries', async (req, res) => {
  try {
    const name=cleanString(req.body.name,100), phone=cleanString(req.body.phone,30), ritual=cleanString(req.body.ritual,160), mode=cleanString(req.body.mode,80), location=cleanString(req.body.location,120), message=cleanString(req.body.message,2000), rawDate=cleanString(req.body.preferredDate,10);
    if (name.length<2) return res.status(400).json({error:'Please enter your name.'});
    if (!/^\+?[0-9() .-]{7,30}$/.test(phone)) return res.status(400).json({error:'Please enter a valid phone number.'});
    if (!ritual || !mode) return res.status(400).json({error:'Please select a ritual and arrangement.'});
    let preferredDate=null; if(rawDate){ if(!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || Number.isNaN(Date.parse(rawDate))) return res.status(400).json({error:'Please enter a valid preferred date.'}); preferredDate=rawDate; }
    const reference=makeReference();
    if(usePostgres) await pool.query('INSERT INTO enquiries(reference,name,phone,ritual,mode,preferred_date,location,message) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[reference,name,phone,ritual,mode,preferredDate,location,message]);
    else { local.enquiries.unshift({id:local.nextId++,reference,name,phone,ritual,mode,preferred_date:preferredDate,location,message,status:'pending',created_at:new Date().toISOString(),updated_at:new Date().toISOString()}); saveLocal(); }
    return res.status(201).json({ok:true,reference,message:'Enquiry saved successfully.'});
  } catch(err){ console.error('Enquiry save failed:',err.message); return res.status(500).json({error:'We could not save your enquiry. Please try WhatsApp.'}); }
});
app.post('/api/auth/login', async(req,res)=>{
  try { const email=cleanString(req.body.email,254).toLowerCase(), password=typeof req.body.password==='string'?req.body.password:''; let admin;
    if(usePostgres){const r=await pool.query('SELECT id,email,password_hash FROM admins WHERE email=$1',[email]);admin=r.rows[0];} else admin=local.admins.find(a=>a.email===email);
    const valid=admin?await bcrypt.compare(password,admin.password_hash):false; if(!valid)return res.status(401).json({error:'Incorrect email or password.'});
    const token=jwt.sign({sub:String(admin.id),email:admin.email},jwtSecret,{expiresIn:'8h',issuer:'saptrishi'}); return res.json({token,admin:{email:admin.email}});
  }catch(err){console.error('Login failed:',err.message);return res.status(500).json({error:'Unable to sign in right now.'});}
});
app.get('/api/admin/me',auth,(req,res)=>res.json({email:req.admin.email}));
app.get('/api/admin/enquiries',auth,async(req,res)=>{
  try { const status=cleanString(req.query.status,20), q=cleanString(req.query.q,100); let rows, counts={pending:0,confirmed:0,completed:0,cancelled:0};
    if(usePostgres){const params=[],where=[];if(['pending','confirmed','completed','cancelled'].includes(status)){params.push(status);where.push(`status=$${params.length}`);}if(q){params.push(`%${q}%`);where.push(`(name ILIKE $${params.length} OR phone ILIKE $${params.length} OR reference ILIKE $${params.length} OR ritual ILIKE $${params.length})`);}const r=await pool.query(`SELECT id,reference,name,phone,ritual,mode,preferred_date,location,message,status,created_at,updated_at FROM enquiries ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY created_at DESC LIMIT 500`,params);rows=r.rows;const c=await pool.query('SELECT status,COUNT(*)::int AS count FROM enquiries GROUP BY status');for(const x of c.rows)counts[x.status]=x.count;
    }else{rows=local.enquiries.filter(e=>(!['pending','confirmed','completed','cancelled'].includes(status)||e.status===status)&&(!q||[e.name,e.phone,e.reference,e.ritual].some(v=>String(v||'').toLowerCase().includes(q.toLowerCase())))).slice(0,500);for(const e of local.enquiries)counts[e.status]=(counts[e.status]||0)+1;}
    return res.json({enquiries:rows,counts});
  }catch(err){console.error('Enquiry list failed:',err.message);return res.status(500).json({error:'Unable to load enquiries.'});}
});
app.patch('/api/admin/enquiries/:id/status',auth,async(req,res)=>{
  const status=cleanString(req.body.status,20);if(!['pending','confirmed','completed','cancelled'].includes(status))return res.status(400).json({error:'Invalid booking status.'});
  try{let item;if(usePostgres){const r=await pool.query('UPDATE enquiries SET status=$1,updated_at=NOW() WHERE id=$2 RETURNING id,reference,status',[status,req.params.id]);item=r.rows[0];}else{item=local.enquiries.find(e=>e.id===Number(req.params.id));if(item){item.status=status;item.updated_at=new Date().toISOString();saveLocal();}}if(!item)return res.status(404).json({error:'Enquiry not found.'});return res.json({ok:true,enquiry:item});}catch(err){console.error('Status update failed:',err.message);return res.status(500).json({error:'Unable to update booking status.'});}
});
app.use(express.static(path.join(__dirname,'..'),{extensions:['html']}));
app.get('/admin',(_req,res)=>res.sendFile(path.join(__dirname,'..','admin.html')));
app.get('*',(req,res)=>{if(req.path.startsWith('/api/'))return res.status(404).json({error:'API route not found.'});res.sendFile(path.join(__dirname,'..','index.html'));});
initDb().then(()=>app.listen(port,()=>console.log(`SAPTRISHI ready: http://localhost:${port}`))).catch(err=>{console.error('Startup failed:',err);process.exit(1);});
process.on('SIGTERM',async()=>{if(pool)await pool.end();process.exit(0);});
