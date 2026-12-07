import React, { useEffect, useState } from 'react';
import ConnectionsList from './components/ConnectionsList';
import ConnectionsChart from './components/ConnectionsChart';
import StatusBar from './components/StatusBar';
import { useConnectionsStream } from './services/redisService';
import './App.css';

const App = () => {
  // Una sola suscripción compartida por la lista y el gráfico
  const { snapshot, streamError } = useConnectionsStream();
  const [selectedInstance, setSelectedInstance] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState(null);

  const instances = snapshot.instances;
  const instance = instances.find(i => i.name === selectedInstance) || instances[0];

  // Si la instancia elegida desaparece de la configuración, volver a la primera
  useEffect(() => {
    if (selectedInstance && !instances.some(i => i.name === selectedInstance)) {
      setSelectedInstance(null);
    }
  }, [instances, selectedInstance]);

  const handleSelectInstance = (name) => {
    setSelectedInstance(name);
    setSelectedGroup(null);
  };

  return (
    <div className="app-container">
      <h1>Redis Connections</h1>

      {instances.length > 1 && (
        <nav className="instance-tabs" aria-label="Redis instances">
          {instances.map(({ name, error, cluster }) => (
            <button
              key={name}
              type="button"
              className={`instance-tab${instance?.name === name ? ' selected' : ''}${error ? ' failing' : ''}`}
              aria-pressed={instance?.name === name}
              onClick={() => handleSelectInstance(name)}
            >
              {name}{cluster ? ' (cluster)' : ''}
            </button>
          ))}
        </nav>
      )}

      <StatusBar
        timestamp={snapshot.timestamp}
        settings={snapshot.settings}
        instance={instance}
        error={streamError || instance?.error}
      />

      {instance && (
        <ConnectionsList
          connections={instance.connections}
          selectedGroup={selectedGroup}
          onSelectGroup={setSelectedGroup}
        />
      )}

      {instance && selectedGroup && (
        <ConnectionsChart
          instanceName={instance.name}
          group={selectedGroup}
          snapshot={snapshot}
        />
      )}
    </div>
  );
};

export default App;
