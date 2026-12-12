import {action, e, field, form, section, select, table, text} from './dom.js';
import {fetchView} from './read.js';

function originLabel(kind) {
  return kind === 'station' ? '测站' : '现场';
}

function visitForm(board, data, send) {
  const {shape, observation} = data;
  const options = Object.entries(board.outcomes).map(([id, label]) => ({id, label}));
  const visit = form('保存地面观察', input => send('visit', {...input, day: Number(input.day), plot: shape.id}), [
    text('观测日', 'day', {type: 'number', min: 1, max: 31, value: Math.min(31, (observation?.day ?? 0) + 1)}),
    select('地面信号', 'result', options.filter(item => item.id !== 'unresolved')),
    select('观察方式', 'confidence', [{id: 'direct', label: '直接观察'}, {id: 'inferred', label: '间接观察'}]),
    text('记录人', 'staff', {maxlength: 40}),
    text('地面说明', 'note', {maxlength: 150}),
  ]);
  const checked = observation && !data.review && form('确认判读', input =>
    send('interpret', {...input, plot: shape.id}), [
    select('判读结果', 'result', options),
    text('判读人', 'author', {maxlength: 40}),
    text('判读说明', 'explanation', {maxlength: 180}),
  ]);
  return [visit, checked];
}

function stationEvidenceBlock(board, data) {
  const rows = data.station ?? [];
  if (!rows.length) return null;
  return table('共用合成测站记录', ['现场原号', '观测日', '信号', '方式', '代表像元', '适用区域'], rows.map(item => [
    item.id, item.day, board.outcomes[item.result],
    item.confidence === 'direct' ? '直接' : '间接',
    item.represented + '/' + item.total,
    item.applicable ? (item.eligible ? '适用·可补证' : '适用·代表不足') : '边界校核后不适用',
  ]));
}

async function stationPanel(board, setup, send, go, signal) {
  const options = Object.entries(board.outcomes)
    .filter(([id]) => id !== 'unresolved')
    .map(([id, label]) => ({id, label}));
  const ledger = await fetchView('/api/stations', signal);
  const records = ledger.records;
  const scopeFields = setup.plots.map(plotId => {
    const shape = board.plots.find(plot => plot.id === plotId);
    const represented = setup.pixelCoverage[plotId];
    return field(shape.label + ' 代表像元（共 576）',
      e('input', {name: 'represented_' + plotId, type: 'number', min: 0, max: 576,
        required: true, value: represented}));
  });
  const register = form('登记测站观察并确认适用区域', input => send('station', {
    station: setup.id, day: Number(input.day), result: input.result,
    confidence: input.confidence, staff: input.staff, note: input.note,
    scope: setup.plots.map(plotId => ({plot: plotId, represented: Number(input['represented_' + plotId])})),
  }), [
    text('观测日', 'day', {type: 'number', min: 1, max: 31, value: 4}),
    select('地面信号', 'result', options),
    select('观察方式', 'confidence', [{id: 'direct', label: '直接观察'}, {id: 'inferred', label: '间接观察'}]),
    text('记录人', 'staff', {maxlength: 40}),
    text('地面说明', 'note', {maxlength: 150}),
    ...scopeFields,
  ]);
  const recheck = form('边界校核：撤销测站适用区域', input => send('recheck', {
    record: input.record, plot: input.plot,
  }), [
    text('测站观察原号', 'record', {placeholder: 'S-001', maxlength: 12}),
    select('不再适用的图斑', 'plot', setup.plots.map(id => ({id,
      label: board.plots.find(plot => plot.id === id).label}))),
  ]);
  const links = setup.plots.map(id =>
    action('打开 ' + board.plots.find(plot => plot.id === id).label,
      () => go({view: 'detail', id})));
  const ledgerTable = records.length ? table('已登记测站观察（同一现场原号可查）',
    ['现场原号', '观测日', '信号', '图斑适用区域'], records.map(record => [
      record.id, record.day, board.outcomes[record.result],
      record.scope.map(part => board.plots.find(plot => plot.id === part.plot).label +
        ' ' + (part.applicable ? (part.eligible ? '可补证' : '代表不足') : '已撤销')).join('；'),
    ])) : null;
  return section(setup.label + ' · 共用测站',
    e('p', {class: 'secondary'}, '一次现场观察只产生一份记录，两个相邻图斑按同一现场原号查证'),
    ledgerTable, register, recheck, e('div', {class: 'actions'}, links),
    action('返回区域图斑', () => go({view: 'map'})));
}

export async function render({board, selected, signal, send, go}) {
  if (selected.station) {
    const setup = board.stations.find(item => item.id === selected.station);
    return stationPanel(board, setup, send, go, signal);
  }
  const view = await fetchView('/api/plot/' + selected.id, signal, {sequence: board.sequence});
  const {shape, status, review, visits, observation, evaluation} = view;
  return section(shape.label + ' · 地面核验', e('p', {}, status),
    e('p', {}, '证据指向 ' + board.outcomes[evaluation.result] + ' · ' + board.guidance[evaluation.reason]),
    observation && e('p', {}, '当前取据 ' + originLabel(observation.origin ?? 'visit') +
      ' 原号 ' + observation.id + ' · 第 ' + observation.day + ' 日'),
    review && e('p', {class: 'confirmed'}, '本版判读已登记 · ' + review.explanation),
    stationEvidenceBlock(board, view),
    visitForm(board, view, send),
    visits.length > 0 && table('地面记录', ['日期', '判读信号', '方式', '说明'], visits.map(item =>
      [item.day, board.outcomes[item.result], item.confidence === 'direct' ? '直接' : '间接', item.note])),
    action('返回影像对照', () => go({view: 'detail', id: shape.id})));
}
