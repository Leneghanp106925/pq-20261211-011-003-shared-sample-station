import {demand, item} from '../assessment/input.js';
import {edition} from './atlas.js';
import {stationSummary} from '../survey/stations.js';

export function archivedPlot(state, id, name) {
  const build = edition(state, id);
  const row = build.rows.find(candidate => candidate.id === name);
  demand(row, 'not_in_edition', '该成果不含此图斑', 404);
  const current = item(state.plots, name, '图斑');
  const laterVisits = current.visits
    .filter(observation => observation.day > row.observation.day)
    .map(visit => ({day: visit.day, result: visit.result, confidence: visit.confidence,
      origin: 'visit', ref: visit.id}));
  const laterStations = stationSummary(state, name)
    .filter(record => record.day > row.observation.day)
    .map(record => ({day: record.day, result: record.result, confidence: record.confidence,
      origin: 'station', ref: record.id, applicable: record.applicable}));
  const observationsAfter = [...laterVisits, ...laterStations]
    .sort((left, right) => left.day - right.day || left.ref.localeCompare(right.ref));
  return {
    id, heading: build.heading, basedOn: build.basedOn, row, observationsAfter,
  };
}

export function counts(data) {
  const result = {
    plots: data.rows.length, loss: 0, gain: 0, stable: 0, unresolved: 0,
    directObservations: 0, indirectObservations: 0,
  };
  for (const item of data.rows) {
    result[item.review.result]++;
    if (item.observation.confidence === 'direct') result.directObservations++;
    else result.indirectObservations++;
  }
  return result;
}
