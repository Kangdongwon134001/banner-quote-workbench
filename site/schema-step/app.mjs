import {stages,preset,normalizeProject,compareRuns} from './engine.mjs';
const $=id=>document.getElementById(id);
const labels={seed:'초기 데이터',expand:'확장',backfill:'이관',contract:'정리',old:'구버전',new:'신버전'};
let project=preset(), presetName='sync-gap', editor='seed', selectedStage=2, selectedTest='oldNew';
let result=null, executed=null, baseline=null, worker=null, dirty=false, timer, toastTimer;
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const icon=(id)=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS(s.namespaceURI,'use');s.setAttribute('aria-hidden','true');u.setAttribute('href',`#${id}`);s.append(u);return s;};
const notify=msg=>{$('toast').textContent=msg;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2800);};
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
function highlight(sql) {
  const token=/(--[^\n]*|'(?:''|[^'])*'|"(?:""|[^"])*"|\b(?:CREATE|TABLE|INTEGER|PRIMARY|KEY|TEXT|NOT|NULL|INSERT|INTO|VALUES|ALTER|ADD|COLUMN|RENAME|TO|UPDATE|SET|WHERE|SELECT|AS|FROM|ORDER|BY|DROP|TRIGGER|AFTER|ON|WHEN|AND|IS|BEGIN|END|OR|OF)\b|\b\d+(?:\.\d+)?\b)/gi;
  let out='',last=0;for(const m of sql.matchAll(token)) {
    out+=escape(sql.slice(last,m.index));const t=m[0], cls=t.startsWith('--')?'sql-comment':t[0]==="'"||t[0]==='"'?'sql-string':/^\d/.test(t)?'sql-number':'sql-key';
    out+=`<span class="${cls}">${escape(t)}</span>`;last=m.index+t.length;
  }return out+escape(sql.slice(last))+'\n';
}
function markDirty(){dirty=true; $('runState').textContent='SQL이 변경되었습니다. 다시 실행하세요.';$('runState').className='stale';$('baselineBtn').disabled=true;$('reportBtn').disabled=true; presetName='custom';$('preset').value='custom';}
function codeEditor(key,label,large=false) {
  const wrapper=el('div','code-editor'+(large?' large':''));
  if(label) wrapper.append(el('div','code-label',label));
  const body=el('div','code-body'), gutter=el('div','line-numbers'), layer=el('div','code-layer'), pre=el('pre','highlight'), code=el('code');
  const input=el('textarea','sql-input');input.setAttribute('aria-label',`${label||labels[key]} SQL`);input.spellcheck=false;input.wrap='off';input.value=project[key];
  pre.setAttribute('aria-hidden','true');gutter.setAttribute('aria-hidden','true');pre.append(code);layer.append(pre,input);body.append(gutter,layer);wrapper.append(body);
  const update=()=>{code.innerHTML=highlight(input.value);gutter.textContent=Array.from({length:input.value.split('\n').length},(_,i)=>i+1).join('\n');};
  input.addEventListener('input',()=>{project[key]=input.value;update();markDirty();});
  input.addEventListener('scroll',()=>{pre.scrollTop=input.scrollTop;pre.scrollLeft=input.scrollLeft;gutter.scrollTop=input.scrollTop;});
  input.addEventListener('keydown',e=>{if(e.key==='Tab'&&!e.shiftKey){e.preventDefault();const a=input.selectionStart,b=input.selectionEnd;input.setRangeText('  ',a,b,'end');input.dispatchEvent(new Event('input'));}});
  update();return wrapper;
}
function renderEditor() {
  const tabs=$('editTabs');tabs.replaceChildren();
  for(const key of ['seed','expand','backfill','contract','old','new']) {
    const b=el('button',editor===key?'active':'',labels[key]);b.type='button';b.setAttribute('aria-pressed',String(editor===key));
    b.addEventListener('click',()=>{editor=key;renderEditor();});tabs.append(b);
  }
  const c=$('editContent');c.replaceChildren();
  if(editor==='old'||editor==='new') {c.append(codeEditor(editor+'Read','조회 SQL'),codeEditor(editor+'Write','쓰기 SQL'));}
  else c.append(codeEditor(editor,null,true));
}
function renderPipeline() {
  const p=$('pipeline');p.replaceChildren();
  stages.forEach((s,i)=>{
    const r=result?.stages[i], status=r?.status||'pending';
    const b=el('button',`stage ${status}${selectedStage===i?' selected':''}`);b.type='button';b.setAttribute('aria-pressed',String(selectedStage===i));
    const top=el('div','stage-top'), num=el('span','stage-num',String(i+1).padStart(2,'0')), state=el('span','stage-status',status==='pass'?'통과':status==='fail'?'실패':status==='skip'?'중단':'대기');
    top.append(num,state);const title=el('strong','stage-name',s.name), sub=el('span','stage-desc',s.detail);
    b.append(top,title,sub);b.addEventListener('click',()=>{selectedStage=i;selectedTest=null;renderPipeline();renderResult();});p.append(b);
  });
}
function evidence(test) {
  const box=el('div','evidence'), head=el('div','evidence-head');head.append(el('h3','','검사 근거'),el('span',`pill ${test.status}`,test.error?'SQL 오류':test.status==='pass'?'일치':'불일치'));box.append(head);
  if(test.error){box.append(el('pre','error-text',test.error));return box;}
  const table=el('table','evidence-table'),thead=el('thead'),hr=el('tr');for(const h of ['행 ID','기대 값','실제 값'])hr.append(el('th','',h));thead.append(hr);table.append(thead);
  const tbody=el('tbody'), actual=new Map((test.actual||[]).map(([id,v])=>[String(id),v]));
  const rows=[...test.expected]; for(const [id,v] of test.actual||[]) if(!rows.some(([a])=>String(a)===String(id))) rows.push([id,undefined]);
  for(const [id,expected] of rows.slice(0,8)) {
    const got=actual.has(String(id))?actual.get(String(id)):undefined, diff=JSON.stringify(expected)!==JSON.stringify(got), tr=el('tr',diff?'different':'');
    for(const value of [id,expected,got])tr.append(el('td','',value===undefined?'없음':value===null?'NULL':String(value)));tbody.append(tr);
  }
  table.append(tbody);box.append(table);if(rows.length>8)box.append(el('p','muted',`전체 ${rows.length}행 중 8행 표시`));return box;
}
function crossFlow(test) {
  if(!['oldNew','newOld'].includes(test.key))return null;
  const oldFirst=test.key==='oldNew', box=el('div','cross-flow');
  box.setAttribute('aria-label','교차 쓰기 검사 흐름');
  const steps=[oldFirst?'구버전 쓰기':'신버전 쓰기','공유 DB',oldFirst?'신버전 조회':'구버전 조회'];
  steps.forEach((label,i)=>{
    if(i)box.append(icon('arrow'));
    box.append(el('span',i===2&&test.status==='fail'?'flow-fail':'',label));
  });
  return box;
}
function renderComparison() {
  $('comparison').hidden=!baseline;
  const c=$('comparisonContent');c.replaceChildren();
  if(!baseline)return;
  if(!result){c.append(el('p','muted','현재 실행 결과가 없습니다.'));return;}
  const diff=compareRuns(baseline,result);
  c.append(el('p','comparison-summary',`해결 ${diff.resolved}건 · 새 실패 ${diff.regressed}건 · 기타 변경 ${diff.changed}건`));
  const list=el('div','comparison-list');
  const status={pass:'통과',fail:'실패',skip:'중단'};
  for(const stage of diff.stages)for(const change of stage.changes) {
    const row=el('p',`comparison-row ${change.kind}`);
    row.append(el('b','',stage.name+' · '+change.label),el('span','',`${status[change.from]} → ${status[change.to]}`));list.append(row);
  }
  if(!list.childElementCount)list.append(el('p','muted','검사 결과가 기준과 같습니다.'));
  c.append(list);
}
function renderResult() {
  const c=$('resultContent');c.replaceChildren();
  if(!result){c.append(el('p','muted','리허설 결과를 기다리고 있습니다.'));return;}
  const stage=result.stages[selectedStage];
  const h=el('div','result-heading'), title=el('div');title.append(el('h3','',`${String(selectedStage+1).padStart(2,'0')} ${stage.name} 단계`),el('p','muted',stage.detail));
  h.append(title,el('span',`pill ${stage.status}`,stage.status==='pass'?'통과':stage.status==='fail'?'실패':'중단'));c.append(h);
  if(stage.error){c.append(el('pre','error-text',stage.error));return;}
  if(!stage.tests.length){c.append(el('p','muted','이전 단계 오류로 실행하지 않았습니다.'));return;}
  const schema=el('div','schema-strip');schema.append(el('span','schema-label','테이블 구조'));
  for(const t of stage.schema) schema.append(el('code','schema-chip',`${t.name} (${t.columns.join(', ')})`));c.append(schema);
  const checks=el('div','checks');
  if(!stage.tests.some(t=>t.key===selectedTest))selectedTest=stage.tests.find(t=>t.status==='fail')?.key||stage.tests[0].key;
  for(const t of stage.tests) {
    const b=el('button',`check ${t.status}${selectedTest===t.key?' selected':''}`);b.type='button';b.setAttribute('aria-pressed',String(selectedTest===t.key));
    b.append(icon(t.status==='pass'?'check':'close'),el('span','',t.label),el('small','',t.error?'오류':t.status==='pass'?'일치':'불일치'));
    b.addEventListener('click',()=>{selectedTest=t.key;renderResult();});checks.append(b);
  }
  const test=stage.tests.find(t=>t.key===selectedTest),flow=crossFlow(test);
  c.append(checks);if(flow)c.append(flow);c.append(evidence(test));
}
function run() {
  if(worker)worker.terminate();clearTimeout(timer);const snapshot=structuredClone(project);
  $('runBtn').disabled=true;$('baselineBtn').disabled=true;$('reportBtn').disabled=true;$('runState').textContent='SQLite에서 검사 중';$('runState').className='';
  const finish=()=>{clearTimeout(timer);if(worker)worker.terminate();worker=null;$('runBtn').disabled=false;};
  const fail=msg=>{finish();result=null;executed=null;$('reportBtn').disabled=true;$('baselineBtn').disabled=true;renderPipeline();renderResult();renderComparison();$('runState').textContent=`실행 실패 · ${msg}`;$('runState').className='stale';notify('SQL을 확인하고 다시 실행하세요.');};
  try {
    worker=new Worker('./worker.js');
    worker.onmessage=e=>{
      if(!e.data.ok){fail(e.data.error);return;}
      result=e.data.result;executed=snapshot;dirty=JSON.stringify(project)!==JSON.stringify(snapshot);
      const first=result.stages.findIndex(s=>s.status==='fail'); selectedStage=first<0?2:first;selectedTest=null;
      const failures=result.stages.filter(s=>s.status==='fail').length;
      $('runState').textContent=dirty?'SQL이 변경되었습니다. 다시 실행하세요.':failures?`${failures}개 단계에서 불일치 또는 오류 발견`:'모든 필수 검사 통과';
      $('runState').className=dirty?'stale':failures?'issue':'success';$('engineInfo').textContent=`SQLite ${result.sqliteVersion}`;
      $('reportBtn').disabled=dirty;$('baselineBtn').disabled=dirty;renderPipeline();renderResult();renderComparison();finish();
    };
    worker.onerror=()=>fail('SQLite 실행기를 불러오지 못했습니다.');
    timer=setTimeout(()=>fail('15초 실행 제한을 넘었습니다.'),15000);worker.postMessage(snapshot);
  }catch(e){fail(String(e.message||e));}
}
function download(name,obj) {
  const blob=new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$('preset').addEventListener('change',()=>{
  if((dirty||presetName==='custom')&&!confirm('수정한 SQL을 새 시나리오로 바꿀까요?')){$('preset').value=presetName;return;}
  presetName=$('preset').value;project=preset(presetName);dirty=false;editor='seed';renderEditor();run();
});
$('runBtn').addEventListener('click',run);
$('baselineBtn').addEventListener('click',()=>{
  if(!result||dirty)return;
  baseline=structuredClone(result);$('baselineBtn').textContent='기준 갱신';renderComparison();notify('현재 실행 결과를 기준으로 고정했습니다.');
});
$('clearBaseline').addEventListener('click',()=>{baseline=null;$('baselineBtn').textContent='비교 기준 고정';renderComparison();});
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();if(!$('runBtn').disabled)run();}});
$('saveBtn').addEventListener('click',()=>download('스키마스텝_설계.json',{format:'schema-step-v1',project}));
$('reportBtn').disabled=true;$('reportBtn').addEventListener('click',()=>{if(result)download('스키마스텝_검사결과.json',{format:'schema-step-report-v1',project:executed,result});});
$('importBtn').addEventListener('click',()=>$('file').click());
$('file').addEventListener('change',async()=>{
  const file=$('file').files[0];if(!file)return;
  try {if(file.size>500000)throw new Error('파일 크기');const data=JSON.parse(await file.text());if(data.format!=='schema-step-v1')throw new Error('형식');
    project=normalizeProject(data.project);presetName='custom';$('preset').value='custom';dirty=false;editor='seed';renderEditor();run();notify('설계를 불러왔습니다.');
  }catch{notify('스키마스텝 설계 JSON 파일을 확인하세요.');} $('file').value='';
});
renderEditor();renderPipeline();run();
