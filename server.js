const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { readUsers, writeUsers, readWorkItems, writeWorkItems } = require('./scripts/xlsx-store');

const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const MEDIA = path.join(ROOT, 'uploads');
for (const dir of [DATA, MEDIA]) fs.mkdirSync(dir, { recursive: true });
const CATEGORY_FILE = path.join(DATA, 'categories.json');
const HIDDEN_CATEGORY_FILE = path.join(DATA, 'hidden-categories.json');
const PROJECT_FILE = path.join(DATA, 'projects.json');
const LOCATION_FILE = path.join(DATA, 'locations.json');
const STATUS_FILE = path.join(DATA, 'statuses.json');
const USERS_FILE = path.join(ROOT, 'users.xlsx');
const WORKBOOK_FILE = path.join(ROOT, 'Form.xlsx');
// JSON metadata is capped; image/video bytes stream straight to disk separately.
const MAX_BODY = 2 * 1024 * 1024;
const sessions = new Map();

const defaultCategories = ['Road marking', 'Signage', 'Traffic signal', 'Road safety', 'Maintenance', 'Installation'];
const defaultProjects = ['General'];
const defaultLocations = [];
const defaultStatuses = ['Completed','In progress','Ongoing','Postponed','Paused','Paused due to no materials','Stopped'];
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function writeJson(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2)); }
function currentCategories() { const saved=readJson(CATEGORY_FILE,defaultCategories), fromWorkbook=readWorkItems(WORKBOOK_FILE).map(x=>x.category).filter(Boolean), hidden=new Set(readJson(HIDDEN_CATEGORY_FILE,[])); return [...new Set([...saved,...fromWorkbook])].filter(name=>!hidden.has(name)); }
function currentProjects() { const saved=readJson(PROJECT_FILE,defaultProjects), fromWorkbook=readWorkItems(WORKBOOK_FILE).map(x=>x.project).filter(Boolean); return [...new Set([...defaultProjects,...saved,...fromWorkbook])]; }
function currentLocations() { const saved=readJson(LOCATION_FILE,defaultLocations), fromWorkbook=readWorkItems(WORKBOOK_FILE).map(x=>x.location).filter(Boolean); return [...new Set([...saved,...fromWorkbook])]; }
function currentStatuses() { const saved=readJson(STATUS_FILE,defaultStatuses), fromWorkbook=readWorkItems(WORKBOOK_FILE).map(x=>x.status).filter(Boolean); return [...new Set([...defaultStatuses,...saved,...fromWorkbook])]; }
function publicUser(user) { const { password, ...safe } = user; return safe; }
function dropUserSessions(username) { for(const [token,user] of sessions)if(user.username.toLowerCase()===username.toLowerCase())sessions.delete(token); }
function send(res, status, body, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers }); res.end(JSON.stringify(body)); }
function readBody(req) { return new Promise((resolve, reject) => { const chunks=[];let length=0,tooLarge=false;req.on('data',chunk=>{if(tooLarge)return;length+=chunk.length;if(length>MAX_BODY){tooLarge=true;const error=new Error('Request metadata is too large.');error.statusCode=413;reject(error);return}chunks.push(chunk)});req.on('end',()=>{if(tooLarge)return;try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}'))}catch{const error=new Error('Invalid request body.');error.statusCode=400;reject(error)}});req.on('error',error=>{if(!tooLarge)reject(error)})}); }
function userFor(req) { const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('ttg_session='))?.split('=')[1]; return token ? sessions.get(token) : null; }
function safeWork(item, user) { const { id, date, createdAt, project, category, location, latitude, longitude, status, progress, description, media, uploadedBy, uploadedName } = item; return user ? { id, date, createdAt, project, category, location, latitude, longitude, status, progress, description, media, uploadedBy, uploadedName } : { id, date, createdAt, project, category, location, latitude, longitude, status, progress, description, media }; }
function staticFile(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const pages = new Map([
    ['/', path.join(ROOT, 'index.html')], ['/index.html', path.join(ROOT, 'index.html')], ['/form.html', path.join(ROOT, 'form.html')], ['/users.html', path.join(ROOT, 'users.html')], ['/categories.html', path.join(ROOT, 'categories.html')], ['/projects.html', path.join(ROOT, 'projects.html')], ['/locations.html', path.join(ROOT, 'locations.html')],
    ['/style/styles.css', path.join(ROOT, 'style', 'styles.css')], ['/style/site.css', path.join(ROOT, 'style', 'site.css')], ['/style/admin.css', path.join(ROOT, 'style', 'admin.css')], ['/style/static.css', path.join(ROOT, 'style', 'static.css')], ['/scripts/app.js', path.join(ROOT, 'scripts', 'app.js')], ['/scripts/admin.js', path.join(ROOT, 'scripts', 'admin.js')], ['/scripts/users.js', path.join(ROOT, 'scripts', 'users.js')], ['/scripts/taxonomy.js', path.join(ROOT, 'scripts', 'taxonomy.js')], ['/scripts/manage-menu.js', path.join(ROOT, 'scripts', 'manage-menu.js')], ['/assets/brand.png', path.join(ROOT, 'assets', 'brand.png')],
  ]);
  const file = pathname.startsWith('/uploads/') ? path.join(MEDIA, path.basename(pathname)) : pages.get(pathname);
  if (!file) return send(res, 404, { error: 'Not found' });
  const ext = path.extname(file).toLowerCase();
  const types = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif', '.avif':'image/avif', '.bmp':'image/bmp', '.tif':'image/tiff', '.tiff':'image/tiff', '.heic':'image/heic', '.heif':'image/heif', '.mp4':'video/mp4', '.mov':'video/quicktime', '.webm':'video/webm', '.avi':'video/x-msvideo', '.mkv':'video/x-matroska', '.mpeg':'video/mpeg', '.ogv':'video/ogg', '.pdf':'application/pdf' };
  const cacheControl=['.html','.css','.js'].includes(ext)?'no-store':'public, max-age=86400';
  fs.stat(file,(err,stat)=>{
    if(err||!stat.isFile())return send(res,404,{error:'Not found'});
    const headers={'Content-Type':types[ext]||'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':cacheControl,'Content-Length':stat.size};
    if(['.mp4','.mov','.webm','.avi','.mkv','.mpeg','.ogv'].includes(ext))headers['Accept-Ranges']='bytes';
    const range=req.headers.range;
    if(range&&headers['Accept-Ranges']){
      const match=range.match(/^bytes=(\d*)-(\d*)$/);
      if(!match||(!match[1]&&!match[2]))return res.writeHead(416,{'Content-Range':`bytes */${stat.size}`,'Accept-Ranges':'bytes'}).end();
      let start,end;if(match[1]){start=Number(match[1]);end=match[2]?Number(match[2]):stat.size-1}else{const suffix=Number(match[2]);start=Math.max(0,stat.size-suffix);end=stat.size-1}
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=stat.size||end<start)return res.writeHead(416,{'Content-Range':`bytes */${stat.size}`,'Accept-Ranges':'bytes'}).end();
      end=Math.min(end,stat.size-1);headers['Content-Length']=end-start+1;headers['Content-Range']=`bytes ${start}-${end}/${stat.size}`;res.writeHead(206,headers);return fs.createReadStream(file,{start,end}).pipe(res);
    }
    res.writeHead(200,headers);if(req.method==='HEAD')return res.end();fs.createReadStream(file).pipe(res);
  });
}
const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const origin=req.headers.origin;
    if(pathname.startsWith('/api/')&&origin&&/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)){
      res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Access-Control-Allow-Credentials','true');res.setHeader('Vary','Origin');
      if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,X-File-Name','Access-Control-Max-Age':'600'});return res.end()}
    }
    if (pathname.startsWith('/api/')) {
      if (req.method === 'GET' && pathname === '/api/bootstrap') {
        const currentUser = userFor(req);
        return send(res, 200, { user: currentUser, categories: currentCategories(), projects: currentProjects(), locations: currentLocations(), statuses: currentStatuses(), items: readWorkItems(WORKBOOK_FILE).map(item => safeWork(item, currentUser)) });
      }
      if (req.method === 'POST' && pathname === '/api/login') {
        const { username, password } = await readBody(req);
        let users; try { users=readUsers(USERS_FILE); } catch (error) { return send(res, 500, { error: `Cannot read users.xlsx: ${error.message}` }); }
        const found = users.find(u => u.username.toLowerCase() === String(username||'').trim().toLowerCase() && u.password === String(password||''));
        if (!found) return send(res, 401, { error: 'Username or password did not match.' });
        const token = crypto.randomBytes(32).toString('hex');
        const user = { username: found.username, name: found.name, level: found.level, role: found.role };
        sessions.set(token, user);
        return send(res, 200, { user }, { 'Set-Cookie': `ttg_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800` });
      }
      if (req.method === 'POST' && pathname === '/api/logout') {
        const current = userFor(req); if (current) { const token=(req.headers.cookie||'').split('ttg_session=')[1]?.split(';')[0]; sessions.delete(token); }
        res.writeHead(200, { 'Set-Cookie':'ttg_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0', 'Content-Type':'application/json' }); return res.end('{"ok":true}');
      }
      const user = userFor(req);
      const isAdmin = user?.role === 'admin';
      const canManage = ['admin','supervisor'].includes(user?.role);
      if(pathname==='/api/users'&&req.method==='GET'){
        if(!isAdmin)return send(res,403,{error:'Level 1 administrator access required.'});
        return send(res,200,{users:readUsers(USERS_FILE).map(publicUser)});
      }
      if(pathname==='/api/users'&&req.method==='POST'){
        if(!isAdmin)return send(res,403,{error:'Level 1 administrator access required.'});
        const body=await readBody(req),username=String(body.username||'').trim(),password=String(body.password||''),firstName=String(body.firstName||'').trim(),lastName=String(body.lastName||'').trim(),email=String(body.email||'').trim(),level=Number(body.level);
        if(!/^[a-zA-Z0-9._-]{2,32}$/.test(username))return send(res,400,{error:'Username must be 2–32 letters, numbers, dots, underscores, or hyphens.'});
        if(password.length<6)return send(res,400,{error:'Password must be at least 6 characters.'});
        if(!firstName||!lastName)return send(res,400,{error:'Enter the user’s first and last name.'});
        if(![1,2,3].includes(level))return send(res,400,{error:'Choose Level 1, 2, or 3.'});
        const users=readUsers(USERS_FILE);if(users.some(existing=>existing.username.toLowerCase()===username.toLowerCase()))return send(res,409,{error:'That username already exists.'});
        const created={username,password,firstName,lastName,email,level,name:firstName+' '+lastName,role:level===1?'admin':level===2?'supervisor':'viewer'};users.push(created);writeUsers(USERS_FILE,users);return send(res,201,{user:publicUser(created),users:users.map(publicUser)});
      }
      const userRoute=pathname.match(/^\/api\/users\/([^/]+)$/);
      if(userRoute&&['PATCH','DELETE'].includes(req.method)){
        if(!isAdmin)return send(res,403,{error:'Level 1 administrator access required.'});
        const oldUsername=decodeURIComponent(userRoute[1]),users=readUsers(USERS_FILE),index=users.findIndex(existing=>existing.username.toLowerCase()===oldUsername.toLowerCase());if(index<0)return send(res,404,{error:'User not found.'});
        if(req.method==='DELETE'){
          if(users[index].username.toLowerCase()===user.username.toLowerCase())return send(res,409,{error:'You cannot delete the account you are currently using.'});
          if(users[index].level===1&&users.filter(existing=>existing.level===1).length<=1)return send(res,409,{error:'Keep at least one Level 1 administrator account.'});
          users.splice(index,1);writeUsers(USERS_FILE,users);dropUserSessions(oldUsername);return send(res,200,{users:users.map(publicUser)});
        }
        const body=await readBody(req),next={...users[index]};
        if(body.username!==undefined)next.username=String(body.username).trim();if(body.password)next.password=String(body.password);if(body.firstName!==undefined)next.firstName=String(body.firstName).trim();if(body.lastName!==undefined)next.lastName=String(body.lastName).trim();if(body.email!==undefined)next.email=String(body.email).trim();if(body.level!==undefined)next.level=Number(body.level);
        if(!/^[a-zA-Z0-9._-]{2,32}$/.test(next.username))return send(res,400,{error:'Username must be 2–32 letters, numbers, dots, underscores, or hyphens.'});if(next.password.length<6)return send(res,400,{error:'Password must be at least 6 characters.'});if(!next.firstName||!next.lastName)return send(res,400,{error:'Enter the user’s first and last name.'});if(![1,2,3].includes(next.level))return send(res,400,{error:'Choose Level 1, 2, or 3.'});if(users.some((existing,i)=>i!==index&&existing.username.toLowerCase()===next.username.toLowerCase()))return send(res,409,{error:'That username already exists.'});
        if(users[index].level===1&&next.level!==1&&users.filter(existing=>existing.level===1).length<=1)return send(res,409,{error:'Keep at least one Level 1 administrator account.'});
        next.name=next.firstName+' '+next.lastName;next.role=next.level===1?'admin':next.level===2?'supervisor':'viewer';const previousUsername=users[index].username;users[index]=next;writeUsers(USERS_FILE,users);dropUserSessions(previousUsername);return send(res,200,{user:publicUser(next),users:users.map(publicUser),selfUpdated:previousUsername.toLowerCase()===user.username.toLowerCase()});
      }
      if (pathname === '/api/media' && req.method === 'POST') {
        if (!user) { req.resume(); return send(res,403,{error:'Sign in to upload work media.'}); }
        const type=String(req.headers['content-type']||'').split(';')[0].toLowerCase();
        const ext=({ 'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','image/gif':'.gif','image/avif':'.avif','image/bmp':'.bmp','image/tiff':'.tif','image/heic':'.heic','image/heif':'.heif','video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov','video/x-msvideo':'.avi','video/x-matroska':'.mkv','video/mpeg':'.mpeg','video/ogg':'.ogv' })[type];
        if (!ext) { req.resume(); return send(res,415,{error:'This image or video format is not supported.'}); }
        let name='field-upload'+ext;try{name=path.basename(decodeURIComponent(String(req.headers['x-file-name']||name))).slice(0,120)||name}catch{}
        const filename=crypto.randomUUID()+ext,filePath=path.join(MEDIA,filename);
        try { await pipeline(req,fs.createWriteStream(filePath,{flags:'wx'})); }
        catch(error) { try{fs.unlinkSync(filePath)}catch{} throw error; }
        const stat=fs.statSync(filePath);if(!stat.size){try{fs.unlinkSync(filePath)}catch{}return send(res,400,{error:'The selected file is empty.'})}
        return send(res,201,{media:{name,type,url:`/uploads/${filename}`},bytes:stat.size});
      }
      const mediaRoute=pathname.match(/^\/api\/media\/([^/]+)$/);
      if (mediaRoute && req.method === 'DELETE') {
        if (!canManage) return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const filename=path.basename(decodeURIComponent(mediaRoute[1]));if(filename!==mediaRoute[1]||!/[a-f0-9-]+\.[a-z0-9]+$/i.test(filename))return send(res,400,{error:'Invalid upload reference.'});
        try{fs.unlinkSync(path.join(MEDIA,filename))}catch(error){if(error.code!=='ENOENT')throw error}return send(res,200,{ok:true});
      }
      if (req.method === 'POST' && pathname === '/api/categories') {
        if (!canManage) return send(res, 403, { error:'Level 1 or Level 2 access required.' });
        const { category } = await readBody(req); const clean=String(category||'').trim().slice(0,60);
        if (!clean) return send(res, 400, { error:'Enter a category name.' });
        const hidden=readJson(HIDDEN_CATEGORY_FILE,[]).filter(name=>name.toLowerCase()!==clean.toLowerCase());writeJson(HIDDEN_CATEGORY_FILE,hidden);const categories=currentCategories(); if (!categories.includes(clean)) categories.push(clean); writeJson(CATEGORY_FILE,categories); return send(res,200,{categories});
      }
      const categoryRoute=pathname.match(/^\/api\/categories\/([^/]+)$/);
      if(categoryRoute&&['PATCH','DELETE'].includes(req.method)){
        if(!canManage)return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const oldName=decodeURIComponent(categoryRoute[1]),categories=currentCategories();if(!categories.includes(oldName))return send(res,404,{error:'Category not found.'});
          const saved=readJson(CATEGORY_FILE,defaultCategories);
        if(req.method==='PATCH'){
          const body=await readBody(req),newName=String(body.category||'').trim().slice(0,60);if(!newName)return send(res,400,{error:'Enter a category name.'});
          if(newName!==oldName&&categories.includes(newName))return send(res,409,{error:'That category already exists.'});
          const items=readWorkItems(WORKBOOK_FILE),used=items.filter(item=>item.category===oldName);for(const item of used)item.category=newName;if(used.length)writeWorkItems(WORKBOOK_FILE,items);
          writeJson(CATEGORY_FILE,[...new Set(saved.map(name=>name===oldName?newName:name))]);const hidden=readJson(HIDDEN_CATEGORY_FILE,[]).filter(name=>name!==newName);if(!hidden.includes(oldName))hidden.push(oldName);writeJson(HIDDEN_CATEGORY_FILE,hidden);return send(res,200,{categories:currentCategories()});
        }
        writeJson(CATEGORY_FILE,saved.filter(name=>name!==oldName));const hidden=readJson(HIDDEN_CATEGORY_FILE,[]);if(!hidden.includes(oldName))hidden.push(oldName);writeJson(HIDDEN_CATEGORY_FILE,hidden);return send(res,200,{categories:currentCategories(),message:'Task type removed from new upload choices. Existing work records keep their saved task type.'});
      }
      if(req.method==='POST'&&pathname==='/api/projects'){
        if(!canManage)return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const body=await readBody(req),name=String(body.project||'').trim().slice(0,80);if(!name)return send(res,400,{error:'Enter a project name.'});const projects=currentProjects();if(!projects.includes(name))projects.push(name);writeJson(PROJECT_FILE,projects);return send(res,200,{projects});
      }
      const projectRoute=pathname.match(/^\/api\/projects\/([^/]+)$/);
      if(projectRoute&&['PATCH','DELETE'].includes(req.method)){
        if(!canManage)return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const oldName=decodeURIComponent(projectRoute[1]),projects=currentProjects();if(!projects.includes(oldName))return send(res,404,{error:'Project not found.'});const saved=readJson(PROJECT_FILE,defaultProjects);if(oldName==='General')return send(res,409,{error:'General is the default project and cannot be renamed or deleted.'});
        if(req.method==='PATCH'){const body=await readBody(req),newName=String(body.project||'').trim().slice(0,80);if(!newName)return send(res,400,{error:'Enter a project name.'});if(newName!==oldName&&projects.includes(newName))return send(res,409,{error:'That project already exists.'});const items=readWorkItems(WORKBOOK_FILE),used=items.filter(item=>item.project===oldName);for(const item of used)item.project=newName;if(used.length)writeWorkItems(WORKBOOK_FILE,items);writeJson(PROJECT_FILE,[...new Set(saved.map(name=>name===oldName?newName:name))]);return send(res,200,{projects:currentProjects()})}
        const used=readWorkItems(WORKBOOK_FILE).filter(item=>item.project===oldName).length;if(used)return send(res,409,{error:`This project is used by ${used} work record${used===1?'':'s'}. Reassign those records before deleting it.`});writeJson(PROJECT_FILE,saved.filter(name=>name!==oldName));return send(res,200,{projects:currentProjects()});
      }
      if(req.method==='POST'&&pathname==='/api/locations'){
        if(!canManage)return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const body=await readBody(req),name=String(body.location||'').trim().slice(0,120);if(!name)return send(res,400,{error:'Enter a location name.'});const locations=currentLocations();if(!locations.includes(name))locations.push(name);writeJson(LOCATION_FILE,locations);return send(res,200,{locations});
      }
      if(req.method==='POST'&&pathname==='/api/statuses'){
        if(!canManage)return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const body=await readBody(req),name=String(body.status||'').trim().slice(0,60);if(!name)return send(res,400,{error:'Enter a status name.'});const statuses=currentStatuses();if(!statuses.some(status=>status.toLowerCase()===name.toLowerCase()))statuses.push(name);writeJson(STATUS_FILE,statuses);return send(res,200,{statuses});
      }
      const locationRoute=pathname.match(/^\/api\/locations\/([^/]+)$/);
      if(locationRoute&&['PATCH','DELETE'].includes(req.method)){
        if(!canManage)return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const oldName=decodeURIComponent(locationRoute[1]),locations=currentLocations();if(!locations.includes(oldName))return send(res,404,{error:'Location not found.'});const saved=readJson(LOCATION_FILE,defaultLocations);
        if(req.method==='PATCH'){const body=await readBody(req),newName=String(body.location||'').trim().slice(0,120);if(!newName)return send(res,400,{error:'Enter a location name.'});if(newName!==oldName&&locations.includes(newName))return send(res,409,{error:'That location already exists.'});const items=readWorkItems(WORKBOOK_FILE),used=items.filter(item=>item.location===oldName);for(const item of used)item.location=newName;if(used.length)writeWorkItems(WORKBOOK_FILE,items);writeJson(LOCATION_FILE,[...new Set(saved.map(name=>name===oldName?newName:name))]);return send(res,200,{locations:currentLocations()})}
        const used=readWorkItems(WORKBOOK_FILE).filter(item=>item.location===oldName).length;if(used)return send(res,409,{error:`This location is used by ${used} work record${used===1?'':'s'}. Reassign those records before deleting it.`});writeJson(LOCATION_FILE,saved.filter(name=>name!==oldName));return send(res,200,{locations:currentLocations()});
      }
      if (req.method === 'POST' && pathname === '/api/items') {
        if (!user) return send(res,403,{error:'Sign in to publish a work update.'});
        const body=await readBody(req); const accepted=['image/jpeg','image/png','image/webp','image/gif','image/avif','image/bmp','image/tiff','image/heic','image/heif','video/mp4','video/webm','video/quicktime','video/x-msvideo','video/x-matroska','video/mpeg','video/ogg'];
        if (!body.date || !body.category || !body.status || !Array.isArray(body.media) || !body.media.length) return send(res,400,{error:'Date, category, status, and at least one image or video are required.'});
        if(!currentStatuses().includes(String(body.status)))return send(res,400,{error:'Choose a valid work status.'});

        const project=String(body.project||'General').trim(),location=String(body.location||'').trim(),latitude=String(body.latitude||'').trim(),longitude=String(body.longitude||'').trim();if(!currentCategories().includes(String(body.category)))return send(res,400,{error:'Choose a valid task type.'});if(!currentProjects().includes(project))return send(res,400,{error:'Choose a valid project.'});if(location&&!currentLocations().includes(location))return send(res,400,{error:'Choose a saved location or add it first.'});if(Boolean(latitude)!==Boolean(longitude))return send(res,400,{error:'Enter both latitude and longitude, or leave both blank.'});if(latitude||longitude){const lat=Number(latitude),lon=Number(longitude);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat < -90||lat > 90||lon < -180||lon > 180)return send(res,400,{error:'Enter valid latitude and longitude coordinates.'})}
        const media=[];
        for(const file of body.media){if(!accepted.includes(file.type)||typeof file.url!=='string'||!file.url.startsWith('/uploads/'))return send(res,400,{error:'Upload the selected media files again, then publish the update.'});const filename=path.basename(file.url);if(file.url!==`/uploads/${filename}`||!fs.existsSync(path.join(MEDIA,filename)))return send(res,400,{error:'One uploaded media file is missing. Select it again and retry.'});media.push({name:String(file.name||filename).slice(0,120),type:file.type,url:file.url})}
        const items=readWorkItems(WORKBOOK_FILE); const item={id:crypto.randomUUID(),date:body.date,createdAt:new Date().toISOString(),project:project.slice(0,80),category:String(body.category).slice(0,60),location,latitude,longitude,status:String(body.status),progress:Math.max(0,Math.min(100,Number(body.progress)||0)),description:String(body.description||'').slice(0,1200),media,uploadedBy:user.username,uploadedName:user.name};
        items.unshift(item); writeWorkItems(WORKBOOK_FILE,items); return send(res,201,{item:safeWork(item,user)});
      }
      const itemRoute=pathname.match(/^\/api\/items\/([\w-]+)$/);
      if (itemRoute && req.method === 'PATCH') {
        if (!canManage) return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const body=await readBody(req); const items=readWorkItems(WORKBOOK_FILE); const item=items.find(x=>x.id===itemRoute[1]); if(!item) return send(res,404,{error:'Work item not found.'});
        if(body.status!==undefined&&!currentStatuses().includes(String(body.status)))return send(res,400,{error:'Choose a valid work status.'});
        const oldMedia=item.media||[];
        if(body.media!==undefined){const accepted=['image/jpeg','image/png','image/webp','image/gif','image/avif','image/bmp','image/tiff','image/heic','image/heif','video/mp4','video/webm','video/quicktime','video/x-msvideo','video/x-matroska','video/mpeg','video/ogg'];if(!Array.isArray(body.media))return send(res,400,{error:'Attachment list must be a list of uploaded files.'});const nextMedia=[];for(const file of body.media){if(!accepted.includes(file.type)||typeof file.url!=='string'||!file.url.startsWith('/uploads/'))return send(res,400,{error:'One attachment is invalid. Upload the media again and retry.'});const filename=path.basename(file.url);if(file.url!==`/uploads/${filename}`||!fs.existsSync(path.join(MEDIA,filename)))return send(res,400,{error:'One attached media file is missing. Upload it again and retry.'});nextMedia.push({name:String(file.name||filename).slice(0,120),type:file.type,url:file.url})}if(!nextMedia.length)return send(res,400,{error:'A work update must keep at least one attachment.'});item.media=nextMedia;}
        for(const key of ['date','category','project','location','latitude','longitude','status','progress','description']) if(body[key]!==undefined) item[key]=key==='description'?String(body[key]).slice(0,1200):body[key];
        if(Boolean(item.latitude)!==Boolean(item.longitude))return send(res,400,{error:'Enter both latitude and longitude, or leave both blank.'});if(item.latitude||item.longitude){const lat=Number(item.latitude),lon=Number(item.longitude);if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat < -90||lat > 90||lon < -180||lon > 180)return send(res,400,{error:'Enter valid latitude and longitude coordinates.'})}
        if(body.category&&!currentCategories().includes(body.category)){const cats=currentCategories();cats.push(String(body.category));writeJson(CATEGORY_FILE,cats)}
        if(body.project&&!currentProjects().includes(body.project)){const projects=currentProjects();projects.push(String(body.project));writeJson(PROJECT_FILE,projects)}
        if(body.location&&!currentLocations().includes(body.location)){const locations=currentLocations();locations.push(String(body.location));writeJson(LOCATION_FILE,locations)}
        writeWorkItems(WORKBOOK_FILE,items);if(body.media!==undefined){const retained=new Set(items.flatMap(record=>(record.media||[]).map(media=>media.url)));for(const media of oldMedia)if(!retained.has(media.url)){try{fs.unlinkSync(path.join(MEDIA,path.basename(media.url)))}catch(error){if(error.code!=='ENOENT')throw error}}}return send(res,200,{item:safeWork(item,user)});
      }
      if (itemRoute && req.method === 'DELETE') {
        if (!canManage) return send(res,403,{error:'Level 1 or Level 2 access required.'});
        const items=readWorkItems(WORKBOOK_FILE); const item=items.find(x=>x.id===itemRoute[1]); if(!item) return send(res,404,{error:'Work item not found.'});
        writeWorkItems(WORKBOOK_FILE,items.filter(x=>x.id!==item.id)); for(const m of item.media||[]) { const f=path.join(MEDIA,path.basename(m.url)); try{fs.unlinkSync(f);}catch{} } return send(res,200,{ok:true});
      }
      return send(res,404,{error:'API route not found.'});
    }
    staticFile(req,res);
  } catch (error) { if(!res.headersSent) send(res,error.statusCode||500,{error:error.message||'Server error.'}); }
});
const port=Number(process.env.PORT)||3000;
const host=process.env.HOST||'127.0.0.1';
server.requestTimeout=0;
server.timeout=0;
server.listen(port,host,()=>console.log(`Traffic Tech Field Log is ready at http://localhost:${port}`));
