// Lógica pura para convertir la salida de CLIENT LIST en un resumen por grupo.

// Nombre con el que el propio watcher se identifica en Redis; sus conexiones no se cuentan.
const WATCHER_CLIENT_NAME = 'redis-watcher';

/**
 * Convierte la salida de `CLIENT LIST` en una lista de objetos campo -> valor.
 */
function parseClientList(raw) {
  return raw
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const client = {};
      line.split(' ').forEach(field => {
        const index = field.indexOf('=');
        if (index > 0) {
          client[field.slice(0, index)] = field.slice(index + 1);
        }
      });
      return client;
    });
}

/**
 * Extrae la IP de `addr` (ip:puerto). Admite IPv6, cuyo puerto va tras el último ':'.
 */
function ipOf(addr) {
  if (!addr) return null;
  const index = addr.lastIndexOf(':');
  return index > 0 ? addr.slice(0, index) : addr;
}

/**
 * Clave de agrupación de un cliente:
 * - name: lo que hay antes del primer separador en el nombre del cliente.
 * - ip: la IP de origen.
 * - user: el usuario ACL (Redis 6+).
 */
function groupKeyOf(client, { groupBy = 'name', nameSeparator = ':' } = {}) {
  let key;
  if (groupBy === 'ip') {
    key = ipOf(client.addr);
  } else if (groupBy === 'user') {
    key = client.user;
  } else {
    key = client.name ? client.name.split(nameSeparator)[0] : null;
  }
  return key || 'unknown';
}

/**
 * Agrupa los clientes. Una conexión se considera inactiva cuando lleva
 * `idleThresholdSeconds` o más sin ejecutar comandos.
 *
 * Solo devuelve agregados: nunca IPs (salvo que se agrupe por IP), puertos ni comandos.
 */
function summarizeClients(clients, { idleThresholdSeconds, groupBy, nameSeparator }) {
  const groups = {};

  for (const client of clients) {
    if (client.name === WATCHER_CLIENT_NAME) continue;

    const key = groupKeyOf(client, { groupBy, nameSeparator });
    const group = groups[key] || (groups[key] = {
      active: 0, inactive: 0, ageSum: 0, idleSum: 0, count: 0,
    });
    const age = parseInt(client.age, 10) || 0;
    const idle = parseInt(client.idle, 10) || 0;

    group.count += 1;
    group.ageSum += age;
    group.idleSum += idle;
    if (idle >= idleThresholdSeconds) {
      group.inactive += 1;
    } else {
      group.active += 1;
    }
  }

  const summary = {};
  for (const key of Object.keys(groups).sort()) {
    const { active, inactive, ageSum, idleSum, count } = groups[key];
    summary[key] = {
      active,
      inactive,
      totalConnections: count,
      ageAvg: (ageSum / count).toFixed(2),
      idleAvg: (idleSum / count).toFixed(2),
    };
  }
  return summary;
}

/**
 * Lee la salida de `CLUSTER NODES` y devuelve los nodos accesibles.
 * Formato de cada línea: <id> <ip:port@cport[,hostname]> <flags> ...
 */
function parseClusterNodes(raw) {
  return raw
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [id, address, flags] = line.split(' ');
      const hostPort = address.split('@')[0];
      const index = hostPort.lastIndexOf(':');
      return {
        id,
        host: hostPort.slice(0, index),
        port: parseInt(hostPort.slice(index + 1), 10),
        flags: flags.split(','),
      };
    })
    .filter(node => node.host && node.port
      && !node.flags.includes('fail')
      && !node.flags.includes('noaddr')
      && !node.flags.includes('handshake'));
}

module.exports = {
  WATCHER_CLIENT_NAME,
  parseClientList,
  groupKeyOf,
  summarizeClients,
  parseClusterNodes,
};
