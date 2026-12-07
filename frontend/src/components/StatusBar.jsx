import React from 'react';
import './StatusBar.css';

const GROUP_LABELS = { name: 'client name', ip: 'IP address', user: 'ACL user' };

/**
 * Muestra cuándo llegó el último dato, cómo se calculan los contadores y los errores.
 */
const StatusBar = ({ timestamp, settings, instance, error }) => {
  return (
    <div className="status-bar">
      {error && <p className="status-error" role="alert">{error}</p>}
      <p className="status-info">
        {timestamp
          ? <>Last update: <time dateTime={new Date(timestamp).toISOString()}>{new Date(timestamp).toLocaleTimeString()}</time></>
          : 'Waiting for data…'}
        {instance?.cluster && instance.nodes > 0 && <> · {instance.nodes} cluster nodes</>}
        {settings && (
          <> · Grouped by {GROUP_LABELS[settings.groupBy] || settings.groupBy}
            {' '}· Inactive = idle ≥ {settings.idleThresholdSeconds} s</>
        )}
      </p>
    </div>
  );
};

export default StatusBar;
