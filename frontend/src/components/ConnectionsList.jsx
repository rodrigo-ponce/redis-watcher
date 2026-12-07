import React from 'react';
import './ConnectionsList.css';
import { formatTime } from '../utils/timeUtils';

const ConnectionsList = ({ connections, selectedGroup, onSelectGroup }) => {
  const entries = Object.entries(connections);

  if (entries.length === 0) {
    return <p className="connections-empty">No client connections to show.</p>;
  }

  return (
    <div className="cards-container">
      {entries.map(([group, { active, inactive, ageAvg, idleAvg, totalConnections }]) => (
        <button
          key={group}
          type="button"
          className={`card${selectedGroup === group ? ' selected' : ''}`}
          aria-pressed={selectedGroup === group}
          onClick={() => onSelectGroup(group)}
        >
          <h2>{group}</h2>
          <div className="card-info">
            <p><strong>Total Connections:</strong> {totalConnections}</p>
            <p><strong>Active Connections:</strong> {active}</p>
            <p><strong>Inactive Connections:</strong> {inactive}</p>
            <p><strong>Average Age:</strong> {formatTime(parseFloat(ageAvg))}</p>
            <p><strong>Average Idle:</strong> {formatTime(parseFloat(idleAvg))}</p>
          </div>
        </button>
      ))}
    </div>
  );
};

export default ConnectionsList;
