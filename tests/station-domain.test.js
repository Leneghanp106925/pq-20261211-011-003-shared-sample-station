import assert from 'node:assert/strict';
import test from 'node:test';
import {selectedPlot, edition, report} from '../edition/atlas.js';
import {archivedPlot} from '../edition/provenance.js';
import {triage} from '../survey/queue.js';
import {verify} from '../edition/integrity.js';
import {harness, verdict, http} from './helpers.js';

const stationInput = (over = {}) => ({
  station: 'boundary', day: 4, result: 'loss', confidence: 'direct',
  staff: '现场岗位', note: '边界合成测站一次观察',
  scope: [{plot: 'terrace', represented: 512}, {plot: 'reeds', represented: 300}], ...over,
});

test('一份合成测站观察按同一现场原号覆盖两个相邻图斑，代表范围决定能否补证', t => {
  const app = harness(t);
  const reply = app.doIt('station', stationInput());
  assert.deepEqual(reply.plots, ['terrace', 'reeds']);
  assert.equal(reply.station, 'S-001');
  const terrace = selectedPlot(app.read(), 'terrace');
  const reeds = selectedPlot(app.read(), 'reeds');
  assert.equal(terrace.observation.id, 'S-001');
  assert.equal(reeds.observation.id, 'S-001');
  assert.equal(terrace.observation.origin, 'station');
  assert.equal(terrace.evaluation.reason, 'matched_all');
  assert.equal(terrace.evaluation.result, 'loss');
  assert.equal(reeds.evaluation.reason, 'station_limited');
  assert.equal(reeds.evaluation.result, 'unresolved');
  assert.equal(reeds.observation.eligible, false);
  const rows = triage(app.read()).rows;
  assert.deepEqual(rows.filter(row => row.currentOrigin === 'station').map(row => row.id).sort(),
    ['reeds', 'terrace']);
  assert.equal(rows.find(row => row.id === 'reeds').stationLimited, true);
  assert.throws(() => app.doIt('interpret', verdict('reeds', 'loss')), {code: 'basis_conflict'});
});

test('测站登记逐图斑确认适用区域并校验代表像元，两个图斑各自独立判读', t => {
  const app = harness(t);
  for (const bad of [
    stationInput({scope: [{plot: 'terrace', represented: 512}]}),
    stationInput({scope: [{plot: 'terrace', represented: 512}, {plot: 'brook', represented: 200}]}),
    stationInput({scope: [{plot: 'terrace', represented: 512},
      {plot: 'reeds', represented: 577}]}),
    stationInput({scope: [{plot: 'terrace', represented: 512},
      {plot: 'terrace', represented: 300}]}),
  ]) assert.throws(() => app.doIt('station', bad), {code: /invalid_scope|plot_outside_station|invalid_number/u});
  app.doIt('station', stationInput());
  app.doIt('interpret', verdict('terrace', 'loss'));
  app.doIt('interpret', verdict('reeds', 'unresolved'));
  const state = app.read();
  assert.equal(state.plots.terrace.revision, 1);
  assert.equal(state.plots.reeds.revision, 1);
  assert.doesNotThrow(() => verify(state));
  const issued = app.doIt('issue', {plots: ['terrace', 'reeds'], heading: '测站成果', author: '签发席'});
  const csv = report(edition(app.read(), issued.edition));
  assert.match(csv, /"S-001"\r\n/u);
  assert.equal((csv.match(/"S-001"/gu) ?? []).length, 2);
});

