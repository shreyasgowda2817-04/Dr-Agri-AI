import {Suspense, createContext, useCallback, useContext, useLayoutEffect, useState} from 'react';
import {useLocation, useNavigate, useOutlet} from 'react-router-dom';

const Session = createContext(null);
const Covered = createContext(false);
export const useConversationCovered = () => useContext(Covered);

// Retain only the call's original routed element. This keeps its role guard,
// end-call handler and media tracks together. Never retain across accounts.
export function ConsultationOutlet({user,fallback}) {
  const owner = user?.id || user?._id || user?.sub;
  const scope = JSON.stringify([owner,user?.role,user?.is_active,user?.is_guest]);
  return <Workspace key={scope} fallback={fallback} enabled={!!owner && user.is_active!==false && !user.is_guest}/>;
}

function Workspace({enabled,fallback}) {
  const outlet = useOutlet();
  const {pathname} = useLocation();
  const navigate = useNavigate();
  const path = pathname.replace(/\/+$/, '').toLowerCase();
  const consultation = path==='/consult' || path==='/expert-dashboard';
  const [session,setSession] = useState(null);
  const away = !!session && path!==session.path;
  const register = useCallback((token,hidden) => {
    if (!enabled || !consultation) return;
    setSession({token,path,outlet,hidden});
    return () => setSession(old=>old?.token===token ? null : old);
  },[enabled,consultation,path,outlet]);
  const minimize = useCallback(hidden => {
    setSession(old=>old && old.hidden!==hidden ? {...old,hidden} : old);
  },[]);
  const restore = () => { if (away) navigate(session.path); };
  return <>
    {(consultation || session) && <Session.Provider value={{register,minimize,away,restore}}>
      <Covered.Provider value={away || (!!session && !session.hidden)}>
        <div hidden={away} className={away?'hidden':'contents'}>{away?session.outlet:outlet}</div>
      </Covered.Provider>
    </Session.Provider>}
    {/* Lazy loading another page must not suspend the active call. */}
    {!consultation && <Suspense fallback={fallback}>{outlet}</Suspense>}
    {consultation && away && <button className="mt-20 p-3 rounded-xl bg-emerald-800 text-white" onClick={restore}>
      Return to current consultation
    </button>}
  </>;
}

export function useCallWindow() {
  const host = useContext(Session);
  const [compact,setCompact] = useState(false);
  // Capture the original route once. Re-registering on navigation would
  // replace the retained outlet with the destination page.
  const [initial] = useState(()=>host?.register);
  useLayoutEffect(()=>initial?.(Symbol(),false),[initial]);
  const away = !!host?.away;
  const minimize = host?.minimize;
  useLayoutEffect(()=>{
    minimize?.(away || compact);
  },[away,compact,minimize]);
  return [away || compact, value=>{
    if (!value && away) host.restore();
    setCompact(value);
  }];
}
