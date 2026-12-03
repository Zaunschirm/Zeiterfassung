import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export default function DisplayFrameBridge() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    window.parent.postMessage({type:'hbz-display-route',hash:`#${location.pathname}${location.search}${location.hash}`}, window.location.origin);
  }, [location]);
  useEffect(() => {
    const receive = (event) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === 'hbz-display-mode' && ['desktop','app'].includes(event.data.mode)) document.documentElement.dataset.desktopView = event.data.mode;
      if (event.data?.type === 'hbz-display-navigate' && typeof event.data.path === 'string'
        && event.data.path.startsWith('/') && !event.data.path.startsWith('//') && event.data.path.length < 2000) navigate(event.data.path, {replace:true});
    };
    window.addEventListener('message', receive);
    window.parent.postMessage({type:'hbz-display-ready'}, window.location.origin);
    return () => window.removeEventListener('message', receive);
  }, [navigate]);
  return null;
}
