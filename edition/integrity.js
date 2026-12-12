import {plots} from '../imagery/region.js';
import {judge} from '../assessment/explain.js';
import {currentReview, currentVisit, resolveObservation} from '../survey/records.js';

function invariant(value, id, label) {
  if (!value) throw new Error(id + ' 的' + label + '与观测记录不一致');
}

function verifyPlot(state, id, data) {
  invariant(data.revision === data.visits.length +
    data.events.filter(event => event.kind !== 'visit').length, id, '图斑版次');
  invariant(data.events.length === data.revision &&
    data.events.every((event, index) => event.revision === index + 1), id, '判读事件版次');
  let earlier = 0;
  data.visits.forEach(visit => {
    invariant(data.events.some(event => event.kind === 'visit' && event.id === visit.id), id, '现场记录事件');
    invariant(Number.isInteger(visit.day) && visit.day > earlier && visit.day <= 31, id, '现场记录时序');
    earlier = visit.day;
  });
  for (const event of data.events) {
    if (event.kind === 'visit') {
      invariant(event.id === id + ':' + event.revision &&
        data.visits.some(visit => visit.id === event.id), id, '现场记录编号');
    } else {
      const record = state.stations.records[event.id];
      invariant(record && record.scope.some(part => part.plot === id), id, '测站证据引用');
    }
  }
  if (data.review) {
    const source = currentReview(data) ? resolveObservation(state, id, data.review.observation) : true;
    invariant(source, id, '判读取据');
  }
  const review = currentReview(data);
  if (review) {
    const evidence = judge(plots[id], currentVisit(data) ??
      resolveObservation(state, id, review.observation)?.observation);
    invariant(evidence.result === review.result && evidence.reason === review.reason, id, '现行结论');
  }
}

export function verify(state) {
  for (const [id, plot] of Object.entries(state.plots)) verifyPlot(state, id, plot);
  const seen = new Set();
  for (const [id, record] of Object.entries(state.editions)) {
    invariant(id === record.id && record.basedOn <= state.sequence, id, '签发凭证');
    invariant(!seen.has(record.signature), id, '成果重复签发');
    seen.add(record.signature);
    for (const row of record.rows) {
      const storedVisit = state.plots[row.id].visits
        .find(visit => visit.id === row.observation.id);
      const storedStation = state.stations.records[row.observation.id];
      const stored = storedVisit ?? (storedStation ? row.observation : null);
      invariant(stored && stored.day === row.observation.day
        && stored.result === row.observation.result, id, '现场证据');
      const evidence = judge(plots[row.id], row.observation);
      invariant(evidence.result === row.review.result && evidence.reason === row.review.reason,
        id, '签发时判读');
    }
  }
}
