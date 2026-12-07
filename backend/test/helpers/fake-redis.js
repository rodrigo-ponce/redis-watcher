// Servidor RESP mínimo para tests: responde a CLIENT LIST y CLUSTER NODES
// con el contenido indicado y +OK a cualquier otro comando.
const net = require('net');

function bulk(value) {
  return `$${Buffer.byteLength(value)}\r\n${value}\r\n`;
}

/**
 * Lee comandos RESP (arrays de bulk strings) de un buffer.
 * Devuelve los comandos completos y lo que queda sin procesar.
 */
function parseCommands(buffer) {
  const commands = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (buffer[offset] !== '*') {
      // Comando inline (p. ej. PING): hasta el fin de línea
      const end = buffer.indexOf('\r\n', offset);
      if (end === -1) break;
      commands.push(buffer.slice(offset, end).split(' '));
      offset = end + 2;
      continue;
    }
    const headerEnd = buffer.indexOf('\r\n', offset);
    if (headerEnd === -1) break;
    const count = parseInt(buffer.slice(offset + 1, headerEnd), 10);
    let cursor = headerEnd + 2;
    const args = [];
    let complete = true;
    for (let i = 0; i < count; i++) {
      const lenEnd = buffer.indexOf('\r\n', cursor);
      if (lenEnd === -1) { complete = false; break; }
      const length = parseInt(buffer.slice(cursor + 1, lenEnd), 10);
      const start = lenEnd + 2;
      if (buffer.length < start + length + 2) { complete = false; break; }
      args.push(buffer.slice(start, start + length));
      cursor = start + length + 2;
    }
    if (!complete) break;
    commands.push(args);
    offset = cursor;
  }
  return { commands, rest: buffer.slice(offset) };
}

/**
 * Arranca un Redis falso.
 * @param {object} options
 * @param {() => string} options.clientList  contenido de CLIENT LIST
 * @param {() => string} [options.clusterNodes] contenido de CLUSTER NODES
 * @param {string} [options.password] si se define, exige AUTH antes de cualquier otro comando
 */
function startFakeRedis({ clientList, clusterNodes, password } = {}) {
  const commands = [];
  const sockets = new Set();

  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let authenticated = !password;
    let buffer = '';

    socket.on('data', data => {
      buffer += data.toString('latin1');
      const { commands: parsed, rest } = parseCommands(buffer);
      buffer = rest;

      for (const args of parsed) {
        // Mayúsculas solo en el comando y el subcomando, nunca en valores como la contraseña
        const command = args[0].toUpperCase();
        const hasSubcommand = ['CLIENT', 'CLUSTER'].includes(command);
        const name = args.map((a, i) => (i === 0 || (i === 1 && hasSubcommand) ? a.toUpperCase() : a));
        commands.push(name);

        if (name[0] === 'AUTH') {
          const given = name[name.length - 1];
          authenticated = given === password;
          socket.write(authenticated ? '+OK\r\n' : '-WRONGPASS invalid username-password pair\r\n');
        } else if (!authenticated) {
          socket.write('-NOAUTH Authentication required.\r\n');
        } else if (name[0] === 'CLIENT' && name[1] === 'LIST') {
          socket.write(bulk(clientList()));
        } else if (name[0] === 'CLUSTER' && name[1] === 'NODES') {
          socket.write(clusterNodes ? bulk(clusterNodes()) : '-ERR This instance has cluster support disabled\r\n');
        } else if (name[0] === 'PING') {
          socket.write('+PONG\r\n');
        } else {
          socket.write('+OK\r\n');
        }
      }
    });
  });

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        commands,
        countOf: (a, b) => commands.filter(c => c[0] === a && (!b || c[1] === b)).length,
        close: () => new Promise(done => {
          for (const socket of sockets) socket.destroy();
          server.close(() => done());
        }),
      });
    });
  });
}

module.exports = { startFakeRedis };
