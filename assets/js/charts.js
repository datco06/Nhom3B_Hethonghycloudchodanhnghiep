const number = value => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function trafficChart(series) {
  if (!series) return '<div class="chart-empty"><i data-lucide="chart-no-axes-combined"></i><p>Chưa có dữ liệu giám sát</p><small>Chờ tích hợp API lưu lượng mạng</small></div>';
  const width = 640, height = 175, left = 36, right = 12, top = 12, bottom = 25;
  const x = i => left + i * (width - left - right) / (series.incoming.length - 1);
  const y = v => height - bottom - v / 80 * (height - top - bottom);
  const path = values => values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return `<svg class="traffic-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Biểu đồ lưu lượng mẫu. Đơn vị Mbps.">
    <defs><linearGradient id="traffic-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#8c79f6" stop-opacity=".26"/><stop offset="100%" stop-color="#8c79f6" stop-opacity="0"/></linearGradient></defs>
    ${[0,20,40,60,80].map(v => `<line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" class="grid-line"/><text x="23" y="${y(v)+4}" text-anchor="end">${v}</text>`).join('')}
    <path d="${path(series.incoming)} L${x(series.incoming.length-1)},${height-bottom} L${left},${height-bottom} Z" fill="url(#traffic-fill)"/>
    <path d="${path(series.incoming)}" class="line-in"/><path d="${path(series.outgoing)}" class="line-out"/>
    ${series.incoming.map((v,i) => `<circle cx="${x(i)}" cy="${y(v)}" r="7" class="chart-point" tabindex="0"><title>Điểm ${i+1}: nhận ${v} Mbps, gửi ${series.outgoing[i]} Mbps (mô phỏng)</title></circle>`).join('')}
    ${series.labels.map((label,i) => `<text x="${left+i*(width-left-right)/(series.labels.length-1)}" y="${height-4}" text-anchor="middle">${label}</text>`).join('')}
  </svg>`;
}

export function inventoryChart(items) {
  if (!items?.length) return '<div class="chart-empty">Chưa có dữ liệu tồn kho để biểu diễn.</div>';
  const categories = new Map();
  items.forEach(item => categories.set(item.category, (categories.get(item.category) || 0) + item.quantity));
  const max = Math.max(...categories.values(), 1);
  return `<div class="bar-chart" role="img" aria-label="Số lượng tồn kho theo danh mục">${[...categories].map(([name,value],i) => `<div class="bar-row"><span>${escape(name)}</span><div class="bar-track"><div class="bar-fill color-${i%4}" style="width:${value/max*100}%"></div></div><b>${number(value)}</b></div>`).join('')}</div>`;
}

export function sparkline(values, tone = 'purple') {
  return `<svg viewBox="0 0 100 32" class="sparkline ${tone}" aria-hidden="true"><path d="${values.map((v,i)=>`${i?'L':'M'}${i*100/(values.length-1)},${32-v}`).join(' ')}"/></svg>`;
}
