// Browser-only export. Use native PDF text for Latin lines and browser shaping for Indic scripts.
export function reportDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Date unavailable';
  return new Intl.DateTimeFormat('en-IN', {dateStyle:'medium', timeStyle:'short',
    timeZone:'Asia/Kolkata'}).format(new Date(value)) + ' IST';
}

export async function downloadPlan(rx, supplies = []) {
  const { jsPDF } = await import('jspdf');
  await document.fonts?.ready;
  const pdf = new jsPDF({unit:'pt', format:'a4', compress:true});
  const green = '#00674F';
  const ink = '#15352E';
  const ref = String(rx.call_id || rx._id || '').replace(/[^a-z0-9-]/gi,'').slice(-12).toUpperCase();
  pdf.setProperties({title:'Dr Agri AI | Crop treatment plan'});
  let y;
  const header = () => {
    pdf.setFillColor(green).rect(0,0,596,92,'F');
    pdf.setTextColor('#B8F4DB').setFont('helvetica','bold').setFontSize(12).text('DR AGRI AI',42,32);
    pdf.setFontSize(24).setTextColor('#FFFFFF').text('Crop treatment plan',42,68);
    pdf.setFontSize(10).text('REF  ' + ref,553,33,{align:'right'});
    pdf.setFont('helvetica','normal').text(reportDate(rx.created_at),553,67,{align:'right'});
    y = 126;
  };
  header();
  const space = height => {
    if (y + height > 777) { pdf.addPage(); header(); }
  };
  const canvas = document.createElement('canvas');
  canvas.width = 1530;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = '36px sans-serif';
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined,{granularity:'grapheme'}) : null;
  const line = value => {
    space(20);
    if (/^[ -~]*$/.test(value)) {
      pdf.setTextColor(ink).setFont('helvetica','normal').setFontSize(12).text(value,42,y);
    } else {
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.fillStyle = ink;
      ctx.fillText(value,0,44,1525);
      pdf.addImage(canvas.toDataURL('image/png'),'PNG',42,y-14,510,21);
    }
    y += 20;
  };
  const write = text => {
    for (const paragraph of String(text).trim().split(/\r?\n/)) {
      let row = '';
      for (const word of paragraph.trim().split(/\s+/)) {
        const next = row ? row + ' ' + word : word;
        if (ctx.measureText(next).width < 1450) { row = next; continue; }
        if (row) line(row);
        row = '';
        const parts = segmenter ? Array.from(segmenter.segment(word), part => part.segment) : [...word];
        for (const part of parts) {
          if (ctx.measureText(row + part).width >= 1450) { line(row); row = ''; }
          row += part;
        }
      }
      if (row) line(row);
    }
  };
  const section = (title, body) => {
    if (!body) return;
    space(55);
    pdf.setFont('helvetica','bold').setTextColor(green).setFontSize(10).text(title,42,y+6);
    y += 26;
    write(body);
    y += 8;
  };
  if (rx.farmer_name) section('FARMER',rx.farmer_name);
  section('ISSUED BY',rx.expert_name || 'Expert name unavailable');
  section('DIAGNOSIS',rx.diagnosis);
  section('TREATMENT NOTES',rx.notes);
  section('PRECAUTIONS',rx.precautions);
  const names = (rx.prescribed_products || []).map((id,i) =>
    rx.product_names?.[i] || supplies.find(p => (p.id || p._id) === id)?.name || 'Product reference ' + id);
  section('RECOMMENDED PRODUCTS', names.join('\n'));
  for (const [i,step] of (rx.schedule || []).entries()) {
    section('STEP ' + (i+1) + '   /   ' + reportDate(step.at), step.instruction);
  }
  if (rx.follow_up_at) section('SUGGESTED FOLLOW-UP',reportDate(rx.follow_up_at) + ' (appointment required separately)');
  const pages = pdf.getNumberOfPages();
  for (let i=1; i<=pages; i++) {
    pdf.setPage(i);
    pdf.setDrawColor('#C8DDD5').line(42,793,553,793);
    pdf.setFont('helvetica','normal').setFontSize(10).setTextColor('#48645C');
    pdf.text('Dr Agri AI    /    Private consultation record',42,814);
    pdf.text(i + ' / ' + pages,553,814,{align:'right'});
  }
  await pdf.save('Dr-Agri-AI-plan-' + ref + '.pdf',{returnPromise:true});
}
