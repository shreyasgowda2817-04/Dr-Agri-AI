import FarmBriefing from './FarmBriefing';
import PersonalPlan from './PersonalPlan';
import { entryAmount } from './mitraRecords';
import { useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import api from '../../services/api';
import { addItem, setCartState } from '../../store/slices/cartSlice';
import { routes, record } from './actions';
export const pill =
  'inline-flex items-center justify-center gap-2 min-h-11 rounded-xl border border-emerald-700/25 dark:border-emerald-300/30 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900 px-3 font-semibold disabled:opacity-50';
const box =
  'rounded-xl border border-emerald-800/15 dark:border-white/20 bg-emerald-50/60 dark:bg-white/5 p-3 space-y-2 leading-relaxed';
const field =
  'w-full rounded-lg bg-white dark:bg-slate-900 border border-slate-400 p-2';
const money = (n) =>
  n == null
    ? '—'
    : Number(n).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
const date = (d) =>
  d
    ? new Date(d).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }) + ' IST'
    : '';
export function QuickActionButton({ action, lang, close }) {
  if (!Object.hasOwn(routes, action)) return null;
  return (
    <Link className={pill} onClick={close} to={routes[action][0]}>
      {lang(routes[action][1])}
    </Link>
  );
}
function ProductCard({ row: p, close, compare, lang, member, requestKey }) {
  const [status, set] = useState('');
  const dispatch = useDispatch();
  async function add() {
    if (status) return;
    set('Adding…');
    try {
      if (member) {
        const response = await api.post('/chat/cart', {
          key: requestKey,
          product_id: String(p.id),
          confirmed: true,
        });
        dispatch(setCartState(response.data));
      } else dispatch(addItem({ ...p, quantity: 1, _openDrawer: false }));
      set('Added');
      if (member) record('cart');
    } catch {
      set('Check cart before retrying');
    }
  }
  return (
    <>
      <div className="flex gap-3">
        {/^https:\/\//.test(p.image_url) && (
          <img
            loading="lazy"
            className="rounded-lg size-16 object-contain bg-white"
            alt=""
            referrerPolicy="no-referrer"
            src={p.image_url}
          />
        )}
        <div>
          <strong>{p.name}</strong>
          <p>
            {money(p.price)} · {p.pack_size || p.unit} ·{' '}
            {p.stock_quantity ?? '—'} in stock
          </p>
          {p.mrp_verified && p.original_price > p.price && (
            <s>{money(p.original_price)}</s>
          )}
          {p.review_count > 0 && p.average_rating > 0 && (
            <p>
              ★ {p.average_rating} ({p.review_count})
            </p>
          )}
          <p>{p.seller_name}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          to={'/marketplace/product/' + encodeURIComponent(p.id)}
          className={pill}
          onClick={() => {
            if (member) record('product');
            close();
          }}
        >
          {lang('View product|ವಿವರ|उत्पाद देखें')}
        </Link>
        {!p.variants?.length && (
          <button
            className={pill}
            disabled={!(p.stock_quantity > 0) || !!status}
            onClick={add}
          >
            {status || lang('Add to cart|ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಿ|कार्ट में डालें')}
          </button>
        )}
        <button className={pill} onClick={() => compare(p)}>
          {lang('Compare|ಹೋಲಿಸಿ|तुलना')}
        </button>
      </div>
    </>
  );
}
function WeatherCard({ row: w }) {
  const d = w.daily,
    c = w.current;
  return (
    <>
      <strong>
        {w.location_name} · {c?.temperature_2m ?? '—'} °C
      </strong>
      <p>
        Humidity {c?.relative_humidity_2m ?? '—'}% · Wind{' '}
        {c?.wind_speed_10m ?? '—'} km/h
      </p>
      <p>
        {w.is_stale ? 'Cached · ' : ''}
        {w.source || 'Source unavailable'} ·{' '}
        {date(w.fetched_at) || 'Time unknown'}
      </p>
      <details>
        <summary className="cursor-pointer py-2">
          Forecast · Rain chance
        </summary>
        {d?.time?.slice(0, 7).map((v, i) => (
          <p key={v}>
            {v} · {d.temperature_2m_min?.[i]}–{d.temperature_2m_max?.[i]} °C ·{' '}
            {d.precipitation_probability_max?.[i] ?? '—'}%
          </p>
        ))}
      </details>
    </>
  );
}
function MarketPriceCard({ row: r }) {
  const old = !Date.parse(r.date) || Date.now() - Date.parse(r.date) > 86400000;
  return (
    <>
      <strong>
        {r.commodity} · {r.market}, {r.district}
      </strong>
      <p>
        {r.modal_price > 0
          ? money(r.modal_price) + ' / ' + (r.unit || 'unit unknown')
          : 'No quote'}
      </p>
      <p>
        {old
          ? 'Older or undated quote · '
          : r.price_status === 'recorded'
            ? 'Recorded · '
            : ''}
        {r.grade && r.grade + ' · '}
        {r.date || 'Unknown date'} ·{' '}
        {r.source || 'Dr Agri AI market feed · origin unavailable'}
      </p>
    </>
  );
}
function CropDiagnosisCard({ row: r, close, lang }) {
  return (
    <>
      <strong>
        {r.crop_name} ·{' '}
        {r.is_uncertain ? 'Uncertain' : r.disease_name?.replaceAll('_', ' ')}
      </strong>
      <p>{date(r.created_at)}</p>
      <p>
        {lang(
          'Possible diagnosis only. Confirm with an expert before treatment.|ಚಿಕಿತ್ಸೆಗೆ ಮೊದಲು ತಜ್ಞರನ್ನು ಕೇಳಿ.|उपचार से पहले विशेषज्ञ से पूछें।',
        )}
      </p>
      {!r.is_uncertain &&
        ['symptoms_observed', 'prevention'].map(
          (k) =>
            Array.isArray(r[k]) &&
            r[k].length > 0 && (
              <p key={k}>
                <strong>
                  {k === 'prevention' ? 'Prevention' : 'Observed symptoms'}{' '}
                </strong>
                {r[k]
                  .filter((x) => typeof x === 'string' && !/\d/.test(x))
                  .slice(0, 2)
                  .join(' · ')}
              </p>
            ),
        )}
      {r.id && (
        <Link
          className={pill}
          onClick={close}
          to={'/reports/' + encodeURIComponent(r.id)}
        >
          {lang('Detailed report|ವರದಿ|रिपोर्ट')}
        </Link>
      )}
    </>
  );
}
function OrderTrackingCard({ row: r }) {
  return (
    <>
      <strong>{r.order_ref}</strong>
      <p>
        {r.delivery_status || r.status} · {money(r.total_amount)}
      </p>
      {date(r.created_at)}
    </>
  );
}
function FinanceSummaryCard({ row: r }) {
  return (
    <>
      <strong>
        {r.month} {r.crop}
      </strong>
      <p>
        Income {money(r.income)} · Expenses {money(r.expenses)}
      </p>
      <b>Net {money(r.net)}</b>
      <div>
        <a
          className={pill}
          download="farm-summary.csv"
          href={
            'data:text/csv;charset=utf-8,' +
            encodeURIComponent(
              'Month,Crop,Income INR,Expenses INR,Net INR\n' +
                [r.month, r.crop || 'All', r.income, r.expenses, r.net].join(
                  ',',
                ),
            )
          }
        >
          Download summary
        </a>
      </div>
    </>
  );
}
function ExpertBookingCard({ row: r }) {
  return (
    <>
      {date(r.scheduled_time)} · {r.status}
    </>
  );
}
function SupportTicketCard({ row: r }) {
  return (
    <>
      {r.subject} · {r.status}
      <p>{r.id}</p>
    </>
  );
}
function RecordCard({ row: r }) {
  return (
    <>
      {r.name && (
        <p>
          {r.name} · {money(r.price)} {r.quantity && ' × ' + r.quantity}
        </p>
      )}
      {r.title || r.title_key || r.crop_name} {r.crop_stage}{' '}
      {r.age_days != null && ' · ' + r.age_days + ' days'}
      <p>{date(r.scheduled_date || r.created_at)}</p>
    </>
  );
}
function ConfirmEntry({ msg, transcript, lang }) {
  const ticket = msg.intent === 'complaint';
  const [description, set] = useState(ticket ? '' : msg.query);
  const [share, consent] = useState(false);
  const [crop, choose] = useState('');
  const [status, note] = useState('');
  const busy = useRef(false);
  const income = /income|revenue|ಆದಾಯ|आय|आमदनी/i.test(msg.query);
  const expense = /expense|spent|ಖರ್ಚ|खर्च|kharch/i.test(msg.query);
  const [kind, setKind] = useState(income === expense ? '' : income ? 'income' : 'expense');
  const revenue = kind === 'income';
  const [value, setValue] = useState(() => ticket ? '' : entryAmount(msg.query));
  const amount = Number(value);
  const valid = kind && /^\d+(?:\.\d{1,2})?$/.test(value) && amount > 0 && Number.isFinite(amount);
  if (!ticket && !msg.params?.entry_review) return null;
  async function save() {
    if (busy.current) return;
    busy.current = true;
    note(lang('Saving…|ಉಳಿಸಲಾಗುತ್ತಿದೆ…|सहेजा जा रहा है…'));
    try {
      const { data } = ticket
        ? await api.post('/chat/ticket', {
            description,
            key: msg.id,
            share,
            transcript: share ? transcript : '',
          })
        : await api.post(revenue ? '/finance/revenues' : '/finance/expenses', {
            amount,
            crop_name: crop || undefined,
            category: /fertili|ಗೊಬ್ಬರ|खाद/i.test(description) ? 'Fertilizer' : 'Other',
            description,
            idempotency_key: msg.id,
          });
      note(ticket ? 'Ticket created · ' + data.id : lang('Entry saved|ಉಳಿಸಲಾಗಿದೆ|दर्ज किया गया'));
    } catch {
      note(lang('Unable to confirm. Check existing records before retrying.|ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುವ ಮೊದಲು ದಾಖಲೆ ಪರಿಶೀಲಿಸಿ.|फिर कोशिश करने से पहले रिकॉर्ड देखें।'));
    }
  }
  return (
    <section className={box}>
      <strong>
        {ticket
          ? 'New support ticket'
          : lang('Review today’s entry|ಇಂದಿನ ದಾಖಲೆ ಪರಿಶೀಲಿಸಿ|आज की प्रविष्टि जाँचें')}
      </strong>
      {!status && (
        <>
          {!ticket && <>
            <select className={field} aria-label={lang('Entry type|ವಿಧ|प्रकार')} value={kind} onChange={e => setKind(e.target.value)}>
              <option value="">{lang('Choose entry type|ವಿಧ ಆಯ್ಕೆ ಮಾಡಿ|प्रकार चुनें')}</option>
              <option value="expense">{lang('Expense|ಖರ್ಚು|खर्च')}</option>
              <option value="income">{lang('Income|ಆದಾಯ|आय')}</option>
            </select>
            <label className="block">{lang('Amount in rupees|ಮೊತ್ತ ರೂಪಾಯಿಗಳಲ್ಲಿ|राशि रुपये में')}
              <input className={field} inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} />
            </label>
          </>}
          <textarea
            aria-label="Description"
            className={field}
            placeholder="Briefly describe the problem"
            maxLength={900}
            value={description}
            onChange={(e) => set(e.target.value)}
          />
          {ticket ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={share}
                  onChange={(e) => consent(e.target.checked)}
                />{' '}
                Share recent messages with support
              </label>
              {share && (
                <pre className="whitespace-pre-wrap font-sans">
                  {transcript}
                </pre>
              )}
            </>
          ) : (
            <input
              className={field}
              value={crop}
              aria-label="Crop"
              placeholder={revenue ? lang('Crop (required)|ಬೆಳೆ (ಅಗತ್ಯ)|फसल (ज़रूरी)') : lang('Crop (optional)|ಬೆಳೆ (ಐಚ್ಛಿಕ)|फसल (वैकल्पिक)')}
              onChange={(e) => choose(e.target.value)}
            />
          )}
          <button
            disabled={
              ticket ? description.trim().length < 6 : !valid || (revenue && !crop.trim())
            }
            className={pill}
            onClick={save}
          >
            {ticket ? 'Confirm and submit' : lang('Confirm and record|ದೃಢೀಕರಿಸಿ ಉಳಿಸಿ|पुष्टि करके दर्ज करें')}
          </button>
        </>
      )}
      <p role="status">{status}</p>
    </section>
  );
}
export function Cards({ msg, lang, close, member, transcript, active, allow }) {
  const [pair, set] = useState([]);
  function compare(p) {
    set((old) =>
      old.includes(p) ? old.filter((x) => x !== p) : [...old.slice(-1), p],
    );
    if (member) record('compare');
  }
  const Card =
    {
      price_history: MarketPriceCard,
      products: ProductCard,
      orders: OrderTrackingCard,
      weather: WeatherCard,
      prices: MarketPriceCard,
      history: CropDiagnosisCard,
      finance: FinanceSummaryCard,
      appointments: ExpertBookingCard,
      tickets: SupportTicketCard,
    }[msg.intent] || RecordCard;
  return (
    <div className="space-y-2">
      {msg.state === 'unavailable' && (
        <p>
          {lang(
            'Live data unavailable. Please try later.|ಮಾಹಿತಿ ಸಿಗುತ್ತಿಲ್ಲ.|जानकारी उपलब्ध नहीं है।',
          )}
        </p>
      )}
      {msg.state === 'location' && (
        <p>
          {lang(
            'Which town? Try “Weather in Mysuru”.|ಯಾವ ಊರು? ಉದಾ. ಮೈಸೂರು ಹವಾಮಾನ|कौन सा शहर?',
          )}
        </p>
      )}
      {msg.state === 'empty' && (
        <p>{lang('No matching records.|ವಿವರಗಳಿಲ್ಲ.|कोई रिकॉर्ड नहीं मिला।')}</p>
      )}
      {msg.needs_permission && active && (
        <button className={pill} onClick={allow}>
          {lang('Use my records for this answer|ನನ್ನ ವಿವರ ಬಳಸಿ|मेरा रिकॉर्ड देखें')}
        </button>
      )}
      {msg.params?.briefing && <FarmBriefing data={msg.params.briefing} lang={lang} />}
      {msg.params?.personal && <PersonalPlan key={msg.params.plan?.id || msg.id} personal={msg.params.personal} plan={msg.params.plan} active={active} lang={lang} member={member} close={close} />}
      {msg.rows?.map((r, i) => (
        <section className={box} key={i}>
          <Card
            row={r}
            requestKey={msg.id}
            lang={lang}
            close={close}
            member={member}
            compare={compare}
          />
        </section>
      ))}
      {pair.length > 0 && (
        <section className={box}>
          <strong>
            {pair.length === 1 ? 'Choose another product' : 'Price comparison'}
          </strong>
          {pair.map((p) => (
            <p key={p.id}>
              {p.name} · {money(p.price)} / {p.pack_size || p.unit || 'pack'} ·{' '}
              {p.stock_quantity} left
            </p>
          ))}
        </section>
      )}
      {member &&
        active &&
        (msg.intent === 'finance' || (msg.intent === 'complaint' && transcript != null)) &&
        !msg.needs_permission && (
          <ConfirmEntry key={msg.id} msg={msg} transcript={transcript} lang={lang} />
        )}
      <div className="flex gap-2 flex-wrap">
        {msg.actions?.map((a) => (
          <QuickActionButton key={a} action={a} lang={lang} close={close} />
        ))}
      </div>
    </div>
  );
}
