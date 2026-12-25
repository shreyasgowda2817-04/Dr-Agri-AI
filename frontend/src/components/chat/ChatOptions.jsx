import { useRef, useState } from 'react';
import { EllipsisVertical, X } from 'lucide-react';

export default function ChatOptions({ title, closeLabel, children, answer = false }) {
  const dialog = useRef(null);
  const [open, setOpen] = useState(false);
  const close = () => {
    if (dialog.current.close) dialog.current.close();
    else dialog.current.open = false;
    setOpen(false);
  };
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={title}
        className={'grid size-11 place-items-center rounded-full hover:bg-emerald-500/10 ' +
          (answer ? 'absolute top-1 right-0 text-gray-500 dark:text-gray-300' : '')}
        onClick={() => {
          setOpen(true);
          if (dialog.current.showModal) dialog.current.showModal();
          else dialog.current.open = true;
          dialog.current.scrollTop = 0;
        }}>
        <EllipsisVertical size={21} />
      </button>
      <dialog ref={dialog} aria-label={title} onClose={() => setOpen(false)} onKeyDown={e => e.stopPropagation()}
        onClick={event => { if (event.target === dialog.current) close(); }}
        className="m-auto mt-auto mb-0 sm:mb-auto w-full max-w-md max-h-[80dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-xl backdrop:bg-black/40">
        <div className="sticky top-0 z-10 flex items-center justify-between bg-white dark:bg-gray-900 px-5 py-2 border-b border-gray-200 dark:border-gray-700">
          <h2 className="font-bold text-lg">{title}</h2>
          <button type="button" aria-label={closeLabel} className="size-11 grid place-items-center" onClick={close}><X size={20}/></button>
        </div>
        <div className="p-5 space-y-4 text-base [&_button]:min-h-11 [&_a]:min-h-11 [&_a]:inline-flex [&_a]:items-center" style={{paddingBottom:'max(20px, env(safe-area-inset-bottom))'}}>
          {open && children(close)}
        </div>
      </dialog>
    </>
  );
}
