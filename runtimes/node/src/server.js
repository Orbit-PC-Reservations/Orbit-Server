"use strict";
const http=require("node:http"),https=require("node:https"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {db,databasePath}=require("./database");
const HOST=process.env.ORBIT_HOST||"127.0.0.1",PORT=Number.parseInt(process.env.ORBIT_PORT||"3000",10),COOKIE="orbit_session",TTL=8*60*60*1000;
const TLS_KEY=process.env.ORBIT_TLS_KEY_FILE,TLS_CERT=process.env.ORBIT_TLS_CERT_FILE;
const TLS_PFX=process.env.ORBIT_TLS_PFX_FILE,TLS_PFX_PASSWORD=process.env.ORBIT_TLS_PFX_PASSWORD;
const LOOPBACK_HOSTS=["127.0.0.1","::1","localhost"];
const hasPem=Boolean(TLS_KEY&&TLS_CERT),hasPfx=Boolean(TLS_PFX&&TLS_PFX_PASSWORD);
if(Boolean(TLS_KEY)!==Boolean(TLS_CERT))throw new Error("Set both ORBIT_TLS_KEY_FILE and ORBIT_TLS_CERT_FILE.");
if(Boolean(TLS_PFX)!==Boolean(TLS_PFX_PASSWORD))throw new Error("Set both ORBIT_TLS_PFX_FILE and ORBIT_TLS_PFX_PASSWORD.");
if(hasPem&&hasPfx)throw new Error("Choose either PEM key/certificate files or a PFX file, not both.");
if(!LOOPBACK_HOSTS.includes(HOST)&&!hasPem&&!hasPfx)throw new Error("Remote network binding requires TLS. Set ORBIT_TLS_KEY_FILE and ORBIT_TLS_CERT_FILE, or ORBIT_TLS_PFX_FILE and ORBIT_TLS_PFX_PASSWORD.");
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error("ORBIT_PORT must be between 1 and 65535.");
const send=(res,status,data,headers={})=>{const body=JSON.stringify(data);res.writeHead(status,{"content-type":"application/json; charset=utf-8","content-length":Buffer.byteLength(body),"cache-control":"no-store","x-content-type-options":"nosniff",...headers});res.end(body);};
const fail=(res,status,error)=>send(res,status,{error});
const csvCell=value=>{const raw=value==null?"":String(value),safe=/^[=+@-]/.test(raw)?"'"+raw:raw;return '"'+safe.replace(/"/g,'""')+'"';};
function sendCsv(res,filename,columns,rows){
 const csv=String.fromCharCode(0xFEFF)+[columns,...rows.map(row=>columns.map(key=>row[key]))].map(row=>row.map(csvCell).join(",")).join("\r\n");
 res.writeHead(200,{"content-type":"text/csv; charset=utf-8","content-disposition":'attachment; filename="'+filename+'"',"content-length":Buffer.byteLength(csv),"cache-control":"no-store","x-content-type-options":"nosniff"});
 res.end(csv);
}
function reportRange(url){
 const parse=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const time=Date.parse(value+"T00:00:00.000Z");return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value?time:null;};
 const fromValue=url.searchParams.get("from"),toValue=url.searchParams.get("to");
 const from=fromValue?parse(fromValue):Date.now()-30*24*60*60*1000;
 const toDay=toValue?parse(toValue):Date.now();
 if(from===null||toDay===null)return null;
 const to=toDay+24*60*60*1000;
 if(from>=to)return null;
 return [new Date(from).toISOString(),new Date(to).toISOString()];
}
const body=req=>new Promise((resolve,reject)=>{let raw="";req.setEncoding("utf8");req.on("data",chunk=>{raw+=chunk;if(Buffer.byteLength(raw)>1048576)reject(Error("Request too large."));});req.on("end",()=>{if(!raw)return resolve({});try{resolve(JSON.parse(raw));}catch{reject(Error("Invalid JSON."));}});req.on("error",reject);});
function cookie(req){for(const p of(req.headers.cookie||"").split(";")){const i=p.indexOf("=");if(i>=0&&p.slice(0,i).trim()===COOKIE)return decodeURIComponent(p.slice(i+1).trim());}return null;}
function origin(req){if(!req.headers.origin)return true;try{return new URL(req.headers.origin).host===req.headers.host;}catch{return false;}}
function local(req){const ip=req.socket.remoteAddress||"";return ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(ip);}
const text=(v,n)=>typeof v==="string"&&v.trim().length>0&&v.trim().length<=n;
const id=v=>{const n=Number(v);return Number.isSafeInteger(n)&&n>0?n:null;};
function hashPassword(password){const salt=crypto.randomBytes(16).toString("hex");return{salt,hash:crypto.scryptSync(password,salt,64).toString("hex")};}
function verify(password,salt,hex){const a=crypto.scryptSync(password,salt,64),b=Buffer.from(hex,"hex");return a.length===b.length&&crypto.timingSafeEqual(a,b);}
function newSession(adminId){const token=crypto.randomBytes(32).toString("hex"),tokenHash=crypto.createHash("sha256").update(token).digest("hex"),csrf=crypto.randomBytes(24).toString("hex");db.prepare("INSERT INTO admin_sessions(token_hash,admin_id,csrf_token,expires_at) VALUES(?,?,?,?)").run(tokenHash,adminId,csrf,Date.now()+TTL);return{token,csrf};}
function getAdmin(req){const token=cookie(req);if(!token)return null;const h=crypto.createHash("sha256").update(token).digest("hex"),a=db.prepare("SELECT a.id,a.username,s.csrf_token,s.expires_at FROM admin_sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=?").get(h);if(!a)return null;if(a.expires_at<Date.now()){db.prepare("DELETE FROM admin_sessions WHERE token_hash=?").run(h);return null;}return{id:a.id,username:a.username,csrf:a.csrf_token};}
const deviceLoginFailures=new Map();
function getDevice(req){
 const match=/^Bearer (.+)$/i.exec(req.headers.authorization||"");
 const deviceId=id(req.headers["x-orbit-device"]);
 if(!match||!deviceId)return null;
 const tokenHash=crypto.createHash("sha256").update(match[1]).digest("hex");
 return db.prepare("SELECT d.id,d.computer_id,c.name computer_name,c.status FROM workstation_devices d JOIN computers c ON c.id=d.computer_id WHERE d.id=? AND d.token_hash=? AND d.active=1").get(deviceId,tokenHash)||null;
}
function getDeviceUser(req,device){
 const token=req.headers["x-orbit-user-session"];
 if(typeof token!=="string"||!token)return null;
 const hash=crypto.createHash("sha256").update(token).digest("hex");
 return db.prepare("SELECT s.user_id,u.username,u.display_name,p.suspended,p.max_session_minutes FROM device_user_sessions s JOIN users u ON u.id=s.user_id LEFT JOIN user_policies p ON p.user_id=u.id WHERE s.token_hash=? AND s.device_id=? AND s.expires_at>?").get(hash,device.id,Date.now())||null;
}
function audit(admin,action,details=""){db.prepare("INSERT INTO audit_log(admin_id,action,details) VALUES(?,?,?)").run(admin||null,action,String(details).slice(0,500));}
function promoteQueue(){
 const waiting=db.prepare("SELECT * FROM reservation_queue WHERE status='waiting' ORDER BY created_at,id").all();
 for(const q of waiting){
  if(db.prepare("SELECT id FROM reservations WHERE user_id=? AND status='confirmed' AND starts_at<? AND ends_at>?").get(q.user_id,q.ends_at,q.starts_at))continue;
  let computerId=q.computer_id;
  if(computerId){
   const c=db.prepare("SELECT id,status FROM computers WHERE id=?").get(computerId);
   if(!c||c.status!=="online")continue;
   if(db.prepare("SELECT id FROM reservations WHERE computer_id=? AND status='confirmed' AND starts_at<? AND ends_at>?").get(computerId,q.ends_at,q.starts_at))continue;
  }else{
   const c=db.prepare("SELECT c.id FROM computers c WHERE c.status='online' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.computer_id=c.id AND r.status='confirmed' AND r.starts_at<? AND r.ends_at>?) ORDER BY c.name LIMIT 1").get(q.ends_at,q.starts_at);
   if(!c)continue;
   computerId=c.id;
  }
  const result=db.prepare("INSERT INTO reservations(user_id,computer_id,starts_at,ends_at,notes) VALUES(?,?,?,?,?)").run(q.user_id,computerId,q.starts_at,q.ends_at,(q.notes||"")+" [Promoted from waitlist]");
  db.prepare("UPDATE reservation_queue SET status='promoted',reservation_id=? WHERE id=? AND status='waiting'").run(Number(result.lastInsertRowid),q.id);
  audit(null,"reservation.queue_promoted","Queue entry "+q.id+" promoted to reservation "+result.lastInsertRowid);
 }
}

const setCookie=t=>COOKIE+"="+t+"; HttpOnly; SameSite=Strict; Path=/; Max-Age="+Math.floor(TTL/1000);
async function route(req,res){
 const u=new URL(req.url,"http://"+(req.headers.host||"localhost")),p=u.pathname,m=req.method;
 if(m==="GET"&&p==="/health")return send(res,200,{status:"ok",application:"ORBIT Server",runtime:"node",version:"0.2.0"});
 if(m==="GET"&&p==="/"){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});return fs.createReadStream(path.resolve(__dirname,"../public/index.html")).pipe(res);}
 if(m==="GET"&&p==="/api/setup/status")return send(res,200,{setupRequired:db.prepare("SELECT COUNT(*) n FROM admins").get().n===0});
 if(m==="POST"&&p==="/api/setup"){if(!local(req))return fail(res,403,"Initial setup is only allowed from this computer.");if(!origin(req))return fail(res,403,"Invalid origin.");const b=await body(req);if(db.prepare("SELECT COUNT(*) n FROM admins").get().n)return fail(res,409,"Setup already completed.");if(!text(b.username,32)||b.username.trim().length<3)return fail(res,400,"Username must be 3 to 32 characters.");if(typeof b.password!=="string"||b.password.length<12||b.password.length>200)return fail(res,400,"Password must be at least 12 characters.");const pw=hashPassword(b.password),r=db.prepare("INSERT INTO admins(username,password_salt,password_hash) VALUES(?,?,?)").run(b.username.trim(),pw.salt,pw.hash),s=newSession(Number(r.lastInsertRowid));audit(Number(r.lastInsertRowid),"admin.setup","Initial administrator created");return send(res,201,{ok:true,username:b.username.trim(),csrf:s.csrf},{"set-cookie":setCookie(s.token)});}
 if(m==="POST"&&p==="/api/login"){if(!origin(req))return fail(res,403,"Invalid origin.");const b=await body(req);if(!text(b.username,32)||typeof b.password!=="string")return fail(res,400,"Enter username and password.");const a=db.prepare("SELECT * FROM admins WHERE username=?").get(b.username.trim());if(!a||!verify(b.password,a.password_salt,a.password_hash))return fail(res,401,"Incorrect username or password.");const s=newSession(a.id);audit(a.id,"admin.login","Administrator signed in");return send(res,200,{ok:true,username:a.username,csrf:s.csrf},{"set-cookie":setCookie(s.token)});}

 if(m==="GET"&&p==="/guest"){res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"});return fs.createReadStream(path.resolve(__dirname,"../public/guest.html")).pipe(res);}
 if(m==="GET"&&p==="/api/guest/computers")return send(res,200,db.prepare("SELECT c.id,c.name,COALESCE(l.name,c.location) location FROM computers c LEFT JOIN rooms r ON r.id=c.room_id LEFT JOIN locations l ON l.id=r.location_id WHERE c.status='online' ORDER BY location,c.name").all());
 if(m==="POST"&&p==="/api/guest/reservations"){
  if(!origin(req))return fail(res,403,"Invalid origin.");const b=await body(req);
  if(!text(b.code,32)||!text(b.guestName,80))return fail(res,400,"Enter your guest pass and name.");
  const start=Date.parse(b.startsAt),end=Date.parse(b.endsAt),now=Date.now();
  if(!Number.isFinite(start)||!Number.isFinite(end)||start<now-60000||end<=start||end-start>8*60*60*1000)return fail(res,400,"Choose a future time slot no longer than 8 hours.");
  if(start-now>30*24*60*60*1000)return fail(res,400,"Reservations can only be made up to 30 days ahead.");
  const codeHash=crypto.createHash("sha256").update(b.code.trim().toUpperCase()).digest("hex");
  const pass=db.prepare("SELECT * FROM guest_passes WHERE code_hash=? AND active=1").get(codeHash);
  if(!pass||Date.parse(pass.expires_at)<=now)return fail(res,403,"That guest pass is invalid, expired, or disabled.");
  if(pass.bookings_count>=pass.max_bookings)return fail(res,409,"This guest pass has reached its booking limit.");
  let computerId=b.computerId?id(b.computerId):null;
  if(computerId){const c=db.prepare("SELECT id,status FROM computers WHERE id=?").get(computerId);if(!c||c.status!=="online")return fail(res,409,"That computer is not available for guest booking.");}
  else{const available=db.prepare("SELECT c.id FROM computers c WHERE c.status='online' AND NOT EXISTS(SELECT 1 FROM reservations r WHERE r.computer_id=c.id AND r.status='confirmed' AND r.starts_at<? AND r.ends_at>?) ORDER BY c.name LIMIT 1").get(new Date(end).toISOString(),new Date(start).toISOString());if(!available)return fail(res,409,"No computers are available for that time.");computerId=available.id;}
  const starts=new Date(start).toISOString(),ends=new Date(end).toISOString();
  const guestUserConflict=pass.user_id?db.prepare("SELECT id FROM reservations WHERE user_id=? AND status='confirmed' AND starts_at<? AND ends_at>?").get(pass.user_id,ends,starts):null;if(guestUserConflict)return fail(res,409,"This guest already has a reservation during that time.");
  const conflict=db.prepare("SELECT id FROM reservations WHERE computer_id=? AND status='confirmed' AND starts_at<? AND ends_at>?").get(computerId,ends,starts);
  if(conflict)return fail(res,409,"That computer is already reserved during that time.");
  let userId=pass.user_id;if(!userId){const username="guest-"+crypto.randomUUID();const user=db.prepare("INSERT INTO users(username,display_name,notes) VALUES(?,?,?)").run(username,b.guestName.trim(),"Temporary guest account created from guest pass "+pass.id);userId=Number(user.lastInsertRowid);db.prepare("UPDATE guest_passes SET user_id=? WHERE id=?").run(userId,pass.id);}
  const booking=db.prepare("INSERT INTO reservations(user_id,computer_id,starts_at,ends_at,notes) VALUES(?,?,?,?,?)").run(userId,computerId,starts,ends,"Guest booking via pass "+pass.id);
  db.prepare("UPDATE guest_passes SET bookings_count=bookings_count+1 WHERE id=?").run(pass.id);
  return send(res,201,{ok:true,reservationId:Number(booking.lastInsertRowid),computer:db.prepare("SELECT name,location FROM computers WHERE id=?").get(computerId),startsAt:starts,endsAt:ends});
 }

 // Device enrollment consumes a one-time pairing code and returns a token exactly once.
 if(m==="POST"&&p==="/api/device/enroll"){
  if(!origin(req))return fail(res,403,"Invalid origin.");
  const b=await body(req);if(!text(b.code,64))return fail(res,400,"Enter the one-time pairing code.");
  const codeHash=crypto.createHash("sha256").update(b.code.trim().toUpperCase()).digest("hex");
  const pairing=db.prepare("SELECT * FROM device_pairing_codes WHERE code_hash=?").get(codeHash);
  if(!pairing||pairing.expires_at<Date.now())return fail(res,403,"Pairing code is invalid or expired.");
  const token=crypto.randomBytes(32).toString("hex"),tokenHash=crypto.createHash("sha256").update(token).digest("hex");
  const existing=db.prepare("SELECT id FROM workstation_devices WHERE computer_id=?").get(pairing.computer_id);
  let deviceId;
  if(existing){
   deviceId=existing.id;
   db.prepare("UPDATE workstation_devices SET token_hash=?,active=1,last_seen=NULL,created_at=CURRENT_TIMESTAMP WHERE id=?").run(tokenHash,deviceId);
   db.prepare("DELETE FROM device_user_sessions WHERE device_id=?").run(deviceId);
  }else{
   const insert=db.prepare("INSERT INTO workstation_devices(computer_id,token_hash) VALUES(?,?)").run(pairing.computer_id,tokenHash);
   deviceId=Number(insert.lastInsertRowid);
  }
  db.prepare("DELETE FROM device_pairing_codes WHERE code_hash=?").run(codeHash);
  const computer=db.prepare("SELECT name FROM computers WHERE id=?").get(pairing.computer_id);
  audit(null,"device.enroll","Workstation "+computer.name+" enrolled");
  return send(res,201,{deviceId,deviceToken:token,computerName:computer.name});
 }
 const device=getDevice(req);
 if(device&&!origin(req))return fail(res,403,"Invalid origin.");
 if(device&&m==="POST"&&p==="/api/device/heartbeat"){
  const now=new Date().toISOString();
  db.prepare("UPDATE workstation_devices SET last_seen=? WHERE id=?").run(now,device.id);
  db.prepare("UPDATE computers SET status=CASE WHEN status='maintenance' THEN status ELSE 'online' END,last_seen=? WHERE id=?").run(now,device.computer_id);
  const active=db.prepare("SELECT id,expires_at FROM computer_sessions WHERE computer_id=? AND status='active'").get(device.computer_id);
  if(active&&active.expires_at&&Date.parse(active.expires_at)<=Date.now())db.prepare("UPDATE computer_sessions SET status='ended',ended_at=? WHERE id=? AND status='active'").run(now,active.id);
  const computer=db.prepare("SELECT status FROM computers WHERE id=?").get(device.computer_id);
  return send(res,200,{status:computer.status,serverTime:now});
 }
 if(device&&m==="GET"&&p==="/api/device/session"){
  const now=new Date().toISOString();
  const active=db.prepare("SELECT s.id,s.user_id,u.username,u.display_name,s.started_at,s.expires_at,r.id reservation_id FROM computer_sessions s JOIN users u ON u.id=s.user_id LEFT JOIN reservations r ON r.user_id=s.user_id AND r.computer_id=s.computer_id AND r.status='confirmed' AND r.starts_at<=? AND r.ends_at>=? WHERE s.computer_id=? AND s.status='active'").get(now,now,device.computer_id);
  if(active&&active.expires_at&&Date.parse(active.expires_at)<=Date.now()){db.prepare("UPDATE computer_sessions SET status='ended',ended_at=? WHERE id=? AND status='active'").run(now,active.id);return send(res,200,{session:null,expired:true});}
  return send(res,200,{session:active||null});
 }
 if(device&&m==="POST"&&p==="/api/device/user/login"){
  const b=await body(req);if(!text(b.username,32)||typeof b.password!=="string")return fail(res,400,"Enter your ORBIT username and password.");
  const loginKey=device.id+":"+b.username.trim().toLowerCase(),attempt=deviceLoginFailures.get(loginKey);
  if(attempt&&attempt.until>Date.now()&&attempt.count>=5)return fail(res,429,"Too many sign-in attempts. Wait 15 minutes.");
  if(attempt&&attempt.until<=Date.now())deviceLoginFailures.delete(loginKey);
  const user=db.prepare("SELECT u.id,u.username,u.display_name,c.password_salt,c.password_hash,p.suspended FROM users u JOIN user_credentials c ON c.user_id=u.id LEFT JOIN user_policies p ON p.user_id=u.id WHERE u.username=?").get(b.username.trim());
  if(!user||!verify(b.password,user.password_salt,user.password_hash)){
   const previous=deviceLoginFailures.get(loginKey),next=previous&&previous.until>Date.now()?previous:{count:0,until:Date.now()+15*60*1000};
   next.count++;deviceLoginFailures.set(loginKey,next);
   return fail(res,401,"Incorrect username or password.");
  }
  deviceLoginFailures.delete(loginKey);
  if(user.suspended)return fail(res,403,"This account is suspended. Ask staff for help.");
  const sessionToken=crypto.randomBytes(32).toString("hex"),tokenHash=crypto.createHash("sha256").update(sessionToken).digest("hex"),expiresAt=Date.now()+TTL;
  db.prepare("DELETE FROM device_user_sessions WHERE expires_at<=?").run(Date.now());
  db.prepare("INSERT INTO device_user_sessions(token_hash,device_id,user_id,expires_at) VALUES(?,?,?,?)").run(tokenHash,device.id,user.id,expiresAt);
  return send(res,200,{user:{id:user.id,username:user.username,displayName:user.display_name},userToken:sessionToken,expiresAt:new Date(expiresAt).toISOString()});
 }
 if(device&&m==="GET"&&p==="/api/device/user/reservations"){
  const user=getDeviceUser(req,device);if(!user)return fail(res,401,"Sign in to your ORBIT account again.");
  const now=new Date().toISOString(),until=new Date(Date.now()+7*24*60*60*1000).toISOString();
  const rows=db.prepare("SELECT id,starts_at,ends_at,checked_in_at FROM reservations WHERE user_id=? AND computer_id=? AND status='confirmed' AND no_show_at IS NULL AND ends_at>? AND starts_at<? ORDER BY starts_at LIMIT 20").all(user.user_id,device.computer_id,now,until);
  return send(res,200,rows);
 }
 if(device&&m==="POST"&&p==="/api/device/session/start"){
  const b=await body(req),user=getDeviceUser(req,device),reservationId=id(b.reservationId);
  if(!user)return fail(res,401,"Sign in to your ORBIT account again.");
  if(user.suspended)return fail(res,403,"This account is suspended.");
  if(device.status==="maintenance")return fail(res,409,"This workstation is in maintenance.");
  if(!reservationId)return fail(res,400,"A valid reservation is required.");
  const now=Date.now(),reservation=db.prepare("SELECT * FROM reservations WHERE id=? AND user_id=? AND status='confirmed' AND computer_id=?").get(reservationId,user.user_id,device.computer_id);
  if(!reservation)return fail(res,403,"This reservation is not assigned to this workstation and account.");
  if(now<Date.parse(reservation.starts_at)-15*60*1000||now>=Date.parse(reservation.ends_at))return fail(res,409,"This reservation is not currently available for check-in.");
  if(db.prepare("SELECT id FROM computer_sessions WHERE computer_id=? AND status='active'").get(device.computer_id))return fail(res,409,"This workstation already has an active session.");
  if(db.prepare("SELECT id FROM computer_sessions WHERE user_id=? AND status='active'").get(user.user_id))return fail(res,409,"This account already has an active session.");
  const policy=db.prepare("SELECT max_session_minutes FROM user_policies WHERE user_id=?").get(user.user_id),limit=policy?policy.max_session_minutes:120;
  const expiresAt=new Date(Math.min(Date.parse(reservation.ends_at),now+limit*60000)).toISOString();
  const result=db.prepare("INSERT INTO computer_sessions(user_id,computer_id,expires_at) VALUES(?,?,?)").run(user.user_id,device.computer_id,expiresAt);
  if(!reservation.checked_in_at)db.prepare("UPDATE reservations SET checked_in_at=? WHERE id=? AND checked_in_at IS NULL").run(new Date(now).toISOString(),reservationId);
  return send(res,201,{sessionId:Number(result.lastInsertRowid),user:{id:user.user_id,username:user.username,displayName:user.display_name},startedAt:new Date(now).toISOString(),expiresAt});
 }
 if(device&&m==="POST"&&p==="/api/device/session/end"){
  const active=db.prepare("SELECT id FROM computer_sessions WHERE computer_id=? AND status='active'").get(device.computer_id);
  if(!active)return send(res,200,{ok:true,ended:false});
  const stamp=new Date().toISOString();db.prepare("UPDATE computer_sessions SET status='ended',ended_at=? WHERE id=? AND status='active'").run(stamp,active.id);
  return send(res,200,{ok:true,ended:true,endedAt:stamp});
 }
 const a=getAdmin(req);
 if(m==="GET"&&p==="/api/me")return a?send(res,200,{username:a.username,csrf:a.csrf}):fail(res,401,"Sign in required.");
 if(m==="POST"&&p==="/api/logout"){if(!a)return fail(res,401,"Sign in required.");if(!origin(req)||req.headers["x-orbit-csrf"]!==a.csrf)return fail(res,403,"Security check failed.");const t=cookie(req),h=crypto.createHash("sha256").update(t).digest("hex");db.prepare("DELETE FROM admin_sessions WHERE token_hash=?").run(h);return send(res,200,{ok:true},{"set-cookie":COOKIE+"=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"});}
 if(!a)return fail(res,401,"Sign in required.");if(!origin(req)||(m!=="GET"&&req.headers["x-orbit-csrf"]!==a.csrf))return fail(res,403,"Security check failed.");
 let pairingMatch=p.match(/^\/api\/computers\/(\d+)\/pairing-code$/);
 if(pairingMatch&&m==="POST"){
  const computerId=id(pairingMatch[1]);if(!computerId||!db.prepare("SELECT id FROM computers WHERE id=?").get(computerId))return fail(res,404,"Computer not found.");
  db.prepare("DELETE FROM device_pairing_codes WHERE computer_id=?").run(computerId);
  const code=crypto.randomBytes(16).toString("hex").toUpperCase(),hash=crypto.createHash("sha256").update(code).digest("hex");
  db.prepare("INSERT INTO device_pairing_codes(code_hash,computer_id,expires_at) VALUES(?,?,?)").run(hash,computerId,Date.now()+10*60*1000);
  audit(a.id,"device.pairing_code","Pairing code generated for computer "+computerId);
  return send(res,201,{code,expiresAt:new Date(Date.now()+10*60*1000).toISOString()});
 }
 let credentialsMatch=p.match(/^\/api\/users\/(\d+)\/credentials$/);
 if(credentialsMatch&&m==="POST"){
  const userId=id(credentialsMatch[1]),b=await body(req);if(!userId||!db.prepare("SELECT id FROM users WHERE id=?").get(userId))return fail(res,404,"User not found.");
  if(typeof b.password!=="string"||b.password.length<12||b.password.length>200)return fail(res,400,"User password must be 12 to 200 characters.");
  const password=hashPassword(b.password);
  db.prepare("INSERT INTO user_credentials(user_id,password_salt,password_hash,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET password_salt=excluded.password_salt,password_hash=excluded.password_hash,updated_at=CURRENT_TIMESTAMP").run(userId,password.salt,password.hash);
  db.prepare("DELETE FROM device_user_sessions WHERE user_id=?").run(userId);
  audit(a.id,"user.credentials_update","Credentials updated for user "+userId);
  return send(res,200,{ok:true});
 }
 let revokeMatch=p.match(/^\/api\/devices\/(\d+)\/revoke$/);
 if(revokeMatch&&m==="POST"){
  const deviceId=id(revokeMatch[1]);if(!deviceId)return fail(res,400,"Invalid device ID.");
  const deviceRow=db.prepare("SELECT computer_id FROM workstation_devices WHERE id=? AND active=1").get(deviceId);if(!deviceRow)return fail(res,404,"Active device not found.");
  db.prepare("UPDATE workstation_devices SET active=0 WHERE id=?").run(deviceId);
  db.prepare("DELETE FROM device_user_sessions WHERE device_id=?").run(deviceId);
  db.prepare("UPDATE computer_sessions SET status='ended',ended_at=CURRENT_TIMESTAMP WHERE computer_id=? AND status='active'").run(deviceRow.computer_id);
  db.prepare("UPDATE computers SET status='offline' WHERE id=?").run(deviceRow.computer_id);
  audit(a.id,"device.revoke","Device "+deviceId+" revoked");
  return send(res,200,{ok:true});
 }

 const reportMatch=p.match(/^\/api\/reports\/(reservations|sessions|activity)\.csv$/);
 if(reportMatch&&m==="GET"){
  const range=reportRange(u);if(!range)return fail(res,400,"Use a valid date range with from and to in YYYY-MM-DD format.");
  const [from,to]=range;
  if(reportMatch[1]==="reservations"){
   const rows=db.prepare("SELECT r.id reservation_id,u.username,u.display_name,COALESCE(c.name,'Unassigned') computer,r.starts_at,r.ends_at,r.status,r.checked_in_at,r.no_show_at,r.notes FROM reservations r JOIN users u ON u.id=r.user_id LEFT JOIN computers c ON c.id=r.computer_id WHERE datetime(r.starts_at)>=datetime(?) AND datetime(r.starts_at)<datetime(?) ORDER BY r.starts_at LIMIT 10000").all(from,to);
   return sendCsv(res,"orbit-reservations.csv",["reservation_id","username","display_name","computer","starts_at","ends_at","status","checked_in_at","no_show_at","notes"],rows);
  }
  if(reportMatch[1]==="sessions"){
   const rows=db.prepare("SELECT s.id session_id,u.username,u.display_name,c.name computer,s.started_at,s.ended_at,s.expires_at,s.status,CASE WHEN s.ended_at IS NULL THEN NULL ELSE ROUND((julianday(s.ended_at)-julianday(s.started_at))*1440,1) END duration_minutes FROM computer_sessions s JOIN users u ON u.id=s.user_id JOIN computers c ON c.id=s.computer_id WHERE datetime(s.started_at)>=datetime(?) AND datetime(s.started_at)<datetime(?) ORDER BY s.started_at LIMIT 10000").all(from,to);
   return sendCsv(res,"orbit-sessions.csv",["session_id","username","display_name","computer","started_at","ended_at","expires_at","status","duration_minutes"],rows);
  }
  const rows=db.prepare("SELECT l.id event_id,COALESCE(a.username,'System') administrator,l.action,l.details,l.created_at FROM audit_log l LEFT JOIN admins a ON a.id=l.admin_id WHERE datetime(l.created_at)>=datetime(?) AND datetime(l.created_at)<datetime(?) ORDER BY l.created_at LIMIT 10000").all(from,to);
  return sendCsv(res,"orbit-activity.csv",["event_id","administrator","action","details","created_at"],rows);
 }
 if(m==="GET"&&p==="/api/dashboard")return send(res,200,{computers:db.prepare("SELECT COUNT(*) n FROM computers").get().n,onlineComputers:db.prepare("SELECT COUNT(*) n FROM computers WHERE status='online'").get().n,users:db.prepare("SELECT COUNT(*) n FROM users").get().n,activeSessions:db.prepare("SELECT COUNT(*) n FROM computer_sessions WHERE status='active'").get().n,upcomingReservations:db.prepare("SELECT COUNT(*) n FROM reservations WHERE status='confirmed' AND starts_at>=?").get(new Date().toISOString()).n});
 if(p==="/api/locations"&&m==="GET")return send(res,200,db.prepare("SELECT l.*,COUNT(DISTINCT r.id) room_count,COUNT(DISTINCT c.id) computer_count FROM locations l LEFT JOIN rooms r ON r.location_id=l.id LEFT JOIN computers c ON c.room_id=r.id GROUP BY l.id ORDER BY l.name").all());
 if(p==="/api/locations"&&m==="POST"){const b=await body(req);if(!text(b.name,100))return fail(res,400,"Location name is required.");const opening=b.openingTime||null,closing=b.closingTime||null;if((opening&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(opening))||(closing&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(closing)))return fail(res,400,"Opening and closing times must use HH:MM.");try{const r=db.prepare("INSERT INTO locations(name,address,opening_time,closing_time) VALUES(?,?,?,?)").run(b.name.trim(),text(b.address,250)?b.address.trim():null,opening,closing);audit(a.id,"location.create",b.name);return send(res,201,{id:Number(r.lastInsertRowid)});}catch(e){if(String(e.message).includes("UNIQUE"))return fail(res,409,"A location with that name already exists.");throw e;}}
 let lx=p.match(/^\/api\/locations\/(\d+)$/);if(lx){const n=id(lx[1]);if(!n)return fail(res,400,"Invalid location ID.");if(m==="PATCH"){const b=await body(req),old=db.prepare("SELECT * FROM locations WHERE id=?").get(n);if(!old)return fail(res,404,"Location not found.");const name=b.name===undefined?old.name:b.name.trim(),opening=b.openingTime===undefined?old.opening_time:b.openingTime,closing=b.closingTime===undefined?old.closing_time:b.closingTime;if(!text(name,100)||(opening&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(opening))||(closing&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(closing)))return fail(res,400,"Invalid location details.");try{db.prepare("UPDATE locations SET name=?,address=?,opening_time=?,closing_time=? WHERE id=?").run(name,b.address===undefined?old.address:b.address,opening,closing,n);}catch(e){if(String(e.message).includes("UNIQUE"))return fail(res,409,"A location with that name already exists.");throw e;}audit(a.id,"location.update","Location "+n);return send(res,200,{ok:true});}if(m==="DELETE"){if(db.prepare("SELECT id FROM rooms WHERE location_id=?").get(n))return fail(res,409,"Move or delete this location's rooms first.");db.prepare("DELETE FROM locations WHERE id=?").run(n);audit(a.id,"location.delete","Location "+n);return send(res,200,{ok:true});}}
 if(p==="/api/rooms"&&m==="GET")return send(res,200,db.prepare("SELECT r.*,l.name location_name,COUNT(c.id) computer_count FROM rooms r JOIN locations l ON l.id=r.location_id LEFT JOIN computers c ON c.room_id=r.id GROUP BY r.id ORDER BY l.name,r.name").all());
 if(p==="/api/rooms"&&m==="POST"){const b=await body(req),lid=id(b.locationId);if(!lid||!text(b.name,100))return fail(res,400,"Choose a location and enter a room name.");if(!db.prepare("SELECT id FROM locations WHERE id=?").get(lid))return fail(res,400,"Location not found.");try{const r=db.prepare("INSERT INTO rooms(location_id,name,description) VALUES(?,?,?)").run(lid,b.name.trim(),text(b.description,250)?b.description.trim():null);audit(a.id,"room.create",b.name+" at location "+lid);return send(res,201,{id:Number(r.lastInsertRowid)});}catch(e){if(String(e.message).includes("UNIQUE"))return fail(res,409,"That room already exists at this location.");throw e;}}
 let rx=p.match(/^\/api\/rooms\/(\d+)$/);if(rx){const n=id(rx[1]);if(!n)return fail(res,400,"Invalid room ID.");if(m==="PATCH"){const b=await body(req),old=db.prepare("SELECT * FROM rooms WHERE id=?").get(n);if(!old)return fail(res,404,"Room not found.");const lid=b.locationId===undefined?old.location_id:id(b.locationId),name=b.name===undefined?old.name:b.name.trim();if(!lid||!text(name,100)||!db.prepare("SELECT id FROM locations WHERE id=?").get(lid))return fail(res,400,"Invalid room details.");try{db.prepare("UPDATE rooms SET location_id=?,name=?,description=? WHERE id=?").run(lid,name,b.description===undefined?old.description:b.description,n);}catch(e){if(String(e.message).includes("UNIQUE"))return fail(res,409,"That room already exists at this location.");throw e;}audit(a.id,"room.update","Room "+n);return send(res,200,{ok:true});}if(m==="DELETE"){if(db.prepare("SELECT id FROM computers WHERE room_id=?").get(n))return fail(res,409,"Move the computers out of this room first.");db.prepare("DELETE FROM rooms WHERE id=?").run(n);audit(a.id,"room.delete","Room "+n);return send(res,200,{ok:true});}}
 if(p==="/api/computers"&&m==="GET")return send(res,200,db.prepare("SELECT c.*,r.name room_name,l.name location_name,d.id device_id,d.active device_active,d.last_seen device_last_seen FROM computers c LEFT JOIN rooms r ON r.id=c.room_id LEFT JOIN locations l ON l.id=r.location_id LEFT JOIN workstation_devices d ON d.computer_id=c.id ORDER BY c.name").all());
 if(p==="/api/computers"&&m==="POST"){const b=await body(req);if(!text(b.name,80))return fail(res,400,"Computer name is required.");try{const r=db.prepare("INSERT INTO computers(name,hostname,location,status,room_id) VALUES(?,?,?,?,?)").run(b.name.trim(),text(b.hostname,255)?b.hostname.trim():null,text(b.location,120)?b.location.trim():null,["online","offline","maintenance"].includes(b.status)?b.status:"offline",b.roomId?id(b.roomId):null);audit(a.id,"computer.create",b.name);return send(res,201,{id:Number(r.lastInsertRowid)});}catch(e){if(String(e.message).includes("UNIQUE"))return fail(res,409,"Computer name already exists.");throw e;}}
 let x=p.match(/^\/api\/computers\/(\d+)$/);if(x){const n=id(x[1]);if(!n)return fail(res,400,"Invalid computer ID.");if(m==="PATCH"){const b=await body(req),old=db.prepare("SELECT * FROM computers WHERE id=?").get(n);if(!old)return fail(res,404,"Computer not found.");const name=b.name===undefined?old.name:b.name.trim(),status=b.status===undefined?old.status:b.status,roomId=b.roomId===undefined?old.room_id:(b.roomId?id(b.roomId):null);if(!text(name,80)||!["online","offline","maintenance"].includes(status)||(roomId&&!db.prepare("SELECT id FROM rooms WHERE id=?").get(roomId)))return fail(res,400,"Invalid computer details.");db.prepare("UPDATE computers SET name=?,hostname=?,location=?,status=?,room_id=? WHERE id=?").run(name,b.hostname===undefined?old.hostname:b.hostname,b.location===undefined?old.location:b.location,status,roomId,n);audit(a.id,"computer.update","Computer "+n);return send(res,200,{ok:true});}if(m==="DELETE"){if(db.prepare("SELECT id FROM computer_sessions WHERE computer_id=? AND status='active'").get(n))return fail(res,409,"End the active session first.");db.prepare("DELETE FROM computers WHERE id=?").run(n);audit(a.id,"computer.delete","Computer "+n);return send(res,200,{ok:true});}}
 if(p==="/api/users"&&m==="GET")return send(res,200,db.prepare("SELECT u.*,COALESCE(p.suspended,0) suspended,COALESCE(p.suspension_reason,'') suspension_reason,COALESCE(p.max_bookings_per_day,10) max_bookings_per_day,COALESCE(p.max_session_minutes,120) max_session_minutes FROM users u LEFT JOIN user_policies p ON p.user_id=u.id ORDER BY u.display_name").all());
 if(p==="/api/users"&&m==="POST"){const b=await body(req);if(!text(b.username,48)||!text(b.displayName,100))return fail(res,400,"Username and display name are required.");try{const r=db.prepare("INSERT INTO users(username,display_name,email,notes) VALUES(?,?,?,?)").run(b.username.trim(),b.displayName.trim(),text(b.email,160)?b.email.trim():null,text(b.notes,500)?b.notes.trim():null);db.prepare("INSERT INTO user_policies(user_id) VALUES(?)").run(Number(r.lastInsertRowid));audit(a.id,"user.create",b.username);return send(res,201,{id:Number(r.lastInsertRowid)});}catch(e){if(String(e.message).includes("UNIQUE"))return fail(res,409,"Username already exists.");throw e;}}
  let pol=p.match(/^\/api\/users\/(\d+)\/policy$/);if(pol&&m==="PATCH"){
 const n=id(pol[1]),b=await body(req);if(!n||!db.prepare("SELECT id FROM users WHERE id=?").get(n))return fail(res,404,"User not found.");
 const old=db.prepare("SELECT * FROM user_policies WHERE user_id=?").get(n)||{suspended:0,suspension_reason:null,max_bookings_per_day:10,max_session_minutes:120};
 const suspended=b.suspended===undefined?old.suspended:(b.suspended===true?1:b.suspended===false?0:null),daily=b.maxBookingsPerDay===undefined?old.max_bookings_per_day:Number(b.maxBookingsPerDay),minutes=b.maxSessionMinutes===undefined?old.max_session_minutes:Number(b.maxSessionMinutes);
 if(suspended===null||!Number.isInteger(daily)||daily<1||daily>50||!Number.isInteger(minutes)||minutes<1||minutes>480)return fail(res,400,"Suspension must be true/false, daily bookings 1–50, and session limit 1–480 minutes.");
 const reason=b.suspensionReason===undefined?old.suspension_reason:(text(b.suspensionReason,250)?b.suspensionReason.trim():null);
 db.prepare("INSERT INTO user_policies(user_id,suspended,suspension_reason,max_bookings_per_day,max_session_minutes,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET suspended=excluded.suspended,suspension_reason=excluded.suspension_reason,max_bookings_per_day=excluded.max_bookings_per_day,max_session_minutes=excluded.max_session_minutes,updated_at=CURRENT_TIMESTAMP").run(n,suspended,reason,daily,minutes);
 if(suspended){
  db.prepare("UPDATE computer_sessions SET status='ended',ended_at=CURRENT_TIMESTAMP WHERE user_id=? AND status='active'").run(n);
  db.prepare("DELETE FROM device_user_sessions WHERE user_id=?").run(n);
 }

 audit(a.id,"user.policy","Updated access policy for user "+n);return send(res,200,{ok:true});
 }
x=p.match(/^\/api\/users\/(\d+)$/);if(x){const n=id(x[1]);if(!n)return fail(res,400,"Invalid user ID.");if(m==="PATCH"){const b=await body(req),old=db.prepare("SELECT * FROM users WHERE id=?").get(n);if(!old)return fail(res,404,"User not found.");const un=b.username===undefined?old.username:b.username.trim(),dn=b.displayName===undefined?old.display_name:b.displayName.trim();if(!text(un,48)||!text(dn,100))return fail(res,400,"Invalid user details.");db.prepare("UPDATE users SET username=?,display_name=?,email=?,notes=? WHERE id=?").run(un,dn,b.email===undefined?old.email:b.email,b.notes===undefined?old.notes:b.notes,n);audit(a.id,"user.update","User "+n);return send(res,200,{ok:true});}if(m==="DELETE"){if(db.prepare("SELECT id FROM computer_sessions WHERE user_id=? AND status='active'").get(n))return fail(res,409,"User has an active session.");try{db.prepare("DELETE FROM users WHERE id=?").run(n);}catch{return fail(res,409,"User is referenced by reservation or session history.");}audit(a.id,"user.delete","User "+n);return send(res,200,{ok:true});}}
 if(p==="/api/queue"&&m==="GET")return send(res,200,db.prepare("SELECT q.*,u.username,u.display_name,c.name computer_name FROM reservation_queue q JOIN users u ON u.id=q.user_id LEFT JOIN computers c ON c.id=q.computer_id ORDER BY CASE q.status WHEN 'waiting' THEN 0 ELSE 1 END,q.created_at DESC LIMIT 500").all());
 if(p==="/api/queue"&&m==="POST"){
  const b=await body(req),uid=id(b.userId),cid=b.computerId?id(b.computerId):null,st=Date.parse(b.startsAt),en=Date.parse(b.endsAt);
  if(!uid||!Number.isFinite(st)||!Number.isFinite(en)||st<Date.now()-60000||en<=st||en-st>8*60*60*1000)return fail(res,400,"Choose a user and a valid future time slot no longer than 8 hours.");
  if(!db.prepare("SELECT id FROM users WHERE id=?").get(uid))return fail(res,400,"User not found.");
  if(cid&&!db.prepare("SELECT id FROM computers WHERE id=?").get(cid))return fail(res,400,"Computer not found.");
  const starts=new Date(st).toISOString(),ends=new Date(en).toISOString();
  if(db.prepare("SELECT id FROM reservations WHERE user_id=? AND status='confirmed' AND starts_at<? AND ends_at>?").get(uid,ends,starts))return fail(res,409,"This user already has a reservation during that time.");
  if(db.prepare("SELECT id FROM reservation_queue WHERE user_id=? AND status='waiting' AND starts_at<? AND ends_at>?").get(uid,ends,starts))return fail(res,409,"This user is already waiting for that time slot.");
  const r=db.prepare("INSERT INTO reservation_queue(user_id,computer_id,starts_at,ends_at,notes) VALUES(?,?,?,?,?)").run(uid,cid,starts,ends,text(b.notes,500)?b.notes.trim():null);
  audit(a.id,"reservation.queue_join","Waitlist entry "+r.lastInsertRowid);
  promoteQueue();
  const row=db.prepare("SELECT status,reservation_id FROM reservation_queue WHERE id=?").get(Number(r.lastInsertRowid));
  return send(res,201,{id:Number(r.lastInsertRowid),...row});
 }
 let qx=p.match(/^\/api\/queue\/(\d+)$/);if(qx&&m==="PATCH"){
  const n=id(qx[1]),b=await body(req);if(!n||b.status!=="cancelled")return fail(res,400,"Only cancellation is supported for waitlist entries.");
  const r=db.prepare("UPDATE reservation_queue SET status='cancelled' WHERE id=? AND status='waiting'").run(n);
  if(!r.changes)return fail(res,404,"Waiting queue entry not found.");
  audit(a.id,"reservation.queue_cancel","Waitlist entry "+n+" cancelled");return send(res,200,{ok:true});
 }
 if(p==="/api/reservations"&&m==="GET")return send(res,200,db.prepare("SELECT r.*,u.username,u.display_name,c.name computer_name FROM reservations r JOIN users u ON u.id=r.user_id LEFT JOIN computers c ON c.id=r.computer_id ORDER BY r.starts_at DESC LIMIT 500").all());
 if(p==="/api/reservations"&&m==="POST"){const b=await body(req),uid=id(b.userId),cid=b.computerId?id(b.computerId):null,st=Date.parse(b.startsAt),en=Date.parse(b.endsAt);if(!uid||!Number.isFinite(st)||!Number.isFinite(en)||en<=st)return fail(res,400,"Choose a user and valid start/end times.");const policy=db.prepare("SELECT * FROM user_policies WHERE user_id=?").get(uid);if(!db.prepare("SELECT id FROM users WHERE id=?").get(uid))return fail(res,400,"User not found.");if(policy&&policy.suspended)return fail(res,403,"This user account is suspended.");const dailyCount=db.prepare("SELECT COUNT(*) n FROM reservations WHERE user_id=? AND status<>'cancelled' AND date(created_at)=date('now')").get(uid).n;if(dailyCount>=(policy?policy.max_bookings_per_day:10))return fail(res,409,"This user has reached the daily booking limit.");if(cid&&!db.prepare("SELECT id FROM computers WHERE id=?").get(cid))return fail(res,400,"Computer not found.");const starts=new Date(st).toISOString(),ends=new Date(en).toISOString();const userConflict=db.prepare("SELECT id FROM reservations WHERE user_id=? AND status=? AND starts_at<? AND ends_at>?").get(uid,"confirmed",ends,starts);if(userConflict)return fail(res,409,"This user already has a reservation during that time.");if(cid){const computer=db.prepare("SELECT status FROM computers WHERE id=?").get(cid);if(computer.status==="maintenance")return fail(res,409,"That computer is in maintenance.");const computerConflict=db.prepare("SELECT id FROM reservations WHERE computer_id=? AND status=? AND starts_at<? AND ends_at>?").get(cid,"confirmed",ends,starts);if(computerConflict)return fail(res,409,"That computer is already reserved during that time.");}const r=db.prepare("INSERT INTO reservations(user_id,computer_id,starts_at,ends_at,notes) VALUES(?,?,?,?,?)").run(uid,cid,starts,ends,text(b.notes,500)?b.notes.trim():null);audit(a.id,"reservation.create","Reservation "+r.lastInsertRowid);return send(res,201,{id:Number(r.lastInsertRowid)});}
 x=p.match(/^\/api\/reservations\/(\d+)$/);if(x&&m==="PATCH"){const n=id(x[1]),b=await body(req);if(!n||!["confirmed","cancelled","completed"].includes(b.status))return fail(res,400,"Invalid reservation status.");const r=db.prepare("UPDATE reservations SET status=? WHERE id=?").run(b.status,n);if(!r.changes)return fail(res,404,"Reservation not found.");if(b.status==="cancelled")promoteQueue();audit(a.id,"reservation.update","Reservation "+n);return send(res,200,{ok:true});}

 x=p.match(/^\/api\/reservations\/(\d+)\/(check-in|no-show)$/);if(x&&m==="POST"){
  const n=id(x[1]),action=x[2];if(!n)return fail(res,400,"Invalid reservation ID.");
  const reservation=db.prepare("SELECT id,status,starts_at,ends_at,checked_in_at,no_show_at FROM reservations WHERE id=?").get(n);
  if(!reservation)return fail(res,404,"Reservation not found.");
  if(reservation.status!=="confirmed")return fail(res,409,"Only confirmed reservations can be updated.");
  const now=Date.now(),start=Date.parse(reservation.starts_at),end=Date.parse(reservation.ends_at);
  if(action==="check-in"){
   if(reservation.no_show_at)return fail(res,409,"This reservation is already marked as a no-show.");
   if(reservation.checked_in_at)return fail(res,409,"This reservation has already been checked in.");
   if(now<start-15*60*1000||now>=end)return fail(res,409,"Check-in opens 15 minutes before the reservation and closes at its end time.");
   const stamp=new Date(now).toISOString();
   db.prepare("UPDATE reservations SET checked_in_at=? WHERE id=? AND checked_in_at IS NULL AND no_show_at IS NULL").run(stamp,n);
   audit(a.id,"reservation.check_in","Reservation "+n+" checked in");
   return send(res,200,{ok:true,checkedInAt:stamp});
  }
  if(reservation.checked_in_at)return fail(res,409,"A checked-in reservation cannot be marked as a no-show.");
  if(reservation.no_show_at)return fail(res,409,"This reservation is already marked as a no-show.");
  if(now<end+15*60*1000)return fail(res,409,"A reservation can be marked as a no-show 15 minutes after its end time.");
  const stamp=new Date(now).toISOString();
  db.prepare("UPDATE reservations SET no_show_at=? WHERE id=? AND checked_in_at IS NULL AND no_show_at IS NULL").run(stamp,n);
  audit(a.id,"reservation.no_show","Reservation "+n+" marked as no-show");
  return send(res,200,{ok:true,noShowAt:stamp});
 }

 if(p==="/api/sessions"&&m==="GET")return send(res,200,db.prepare("SELECT s.*,u.username,u.display_name,c.name computer_name FROM computer_sessions s JOIN users u ON u.id=s.user_id JOIN computers c ON c.id=s.computer_id ORDER BY s.started_at DESC LIMIT 500").all());
 if(p==="/api/sessions"&&m==="POST"){const b=await body(req),uid=id(b.userId),cid=id(b.computerId);if(!uid||!cid)return fail(res,400,"Choose a user and computer.");if(!db.prepare("SELECT id FROM users WHERE id=?").get(uid)||!db.prepare("SELECT id FROM computers WHERE id=?").get(cid))return fail(res,400,"User or computer not found.");const policy=db.prepare("SELECT * FROM user_policies WHERE user_id=?").get(uid);if(policy&&policy.suspended)return fail(res,403,"This user account is suspended.");const dailySessions=db.prepare("SELECT COUNT(*) n FROM computer_sessions WHERE user_id=? AND date(started_at)=date('now')").get(uid).n;if(dailySessions>=10)return fail(res,409,"This user has reached the daily session-start limit.");const computer=db.prepare("SELECT status FROM computers WHERE id=?").get(cid);if(computer.status==="maintenance")return fail(res,409,"Computer is in maintenance.");if(db.prepare("SELECT id FROM computer_sessions WHERE computer_id=? AND status=?").get(cid,"active"))return fail(res,409,"Computer already has an active session.");if(db.prepare("SELECT id FROM computer_sessions WHERE user_id=? AND status=?").get(uid,"active"))return fail(res,409,"User already has an active session.");const limit=(policy?policy.max_session_minutes:120),expiresAt=new Date(Date.now()+limit*60000).toISOString();const r=db.prepare("INSERT INTO computer_sessions(user_id,computer_id,expires_at) VALUES(?,?,?)").run(uid,cid,expiresAt);db.prepare("UPDATE computers SET status='online',last_seen=CURRENT_TIMESTAMP WHERE id=?").run(cid);audit(a.id,"session.start","Session "+r.lastInsertRowid);return send(res,201,{id:Number(r.lastInsertRowid)});}
 x=p.match(/^\/api\/sessions\/(\d+)\/end$/);if(x&&m==="POST"){const n=id(x[1]);if(!n)return fail(res,400,"Invalid session ID.");const s=db.prepare("SELECT id FROM computer_sessions WHERE id=? AND status='active'").get(n);if(!s)return fail(res,404,"Active session not found.");db.prepare("UPDATE computer_sessions SET status='ended',ended_at=CURRENT_TIMESTAMP WHERE id=?").run(n);audit(a.id,"session.end","Session "+n);return send(res,200,{ok:true});}

 if(p==="/api/guest-passes"&&m==="GET")return send(res,200,db.prepare("SELECT id,guest_name,expires_at,max_bookings,bookings_count,active,created_at FROM guest_passes ORDER BY id DESC LIMIT 200").all());
 if(p==="/api/guest-passes"&&m==="POST"){
  const b=await body(req),hours=Number(b.expiresInHours||24),limit=Number(b.maxBookings||1),guestName=text(b.guestName,80)?b.guestName.trim():"Guest";
  if(!Number.isInteger(hours)||hours<1||hours>168||!Number.isInteger(limit)||limit<1||limit>10)return fail(res,400,"Pass expiry must be 1–168 hours and booking limit 1–10.");
  const code=crypto.randomBytes(16).toString("hex").toUpperCase(),hash=crypto.createHash("sha256").update(code).digest("hex"),expires=new Date(Date.now()+hours*60*60*1000).toISOString();
  const r=db.prepare("INSERT INTO guest_passes(code_hash,guest_name,expires_at,max_bookings) VALUES(?,?,?,?)").run(hash,guestName,expires,limit);
  audit(a.id,"guest_pass.create","Guest pass "+r.lastInsertRowid+" created");return send(res,201,{id:Number(r.lastInsertRowid),code,guestName,expiresAt:expires,maxBookings:limit});
 }
 let gp=p.match(/^\/api\/guest-passes\/(\d+)$/);if(gp&&m==="PATCH"){const n=id(gp[1]),b=await body(req);if(!n||typeof b.active!=="boolean")return fail(res,400,"Invalid guest pass update.");const r=db.prepare("UPDATE guest_passes SET active=? WHERE id=?").run(b.active?1:0,n);if(!r.changes)return fail(res,404,"Guest pass not found.");audit(a.id,"guest_pass.update","Guest pass "+n+" "+(b.active?"enabled":"disabled"));return send(res,200,{ok:true});}

 if(p==="/api/audit"&&m==="GET")return send(res,200,db.prepare("SELECT l.*,a.username FROM audit_log l LEFT JOIN admins a ON a.id=l.admin_id ORDER BY l.id DESC LIMIT 100").all());
 return fail(res,404,"Endpoint not found.");
}
const handler=async(req,res)=>{try{await route(req,res);}catch(e){console.error(e);if(!res.headersSent)fail(res,500,"The server could not complete that request.");else res.destroy();}};
const tlsOptions=hasPfx?{pfx:fs.readFileSync(TLS_PFX),passphrase:TLS_PFX_PASSWORD}:hasPem?{key:fs.readFileSync(TLS_KEY),cert:fs.readFileSync(TLS_CERT)}:null;
const server=tlsOptions?https.createServer(tlsOptions,handler):http.createServer(handler);
server.listen(PORT,HOST,()=>{const scheme=tlsOptions?"https":"http";console.log("\nORBIT Server is running\nDashboard: "+scheme+"://"+HOST+":"+PORT+"/\nHealth:    "+scheme+"://"+HOST+":"+PORT+"/health\nDatabase:  "+databasePath+"\nCreate your administrator from this computer on first launch.\nKeep this window open while ORBIT is running.\n");});
function shutdown(signal){console.log("Received "+signal+"; shutting down.");server.close(()=>{db.close();process.exit(0);});setTimeout(()=>process.exit(1),5000).unref();}
process.on("SIGINT",()=>shutdown("SIGINT"));process.on("SIGTERM",()=>shutdown("SIGTERM"));
