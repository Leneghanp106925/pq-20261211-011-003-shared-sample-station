import {plots} from '../imagery/region.js';
import {judge} from '../assessment/explain.js';
import {currentReview, currentVisit, resolveObservation} from './records.js';
import {stationEvidence, asObservation} from './stations.js';

export const workflow = {
  capture: '缺地面资料',
  interpret: '可初判',
  repair: '有新记录待重判',
  cleared: '已核对',
};

const order = ['repair', 'interpret', 'capture', 'cleared'];

function route(state, id, plot, evidence) {
  if (!evidence) return 'capture';
  if (currentReview(plot)) return 'cleared';
  return plot.review ? 'repair' : 'interpret';
}

export function triage(state) {
  const rows = Object.values(plots).map(shape => {
    const plot = state.plots[shape.id];
    const visit = currentVisit(plot);
    const station = !visit ? asObservation(stationEvidence(state, shape.id)) : null;
    const evidence = visit ?? station;
    const job = route(state, shape.id, plot, evidence);
    const evaluation = judge(shape, evidence);
    const reviewSource = plot.review
      ? resolveObservation(state, shape.id, plot.review.observation)
      : null;
    return {
      id: shape.id, label: shape.label, job, status: workflow[job],
      result: evaluation.result, reason: evaluation.reason,
      needsDirect: evaluation.reason === 'low_coverage',
      stationLimited: evaluation.reason === 'station_limited',
      currentDay: evidence?.day ?? null,
      currentOrigin: evidence ? (visit ? 'visit' : 'station') : null,
      reviewedDay: reviewSource?.observation.day ?? null,
    };
  });
  rows.sort((left, right) => order.indexOf(left.job) - order.indexOf(right.job) ||
    Number(right.needsDirect) - Number(left.needsDirect) ||
    Number(right.stationLimited) - Number(left.stationLimited) ||
    (right.currentDay ?? 0) - (left.currentDay ?? 0) || left.id.localeCompare(right.id));
  const counters = Object.fromEntries(order.map(key => [key, 0]));
  for (const row of rows) counters[row.job]++;
  return {sequence: state.sequence, counters, rows};
}
