import {plots, stations, tileWidth} from '../imagery/region.js';
import {minimumCoverage} from '../assessment/explain.js';
import {demand, int, item, word} from '../assessment/input.js';

const methods = ['direct', 'inferred'];
const directions = ['loss', 'gain', 'stable'];

export const tilePixels = tileWidth * tileWidth;

export function stationBlank() {
  return {nextStation: 1, records: {}};
}

export function stationEligible(represented) {
  return represented / tilePixels >= minimumCoverage;
}

export function stationEvidence(state, plotId) {
  const found = Object.values(state.stations.records)
    .filter(record => record.scope.some(part => part.plot === plotId && part.applicable))
    .at(-1);
  if (!found) return null;
  const part = found.scope.find(item => item.plot === plotId);
  return {
    kind: 'station',
    id: found.id,
    day: found.day,
    staff: found.staff,
    note: found.note,
    result: found.result,
    confidence: found.confidence,
    at: found.at,
    represented: part.represented,
    total: tilePixels,
    eligible: stationEligible(part.represented),
  };
}

export function asObservation(evidence) {
  if (!evidence) return null;
  return {
    origin: 'station',
    id: evidence.id,
    day: evidence.day,
    staff: evidence.staff,
    note: evidence.note,
    result: evidence.result,
    confidence: evidence.confidence,
    at: evidence.at,
    eligible: evidence.eligible,
  };
}

export function stationSummary(state, plotId) {
  return Object.values(state.stations.records)
    .flatMap(record => record.scope
      .filter(part => part.plot === plotId)
      .map(part => ({
        id: record.id, day: record.day, result: record.result, confidence: record.confidence,
        represented: part.represented, total: tilePixels,
        eligible: stationEligible(part.represented), applicable: part.applicable,
      })));
}

export function registerStation(state, input, at) {
  const setup = item(stations, input.station, '测站');
  const day = int(input.day, '观测日', 1, 31);
  demand(methods.includes(input.confidence), 'invalid_method', '请选择直接或间接观察');
  demand(directions.includes(input.result), 'invalid_signal', '请填写地面观测信号');
  const staff = word(input.staff, '记录人', 40);
  const note = word(input.note, '地面说明', 150);
  demand(Array.isArray(input.scope) && input.scope.length >= 2 &&
    new Set(input.scope.map(part => part.plot)).size === input.scope.length,
    'invalid_scope', '合成测站观察须登记边界上的不同图斑', 422);
  demand(input.scope.every(part => setup.plots.includes(part.plot)),
    'plot_outside_station', '该图斑不在测站适用边界上', 422);
  const scope = setup.plots.map(plotId => {
    const part = input.scope.find(item => item.plot === plotId);
    demand(part, 'missing_scope', '请逐图斑确认测站适用区域', 422, {plot: plotId});
    const represented = int(part.represented, '代表像元数', 0, tilePixels);
    return {plot: plotId, represented, applicable: true,
      eligible: stationEligible(represented)};
  });
  const id = 'S-' + String(state.stations.nextStation++).padStart(3, '0');
  const record = {id, station: setup.id, day, staff, note,
    result: input.result, confidence: input.confidence, scope, at};
  state.stations.records[id] = record;
  for (const part of scope) {
    const plot = state.plots[part.plot];
    // 图斑已有自有现场记录时，测站仅作可查旁证，不推翻其既有判读
    if (plot.visits.length > 0) continue;
    plot.revision++;
    plot.events.push({kind: 'station', at, id, revision: plot.revision,
      represented: part.represented, eligible: part.eligible, applicable: true});
    plot.history.push({kind: 'station', at, id, revision: plot.revision});
  }
  return {station: id, plots: scope.map(part => part.plot)};
}

export function recheckStation(state, input, at) {
  const record = item(state.stations.records, input.record, '测站观察');
  const shape = item(plots, input.plot, '图斑');
  const part = record.scope.find(item => item.plot === shape.id);
  demand(part, 'plot_outside_station', '该图斑不在测站观察范围内', 422);
  demand(part.applicable, 'station_revoked', '该测站对此图斑已不适用', 409,
    {record: record.id, plot: shape.id});
  part.applicable = false;
  part.eligible = false;
  const plot = state.plots[shape.id];
  if (plot.visits.length === 0) {
    plot.revision++;
    plot.events.push({kind: 'recheck', at, id: record.id, revision: plot.revision, applicable: false});
    plot.history.push({kind: 'recheck', at, id: record.id, revision: plot.revision});
  }
  return {record: record.id, plot: shape.id, applicable: false};
}
