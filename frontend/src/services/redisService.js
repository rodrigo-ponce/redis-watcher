import { useEffect, useState } from 'react';

const STREAM_URL = '/api/connections/stream';

const EMPTY_SNAPSHOT = { timestamp: null, settings: null, instances: [] };

/**
 * Se suscribe al stream de conexiones del backend (Server-Sent Events).
 * Devuelve el último resultado y, aparte, si se ha perdido la conexión con el servidor.
 */
export const useConnectionsStream = () => {
  const [snapshot, setSnapshot] = useState(EMPTY_SNAPSHOT);
  const [streamError, setStreamError] = useState(null);

  useEffect(() => {
    const source = new EventSource(STREAM_URL);

    source.onmessage = (event) => {
      setSnapshot(JSON.parse(event.data));
      setStreamError(null);
    };
    source.onerror = () => {
      // EventSource reintenta solo; mientras tanto se avisa en la interfaz.
      setStreamError('Lost connection to the server. Retrying…');
    };

    return () => source.close();
  }, []);

  return { snapshot, streamError };
};

/**
 * Histórico guardado en el backend para un grupo de conexiones de una instancia.
 */
export const fetchHistory = async (instance, group, { signal } = {}) => {
  const params = new URLSearchParams({ instance, group });
  const response = await fetch(`/api/history?${params}`, { signal });
  if (!response.ok) {
    throw new Error(`Failed to load history (${response.status})`);
  }
  return response.json();
};
