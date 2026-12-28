import {useState, useEffect, useRef} from 'react';
import {createPortal} from 'react-dom';
import {Leaf, ChevronDown, PhoneOff, PhoneCall, Video, MessageSquare} from 'lucide-react';
import './CallSurface.css';

export function CallSurface({root, compact, children, ...props}) {
  useEffect(() => {
    if (compact) return;
    const viewport = window.visualViewport;
    const app = document.getElementById('root');
    const previous = document.body.style.overflow;
    const inert = app?.inert;
    const focus = document.activeElement;
    const el = root.current;
    const resize = () => {
      el.style.height = (viewport?.height || innerHeight) + 'px';
      el.style.top = (viewport?.offsetTop || 0) + 'px';
    };
    resize();
    document.body.style.overflow = 'hidden';
    if (app) app.inert = true;
    el.focus();
    viewport?.addEventListener('resize',resize);
    viewport?.addEventListener('scroll',resize);
    window.addEventListener('resize',resize);
    return () => {
      viewport?.removeEventListener('resize',resize);
      viewport?.removeEventListener('scroll',resize);
      window.removeEventListener('resize',resize);
      document.body.style.overflow = previous;
      if (app) app.inert = inert;
      focus?.focus?.({preventScroll:true});
    };
  }, [compact,root]);
  return createPortal(<div {...props} ref={root} tabIndex={-1} role={compact?'region':'dialog'}
    aria-modal={compact?undefined:true} aria-label="Dr Agri AI consultation"
    className={'ag-call'+(compact?' ag-compact':'')}>{children}</div>, document.body);
}

export function Identity({name,status,live,children}) {
  const initials = name.replace(/^Dr\.?\s+/i,'').trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
  return <div className="ag-id">
    <div className="ag-avatar">{initials}<i data-live={live}/></div>
    <h2>{name}</h2><span role="status">{status}</span>{children}
  </div>;
}

export function SelfView({children, hidden, draggable}) {
  const drag = useRef(null);
  const [pos,setPos] = useState(null);
  function move(el,x,y) {
    const area = el.parentElement;
    const fraction = (offset,space) => Math.max(0,Math.min(1,(offset-12)/Math.max(1,space-24)));
    setPos({x:fraction(x,area.clientWidth-el.offsetWidth), y:fraction(y,area.clientHeight-el.offsetHeight)});
  }
  const style = pos && draggable ? {
    left:'calc('+pos.x*100+'% + '+(12-pos.x*24)+'px)',
    top:'calc('+pos.y*100+'% + '+(12-pos.y*24)+'px)',
    transform:'translate('+(-pos.x*100)+'%, '+(-pos.y*100)+'%)'
  } : undefined;
  return <div hidden={hidden} className="ag-self" style={style} tabIndex={draggable?0:-1}
    aria-label={draggable?'Your video. Drag or use arrow keys to move.':'Your video'}
    onPointerDown={e=>{
      if (!draggable) return;
      const rect=e.currentTarget.getBoundingClientRect();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={x:e.clientX-rect.left,y:e.clientY-rect.top};
    }}
    onLostPointerCapture={()=>{drag.current=null;}}
    onPointerMove={e=>{
      if (!drag.current || !draggable) return;
      const rect=e.currentTarget.parentElement.getBoundingClientRect();
      move(e.currentTarget,e.clientX-rect.left-drag.current.x,e.clientY-rect.top-drag.current.y);
    }}
    onKeyDown={e=>{
      if (!draggable || !e.key.startsWith('Arrow')) return;
      e.preventDefault();
      const rect=e.currentTarget.getBoundingClientRect(), area=e.currentTarget.parentElement.getBoundingClientRect();
      move(e.currentTarget,rect.left-area.left+(e.key==='ArrowLeft'?-24:e.key==='ArrowRight'?24:0),
        rect.top-area.top+(e.key==='ArrowUp'?-24:e.key==='ArrowDown'?24:0));
    }}>{children}<small>You</small></div>;
}

export function IncomingCall({call,queue,select,wait,accept,decline}) {
  const [small,setSmall]=useState(false);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const root=useRef(null);
  const Icon=call.callType==='audio'?PhoneCall:call.callType==='text'?MessageSquare:Video;
  const label=type=>type==='audio'?'Voice':type==='text'?'Text':'Video';
  async function respond(action) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try { setFailed(await action(call.id)===false); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  return <CallSurface root={root} compact={small}>
    {small ? <button className="ag-mini" onClick={()=>setSmall(false)}><Icon size={18}/> {call.farmerName} · Incoming</button> :
    <div className="ag-ring">
      <section>
        <header><Leaf size={19}/> Dr Agri AI <button aria-label="Minimize invitation" onClick={()=>setSmall(true)}><ChevronDown/></button></header>
        <div className="ag-type"><Icon size={17}/> Incoming {label(call.callType).toLowerCase()} consultation</div>
        <Identity name={call.farmerName||'Farmer'} status={'Ringing · '+wait}/>
        {call.crop_issue && <p>{call.crop_issue}</p>}
        {failed && <p role="alert">Could not confirm. Check your connection and retry.</p>}
        {queue.length>1 && <div className="ag-queue">
          <small>Other queued requests: +{queue.length-1} in queue</small>
          {queue.filter(item=>item.id!==call.id).map(item=><button disabled={busy} key={item.id} onClick={()=>select(item)}>
            {item.farmerName} • {label(item.callType)}
          </button>)}
        </div>}
        <footer>
          <button disabled={busy} onClick={()=>respond(decline)}><PhoneOff size={20}/>Decline</button>
          <button disabled={busy} onClick={()=>respond(accept)}><Icon size={20}/>Accept Consultation</button>
        </footer>
      </section>
    </div>}
  </CallSurface>;
}