test('边界校核撤销一个图斑的测站适用后须重判，另一图斑证据和已签成果保持', t => {
  const app = harness(t);
  app.doIt('station', stationInput());
  app.doIt('interpret', verdict('terrace', 'loss'));
  app.doIt('interpret', verdict('reeds', 'unresolved'));
  const first = app.doIt('issue', {plots: ['terrace', 'reeds'], heading: '测站成果', author: '签发席'});
  const before = report(edition(app.read(), first.edition));
  app.doIt('recheck', {record: 'S-001', plot: 'reeds'});
  const reeds = selectedPlot(app.read(), 'reeds');
  const terrace = selectedPlot(app.read(), 'terrace');
  assert.equal(reeds.status, '待重判');
  assert.equal(reeds.review, null);
  assert.equal(reeds.previousReview.result, 'unresolved');
  assert.equal(reeds.observation, null);
  assert.equal(reeds.station[0].applicable, false);
  assert.equal(terrace.status, '已判读');
  assert.equal(terrace.observation.id, 'S-001');
  const archived = archivedPlot(app.read(), first.edition, 'reeds');
  assert.equal(archived.row.observation.id, 'S-001');
  assert.deepEqual(archived.observationsAfter, []);
  assert.equal(report(edition(app.read(), first.edition)), before);
  assert.throws(() => app.doIt('recheck', {record: 'S-001', plot: 'reeds'}), {code: 'station_revoked'});
  assert.throws(() => app.doIt('recheck', {record: 'S-999', plot: 'terrace'}), {code: 'not_found'});
  // 另一图斑仍可单独再签发
  assert.equal(app.doIt('issue', {plots: ['terrace'], heading: '梯田保持', author: '签发席'}).edition,
    'A-002');
  assert.doesNotThrow(() => verify(app.read()));
  // 后续再登记一次测站观察并撤销，档案能按新现场原号查到
  app.doIt('station', stationInput({day: 12,
    scope: [{plot: 'terrace', represented: 512}, {plot: 'reeds', represented: 300}]}));
  app.doIt('recheck', {record: 'S-002', plot: 'reeds'});
  const later = archivedPlot(app.read(), first.edition, 'reeds');
  assert.deepEqual(later.observationsAfter.map(item => [item.ref, item.applicable]),
    [['S-002', false]]);
  assert.doesNotThrow(() => verify(app.read()));
});

test('测站补证与图斑自有现场记录并行，自有记录优先且后续测站仍可查', t => {
  const app = harness(t);
  app.doIt('station', stationInput());
  app.doIt('visit', {plot: 'terrace', day: 9, result: 'loss', confidence: 'direct',
    staff: '现场岗位', note: '图斑自有补勘'});
  const terrace = selectedPlot(app.read(), 'terrace');
  assert.equal(terrace.observation.id, 'terrace:2');
  assert.deepEqual(terrace.station.map(item => item.id), ['S-001']);
  assert.equal(terrace.evaluation.reason, 'matched_all');
});

test('测站接口走公开 HTTP，原号幂等、错填与撤销语义一致', async t => {
  const app = await http(t);
  const body = {
    station: 'boundary', day: 4, result: 'loss', confidence: 'direct',
    staff: '现场岗位', note: '边界合成测站一次观察',
    scope: [{plot: 'terrace', represented: 512}, {plot: 'reeds', represented: 300}],
  };
  const first = await app.post('station', 'station_http_1', body, 0);
  assert.equal(first.status, 201);
  assert.equal((await first.json()).station, 'S-001');
  const replay = await app.post('station', 'station_http_1', body, 0);
  assert.equal(replay.status, 200);
  assert.equal((await replay.json()).replayed, true);
  const ledger = await (await app.get('/api/stations')).json();
  assert.equal(ledger.records.length, 1);
  const one = await (await app.get('/api/station/S-001')).json();
  assert.deepEqual(one.record.scope.map(part => part.eligible), [true, false]);
  assert.equal((await app.get('/api/station/S-999')).status, 404);
  const badScope = await app.post('station', 'station_http_2',
    {...body, scope: [{plot: 'terrace', represented: 512}]});
  assert.equal(badScope.status, 422);
  assert.equal((await badScope.json()).error, 'invalid_scope');
  const outside = await app.post('station', 'station_http_3',
    {...body, scope: [{plot: 'terrace', represented: 512}, {plot: 'brook', represented: 200}]});
  assert.equal((await outside.json()).error, 'plot_outside_station');
  const revoked = await app.post('recheck', 'recheck_http_1', {record: 'S-001', plot: 'reeds'});
  assert.equal(revoked.status, 201);
  const again = await app.post('recheck', 'recheck_http_2', {record: 'S-001', plot: 'reeds'});
  assert.equal(again.status, 409);
  assert.equal((await again.json()).error, 'station_revoked');
});
