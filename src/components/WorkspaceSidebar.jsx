import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from './Icon';

export default function WorkspaceSidebar({children, title}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null);
  const {pathname} = useLocation();
  useEffect(()=>{
    const main = document.querySelector('.admin-workspace main');
    main?.focus({preventScroll:true});
    window.scrollTo(0,0);
  },[pathname]);
  function close() {
    setOpen(false);
    trigger.current.focus();
  }
  return <aside className="admin-sidebar" onKeyDown={event=>{
    if(open && event.key==='Escape') close();
  }}>
    <div className="workspace-mobile">
      <strong>{title}</strong>
      <button type="button" className="button" ref={trigger} onClick={()=>setOpen(!open)}
        aria-expanded={open} aria-controls="workspace-links">
        <Icon name={open?'close':'menu'} />{open?'Cerrar':'Menú'}
      </button>
    </div>
    <div className={open?'workspace-links expanded':'workspace-links'} id="workspace-links"
      onClick={event=>{if(open && event.target.closest('a')) close();}}>
      {children}
    </div>
  </aside>;
}
