export const stages = [
  {key:'seed', name:'초기', detail:'구버전 운영', active:['old']},
  {key:'expand', name:'확장', detail:'새 구조 추가', active:['old']},
  {key:'backfill', name:'이관', detail:'두 버전 공존', active:['old','new']},
  {key:'contract', name:'정리', detail:'신버전 운영', active:['new']},
];
export const testLabels = {oldRead:'구버전 조회',newRead:'신버전 조회',oldWrite:'구버전 쓰기',newWrite:'신버전 쓰기',oldNew:'구 쓰기 → 신 조회',newOld:'신 쓰기 → 구 조회'};
const seed=`CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);

INSERT INTO users VALUES
  (1, '김하늘'),
  (2, '박서준'),
  (3, '이수민');`;
const expand='ALTER TABLE users ADD COLUMN display_name TEXT;';
const sync=`CREATE TRIGGER sync_old AFTER UPDATE OF name ON users
WHEN NEW.name IS NOT OLD.name
 AND NEW.display_name IS OLD.display_name
BEGIN
  UPDATE users SET display_name = NEW.name
  WHERE id = NEW.id;
END;

CREATE TRIGGER sync_new AFTER UPDATE OF display_name ON users
WHEN NEW.display_name IS NOT OLD.display_name
 AND NEW.name IS OLD.name
BEGIN
  UPDATE users SET name = NEW.display_name
  WHERE id = NEW.id;
END;`;
export function preset(type='sync-gap') {
  const p={seed,expand,backfill:'UPDATE users SET display_name = name;',
    contract:'ALTER TABLE users DROP COLUMN name;',
    oldRead:'SELECT id, name AS value\nFROM users ORDER BY id;',
    newRead:'SELECT id, display_name AS value\nFROM users ORDER BY id;',
    oldWrite:"UPDATE users SET name = '검증값' WHERE id = 1;",
    newWrite:"UPDATE users SET display_name = '검증값' WHERE id = 1;"};
  if(type==='safe') {p.expand+='\n\n'+sync;p.contract='DROP TRIGGER sync_old;\nDROP TRIGGER sync_new;\nALTER TABLE users DROP COLUMN name;';}
  if(type==='rename') {p.expand='ALTER TABLE users RENAME COLUMN name TO display_name;';p.backfill='';p.contract='';}
  return p;
}
export function normalizeProject(raw) {
  if(!raw || typeof raw!=='object') throw new Error('설계 형식이 올바르지 않습니다.');
  const keys=['seed','expand','backfill','contract','oldRead','newRead','oldWrite','newWrite'];
  const out={};
  for(const key of keys) {
    if(typeof raw[key]!=='string'||raw[key].length>50000) throw new Error(`${key} SQL 형식을 확인하세요.`);
    out[key]=raw[key];
  }
  return out;
}
function open(SQL,bytes) { const db=bytes?new SQL.Database(bytes):new SQL.Database();db.run('PRAGMA foreign_keys=ON;');return db; }
function read(db,sql) {
  if(!sql.trim()) throw new Error('조회 SQL이 비어 있습니다.');
  db.run('PRAGMA query_only=ON;');
  const stmt=db.prepare(sql);
  try {
    const cols=stmt.getColumnNames().map(c=>c.toLowerCase()), id=cols.indexOf('id'), value=cols.indexOf('value');
    if(id<0||value<0) throw new Error('조회 결과에 id, value 열이 필요합니다.');
    const rows=[];
    while(stmt.step()) {
      const row=stmt.get();rows.push([row[id],row[value]]);
      if(rows.length>200) throw new Error('조회 결과는 200행까지 지원합니다.');
    }
    return rows.sort((a,b)=>String(a[0]).localeCompare(String(b[0]),'en',{numeric:true}));
  } finally {stmt.free();}
}
function schema(db) {
  const tables=db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name LIMIT 12")[0]?.values||[];
  return tables.map(([name])=>({name:String(name),columns:(db.exec(`PRAGMA table_info("${String(name).replaceAll('"','""')}")`)[0]?.values||[]).map(r=>String(r[1])).slice(0,24)}));
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const message=e=>String(e?.message||e).slice(0,500);
export function compareRuns(before,after) {
  let resolved=0,regressed=0,changed=0;
  const stages=after.stages.map((stage,i)=>{
    const prior=before.stages[i], keys=new Set([...prior.tests.map(t=>t.key),...stage.tests.map(t=>t.key)]);
    const changes=[];
    for(const key of keys) {
      const a=prior.tests.find(t=>t.key===key), b=stage.tests.find(t=>t.key===key);
      if(JSON.stringify(a)===JSON.stringify(b)) continue;
      const kind=a?.status==='fail'&&b?.status==='pass'?'resolved':a?.status==='pass'&&b?.status==='fail'?'regressed':'changed';
      if(kind==='resolved')resolved++;else if(kind==='regressed')regressed++;else changed++;
      changes.push({key,label:b?.label||a?.label,from:a?.status||'skip',to:b?.status||'skip',kind});
    }
    if(prior.error!==stage.error || (prior.status!==stage.status && !changes.length)) {
      changed++;changes.push({key:'stage',label:'단계 실행',from:prior.status,to:stage.status,kind:'changed'});
    }
    return {name:stage.name,changes};
  });
  return {resolved,regressed,changed,stages};
}
export function runRehearsal(SQL, raw) {
  const p=normalizeProject(raw), db=open(SQL), output=[];
  let baseline;
  try {
    db.exec(p.seed);
    const copy=open(SQL,db.export());
    try {baseline=read(copy,p.oldRead);} finally {copy.close();}
    if(!baseline.length || !baseline.some(([id])=>String(id)==='1')) throw new Error('초기 구버전 조회에 id 1이 필요합니다.');
    if(baseline.some(([id,v])=>String(id)==='1' && v==='검증값')) throw new Error('id 1의 초기 값은 검증값과 달라야 합니다.');
    const changed=baseline.map(([id,v])=>[id,String(id)==='1'?'검증값':v]);
    for(const [i,stage] of stages.entries()) {
      try { if(i>0 && p[stage.key].trim()) db.exec(p[stage.key]); }
      catch(e) { output.push({...stage,status:'fail',error:message(e),tests:[],schema:[]});
        for(const later of stages.slice(i+1)) output.push({...later,status:'skip',tests:[],schema:[]}); break; }
      const bytes=db.export(), tests=[];
      const run=(key,writer,reader,expected)=>{
        const c=open(SQL,bytes);let actual=null,error='';
        try {if(writer){if(!p[writer].trim()) throw new Error('쓰기 SQL이 비어 있습니다.');c.exec(p[writer]);}actual=read(c,p[reader]);}
        catch(e){error=message(e);} finally{c.close();}
        tests.push({key,label:testLabels[key],status:!error&&same(actual,expected)?'pass':'fail',expected,actual,error});
      };
      if(stage.active.includes('old')) {run('oldRead',null,'oldRead',baseline);run('oldWrite','oldWrite','oldRead',changed);}
      if(stage.active.includes('new')) {run('newRead',null,'newRead',baseline);run('newWrite','newWrite','newRead',changed);}
      if(stage.active.length===2) {run('oldNew','oldWrite','newRead',changed);run('newOld','newWrite','oldRead',changed);}
      output.push({...stage,status:tests.every(t=>t.status==='pass')?'pass':'fail',tests,schema:schema(db)});
    }
    return {stages:output,baseline,sqliteVersion:db.exec('SELECT sqlite_version()')[0].values[0][0]};
  } finally {db.close();}
}
