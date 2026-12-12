import {action, e, section, select} from './dom.js';
import {surface, paint, caption} from './draw.js';
import {renderTiles} from './tile-batch.js';

function stationCard(board, go) {
  if (!board.stations?.length) return null;
  return e('li', {class: 'card station-card'}, e('div', {},
    e('h3', {}, board.stations[0].label),
    e('p', {class: 'secondary'}, '覆盖 ' +
      board.stations[0].plots.map(id => board.plots.find(plot => plot.id === id).label).join('、'))),
    action('登记共用测站观察', () => go({view: 'survey', station: board.stations[0].id})));
}

export async function scene({board, period, signal, go}) {
  const span = board.width * board.tileWidth;
  const label = board.periods.find(item => item.id === period).label;
  const map = surface('区域影像 ' + label, span, span, 'overview');
  await renderTiles(period, board.width, signal,
    (tile, x, y) => paint(map, tile, x * board.tileWidth, y * board.tileWidth));
  const compare = select('区域时期', 'period', board.periods, period);
  compare.querySelector('select').addEventListener('change', event => go({view: 'map', period: event.target.value}));
  return section('区域图斑', compare,
    e('figure', {}, map, e('figcaption', {}, '区域影像以四乘四网格显示')),
    e('ul', {class: 'plots'}, board.plots.map(plot => {
      const found = board.summary.find(item => item.id === plot.id);
      return e('li', {class: 'card'}, e('div', {}, e('h3', {}, caption(plot)),
        e('p', {}, found.stage + (found.result ? ' · ' + board.outcomes[found.result] : ''))),
        action('打开 ' + plot.label, () => go({view: 'detail', id: plot.id})));
    }), stationCard(board, go)));
}
