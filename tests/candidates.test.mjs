import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRental, availableUnits } from '../candidates/rental/engine.mjs';
import { createProof } from '../candidates/proof/engine.mjs';
import { startCandidate } from '../candidates/shared/server.mjs';
import { candidates, evaluate } from '../research/candidate-comparison.mjs';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aKfoAAAAASUVORK5CYII=';
const url = path => new URL(path, 'http://localhost');
test('대여 수량은 겹치는 구간의 최대 동시 사용량과 정리 시간을 반영한다', () => {
  const asset = { id:1, quantity:3, buffer:30 }, minute = 60000;
  const booking = (start,end,quantity,status='confirmed') => ({asset_id:1,start_at:start*minute,end_at:end*minute,quantity,status});
  const rows = [booking(0,60,2), booking(90,150,2)];
  assert.equal(availableUnits(asset,rows,30*minute,120*minute,0), 1);
  assert.equal(availableUnits(asset,rows,60*minute,80*minute,0), 1);
  assert.equal(availableUnits(asset,rows,180*minute,200*minute,0), 3);
  assert.equal(availableUnits(asset,[booking(0,60,3,'out')],100*minute,120*minute,90*minute),0);
  assert.equal(availableUnits(asset,[booking(0,60,3,'canceled')],0,60*minute,0),3);
});
test('대여 출고·반납 상태와 중복 예약을 검증한다', () => {
  const db = new DatabaseSync(':memory:'); let now = Date.parse('2026-12-20T10:00:00Z');
  const api = createRental(db,{now:()=>now}), post = (path,body) => api('POST',url(path),body);
  try {
    const a = post('/api/assets',{name:'조명',quantity:1,buffer:30});
    const input = {assetId:a.id,customer:'예약 A',quantity:1,start:'2026-12-20T10:00:00Z',end:'2026-12-20T11:00:00Z'};
    const b = post('/api/bookings',input);
    assert.throws(()=>post('/api/bookings',input), /예약 가능한 수량/);
    assert.throws(()=>post('/api/bookings',{...input,start:'bad'}), /날짜/);
    post('/api/status',{id:b.id,status:'out'}); now += 2*3600000;
    assert.throws(()=>post('/api/bookings',{...input,start:'2026-12-20T12:00:00Z',end:'2026-12-20T13:00:00Z'}),/예약 가능한 수량/);
    post('/api/status',{id:b.id,status:'returned'});
    assert.throws(()=>post('/api/status',{id:b.id,status:'out'}), /상태 변경/);
    assert.ok(post('/api/bookings',{...input,start:'2026-12-20T12:30:00Z',end:'2026-12-20T13:00:00Z'}).id);
  } finally { db.close(); }
});
test('시안 검토는 버전별 링크 만료와 승인 잠금을 적용한다', () => {
  const db = new DatabaseSync(':memory:'); let now = 1000;
  const api = createProof(db,{now:()=>now}), post = (path,body,token) => api('POST',url(path),body,{authorization:token && 'Bearer '+token});
  try {
    const p = post('/api/projects',{title:'포스터'}), v = post('/api/versions',{projectId:p.id,image:png});
    const invite = post('/api/invites',{versionId:v.id});
    assert.throws(()=>api('GET',url('/api/review')), /링크/);
    post('/api/comments',{x:.4,y:.6,message:'제목 수정'},invite.token);
    assert.equal(api('GET',url('/api/review'),{},{authorization:'Bearer '+invite.token}).comments.length,1);
    const v2 = post('/api/versions',{projectId:p.id,image:png});
    assert.throws(()=>post('/api/decision',{decision:'approved'},invite.token), /새 버전/);
    const i2 = post('/api/invites',{versionId:v2.id});
    post('/api/decision',{decision:'approved'},i2.token);
    assert.throws(()=>post('/api/comments',{x:.2,y:.2,message:'추가'},i2.token),/승인된/);
    now += 25*3600000;
    assert.throws(()=>api('GET',url('/api/review'),{},{authorization:'Bearer '+i2.token}), /만료/);
    assert.throws(()=>post('/api/versions',{projectId:p.id,image:'PGh0bWw+'}), /이미지/);
  } finally { db.close(); }
});
test('동시 HTTP 요청에서 같은 장비의 초과 예약을 차단한다', async () => {
  const server = startCandidate('rental');
  await new Promise(resolve => server.on('listening',resolve));
  const base = 'http://127.0.0.1:'+server.address().port;
  const post = (path,body,headers={}) => fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
  try {
    const a = await (await post('assets',{name:'프로젝터',quantity:1,buffer:0})).json();
    const b = {assetId:a.id,customer:'예약',quantity:1,start:'2027-01-01T10:00:00Z',end:'2027-01-01T11:00:00Z'};
    const responses = await Promise.all([post('bookings',b),post('bookings',b)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
    assert.equal((await post('assets',{name:'X',quantity:1},{Origin:'https://example.com'})).status,403);
    assert.equal((await fetch(base+'/')).status,200);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
test('후보별 사업성은 월 운영 한도에서 신규 고객 수를 제한해 비교한다', () => {
  const banner = evaluate(candidates.banner), rental = evaluate(candidates.rental), proof = evaluate(candidates.proof);
  assert.equal(banner.npv12,33703970); assert.equal(banner.paybackMonth,23);
  assert.equal(rental.breakEven,74); assert.equal(rental.maxCustomers,61);
  assert.ok(rental.firstThrottled && rental.unserved60 > 0 && rental.npv12 < 0);
  assert.ok(proof.firstThrottled && proof.npv12 < 0);
});
