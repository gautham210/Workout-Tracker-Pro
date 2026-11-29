import { useCallback, useEffect, useRef } from 'react';

// One SpeechRecognition instance per mount; aborted on unmount; a second tap stops listening.
export function useDictation(onError) {
  const instance = useRef(null);
  const pending = useRef(null);
  useEffect(() => () => {
    pending.current?.('');
    pending.current = null;
    try { instance.current?.abort(); } catch { /* already stopped */ }
    instance.current = null;
  }, []);
  return useCallback(() => new Promise((resolve) => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) { onError('Voice input is not supported by this browser.'); resolve(''); return; }
    if (pending.current) { try { instance.current?.stop(); } catch { /* ignore */ } resolve(''); return; }
    if (!instance.current) {
      const recognition = new Recognition();
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      const settle = (text) => { const done = pending.current; pending.current = null; done?.(text); };
      recognition.onresult = (event) => settle(event.results?.[0]?.[0]?.transcript || '');
      recognition.onerror = (event) => { if (event?.error !== 'aborted' && event?.error !== 'no-speech') onError('Voice input could not be captured.'); settle(''); };
      recognition.onend = () => settle('');
      instance.current = recognition;
    }
    instance.current.lang = navigator.language || 'en-US';
    pending.current = resolve;
    try { instance.current.start(); } catch { pending.current = null; onError('Voice input could not start.'); resolve(''); }
  }), [onError]);
}
